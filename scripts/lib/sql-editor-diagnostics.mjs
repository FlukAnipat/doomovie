// pgTAP's assertion functions return TAP text, including comparison/SQL diagnostics.
// Fail immediately with that text so SQL Editor cannot hide it behind finish(true).
const diagnosticHelper = `

-- Temporary, invoker-only helper. It cannot bypass the role/RLS under test.
create function pg_temp.assert_tap(p_result text)
returns text
language plpgsql security invoker
set search_path = ''
as $tap_diagnostic$
begin
  if p_result is null or p_result !~ '^ok([[:space:]]|$)' then
    raise exception using
      errcode = 'P0001',
      message = E'SQL security test failed:\\n' || coalesce(p_result, 'No TAP result returned'),
      hint = 'Send this full error (test number/name and diagnostics). Do not disable RLS or remove assertions.';
  end if;
  return p_result;
end;
$tap_diagnostic$;
grant execute on function pg_temp.assert_tap(text) to anon, authenticated;
`;

/**
 * Split only complete SQL statements, respecting SQL quotes and nested comments.
 * This is a delivery helper for our test suite, not a general SQL parser.
 * @param {string} sql
 */
function splitStatements(sql) {
  const statements = [];
  let mode = "normal";
  let start = 0;
  let codeStart = -1;
  let blockDepth = 0;
  let dollarTag = "";
  let escapeString = false;

  for (let index = 0; index < sql.length; index++) {
    const char = sql[index];
    const next = sql[index + 1];
    if (mode === "line") {
      if (char === "\n") mode = "normal";
      continue;
    }
    if (mode === "block") {
      if (char === "/" && next === "*") {
        blockDepth++;
        index++;
      } else if (char === "*" && next === "/") {
        blockDepth--;
        index++;
        if (blockDepth === 0) mode = "normal";
      }
      continue;
    }
    if (mode === "dollar") {
      if (sql.startsWith(dollarTag, index)) {
        index += dollarTag.length - 1;
        mode = "normal";
      }
      continue;
    }
    if (mode === "single" || mode === "double") {
      const quote = mode === "single" ? "'" : '"';
      if (mode === "single" && escapeString && char === "\\") index++;
      else if (char === quote && next === quote) index++;
      else if (char === quote) mode = "normal";
      continue;
    }
    if (char === "-" && next === "-") {
      mode = "line";
      index++;
      continue;
    }
    if (char === "/" && next === "*") {
      mode = "block";
      blockDepth = 1;
      index++;
      continue;
    }
    if (codeStart < 0 && !/\s/.test(char)) codeStart = index;
    if (char === "'") {
      mode = "single";
      escapeString =
        /[Ee]/.test(sql[index - 1] ?? "") &&
        !/[A-Za-z0-9_$]/.test(sql[index - 2] ?? "");
    } else if (char === '"') mode = "double";
    else if (char === "$") {
      const tag = sql
        .slice(index)
        .match(/^\$(?:[A-Za-z_][A-Za-z0-9_]*)?\$/)?.[0];
      if (tag) {
        dollarTag = tag;
        mode = "dollar";
        index += tag.length - 1;
      }
    } else if (char === ";") {
      statements.push({
        prefix: sql.slice(start, codeStart),
        body: sql.slice(codeStart, index + 1),
      });
      start = index + 1;
      codeStart = -1;
    }
  }
  if (!["normal", "line"].includes(mode) || codeStart >= 0) {
    throw new Error(
      "Incomplete SQL: unterminated quote/comment or missing semicolon",
    );
  }
  return { statements, trailing: sql.slice(start) };
}

/** Quote known test SQL without allowing nested dollar tags to terminate it. */
function dollarQuote(value, name) {
  let suffix = 0;
  let tag = `$${name}$`;
  while (value.includes(tag)) tag = `$${name}_${++suffix}$`;
  return tag + value + tag;
}

/** @param {string} source @returns {string} */
export function buildSqlEditorTest(source) {
  const { statements, trailing } = splitStatements(source);
  if (
    !/^begin\s*;$/i.test(statements[0]?.body ?? "") ||
    !/^rollback\s*;$/i.test(statements.at(-1)?.body ?? "")
  ) {
    throw new Error(
      "SQL diagnostic suite must keep its BEGIN/ROLLBACK boundaries",
    );
  }
  let planned = 0;
  let wrapped = 0;
  let plans = 0;
  const transformed = statements.map(({ prefix, body }) => {
    const plan = body.match(/^select\s+plan\((\d+)\)\s*;$/i);
    if (plan) {
      planned = Number(plan[1]);
      plans++;
      return prefix + body + diagnosticHelper;
    }
    const assertion = body.match(
      /^select\s+(?=(?:ok|is|lives_ok|throws_ok)\s*\()/i,
    );
    if (!assertion) return prefix + body;
    wrapped++;
    return (
      prefix +
      "select pg_temp.assert_tap(" +
      body.slice(assertion[0].length, -1) +
      ");"
    );
  });
  if (plans !== 1 || planned < 1 || wrapped !== planned) {
    throw new Error(
      `Expected one plan and ${planned} assertions; found ${plans} plans and ${wrapped} assertions`,
    );
  }
  // Execute each command dynamically inside ONE DO statement, in original order.
  // Relations are resolved after fixture creation, not while a client prepares
  // a multi-statement script. There is no SECURITY DEFINER role escalation.
  const commands = splitStatements(transformed.join("") + trailing)
    .statements.slice(1, -1)
    .map(
      ({ prefix, body }, index) =>
        "    execute " +
        dollarQuote(prefix + body, `security_statement_${index}`) +
        ";",
    )
    .join("\n\n");
  const runner = `
declare
  v_completed boolean := false;
begin
  begin
${commands}

    -- Roll back even on success, within this single server statement.
    v_completed := true;
    raise exception using errcode = 'DX001', message = 'rollback_successful_test_fixtures';
  exception when sqlstate 'DX001' then
    -- Never swallow an unexpected exception that happens to use the sentinel.
    if not v_completed then raise; end if;
    raise notice 'Passed ${planned} SQL security assertions; all test fixtures rolled back.';
  end;
end;
`;
  return (
    "-- Generated by pnpm db:test:editor. Do not edit this copy.\n" +
    "-- Run this ENTIRE file as postgres AFTER setup.sql; do not rerun setup.sql.\n" +
    "-- Stops at the first failed assertion with its TAP number/name/details.\n" +
    "-- All fixtures/assertions run inside one DO statement; success also rolls them back.\n" +
    "begin;\n" +
    "do " +
    dollarQuote(runner, "doomovie_security_suite") +
    ";\n" +
    "rollback;\n"
  );
}

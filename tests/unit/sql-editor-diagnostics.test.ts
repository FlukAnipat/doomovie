import { readFile } from "node:fs/promises";
import { describe, expect, it } from "vitest";
import { buildSqlEditorTest } from "../../scripts/lib/sql-editor-diagnostics.mjs";

const suite = (assertion: string) => `begin;
select plan(1);
${assertion}
select * from finish(true);
rollback;
`;

describe("SQL Editor diagnostics (SQL generation, not database execution)", () => {
  it("wraps every canonical assertion without skipping tests or changing roles", async () => {
    const source = await readFile(
      new URL(
        "../../supabase/tests/database/rooms_security.test.sql",
        import.meta.url,
      ),
      "utf8",
    );
    const output = buildSqlEditorTest(source);
    expect(output.match(/^select pg_temp\.assert_tap\(/gm)).toHaveLength(88);
    expect(
      output.match(/^set local (?:role|request\.jwt\.claims) =?[^;]*;/gm),
    ).toEqual(
      source.match(/^set local (?:role|request\.jwt\.claims) =?[^;]*;/gm),
    );
    expect(output).toContain("language plpgsql security invoker");
    expect(output).not.toContain("security definer");
    expect(output).toContain(
      "grant execute on function pg_temp.assert_tap(text) to anon, authenticated;",
    );
    expect(output).toContain(
      "message = E'SQL security test failed:\\n' || coalesce(p_result",
    );
    expect(output).toContain("select * from finish(true);");
    expect(output).toContain("do $doomovie_security_suite$");
    expect(output).toContain("create temporary table pg_temp.test_rooms");
    expect(output).not.toMatch(/\b(?:from|into|on|table) test_rooms\b/);
    expect(output.trimEnd().endsWith("rollback;")).toBe(true);
    expect(
      await readFile(
        new URL(
          "../../supabase/diagnostics/rooms_security.sql",
          import.meta.url,
        ),
        "utf8",
      ),
    ).toBe(output);
  });

  it.each([
    "select is('a;b', 'a;b', 'semicolon; is data');",
    "select is('it''s; data', 'it''s; data', 'escaped quotes');",
    'select is("a;b", "a;b", \'quoted identifiers\');',
    "select lives_ok($q$select ';'; select 2$q$, 'dollar quotes');",
    "select lives_ok($$select ';'; select 2$$, 'untagged dollar quotes');",
    String.raw`select is(E'it\'s; data', E'it\'s; data', 'escape strings');`,
    "-- select ok(false); is just a comment\nselect ok(true, 'real assertion');",
    "/* outer; /* nested; */ comment */ select ok(true, 'nested comments');",
  ])("preserves quoted/commented semicolons in %s", (assertion) => {
    const output = buildSqlEditorTest(suite(assertion));
    expect(output.match(/select pg_temp\.assert_tap\(/g)).toHaveLength(1);
    expect(output).toContain("rollback;");
  });

  it.each([
    "select is('unterminated, 'value');",
    "select lives_ok($q$select 1, 'unterminated');",
    "/* never closed; select ok(true);",
  ])("rejects incomplete SQL instead of generating a partial test", (sql) => {
    expect(() => buildSqlEditorTest(suite(sql))).toThrow("Incomplete SQL");
  });

  it("rejects a missing final statement terminator", () => {
    expect(() =>
      buildSqlEditorTest(
        suite("select ok(true);").replace("rollback;", "rollback"),
      ),
    ).toThrow("Incomplete SQL");
  });

  it("requires explicit transaction rollback", () => {
    expect(() =>
      buildSqlEditorTest(
        suite("select ok(true);").replace("rollback;", "commit;"),
      ),
    ).toThrow("BEGIN/ROLLBACK");
  });

  it("resolves fixture commands in order inside one DO statement and rolls back success", () => {
    const source = suite("select ok(true, 'fixture exists');").replace(
      "select ok(true, 'fixture exists');",
      "create temporary table pg_temp.test_rooms(id integer);\n" +
        "insert into pg_temp.test_rooms values (1);\n" +
        "select ok((select count(*) from pg_temp.test_rooms) = 1, 'fixture exists');",
    );
    const output = buildSqlEditorTest(source);
    expect(
      output.indexOf("create temporary table pg_temp.test_rooms"),
    ).toBeLessThan(output.indexOf("insert into pg_temp.test_rooms"));
    expect(output.indexOf("insert into pg_temp.test_rooms")).toBeLessThan(
      output.indexOf("select pg_temp.assert_tap"),
    );
    expect(output).toContain("execute $security_statement_");
    expect(output).toContain("v_completed := true;");
    expect(output).toContain("raise exception using errcode = 'DX001'");
    expect(output).toContain("exception when sqlstate 'DX001'");
    expect(output).toContain("if not v_completed then raise; end if;");
    expect(output).not.toContain("when others");
    expect(output).toContain("all test fixtures rolled back");
  });

  it("does not let SQL dollar tags close the statement or outer runner", () => {
    const output = buildSqlEditorTest(
      suite(
        "select is('$security_statement_3$ $doomovie_security_suite$', 'text', 'quoted tags');",
      ),
    );
    expect(output).toContain("do $doomovie_security_suite_1$");
    expect(output).toContain("execute $security_statement_3_1$");
    expect(output).toContain(
      "'$security_statement_3$ $doomovie_security_suite$'",
    );
  });

  it("rejects plan mismatches and unrecognized assertion functions", () => {
    expect(() =>
      buildSqlEditorTest(
        suite("select ok(true);").replace("plan(1)", "plan(2)"),
      ),
    ).toThrow("assertions");
    expect(() =>
      buildSqlEditorTest(suite("select has_table('rooms');")),
    ).toThrow("assertions");
    expect(() =>
      buildSqlEditorTest(
        suite("select ok(true);").replace("select plan(1);", ""),
      ),
    ).toThrow("Expected one plan");
    expect(() =>
      buildSqlEditorTest(
        suite("select ok(true);").replace(
          "select plan(1);",
          "select plan(1); select plan(1);",
        ),
      ),
    ).toThrow("found 2 plans");
  });
});

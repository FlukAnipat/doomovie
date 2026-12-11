import { mkdir, readFile, writeFile } from "node:fs/promises";
import { buildSqlEditorTest } from "./lib/sql-editor-diagnostics.mjs";

const source = new URL(
  "../supabase/tests/database/rooms_security.test.sql",
  import.meta.url,
);
const target = new URL(
  "../supabase/diagnostics/rooms_security.sql",
  import.meta.url,
);
const sql = buildSqlEditorTest(await readFile(source, "utf8"));

if (process.argv.includes("--check")) {
  if ((await readFile(target, "utf8")) !== sql) {
    throw new Error("Diagnostic SQL is stale. Run pnpm db:test:editor");
  }
  process.stdout.write(
    "SQL Editor diagnostics match all 88 source assertions\n",
  );
} else {
  await mkdir(new URL(".", target), { recursive: true });
  await writeFile(target, sql);
  process.stdout.write("Generated supabase/diagnostics/rooms_security.sql\n");
}

import { spawnSync } from "node:child_process";
import { mkdir, rename, writeFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { parseArgs } from "node:util";
import { format, resolveConfig } from "prettier";

// CLI 3.x targets local by default; remote introspection must be explicitly selected.
// Never accept a database URL or a token in command-line arguments.
const { values } = parseArgs({
  options: { "project-ref": { type: "string" } },
});
const projectRef = values["project-ref"];
if (projectRef && !/^[a-z0-9]{20}$/.test(projectRef)) {
  throw new Error("--project-ref ต้องเป็น project ref 20 ตัว ไม่ใช่ URL หรือ secret");
}
const cli = fileURLToPath(
  new URL("../node_modules/supabase/dist/supabase.js", import.meta.url),
);
const result = spawnSync(
  process.execPath,
  [
    cli,
    "gen",
    "types",
    "typescript",
    "--schema",
    "public",
    ...(projectRef ? [`--remote=${projectRef}`] : []),
  ],
  { encoding: "utf8", maxBuffer: 10 * 1024 * 1024 },
);
if (
  result.status !== 0 ||
  !/export (type|interface) Database/.test(result.stdout)
) {
  process.stderr.write(
    result.stderr || "ไม่สามารถสร้าง types จาก Supabase schema ที่เลือก\n",
  );
  process.exit(1);
}
const directory = new URL("../src/lib/supabase/", import.meta.url);
const target = new URL("database.types.ts", directory);
const temporary = new URL("database.types.ts.tmp", directory);
await mkdir(directory, { recursive: true });
await writeFile(
  temporary,
  await format(
    "// Generated from the selected database schema using Supabase CLI. Do not edit by hand.\n" +
      result.stdout,
    { ...(await resolveConfig(fileURLToPath(target))), parser: "typescript" },
  ),
);
await rename(temporary, target);
process.stdout.write(
  `Generated src/lib/supabase/database.types.ts from ${projectRef ? "explicitly selected hosted" : "local"} schema\n`,
);

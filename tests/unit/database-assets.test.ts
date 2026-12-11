import { readFile, readdir } from "node:fs/promises";
import { describe, expect, expectTypeOf, it } from "vitest";
import { roomCodeSchema } from "@/lib/demo/model";
import type { Database, Tables } from "@/lib/supabase/database.types";

describe("database delivery assets (not live SQL execution)", () => {
  it("matches the generated application table and RPC surface", () => {
    expectTypeOf<keyof Database["public"]["Tables"]>().toEqualTypeOf<
      "rooms" | "room_members"
    >();
    expectTypeOf<keyof Database["public"]["Functions"]>().toEqualTypeOf<
      | "create_room"
      | "join_room"
      | "heartbeat_room"
      | "leave_room"
      | "server_time"
      | "set_room_control"
      | "set_room_source"
      | "update_playback"
    >();
  });

  it("preserves generated room, membership and server clock contracts", () => {
    expectTypeOf<
      Database["public"]["Functions"]["create_room"]["Returns"]
    >().toEqualTypeOf<Tables<"rooms">>();
    expectTypeOf<
      Database["public"]["Functions"]["join_room"]["Returns"]
    >().toEqualTypeOf<Tables<"rooms">>();
    expectTypeOf<Tables<"room_members">["can_play"]>().toEqualTypeOf<boolean>();
    expectTypeOf<Tables<"rooms">["channel_id"]>().toEqualTypeOf<string>();
    expectTypeOf<
      Database["public"]["Functions"]["server_time"]["Returns"]
    >().toEqualTypeOf<string>();
  });

  it("uses valid, matching room codes for successful SQL creation fixtures", async () => {
    const sql = await readFile(
      new URL(
        "../../supabase/tests/database/rooms_security.test.sql",
        import.meta.url,
      ),
      "utf8",
    );
    const successfulCodes = [
      ...sql.matchAll(/lives_ok\(\$q\$select public\.create_room\('([^']+)'/g),
    ].map((match) => match[1]);
    expect(successfulCodes).toHaveLength(2);
    for (const code of successfulCodes) {
      expect(
        roomCodeSchema.safeParse(code).success,
        `SQL creation fixture: ${code}`,
      ).toBe(true);
    }
    const otherRoomLookup = sql.match(
      /insert into pg_temp\.test_rooms select 'other', id, channel_id from public\.rooms where code = '([^']+)'/,
    )?.[1];
    expect(otherRoomLookup).toBe(successfulCodes[1]);
    expect(sql.match(/\bpg_temp\.test_rooms\b/g)).toHaveLength(
      sql.match(/\btest_rooms\b/g)?.length ?? 0,
    );
    // Keep the deliberate invalid-code negative case, not just successful fixtures.
    expect(sql).toContain("public.create_room('BAD01','ชื่อ')");
    expect(roomCodeSchema.safeParse("BAD01").success).toBe(false);
  });

  it("bundles each ordered migration exactly once inside a transaction", async () => {
    const root = new URL("../../supabase/", import.meta.url);
    const files = (await readdir(new URL("migrations/", root)))
      .filter((name) => /^\d{14}_[a-z0-9_]+\.sql$/.test(name))
      .sort();
    const bundle = await readFile(new URL("setup.sql", root), "utf8");
    let lastOffset = -1;
    for (const name of files) {
      const migration = await readFile(
        new URL(`migrations/${name}`, root),
        "utf8",
      );
      const section = `-- Migration: ${name}\n${migration}`;
      const offset = bundle.indexOf(section);
      expect(offset).toBeGreaterThan(lastOffset);
      expect(bundle.indexOf(section, offset + 1)).toBe(-1);
      lastOffset = offset;
    }
    expect(bundle).toContain("\nbegin;\n");
    expect(bundle.trimEnd().endsWith("commit;")).toBe(true);
  });

  it("keeps the SQL test plan in sync and fails closed in SQL Editor", async () => {
    const sql = await readFile(
      new URL(
        "../../supabase/tests/database/rooms_security.test.sql",
        import.meta.url,
      ),
      "utf8",
    );
    const assertions =
      sql.match(/^select (?:ok|is|lives_ok|throws_ok)\(/gm) ?? [];
    const planned = Number(sql.match(/select plan\((\d+)\)/)?.[1]);
    expect(planned).toBeGreaterThan(0);
    expect(assertions).toHaveLength(planned);
    expect(sql).toContain("select * from finish(true);");
    expect(sql.trimEnd().endsWith("rollback;")).toBe(true);
  });
});

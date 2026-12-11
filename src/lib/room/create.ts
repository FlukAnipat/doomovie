import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/lib/supabase/database.types";
import { generateRoomCode } from "./contracts";

export async function createRoom(
  client: SupabaseClient<Database>,
  nickname: string,
) {
  for (let attempt = 0; attempt < 5; attempt++) {
    const result = await client.rpc("create_room", {
      p_code: generateRoomCode(),
      p_nickname: nickname,
    });
    if (!result.error || result.error.code !== "23505") return result;
  }
  return { data: null, error: { code: "23505" } };
}

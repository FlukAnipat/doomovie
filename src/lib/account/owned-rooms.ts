import { z } from "zod";
import type { SupabaseClient } from "@supabase/supabase-js";
import { getBrowserClient } from "@/lib/supabase/browser";
import { roomCodeSchema } from "@/lib/room/contracts";

export const roomTitleSchema = z
  .string()
  .trim()
  .min(1)
  .max(60)
  .regex(/^[^\u0000-\u001f\u007f]+$/);
export const ownedRoomSchema = z.object({
  id: z.uuid(),
  code: roomCodeSchema,
  title: z.string().max(60),
  hostOnlyControl: z.boolean(),
  createdAt: z.string().datetime({ offset: true }),
  revision: z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER),
});
export const ownedRoomsSchema = z.object({
  items: z.array(ownedRoomSchema).max(12),
  total: z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER),
  page: z.number().int().min(1).max(10000),
});
export type OwnedRoom = z.infer<typeof ownedRoomSchema>;
const referenceSchema = z
  .object({
    p_room_id: z.uuid(),
    p_revision: z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER),
  })
  .strict();
const saveRoomSchema = referenceSchema
  .extend({ p_title: roomTitleSchema, p_host_only: z.boolean() })
  .strict();
const listSchema = z
  .object({ p_page: z.number().int().min(1).max(10000) })
  .strict();
export function ownedRoomError(code?: string) {
  if (code === "42501") return "คุณจัดการได้เฉพาะห้องของตัวเอง";
  if (code === "40001") return "ห้องนี้มีการเปลี่ยนแปลง กรุณาปิดหน้าต่างแล้วโหลดรายการใหม่";
  return "จัดการห้องไม่สำเร็จ กรุณาลองใหม่ภายหลัง";
}
export async function ownedRoomRpc(
  name: "my_owned_rooms" | "save_owned_room" | "delete_owned_room",
  args: Record<string, unknown>,
) {
  // Migration 012 boundary; server checks auth.uid(), ownership and revision.
  const input = (
    name === "my_owned_rooms"
      ? listSchema
      : name === "save_owned_room"
        ? saveRoomSchema
        : referenceSchema
  ).parse(args);
  const client = getBrowserClient() as unknown as SupabaseClient;
  const result = await client.rpc(name, input);
  if (result.error) throw new Error(ownedRoomError(result.error.code));
  return result.data as unknown;
}

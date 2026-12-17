import { z } from "zod";
import type { Tables } from "@/lib/supabase/database.types";

export const chatTextSchema = z.string().trim().min(1).max(500);
export const chatMessageSchema = z
  .object({
    version: z.literal(1),
    id: z.uuid(),
    roomId: z.uuid(),
    senderId: z.uuid(),
    text: chatTextSchema,
  })
  .strict();
export type ChatMessage = z.infer<typeof chatMessageSchema>;
export type ReceivedMessage = ChatMessage & { receivedAt: number };
export const presenceSchema = z.object({
  userId: z.uuid(),
  tabId: z.uuid(),
  canPlay: z.boolean(),
});
export type RoomPresence = z.infer<typeof presenceSchema>;
export type Member = Tables<"room_members">;
export type Room = Tables<"rooms">;
export type RoomSnapshot = { room: Room; members: Member[] };
export type ConnectionStatus =
  "connecting" | "connected" | "reconnecting" | "offline" | "expired";
export type RealtimeView = {
  status: ConnectionStatus;
  chatConnected: boolean;
  snapshot: RoomSnapshot | null;
  presence: RoomPresence[];
  messages: ReceivedMessage[];
  error: string;
};

/** Works on LAN HTTP too, where crypto.randomUUID is not available. */
export function createMessageId(): string {
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  bytes[6] = ((bytes[6] ?? 0) & 15) | 64;
  bytes[8] = ((bytes[8] ?? 0) & 63) | 128;
  const hex = Array.from(bytes, (byte) =>
    byte.toString(16).padStart(2, "0"),
  ).join("");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

/** Presence can be spoofed by members; it never determines seats or permissions. */
export function parsePresence(
  value: unknown,
  members: Member[],
): RoomPresence[] {
  if (!value || typeof value !== "object" || Array.isArray(value)) return [];
  const allowed = new Set(members.map((member) => member.user_id));
  const users = new Map<string, RoomPresence>();
  for (const entries of Object.values(value).slice(0, 100)) {
    if (!Array.isArray(entries)) continue;
    for (const item of entries.slice(0, 20)) {
      const parsed = presenceSchema.safeParse(item);
      if (!parsed.success || !allowed.has(parsed.data.userId)) continue;
      const previous = users.get(parsed.data.userId);
      users.set(parsed.data.userId, {
        ...parsed.data,
        canPlay: parsed.data.canPlay || Boolean(previous?.canPlay),
      });
    }
  }
  return [...users.values()];
}

export function isStateInvalidation(value: unknown, roomId: string): boolean {
  // Broadcast is only an invalidation hint; authoritative state is always reread under RLS.
  const parsed = z
    .object({
      roomId: z.uuid(),
      state: z.object({
        rev: z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER),
      }),
    })
    .safeParse(value);
  return parsed.success && parsed.data.roomId === roomId;
}

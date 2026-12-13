import { z } from "zod";
const queueEventSchema = z.object({
  roomId: z.uuid(),
  queueRev: z.number().int().nonnegative().max(Number.MAX_SAFE_INTEGER),
});
const listeners = new Map<string, Set<() => void>>();
/** Invalidation only: authoritative queue content is always fetched with membership checks. */
export function receiveQueueInvalidation(roomId: string, payload: unknown) {
  const parsed = queueEventSchema.safeParse(payload);
  if (!parsed.success || parsed.data.roomId !== roomId) return;
  for (const listener of listeners.get(roomId) ?? []) listener();
}
export function subscribeQueueInvalidation(
  roomId: string,
  listener: () => void,
) {
  const group = listeners.get(roomId) ?? new Set<() => void>();
  group.add(listener);
  listeners.set(roomId, group);
  return () => {
    group.delete(listener);
    if (!group.size) listeners.delete(roomId);
  };
}

import { describe, expect, it, vi } from "vitest";
import {
  receiveQueueInvalidation,
  subscribeQueueInvalidation,
} from "@/lib/room/queue-updates";
const room = "00000000-0000-4000-8000-000000000001";
describe("private queue invalidations", () => {
  it("routes validated invalidations only to the matching room and cleans up subscriptions", () => {
    const listener = vi.fn();
    const cleanup = subscribeQueueInvalidation(room, listener);
    receiveQueueInvalidation(room, { roomId: room, queueRev: 2 });
    expect(listener).toHaveBeenCalledOnce();
    receiveQueueInvalidation(room, {
      roomId: "00000000-0000-4000-8000-000000000002",
      queueRev: 3,
    });
    receiveQueueInvalidation(room, { roomId: room, queueRev: -1 });
    receiveQueueInvalidation(room, { roomId: room, items: [{ forged: true }] });
    expect(listener).toHaveBeenCalledOnce();
    cleanup();
    receiveQueueInvalidation(room, { roomId: room, queueRev: 4 });
    expect(listener).toHaveBeenCalledOnce();
  });
});

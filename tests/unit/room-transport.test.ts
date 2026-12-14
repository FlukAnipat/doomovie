import { beforeEach, describe, expect, it, vi } from "vitest";
import { createClient, type Session } from "@supabase/supabase-js";
import type { Database } from "@/lib/supabase/database.types";
import { createRoomTransport } from "@/lib/room/supabase-room-transport";
import type { RoomSnapshot } from "@/lib/room/realtime-model";
import type { WireHandlers } from "@/lib/room/realtime-controller";

const roomId = "00000000-0000-4000-8000-000000000001";
const self = "00000000-0000-4000-8000-000000000002";
const snapshot: RoomSnapshot = {
  room: {
    id: roomId,
    code: "ABCDEFG2",
    channel_id: "00000000-0000-4000-8000-000000000003",
    host_id: self,
    host_only_control: true,
    max_members: 5,
    state: {},
    created_at: "",
    updated_at: "",
  },
  members: [],
};
const handlers: WireHandlers = {
  chat: vi.fn(),
  presence: vi.fn(),
  state: vi.fn(),
  roomChanged: vi.fn(),
};
function setup() {
  const client = createClient<Database>(
    "https://example.supabase.co",
    "sb_publishable_test",
    { auth: { persistSession: false } },
  );
  const channel = client.channel("unused");
  const on = vi.spyOn(channel, "on").mockReturnValue(channel);
  const create = vi.spyOn(client, "channel").mockReturnValue(channel);
  const remove = vi.spyOn(client, "removeChannel").mockResolvedValue("ok");
  return {
    client,
    channel,
    on,
    create,
    remove,
    transport: createRoomTransport(client, roomId, "ABCDEFG2", "แพรว", self),
  };
}
beforeEach(() => vi.clearAllMocks());
describe("Supabase room transport", () => {
  it("uses private chat with ack, and never permits state publishing", async () => {
    const h = setup();
    const chat = await h.transport.open("chat", snapshot, handlers);
    const state = await h.transport.open("state", snapshot, handlers);
    expect(h.create.mock.calls[0]).toEqual([
      `room:${snapshot.room.channel_id}:chat`,
      {
        config: { private: true, broadcast: { ack: true, self: false } },
      },
    ]);
    expect(h.create.mock.calls[1]).toEqual([
      `room:${snapshot.room.channel_id}:state`,
      { config: { private: true } },
    ]);
    expect(
      h.on.mock.calls.some(([event]) => String(event) === "postgres_changes"),
    ).toBe(false);
    expect(h.on).toHaveBeenCalledWith(
      "broadcast",
      { event: "sync_state" },
      expect.any(Function),
    );
    expect(h.on).toHaveBeenCalledWith(
      "broadcast",
      { event: "room_changed" },
      handlers.roomChanged,
    );
    await expect(
      state.send({
        version: 1,
        id: self,
        roomId,
        senderId: self,
        text: "spoof",
      }),
    ).rejects.toThrow("อ่านอย่างเดียว");
    await chat.close();
    await state.close();
  });
  it("waits for removal across transport instances before reusing a topic", async () => {
    const h = setup();
    const wire = await h.transport.open("chat", snapshot, handlers);
    let release!: () => void;
    h.remove.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          release = () => resolve("ok");
        }),
    );
    const closing = wire.close();
    const next = createRoomTransport(
      h.client,
      roomId,
      "ABCDEFG2",
      "แพรว",
      self,
    );
    const opening = next.open("chat", snapshot, handlers);
    await Promise.resolve();
    expect(h.create).toHaveBeenCalledTimes(1);
    release();
    await closing;
    const reopened = await opening;
    expect(h.create).toHaveBeenCalledTimes(2);
    await reopened.close();
  });
  it("refreshes Realtime auth through the SDK callback without a manual token override", async () => {
    const h = setup();
    const session: Session = {
      access_token: "test",
      refresh_token: "test",
      expires_in: 3600,
      token_type: "bearer",
      user: {
        id: self,
        app_metadata: {},
        user_metadata: {},
        aud: "authenticated",
        created_at: "2026-12-11T00:00:00Z",
      },
    };
    const getSession = vi.spyOn(h.client.auth, "getSession");
    getSession.mockResolvedValue({ data: { session: null }, error: null });
    await expect(h.transport.authorize()).rejects.toThrow();
    getSession.mockResolvedValue({ data: { session }, error: null });
    const setAuth = vi.spyOn(h.client.realtime, "setAuth").mockResolvedValue();
    await h.transport.authorize();
    expect(setAuth).toHaveBeenCalledWith();
  });
});

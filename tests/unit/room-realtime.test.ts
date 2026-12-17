import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  MembershipExpired,
  RoomRealtimeController,
  type RoomTransport,
  type RoomWire,
  type WireHandlers,
  type WireStatus,
} from "@/lib/room/realtime-controller";
import {
  createMessageId,
  isStateInvalidation,
  parsePresence,
  type RealtimeView,
  type RoomSnapshot,
} from "@/lib/room/realtime-model";

const self = "00000000-0000-4000-8000-000000000001";
const guest = "00000000-0000-4000-8000-000000000004";
const roomId = "00000000-0000-4000-8000-000000000002";
function snapshot(
  channelId = "00000000-0000-4000-8000-000000000003",
): RoomSnapshot {
  const now = new Date().toISOString();
  return {
    room: {
      id: roomId,
      code: "ABCDEFG2",
      channel_id: channelId,
      host_id: self,
      host_only_control: true,
      max_members: 5,
      state: {},
      created_at: now,
      updated_at: now,
    },
    members: [self, guest].map((user_id) => ({
      room_id: roomId,
      user_id,
      nickname: user_id === self ? "แพรว" : "ฟ้า",
      can_play: false,
      joined_at: now,
      last_seen_at: now,
      left_at: null,
    })),
  };
}
class FakeWire implements RoomWire {
  status: ((status: WireStatus) => void) | null = null;
  value: unknown = {};
  track = vi.fn(async () => "ok");
  send = vi.fn(async () => "ok");
  close = vi.fn(async () => {});
  constructor(
    readonly kind: "chat" | "state",
    readonly handlers: WireHandlers,
  ) {}
  subscribe = (callback: (status: WireStatus) => void) => {
    this.status = callback;
  };
  presence = () => this.value;
}
function harness() {
  const wires: FakeWire[] = [];
  const updates: RealtimeView[] = [];
  const transport = {
    authorize: vi.fn(async () => {}),
    read: vi.fn(async () => snapshot()),
    heartbeat: vi.fn(async () => {}),
    rejoin: vi.fn(async () => {}),
    open: vi.fn(
      async (
        kind: "chat" | "state",
        _snapshot: RoomSnapshot,
        handlers: WireHandlers,
      ) => {
        const wire = new FakeWire(kind, handlers);
        wires.push(wire);
        return wire;
      },
    ),
  } satisfies RoomTransport;
  const controller = new RoomRealtimeController(transport, self, (view) =>
    updates.push(view),
  );
  const latest = () => updates.at(-1)!;
  const connect = async () => {
    await controller.start();
    wires[0]!.status!("SUBSCRIBED");
    wires[1]!.status!("SUBSCRIBED");
    await Promise.resolve();
  };
  return { controller, transport, wires, updates, latest, connect };
}
beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date("2026-12-11T00:00:00Z"));
});
afterEach(() => {
  vi.clearAllTimers();
  vi.useRealTimers();
});

describe("private room lifecycle", () => {
  it("coalesces rapid readiness changes and retries a transient presence timeout without tearing down playback channels", async () => {
    const h = harness();
    await h.connect();
    let release!: (result: string) => void;
    h.wires[0]!.track.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          release = resolve;
        }),
    );
    h.controller.setCanPlay(true);
    h.controller.setCanPlay(false);
    h.controller.setCanPlay(true);
    expect(h.wires[0]!.track).toHaveBeenCalledTimes(2);
    release("timed out");
    await vi.advanceTimersByTimeAsync(600);
    expect(h.wires[0]!.track).toHaveBeenCalledTimes(3);
    expect(h.wires[0]!.track).toHaveBeenLastCalledWith(
      expect.objectContaining({ canPlay: true }),
    );
    expect(h.latest().status).toBe("connected");
    expect(h.wires.every((wire) => wire.close.mock.calls.length === 0)).toBe(
      true,
    );
    h.controller.stop();
  });
  it("retains subscribed channels during a transient snapshot failure but expires real lost membership", async () => {
    const h = harness();
    await h.connect();
    h.transport.read.mockRejectedValueOnce(new Error("HTTP 503"));
    await h.controller.refresh();
    expect(h.latest().status).toBe("connected");
    expect(h.latest().error).toContain("โหลดสถานะห้อง");
    expect(h.wires).toHaveLength(2);
    expect(h.wires.every((wire) => wire.close.mock.calls.length === 0)).toBe(
      true,
    );
    await vi.advanceTimersByTimeAsync(2500);
    expect(h.latest().error).toBe("");
    h.transport.read.mockRejectedValueOnce(new MembershipExpired());
    await h.controller.refresh();
    expect(h.latest().status).toBe("expired");
    h.controller.stop();
  });
  it("isolates a persistent presence failure after bounded retries and cancels retries on stop", async () => {
    const h = harness();
    await h.connect();
    h.wires[0]!.track.mockResolvedValue("timed out");
    h.controller.setCanPlay(true);
    await vi.advanceTimersByTimeAsync(1600);
    expect(h.latest()).toMatchObject({
      status: "connected",
      chatConnected: false,
    });
    expect(h.wires[1]!.close).not.toHaveBeenCalled();
    expect(h.wires[0]!.track).toHaveBeenCalledTimes(4);
    h.controller.stop();
    await vi.advanceTimersByTimeAsync(5000);
    expect(h.wires).toHaveLength(2);
  });
  it("keeps both sockets on a single failed heartbeat and checks membership immediately", async () => {
    const h = harness();
    await h.connect();
    h.transport.heartbeat.mockRejectedValueOnce(new Error("network"));
    await h.controller.maintain();
    expect(h.transport.read).toHaveBeenCalledTimes(2);
    expect(h.latest()).toMatchObject({
      status: "connected",
      chatConnected: true,
    });
    h.transport.heartbeat.mockRejectedValueOnce(new MembershipExpired());
    await h.controller.maintain();
    expect(h.latest().status).toBe("expired");
    h.controller.stop();
  });
  it("ignores stale chat callbacks and respects revoked membership during chat repair", async () => {
    const h = harness();
    await h.connect();
    h.wires[0]!.status!("CHANNEL_ERROR");
    expect(await h.controller.send("draft")).not.toBeNull();
    await vi.advanceTimersByTimeAsync(1000);
    expect(h.wires.map((wire) => wire.kind)).toEqual(["chat", "state", "chat"]);
    h.wires[2]!.status!("SUBSCRIBED");
    await vi.advanceTimersByTimeAsync(300);
    h.wires[0]!.status!("CLOSED");
    expect(h.latest()).toMatchObject({
      status: "connected",
      chatConnected: true,
    });
    expect(await h.controller.send("hello")).toBeNull();
    expect(h.wires[2]!.send).toHaveBeenCalledOnce();
    h.wires[2]!.status!("TIMED_OUT");
    h.transport.read.mockRejectedValueOnce(new MembershipExpired());
    await vi.advanceTimersByTimeAsync(1500);
    expect(h.latest().status).toBe("expired");
    expect(h.wires).toHaveLength(3);
    expect(h.wires[1]!.close).toHaveBeenCalledOnce();
    h.controller.stop();
  });
  it("tracks readiness only on changes and persists it through membership heartbeat", async () => {
    const h = harness();
    await h.connect();
    h.controller.setCanPlay(true);
    h.controller.setCanPlay(true);
    expect(h.wires[0]!.track).toHaveBeenCalledTimes(2);
    await h.controller.maintain();
    expect(h.transport.heartbeat).toHaveBeenCalledWith(true);
    h.controller.stop();
  });
  it("does not heartbeat or rejoin if the authenticated identity has disappeared", async () => {
    const h = harness();
    await h.connect();
    h.transport.authorize.mockRejectedValue(new MembershipExpired());
    await h.controller.maintain(true);
    expect(h.latest().status).toBe("expired");
    expect(h.transport.heartbeat).not.toHaveBeenCalled();
    expect(h.transport.rejoin).not.toHaveBeenCalled();
    h.controller.stop();
  });
  it("authorizes, loads canonical data, subscribes twice and tracks only on subscription", async () => {
    const h = harness();
    await h.connect();
    expect(h.latest().status).toBe("connected");
    expect(h.transport.authorize).toHaveBeenCalledOnce();
    expect(h.wires.map((wire) => wire.kind)).toEqual(["chat", "state"]);
    expect(h.wires[0]!.track).toHaveBeenCalledWith(
      expect.objectContaining({ userId: self, canPlay: false }),
    );
    await h.controller.maintain();
    expect(h.transport.heartbeat).toHaveBeenCalledOnce();
    expect(h.wires[0]!.track).toHaveBeenCalledOnce();
    h.controller.stop();
    expect(h.wires.every((wire) => wire.close.mock.calls.length === 1)).toBe(
      true,
    );
  });
  it("deduplicates multiple tabs and ignores unrecognized or malformed identities", () => {
    const members = snapshot().members;
    const data = {
      a: [
        {
          userId: self,
          tabId: createMessageId(),
          canPlay: false,
          presence_ref: "a",
        },
      ],
      b: [{ userId: self, tabId: createMessageId(), canPlay: true }],
      c: [
        { userId: createMessageId(), tabId: createMessageId(), canPlay: true },
        { userId: guest },
      ],
    };
    expect(parsePresence(data, members)).toEqual([
      expect.objectContaining({ userId: self, canPlay: true }),
    ]);
    expect(parsePresence(null, members)).toEqual([]);
  });
  it("rotates both topics, ignores old callbacks and reloads canonical state", async () => {
    const h = harness();
    await h.connect();
    const old = h.wires[0]!;
    h.transport.read.mockResolvedValue(snapshot(createMessageId()));
    await h.controller.refresh();
    expect(h.wires).toHaveLength(4);
    expect(old.close).toHaveBeenCalledOnce();
    old.status!("CHANNEL_ERROR");
    old.handlers.chat({
      version: 1,
      id: createMessageId(),
      senderId: guest,
      roomId,
      text: "stale",
    });
    expect(h.latest().messages).toHaveLength(0);
    expect(h.latest().status).toBe("reconnecting");
    h.wires[2]!.status!("SUBSCRIBED");
    h.wires[3]!.status!("SUBSCRIBED");
    await Promise.resolve();
    expect(h.latest().status).toBe("connected");
    h.controller.stop();
  });
  it("blocks sends offline, reconnects with fresh data and never buffers messages", async () => {
    const h = harness();
    await h.connect();
    h.controller.setOnline(false);
    expect(h.latest().status).toBe("offline");
    expect(await h.controller.send("offline")).not.toBeNull();
    h.controller.setOnline(true);
    await vi.advanceTimersByTimeAsync(0);
    expect(h.wires).toHaveLength(4);
    expect(h.wires.every((wire) => wire.send.mock.calls.length === 0)).toBe(
      true,
    );
    h.controller.stop();
  });
  it("expires membership, closes channels, recovers by rejoining only when requested", async () => {
    const h = harness();
    await h.connect();
    h.transport.heartbeat.mockRejectedValue(new MembershipExpired());
    await h.controller.maintain();
    expect(h.latest().status).toBe("expired");
    expect(h.wires.every((wire) => wire.close.mock.calls.length === 1)).toBe(
      true,
    );
    expect(h.transport.rejoin).not.toHaveBeenCalled();
    await h.controller.maintain(true);
    expect(h.transport.rejoin).toHaveBeenCalledOnce();
    expect(h.wires).toHaveLength(4);
    h.controller.stop();
  });
  it("retries failures with backoff, but cancels timers and late updates on teardown", async () => {
    const h = harness();
    h.transport.authorize.mockRejectedValue(new Error("network"));
    await h.controller.start();
    expect(h.latest().status).toBe("reconnecting");
    await vi.advanceTimersByTimeAsync(1000);
    expect(h.transport.authorize).toHaveBeenCalledTimes(2);
    h.controller.stop();
    const count = h.updates.length;
    await vi.advanceTimersByTimeAsync(120_000);
    expect(h.transport.authorize).toHaveBeenCalledTimes(2);
    expect(h.updates).toHaveLength(count);
  });
  it("does not open channels after an in-flight auth call resolves following cleanup", async () => {
    const h = harness();
    let release!: () => void;
    h.transport.authorize.mockImplementation(
      () =>
        new Promise<void>((resolve) => {
          release = resolve;
        }),
    );
    const pending = h.controller.start();
    h.controller.stop();
    release();
    await pending;
    expect(h.transport.open).not.toHaveBeenCalled();
    expect(h.updates).toHaveLength(0);
  });
  it("treats state messages only as validated invalidations, never as playback commands", async () => {
    const h = harness();
    await h.connect();
    await vi.advanceTimersByTimeAsync(200);
    const count = h.transport.read.mock.calls.length;
    h.wires[1]!.handlers.state({
      roomId: createMessageId(),
      state: { rev: 2 },
    });
    h.wires[1]!.handlers.state({ roomId, state: { rev: -1 } });
    await vi.advanceTimersByTimeAsync(200);
    expect(h.transport.read).toHaveBeenCalledTimes(count);
    h.wires[1]!.handlers.state({ roomId, state: { rev: 3 } });
    await vi.advanceTimersByTimeAsync(200);
    expect(h.transport.read).toHaveBeenCalledTimes(count + 1);
    expect(h.latest().snapshot!.room.state).toEqual({});
    expect(h.wires[1]!.send).not.toHaveBeenCalled();
    expect(
      isStateInvalidation({ roomId, state: { rev: Number.MAX_VALUE } }, roomId),
    ).toBe(false);
    h.controller.stop();
  });
  it("reads again when a new playback change arrives during a slow roster read", async () => {
    const h = harness();
    await h.connect();
    await vi.advanceTimersByTimeAsync(200);
    let release!: (value: RoomSnapshot) => void;
    h.transport.read.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          release = resolve;
        }),
    );
    const pending = h.controller.refresh();
    const reads = h.transport.read.mock.calls.length;
    for (const rev of [2, 3])
      h.wires[1]!.handlers.state({ roomId, state: { rev } });
    await vi.advanceTimersByTimeAsync(250);
    expect(h.transport.read).toHaveBeenCalledTimes(reads);
    release(snapshot());
    await pending;
    await vi.advanceTimersByTimeAsync(250);
    expect(h.transport.read).toHaveBeenCalledTimes(reads + 1);
    expect(h.wires).toHaveLength(2);
    h.controller.stop();
  });
});

describe("ephemeral chat", () => {
  it("validates text, appends after acknowledgement, deduplicates echoes and rate-limits sending", async () => {
    const h = harness();
    await h.connect();
    expect(await h.controller.send(" ")).toContain("1–500");
    expect(await h.controller.send("x".repeat(501))).not.toBeNull();
    expect(
      await h.controller.send(" <img src=x onerror=alert(1)> "),
    ).toBeNull();
    const message = h.latest().messages[0]!;
    expect(message.text).toBe("<img src=x onerror=alert(1)>");
    h.wires[0]!.handlers.chat({
      version: 1,
      id: message.id,
      roomId,
      senderId: self,
      text: message.text,
    });
    expect(h.latest().messages).toHaveLength(1);
    expect(await h.controller.send("fast")).not.toBeNull();
    await vi.advanceTimersByTimeAsync(750);
    h.wires[0]!.send.mockResolvedValueOnce("timed out");
    expect(await h.controller.send("uncertain")).toContain("อาจส่งถึงแล้ว");
    expect(h.latest().messages).toHaveLength(1);
    h.controller.stop();
  });
  it("drops foreign-room, malformed, unknown-sender and excess messages", async () => {
    const h = harness();
    await h.connect();
    const payload = {
      version: 1,
      id: createMessageId(),
      roomId,
      senderId: guest,
      text: "hello",
    };
    for (const message of [
      null,
      { ...payload, roomId: createMessageId() },
      { ...payload, senderId: createMessageId() },
      { ...payload, text: "x".repeat(501) },
    ])
      h.wires[0]!.handlers.chat(message);
    expect(h.latest().messages).toHaveLength(0);
    for (let index = 0; index < 25; index++)
      h.wires[0]!.handlers.chat({ ...payload, id: createMessageId() });
    expect(h.latest().messages).toHaveLength(20);
    for (let second = 0; second < 6; second++) {
      await vi.advanceTimersByTimeAsync(1000);
      for (let index = 0; index < 20; index++)
        h.wires[0]!.handlers.chat({ ...payload, id: createMessageId() });
    }
    expect(h.latest().messages).toHaveLength(100);
    h.controller.stop();
  });
});

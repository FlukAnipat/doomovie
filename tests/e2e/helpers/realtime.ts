import {
  expect,
  type Page,
  type BrowserContext,
  type WebSocketRoute,
} from "@playwright/test";

/** Pinned SDK uses JSON control frames and kind-3 binary JSON broadcast pushes. */
function decodeFrame(raw: string | Buffer): unknown {
  if (typeof raw === "string") return JSON.parse(raw);
  if (raw[0] !== 3 || raw[6] !== 1)
    throw new Error("Unsupported Realtime binary frame");
  let offset = 7;
  const read = (length: number) => {
    const value = raw.subarray(offset, offset + length).toString("utf8");
    offset += length;
    return value;
  };
  const join = read(raw[1] ?? 0);
  const ref = read(raw[2] ?? 0);
  const topic = read(raw[3] ?? 0);
  const event = read(raw[4] ?? 0);
  read(raw[5] ?? 0);
  const payload: unknown = JSON.parse(raw.subarray(offset).toString("utf8"));
  return [join, ref, topic, "broadcast", { event, payload }];
}

/** Never connects to the hosted WebSocket service. */
export async function mockRoomSocket(page: Page | BrowserContext) {
  const joined: string[] = [];
  const privateTopics: boolean[] = [];
  let chatSocket: WebSocketRoute | undefined;
  let chatTopic = "";
  let chatJoin: unknown;
  let stateSocket: WebSocketRoute | undefined;
  let stateTopic = "";
  let stateJoin: unknown;
  let presenceRevision = 0;
  await page.routeWebSocket("**/realtime/v1/websocket**", (socket) => {
    socket.onMessage((raw) => {
      const frame = decodeFrame(raw);
      if (!Array.isArray(frame) || frame.length !== 5)
        throw new Error("Unexpected Realtime frame");
      const [join, ref, topic, event, payload] = frame;
      if (
        typeof topic !== "string" ||
        typeof event !== "string" ||
        !payload ||
        typeof payload !== "object"
      )
        throw new Error("Invalid Realtime frame");
      const reply = (response: unknown = {}) =>
        socket.send(
          JSON.stringify([
            join,
            ref,
            topic,
            "phx_reply",
            { status: "ok", response },
          ]),
        );
      if (event === "phx_join") {
        const config: unknown = "config" in payload ? payload.config : null;
        if (!config || typeof config !== "object")
          throw new Error("Missing channel config");
        privateTopics.push("private" in config && config.private === true);
        joined.push(topic);
        const changes =
          "postgres_changes" in config && Array.isArray(config.postgres_changes)
            ? config.postgres_changes
            : [];
        reply({
          postgres_changes: changes.map((change: unknown, index: number) => ({
            ...(change && typeof change === "object" ? change : {}),
            id: index + 1,
          })),
        });
        if (topic.endsWith(":chat")) {
          chatSocket = socket;
          chatTopic = topic;
          chatJoin = join;
        }
        if (topic.endsWith(":state")) {
          stateSocket = socket;
          stateTopic = topic;
          stateJoin = join;
        }
      } else if (event === "presence") {
        reply();
        if (
          "event" in payload &&
          payload.event === "track" &&
          "payload" in payload
        ) {
          socket.send(
            JSON.stringify([
              join,
              null,
              topic,
              "presence_state",
              {
                tab: {
                  metas: [
                    {
                      ...(payload.payload as object),
                      phx_ref: `mock-presence-${++presenceRevision}`,
                    },
                  ],
                },
              },
            ]),
          );
        }
      } else reply();
    });
  });
  return {
    joined,
    failChatChannel() {
      if (!chatSocket) throw new Error("Chat is not subscribed");
      chatSocket.send(
        JSON.stringify([chatJoin, null, chatTopic, "phx_error", {}]),
      );
    },
    failStateChannel() {
      if (!stateSocket) throw new Error("State channel is not subscribed");
      stateSocket.send(
        JSON.stringify([stateJoin, null, stateTopic, "phx_error", {}]),
      );
    },
    assertPrivate() {
      expect(privateTopics.length).toBeGreaterThanOrEqual(2);
      expect(privateTopics.every(Boolean)).toBe(true);
    },
    broadcast(payload: unknown) {
      if (!chatSocket) throw new Error("Chat is not subscribed");
      chatSocket.send(
        JSON.stringify([
          chatJoin,
          null,
          chatTopic,
          "broadcast",
          { event: "chat_message", payload },
        ]),
      );
    },
    invalidateState(payload: unknown) {
      stateSocket?.send(
        JSON.stringify([
          stateJoin,
          null,
          stateTopic,
          "broadcast",
          { event: "sync_state", payload },
        ]),
      );
    },
    invalidateRoom(payload: unknown) {
      stateSocket?.send(
        JSON.stringify([
          stateJoin,
          null,
          stateTopic,
          "broadcast",
          { event: "room_changed", payload },
        ]),
      );
    },
    invalidateQueue(payload: unknown) {
      stateSocket?.send(
        JSON.stringify([
          stateJoin,
          null,
          stateTopic,
          "broadcast",
          { event: "sync_queue", payload },
        ]),
      );
    },
  };
}

import type { SupabaseClient } from "@supabase/supabase-js";
import type { Database } from "@/lib/supabase/database.types";
import {
  MembershipExpired,
  type RoomTransport,
  type RoomWire,
} from "./realtime-controller";
import { roomError } from "./contracts";
import { receiveQueueInvalidation } from "./queue-updates";

// SDK 2.120 reuses channels by topic. Wait for removal before reopening that topic,
// including across StrictMode effect instances.
const removal = new WeakMap<SupabaseClient<Database>, Promise<unknown>>();

export function createRoomTransport(
  client: SupabaseClient<Database>,
  roomId: string,
  code: string,
  nickname: string,
  self: string,
): RoomTransport {
  return {
    async authorize() {
      const result = await client.auth.getSession();
      if (
        result.error ||
        !result.data.session ||
        result.data.session.user.id !== self
      )
        throw new MembershipExpired();
      // No explicit token override: keep Supabase's automatic token refresh enabled.
      await client.realtime.setAuth();
    },
    async read() {
      const room = await client
        .from("rooms")
        .select("*")
        .eq("id", roomId)
        .single();
      if (room.error || !room.data) {
        if (room.error?.code === "PGRST116" || room.error?.code === "42501")
          throw new MembershipExpired();
        throw new Error("โหลดห้องไม่สำเร็จ");
      }
      const members = await client
        .from("room_members")
        .select("*")
        .eq("room_id", roomId);
      if (members.error?.code === "42501") throw new MembershipExpired();
      if (members.error) throw new Error("โหลดสมาชิกไม่สำเร็จ");
      if (
        !members.data.some(
          (member) => member.user_id === self && !member.left_at,
        )
      )
        throw new MembershipExpired();
      return {
        room: room.data,
        members: members.data.filter((member) => !member.left_at),
      };
    },
    async heartbeat(canPlay) {
      const result = await client.rpc("heartbeat_room", {
        p_room_id: roomId,
        p_nickname: nickname,
        p_can_play: canPlay,
      });
      if (result.error?.code === "42501") throw new MembershipExpired();
      if (result.error) throw new Error(roomError(result.error.code));
    },
    async rejoin() {
      const result = await client.rpc("join_room", {
        p_code: code,
        p_nickname: nickname,
      });
      if (result.error) throw new Error(roomError(result.error.code));
    },
    async open(kind, snapshot, handlers) {
      await removal.get(client);
      const channel = client.channel(
        `room:${snapshot.room.channel_id}:${kind}`,
        {
          config: {
            private: true,
            ...(kind === "chat"
              ? { broadcast: { ack: true, self: false } }
              : {}),
          },
        },
      );
      if (kind === "chat") {
        channel.on(
          "broadcast",
          { event: "chat_message" },
          (event: { payload: unknown }) => handlers.chat(event.payload),
        );
        channel.on("presence", { event: "sync" }, handlers.presence);
      } else {
        channel.on(
          "broadcast",
          { event: "sync_state" },
          (event: { payload: unknown }) => handlers.state(event.payload),
        );
        channel.on(
          "broadcast",
          { event: "sync_queue" },
          (event: { payload: unknown }) =>
            receiveQueueInvalidation(roomId, event.payload),
        );
        // Migration 003 already emits authoritative private sync_state events.
        // Do not attach a second CDC subscription: a missing/mismatched Postgres
        // publication can reject this otherwise valid private broadcast channel.
        channel.on(
          "broadcast",
          { event: "room_changed" },
          handlers.roomChanged,
        );
      }
      const wire: RoomWire = {
        subscribe(callback) {
          channel.subscribe(callback);
        },
        presence() {
          return channel.presenceState();
        },
        async track(presence) {
          return channel.track(presence);
        },
        async send(message) {
          if (kind !== "chat") throw new Error("ช่องสถานะเป็นแบบอ่านอย่างเดียว");
          return channel.send({
            type: "broadcast",
            event: "chat_message",
            payload: message,
          });
        },
        close() {
          const pending = Promise.allSettled([
            removal.get(client),
            client.removeChannel(channel),
          ]);
          removal.set(client, pending);
          return pending;
        },
      };
      return wire;
    },
  };
}

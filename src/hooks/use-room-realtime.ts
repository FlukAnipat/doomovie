"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { getBrowserClient } from "@/lib/supabase/browser";
import { RoomRealtimeController } from "@/lib/room/realtime-controller";
import { createRoomTransport } from "@/lib/room/supabase-room-transport";
import type { RealtimeView, Room } from "@/lib/room/realtime-model";

const initialView: RealtimeView = {
  status: "connecting",
  chatConnected: false,
  snapshot: null,
  presence: [],
  messages: [],
  error: "",
};
export function useRoomRealtime(
  room: Room | null,
  name: string,
  self: string,
  canPlay = false,
) {
  const [view, setView] = useState<RealtimeView>(initialView);
  const controller = useRef<RoomRealtimeController | null>(null);
  useEffect(() => {
    if (!room || !self) return;
    const client = getBrowserClient();
    const instance = new RoomRealtimeController(
      createRoomTransport(client, room.id, room.code, name, self),
      self,
      setView,
    );
    controller.current = instance;
    // All callbacks defer outside Supabase's auth lock.
    const { data } = client.auth.onAuthStateChange((event, session) => {
      if (event === "SIGNED_OUT" || (session && session.user.id !== self))
        instance.expire();
      else if (event === "TOKEN_REFRESHED")
        queueMicrotask(() => {
          void instance.refreshAuth();
        });
    });
    const offline = () => instance.setOnline(false);
    const online = () => instance.setOnline(true);
    const visible = () => {
      if (document.visibilityState === "visible") void instance.maintain(true);
    };
    window.addEventListener("offline", offline);
    window.addEventListener("online", online);
    document.addEventListener("visibilitychange", visible);
    if (navigator.onLine) void instance.start();
    else {
      void instance.start();
      instance.setOnline(false);
    }
    return () => {
      controller.current = null;
      data.subscription.unsubscribe();
      window.removeEventListener("offline", offline);
      window.removeEventListener("online", online);
      document.removeEventListener("visibilitychange", visible);
      instance.stop();
    };
  }, [room, name, self]);
  useEffect(() => {
    // Buffering and seeks briefly change local readiness, not attendance.
    if (canPlay) {
      controller.current?.setCanPlay(true);
      return;
    }
    const timer = setTimeout(() => controller.current?.setCanPlay(false), 1200);
    return () => clearTimeout(timer);
  }, [canPlay, room, name, self]);
  const refresh = useCallback(() => {
    void controller.current?.refresh();
  }, []);

  return {
    ...view,
    refresh,
    send: (text: string) =>
      controller.current?.send(text) ?? Promise.resolve("ยังไม่เชื่อมต่อห้อง"),
    recover: () => {
      void controller.current?.maintain(true);
    },
    stop: () => controller.current?.stop(),
  };
}

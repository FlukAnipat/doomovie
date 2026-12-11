"use client";
import { AccountGate } from "./account-gate";
import { LiveRoom } from "@/components/room/live-room";
export function RoomEntry({ code }: { code: string | null }) {
  if (!code) return <LiveRoom code={null} />;
  return (
    <AccountGate next={`/room/${code}`}>
      {(user) => (
        <LiveRoom
          code={code}
          initialNickname={
            typeof user.user_metadata.username === "string"
              ? user.user_metadata.username.slice(0, 20)
              : ""
          }
        />
      )}
    </AccountGate>
  );
}

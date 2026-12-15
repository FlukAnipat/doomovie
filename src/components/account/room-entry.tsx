"use client";
import { AccountGate } from "./account-gate";
import { LiveRoom } from "@/components/room/live-room";
import { usePathname } from "next/navigation";
import { accountNext } from "@/lib/account/contracts";
export function RoomEntry({
  code,
  children,
}: {
  code: string | null;
  children?: React.ReactNode;
}) {
  const pathname = usePathname();
  if (!code) return <LiveRoom code={null} />;
  return (
    <AccountGate next={accountNext(pathname)}>
      {(user) => (
        <LiveRoom
          key={`${code}:${user.id}`}
          code={code}
          initialNickname={
            typeof user.user_metadata.username === "string"
              ? user.user_metadata.username.slice(0, 20)
              : ""
          }
        >
          {children}
        </LiveRoom>
      )}
    </AccountGate>
  );
}

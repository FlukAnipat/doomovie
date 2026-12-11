import { RoomEntry } from "@/components/account/room-entry";
import { roomCodeSchema } from "@/lib/room/contracts";
export default async function RoomLayout({
  children,
  params,
}: {
  children: React.ReactNode;
  params: Promise<{ code: string }>;
}) {
  const parsed = roomCodeSchema.safeParse((await params).code);
  return (
    <RoomEntry code={parsed.success ? parsed.data : null}>{children}</RoomEntry>
  );
}

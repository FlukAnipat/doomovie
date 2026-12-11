import { LiveRoom } from "@/components/room/live-room";
import { roomCodeSchema } from "@/lib/room/contracts";

export default async function RoomPage({
  params,
}: {
  params: Promise<{ code: string }>;
}) {
  const parsed = roomCodeSchema.safeParse((await params).code);
  return (
    <LiveRoom
      key={parsed.success ? parsed.data : "invalid"}
      code={parsed.success ? parsed.data : null}
    />
  );
}

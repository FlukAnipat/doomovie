import { RoomShell } from "@/components/room/room-shell";
import {
  demoViewSchema,
  nicknameSchema,
  roomCodeSchema,
} from "@/lib/demo/model";

export default async function RoomPage({
  params,
  searchParams,
}: {
  params: Promise<{ code: string }>;
  searchParams: Promise<{ name?: string; view?: string }>;
}) {
  const { code } = await params;
  const query = await searchParams;
  const parsedCode = roomCodeSchema.safeParse(code);
  const view = demoViewSchema.safeParse(query.view);
  const name = nicknameSchema.safeParse(query.name);

  return (
    <RoomShell
      code={parsedCode.success ? parsedCode.data : "DMV7K2"}
      initialView={
        parsedCode.success ? (view.success ? view.data : "ready") : "error"
      }
      initialName={name.success ? name.data : "คุณ"}
    />
  );
}

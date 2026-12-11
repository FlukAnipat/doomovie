import { youtubeKey } from "@/lib/youtube/server";
export async function GET() {
  return Response.json(
    { configured: Boolean(youtubeKey()) },
    { headers: { "Cache-Control": "no-store" } },
  );
}

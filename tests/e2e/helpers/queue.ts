import type { Route } from "@playwright/test";
import type { PlaybackState } from "@/lib/player/state";
import type { QueueItem } from "@/lib/room/queue";
export function queueDouble({
  host,
  read,
  write,
}: {
  host: string;
  read: () => PlaybackState;
  write: (state: PlaybackState) => void;
}) {
  let items: QueueItem[] = [];
  const requests = new Set<string>();
  let finished = false;
  const response = (applied = true) => ({ applied, state: read(), items });
  function start(
    source: PlaybackState["source"],
    position: number,
    user: string,
    status: "playing" | "paused" = "playing",
  ) {
    const previous = read();
    write({
      ...previous,
      source,
      position,
      status,
      rev: previous.rev + 1,
      by: user,
      anchorAt: Date.now(),
    });
  }
  return async (route: Route, user: string) => {
    const name = new URL(route.request().url()).pathname.split("/").at(-1);
    if (
      ![
        "room_queue",
        "enqueue_room_youtube",
        "advance_room_queue",
        "remove_room_queue_item",
      ].includes(name ?? "")
    )
      return false;
    const body = route.request().postDataJSON();
    if (name === "room_queue") {
      await route.fulfill({ json: response() });
      return true;
    }
    if (user !== host) {
      await route.fulfill({ status: 403, json: { code: "42501" } });
      return true;
    }
    if (name === "enqueue_room_youtube") {
      if (requests.has(body.p_request_id)) {
        await route.fulfill({ json: response(false) });
        return true;
      }
      requests.add(body.p_request_id);
      const source = {
        provider: "youtube" as const,
        ref: body.p_video_id,
        ...(body.p_title ? { title: body.p_title } : {}),
      };
      if (!read().source || finished) {
        start(source, body.p_start_at, user);
        finished = false;
      } else
        items.push({ id: body.p_request_id, source, startAt: body.p_start_at });
    } else if (name === "advance_room_queue") {
      if (body.p_expected_rev !== read().rev) {
        await route.fulfill({ json: response(false) });
        return true;
      }
      const next = items.shift();
      if (next) {
        start(next.source, next.startAt, user);
        finished = false;
      } else if (body.p_finished) {
        start(read().source, body.p_position, user, "paused");
        finished = true;
      }
    } else items = items.filter((item) => item.id !== body.p_item_id);
    await route.fulfill({ json: response() });
    return true;
  };
}

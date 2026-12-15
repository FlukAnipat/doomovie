import type { Route } from "@playwright/test";
import type { PlaybackState } from "@/lib/player/state";
import type { QueueItem, QueueCurrent } from "@/lib/room/queue";
export function queueDouble({
  host,
  read,
  write,
  name = (id) => (id === host ? "source_host" : "source_guest"),
  publish = () => {},
}: {
  host: string;
  read: () => PlaybackState;
  write: (state: PlaybackState) => void;
  name?: (user: string) => string;
  publish?: (queueRev: number) => void;
}) {
  let items: QueueItem[] = [];
  let current: QueueCurrent = null;
  let queueRev = 0;
  const requests = new Set<string>();
  const response = (applied = true) => ({
    applied,
    state: read(),
    items,
    current,
    queueRev,
  });
  function start(
    source: PlaybackState["source"],
    position: number,
    user: string,
    status: "playing" | "paused" = "playing",
  ) {
    write({
      ...read(),
      source,
      position,
      status,
      rev: read().rev + 1,
      by: user,
      anchorAt: Date.now(),
    });
  }
  return async (route: Route, user: string) => {
    const method = new URL(route.request().url()).pathname.split("/").at(-1);
    if (method === "my_source_access") {
      await route.fulfill({
        json: {
          youtube: true,
          movies: true,
          netflix: true,
          links: true,
          uploads: true,
          screen: true,
        },
      });
      return true;
    }
    if (
      ![
        "room_queue",
        "enqueue_room_youtube",
        "advance_room_queue",
        "remove_room_queue_item",
        "dismiss_room_queue_current",
      ].includes(method ?? "")
    )
      return false;
    const body = route.request().postDataJSON();
    if (method === "room_queue") {
      await route.fulfill({ json: response() });
      return true;
    }
    if (
      method !== "enqueue_room_youtube" &&
      user !== host &&
      !(
        method === "remove_room_queue_item" &&
        items.some(
          (item) => item.id === body.p_item_id && item.addedBy === user,
        )
      )
    ) {
      await route.fulfill({ status: 403, json: { code: "42501" } });
      return true;
    }
    if (method === "enqueue_room_youtube") {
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
      const added = {
        id: body.p_request_id,
        addedBy: user,
        addedName: name(user),
      };
      if (!read().source) {
        current = added;
        start(source, body.p_start_at, user);
      } else items.push({ ...added, source, startAt: body.p_start_at });
    } else if (
      method === "advance_room_queue" ||
      method === "dismiss_room_queue_current"
    ) {
      if (body.p_expected_rev !== read().rev) {
        await route.fulfill({ json: response(false) });
        return true;
      }
      const next = items.shift();
      if (next) {
        current = {
          id: next.id,
          addedBy: next.addedBy ?? null,
          addedName: next.addedName ?? null,
        };
        start(next.source, next.startAt, user);
      } else if (method === "dismiss_room_queue_current") {
        current = null;
        start(null, 0, user, "paused");
      } else if (body.p_finished) {
        current = null;
        start(null, 0, user, "paused");
      }
    } else items = items.filter((item) => item.id !== body.p_item_id);
    queueRev++;
    await route.fulfill({ json: response() });
    publish(queueRev);
    return true;
  };
}

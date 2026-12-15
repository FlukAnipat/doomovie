"use client";
import { useEffect } from "react";

/** Local browser-tab hint only; never calls a media API or stores identifiers. */
export function useWaitingTrackTitle(
  title: string | undefined,
  waiting: boolean,
) {
  useEffect(() => {
    if (!waiting || !title) return;
    const original = document.title;
    const pending = `⏸ รอเล่น: ${title}`;
    const update = () => {
      if (document.visibilityState === "hidden") document.title = pending;
      else if (document.title === pending) document.title = original;
    };
    update();
    document.addEventListener("visibilitychange", update);
    return () => {
      document.removeEventListener("visibilitychange", update);
      if (document.title === pending) document.title = original;
    };
  }, [title, waiting]);
}

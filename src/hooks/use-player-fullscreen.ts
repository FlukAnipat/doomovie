"use client";
import { useCallback, useEffect, useState, type RefObject } from "react";
import {
  togglePlayerFullscreen,
  type NativeFullscreenVideo,
} from "@/lib/player/fullscreen";

/** Local presentation only: never remount the media or issue room commands. */
export function usePlayerFullscreen(
  stage: RefObject<HTMLElement | null>,
  video: RefObject<HTMLVideoElement | null>,
  active = true,
) {
  const [inPage, setInPage] = useState(false);
  const [native, setNative] = useState(false);
  const exitInPage = useCallback(() => setInPage(false), []);
  useEffect(() => {
    const changed = () =>
      setNative(document.fullscreenElement === stage.current);
    const enter = () => setNative(true);
    const exit = () => setNative(false);
    const element = video.current;
    document.addEventListener("fullscreenchange", changed);
    element?.addEventListener("webkitbeginfullscreen", enter);
    element?.addEventListener("webkitendfullscreen", exit);
    return () => {
      document.removeEventListener("fullscreenchange", changed);
      element?.removeEventListener("webkitbeginfullscreen", enter);
      element?.removeEventListener("webkitendfullscreen", exit);
    };
  }, [stage, video, active]);
  useEffect(() => {
    if (!inPage || !active) return;
    const previous = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    const escape = (event: KeyboardEvent) => {
      if (event.key === "Escape") setInPage(false);
    };
    document.addEventListener("keydown", escape);
    return () => {
      document.body.style.overflow = previous;
      document.removeEventListener("keydown", escape);
    };
  }, [inPage, active]);
  return {
    inPage: inPage && active,
    fullscreen: native || (inPage && active),
    exitInPage,
    toggle: async () => {
      if (inPage) {
        setInPage(false);
        return;
      }
      if (stage.current)
        await togglePlayerFullscreen(
          stage.current,
          video.current as NativeFullscreenVideo | null,
          () => setInPage(true),
        );
    },
  };
}

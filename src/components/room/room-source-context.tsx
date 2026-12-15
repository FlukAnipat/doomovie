"use client";
import { createContext, useContext } from "react";
export const RoomSourceContext = createContext<{
  roomId: string;
  canLoad: boolean;
  canQueue: boolean;
  openSource: (url?: string, title?: string) => void;
  enqueue: (url: string, title?: string) => Promise<boolean>;
  screenTarget: HTMLDivElement | null;
  setScreenActive: (active: boolean) => void;
} | null>(null);
export function useRoomSource() {
  const value = useContext(RoomSourceContext);
  if (!value)
    throw new Error("Source pages must be rendered inside the room layout");
  return value;
}

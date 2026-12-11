import { z } from "zod";

import type { Source } from "@/lib/player/types";

export const nicknameSchema = z.string().trim().min(1).max(20);
export const roomCodeSchema = z
  .string()
  .trim()
  .toUpperCase()
  .regex(/^[A-HJ-NP-Z2-9]{6,8}$/);
export const chatSchema = z.string().trim().min(1).max(500);
export const demoViewSchema = z.enum([
  "ready",
  "empty",
  "loading",
  "error",
  "reconnecting",
  "offline",
]);
export type DemoView = z.infer<typeof demoViewSchema>;
export const DEMO_CODE = "DMV7K2";
export const demoSource: Source = {
  provider: "html5",
  ref: "demo/evening.mp4",
  title: "พักใจใต้แสงดาว",
};

export type DemoMember = {
  id: string;
  name: string;
  canPlay: boolean;
  host: boolean;
  color: "amber" | "mint" | "blue" | "rose";
};
export const demoMembers: DemoMember[] = [
  { id: "self", name: "คุณ", canPlay: true, host: true, color: "amber" },
  { id: "mint", name: "มิ้นต์", canPlay: true, host: false, color: "mint" },
  { id: "pun", name: "ปัน", canPlay: true, host: false, color: "blue" },
  { id: "fah", name: "ฟ้า", canPlay: false, host: false, color: "rose" },
];
export type DemoMessage = {
  id: string;
  name: string;
  text: string;
  time: string;
  self?: boolean;
};
export const demoMessages: DemoMessage[] = [
  { id: "1", name: "มิ้นต์", text: "พร้อมแล้ว วันนี้ดูอะไรกันดี 🍿", time: "20:30" },
  { id: "2", name: "ปัน", text: "ขอไปหยิบขนมแป๊บนึงนะ", time: "20:31" },
  { id: "3", name: "ฟ้า", text: "เราดูไม่ได้ แต่ขอนั่งคุยด้วยนะ", time: "20:31" },
];

/** Small UI-only safeguard; production URL parsers/metadata checks belong to Step 9. */
export function previewHttpsUrl(
  value: string,
  netflixOnly = false,
): string | null {
  try {
    const url = new URL(value.trim());
    if (url.protocol !== "https:" || url.username || url.password) return null;
    if (
      netflixOnly &&
      !(url.hostname === "netflix.com" || url.hostname.endsWith(".netflix.com"))
    )
      return null;
    return url.href;
  } catch {
    return null;
  }
}

export function readiness(members: DemoMember[]) {
  const ready = members.filter((member) => member.canPlay).length;
  return { ready, unavailable: members.length - ready, total: members.length };
}

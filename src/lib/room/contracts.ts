import { z } from "zod";

export const nicknameSchema = z.string().trim().min(1).max(20);
export const roomCodeSchema = z
  .string()
  .trim()
  .toUpperCase()
  .regex(/^[A-HJ-NP-Z2-9]{6,8}$/);
export const createRoomSchema = z.object({ nickname: nicknameSchema }).strict();
export function roomDisplayName(room: { code: string; title?: string }) {
  return room.title?.trim() || `ห้อง ${room.code}`;
}

const alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
export function generateRoomCode(): string {
  return Array.from(
    crypto.getRandomValues(new Uint8Array(8)),
    (byte) => alphabet[byte & 31],
  ).join("");
}

export function roomError(code?: string): string {
  switch (code) {
    case "P0002":
      return "ไม่พบห้องนี้ ตรวจสอบรหัสห้องอีกครั้ง";
    case "P0001":
      return "ห้องเต็มแล้ว (สูงสุด 5 คน)";
    case "42501":
      return "สิทธิ์สมาชิกหมดอายุ กรุณาเข้าห้องใหม่";
    case "22023":
      return "รหัสห้องหรือชื่อเล่นไม่ถูกต้อง";
    case "429":
      return "มีคำขอมากเกินไป กรุณารอสักครู่";
    default:
      return "เชื่อมต่อไม่สำเร็จ กรุณาลองใหม่";
  }
}

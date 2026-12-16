import { z } from "zod";
import { sourceSections } from "@/lib/source/sections";

export const sourceKeySchema = z.enum(sourceSections);
export type ManagementSourceKey = z.infer<typeof sourceKeySchema>;
export const sourceAccessSchema = z
  .array(
    z.object({
      key: sourceKeySchema,
      locked: z.boolean(),
      revision: z.number().int().nonnegative(),
      available: z.boolean(),
    }),
  )
  .max(6);
export type SourceAccess = z.infer<typeof sourceAccessSchema>;
export const screenReadinessSchema = z.object({
  policyPresent: z.boolean(),
  signalingReady: z.boolean(),
  statusReady: z.boolean(),
  policyCompatible: z.boolean().optional(),
});
export type ScreenReadiness = z.infer<typeof screenReadinessSchema>;
export const sourceManagement = {
  screen: {
    title: "แชร์จอ",
    description: "เจ้าของห้องแชร์ภาพและเสียงให้สมาชิกบนจอหลัก",
    supported:
      "รองรับ WebRTC แบบส่งตรงสูงสุด 4 ผู้รับชม ใช้ความละเอียดจอต้นทางและขอสูงสุด 60 เฟรมต่อวินาที ปรับตามเครือข่ายอัตโนมัติ ไม่มีการบันทึกวิดีโอ",
    boundary:
      "ต้องอนุญาตจากเบราว์เซอร์ เครือข่ายบางแบบต้องใช้เซิร์ฟเวอร์ถ่ายทอดที่ยังไม่ได้ตั้งค่า ไม่ข้ามการป้องกันจับภาพของต้นทาง",
  },
  youtube: {
    title: "YouTube",
    description: "ค้นหาเพลง วางลิงก์ และเพิ่มคิววิดีโอ",
    supported:
      "รองรับการเล่นผ่านเครื่องเล่น YouTube อย่างเป็นทางการ การค้นหาต้องพร้อมให้บริการด้วย",
    boundary: "การล็อกจะปิดการค้นหาและเพิ่มวิดีโอใหม่สำหรับสมาชิก ไม่หยุดเพลงหรือคิวเดิม",
  },
  netflix: {
    title: "Netflix",
    description: "ลิงก์จาก Netflix และสถานะการรองรับ",
    supported: "ตรวจแยกประเภทลิงก์ Netflix ได้ แต่ยังไม่รองรับการเล่นหรือซิงก์ในห้อง",
    boundary: "ไม่ดึงวิดีโอจากหน้า Netflix และไม่ข้ามบัญชีสมาชิกหรือระบบป้องกันเนื้อหา",
  },
  links: {
    title: "URL / ลิงก์วิดีโอ",
    description: "วิดีโอจากลิงก์โดยตรงที่เจ้าของมีสิทธิ์ใช้งาน",
    supported:
      "รองรับไฟล์วิดีโอโดยตรงที่เบราว์เซอร์เล่นได้ เช่น MP4 และ WebM โดยตรวจข้อมูลวิดีโอก่อนโหลด",
    boundary:
      "ไม่แกะลิงก์จากหน้าเว็บ ไม่รับลิงก์ภายในเครือข่าย และไม่ข้ามข้อจำกัดของต้นทาง ส่วน HLS ยังไม่รองรับ",
  },
  uploads: {
    title: "อัปโหลดวิดีโอ",
    description: "ไฟล์วิดีโอของสมาชิก",
    supported: "ยังไม่มีระบบอัปโหลดวิดีโอจริง การอัปโหลดรูปโปรไฟล์ตั้งค่าแยกต่างหาก",
    boundary: "การปลดล็อกนี้ไม่เปิดรับไฟล์จนกว่าจะพัฒนาระบบจัดเก็บและตรวจสิทธิ์เรียบร้อย",
  },
  movies: {
    title: "ข้อมูลภาพยนตร์",
    description: "ค้นหาหนัง โปสเตอร์ รายละเอียด และตัวอย่าง",
    supported: "รองรับข้อมูลหนังและการค้นหาตัวอย่างผ่าน YouTube ไม่ใช่บริการดูหนังเต็มเรื่อง",
    boundary: "การล็อกไม่เปลี่ยนวิดีโอที่กำลังเล่น และไม่เปิดสิทธิ์เข้าถึงหนังจากบริการอื่น",
  },
} as const;

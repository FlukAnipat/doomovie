import Link from "next/link";
import { Brand } from "@/components/ui/brand";

export default function TermsPage() {
  return (
    <div className="page-container">
      <header className="site-header">
        <Brand />
        <Link href="/">หน้าแรก</Link>
      </header>
      <main className="form-stack">
        <h1>เงื่อนไขการใช้งาน</h1>
        <p>
          ใช้เฉพาะวิดีโอที่คุณมีสิทธิ์รับชมและแบ่งปันกับสมาชิกในห้อง
          ทุกคนต้องมีสิทธิ์เข้าถึงแหล่งวิดีโอด้วยตนเอง doomovie ไม่ดึงวิดีโอที่ซ่อนในหน้าเว็บ ไม่
          proxy สตรีม และไม่หลบระบบสิทธิ์หรือ DRM
        </p>
        <p>
          ส่วน YouTube ใช้ YouTube API Services เมื่อใช้คุณสมบัติ YouTube คุณตกลงผูกพันตาม{" "}
          <a className="text-link" href="https://www.youtube.com/t/terms">
            YouTube Terms of Service
          </a>{" "}
          และยอมรับ{" "}
          <Link className="text-link" href="/privacy">
            นโยบายความเป็นส่วนตัวของ doomovie
          </Link>{" "}
          รวมถึงอ่าน{" "}
          <a className="text-link" href="https://policies.google.com/privacy">
            Google Privacy Policy
          </a>
        </p>
        <p>
          เจ้าของวิดีโออาจปิดการฝัง จำกัดพื้นที่ หรือเปลี่ยนสิทธิ์ได้ โฆษณา การ buffering
          และข้อจำกัดเบราว์เซอร์อาจทำให้เวลาของแต่ละคนต่างกัน ไม่รับประกันการซิงก์เฟรมต่อเฟรม
          และไม่ปิดบัง/ข้ามโฆษณาหรือข้อจำกัดของผู้ให้บริการ
        </p>
        <p>
          รุ่นพัฒนานี้ยังไม่พร้อมสำหรับบริการสาธารณะ ต้องตรวจข้อกำหนด การเก็บ/ลบข้อมูล
          ช่องทางติดต่อ และข้อกฎหมายที่เกี่ยวข้องก่อนเปิดบริการจริง
        </p>
      </main>
    </div>
  );
}

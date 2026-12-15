"use client";

import { useState } from "react";
import { PictureInPicture2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Modal } from "@/components/ui/modal";
import styles from "./live-room.module.css";

/** Guidance only: a cross-origin official player has no exposed PiP API. */
export function BrowserPlaybackHelp() {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button size="sm" variant="ghost" onClick={() => setOpen(true)}>
        <PictureInPicture2 size={14} aria-hidden="true" />
        วิธีเปิดภาพลอย PiP
      </Button>
      <Modal
        open={open}
        onOpenChange={setOpen}
        title="ภาพลอยของเบราว์เซอร์ (PiP)"
        description="ต่างจากตัวเล่นลอยในหน้าเว็บ และไม่เปิดแท็บใหม่"
      >
        <div className={styles.browserPlaybackHelp}>
          <p>
            เว็บสั่งเปิด PiP ของตัวเล่น YouTube โดยตรงไม่ได้ ให้ใช้เมนูที่เบราว์เซอร์ของคุณรองรับ
            โดยเริ่มเล่นวิดีโอก่อน
          </p>
          <section>
            <h3>Chrome / Edge บนคอมพิวเตอร์</h3>
            <p>
              มองหาเมนูควบคุมสื่อข้างแถบที่อยู่ หากมีปุ่ม “Picture-in-Picture” หรือ
              “ภาพซ้อนภาพ” ให้เลือกปุ่มนั้น หากไม่มี
              แสดงว่าเมนูนี้ไม่พร้อมสำหรับวิดีโอหรือเบราว์เซอร์ขณะนั้น
            </p>
          </section>
          <section>
            <h3>Firefox / Safari และมือถือ</h3>
            <p>
              ใช้ปุ่มภาพซ้อนภาพที่เบราว์เซอร์แสดงบนวิดีโอหรือในเมนูเล่นสื่อ หากมี
              ตำแหน่งปุ่มและการรองรับต่างกันตามอุปกรณ์
            </p>
          </section>
          <p className={styles.browserPlaybackCaution}>
            PiP ไม่ได้ยืนยันว่าเพลงถัดไปจะเริ่มขณะซ่อนแท็บ เว็บยังไม่สั่งเล่นเพลงใหม่ในแท็บซ่อน บัญชี
            Premium ไม่ได้เปลี่ยนข้อจำกัดนี้ จึงต้องทดสอบการเปลี่ยนเพลงกับเครื่องจริงก่อน
          </p>
          <p>
            หากยังเงียบ ให้กลับมาหน้าเว็บและกด “แตะเพื่อเล่นเสียง” หากปรากฏ
            อย่าเพิ่มระดับเสียงเครื่องจนสุดเพื่อแก้อาการนี้
          </p>
          <Button variant="outline" onClick={() => setOpen(false)}>
            กลับไปตัวเล่น
          </Button>
        </div>
      </Modal>
    </>
  );
}

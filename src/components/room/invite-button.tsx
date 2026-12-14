"use client";

import { useEffect, useId, useRef, useState } from "react";
import { Check, Link2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Modal } from "@/components/ui/modal";
import { copyInviteLink } from "@/lib/room/clipboard";
import styles from "./live-room.module.css";

export function InviteButton({
  code,
  onNotice,
}: {
  code: string;
  onNotice: (message: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const [link, setLink] = useState("");
  const [copied, setCopied] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const id = useId();
  useEffect(() => {
    if (!open) return;
    const frame = requestAnimationFrame(() => {
      input.current?.focus();
      input.current?.select();
    });
    return () => cancelAnimationFrame(frame);
  }, [open]);

  return (
    <>
      <Button
        className={styles.inviteButton}
        aria-label="คัดลอกลิงก์เชิญ"
        onClick={async () => {
          const url = new URL(
            `/room/${encodeURIComponent(code)}`,
            window.location.origin,
          ).href;
          setLink(url);
          const success = await copyInviteLink(url);
          setCopied(success);
          onNotice(success ? "คัดลอกลิงก์แล้ว" : "เลือกคัดลอกลิงก์ด้านล่างได้เลย");
          if (!success) setOpen(true);
        }}
      >
        {copied ? <Check aria-hidden="true" /> : <Link2 aria-hidden="true" />}
        <span className={styles.inviteLabel}>คัดลอกลิงก์เชิญ</span>
      </Button>
      <Modal
        open={open}
        onOpenChange={setOpen}
        title="ลิงก์เชิญเพื่อน"
        description="เบราว์เซอร์ไม่อนุญาตให้คัดลอกอัตโนมัติ กดค้างบนลิงก์แล้วเลือกคัดลอก หรือใช้ Ctrl+C / ⌘C"
      >
        <div className="form-stack">
          <label htmlFor={id}>ลิงก์เข้าห้อง</label>
          <input
            ref={input}
            id={id}
            type="text"
            readOnly
            value={link}
            onFocus={(event) => event.currentTarget.select()}
            style={{ fontSize: 16 }}
          />
          <Button
            variant="outline"
            onClick={() => {
              input.current?.focus();
              input.current?.select();
            }}
          >
            เลือกทั้งลิงก์
          </Button>
          <p className="small muted">
            หากเพื่อนใช้เครื่องอื่นใน Wi-Fi เดียวกัน ให้เปิดผ่าน IP ของเครื่องเจ้าของเซิร์ฟเวอร์
            ไม่ใช้ localhost
          </p>
        </div>
      </Modal>
    </>
  );
}

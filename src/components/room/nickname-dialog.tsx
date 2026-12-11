"use client";

import { useState } from "react";
import { Smile } from "lucide-react";

import { Button } from "@/components/ui/button";
import { Modal } from "@/components/ui/modal";
import { nicknameSchema } from "@/lib/demo/model";

export function NicknameDialog({
  open,
  onOpenChange,
  onSave,
  description = "ตั้งชื่อเล่นก่อนเข้าห้อง ไม่ต้องสมัครสมาชิก · ตอนนี้เป็นข้อมูลจำลอง",
  submitLabel = "เข้าห้องจำลอง",
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onSave: (name: string) => void;
  description?: string;
  submitLabel?: string;
}) {
  const [name, setName] = useState("");
  const [error, setError] = useState("");

  return (
    <Modal
      open={open}
      onOpenChange={onOpenChange}
      title="ให้เพื่อนเรียกคุณว่าอะไร?"
      description={description}
    >
      <form
        className="form-stack"
        onSubmit={(event) => {
          event.preventDefault();
          const result = nicknameSchema.safeParse(name);
          if (!result.success) {
            setError("กรอกชื่อเล่น 1–20 ตัวอักษร");
            return;
          }
          onSave(result.data);
          onOpenChange(false);
        }}
      >
        <div className="nickname-icon">
          <Smile aria-hidden="true" size={34} />
        </div>
        <label htmlFor="nickname">ชื่อเล่นของคุณ</label>
        <input
          id="nickname"
          value={name}
          onChange={(event) => setName(event.target.value)}
          placeholder="เช่น มิ้นต์"
          maxLength={20}
          autoComplete="nickname"
          aria-invalid={Boolean(error)}
          aria-describedby="nickname-help"
        />
        <p
          id="nickname-help"
          className={error ? "error-text" : "muted"}
          role={error ? "alert" : undefined}
        >
          {error || "ชื่อเล่นแสดงให้ทุกคนในห้องเห็น เปลี่ยนได้ภายหลัง"}
        </p>
        <Button type="submit" className="full-width">
          {submitLabel}
        </Button>
      </form>
    </Modal>
  );
}

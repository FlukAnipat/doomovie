"use client";

import { ExternalLink, LockKeyhole, Timer } from "lucide-react";
import { useEffect, useRef, useState } from "react";

import { Button } from "@/components/ui/button";
import { previewHttpsUrl } from "@/lib/demo/model";
import type { Source } from "@/lib/player/types";

export function ExternalPreview({ source }: { source: Source }) {
  const [startAt, setStartAt] = useState<number | null>(null);
  const [remaining, setRemaining] = useState(5);
  const startButton = useRef<HTMLButtonElement>(null);
  const closeButton = useRef<HTMLButtonElement>(null);
  const href = previewHttpsUrl(source.ref, true);

  useEffect(() => {
    if (startAt === null) return;
    const previousButton = startButton.current;
    closeButton.current?.focus();
    const timer = window.setInterval(() => {
      const next = Math.max(0, Math.ceil((startAt - Date.now()) / 1000));
      setRemaining(next);
      if (next === 0) window.clearInterval(timer);
    }, 100);
    return () => {
      window.clearInterval(timer);
      if (previousButton?.isConnected) previousButton.focus();
    };
  }, [startAt]);

  return (
    <div className="external-preview">
      <span className="service-label">
        NETFLIX <span>ลิงก์ออกเท่านั้น</span>
      </span>
      <LockKeyhole className="muted" aria-hidden="true" size={32} />
      <h2>{source.title}</h2>
      <p>
        ทุกคนต้องใช้บัญชี Netflix ของตัวเอง
        <br />
        เว็บนี้ไม่ฝัง ไม่ควบคุม และไม่ซิงก์ภาพอัตโนมัติ
      </p>
      {href && (
        <a
          className="button-link"
          href={href}
          target="_blank"
          rel="noopener noreferrer"
          tabIndex={startAt === null ? 0 : -1}
        >
          เปิดใน Netflix (แท็บใหม่)
          <ExternalLink size={16} aria-hidden="true" />
        </a>
      )}
      <Button
        ref={startButton}
        variant="outline"
        disabled={startAt !== null}
        onClick={() => {
          setRemaining(5);
          setStartAt(Date.now() + 5000);
        }}
      >
        <Timer aria-hidden="true" />
        นับถอยหลังเริ่มพร้อมกัน
      </Button>
      <span className="small muted">
        ตัวอย่างนับถอยหลังเฉพาะเครื่องนี้ · ยังไม่ broadcast และไม่มีเสียง
      </span>
      {startAt !== null && (
        <div
          className="countdown-overlay"
          role="status"
          aria-live="polite"
          aria-atomic="true"
        >
          <span className="eyebrow">เตรียมกดเล่นใน Netflix ด้วยตัวเอง</span>
          <strong>{remaining}</strong>
          <p>
            {remaining === 0 ? "เริ่มได้เลย! กดเล่นใน Netflix" : "พร้อมแล้ว ไปด้วยกัน"}
          </p>
          <Button
            ref={closeButton}
            variant="outline"
            onClick={() => setStartAt(null)}
          >
            {remaining === 0 ? "ปิดตัวนับถอยหลัง" : "ยกเลิกการนับถอยหลัง"}
          </Button>
        </div>
      )}
    </div>
  );
}

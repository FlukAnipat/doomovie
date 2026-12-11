"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import {
  ArrowRight,
  Check,
  Link2,
  Play,
  Plus,
  ShieldCheck,
  Users,
  Zap,
} from "lucide-react";

import { Brand } from "@/components/ui/brand";
import { Button } from "@/components/ui/button";
import { NicknameDialog } from "@/components/room/nickname-dialog";
import { DEMO_CODE, roomCodeSchema } from "@/lib/demo/model";
import { ensureSession } from "@/lib/supabase/browser";
import { saveNickname } from "@/lib/room/nickname";

export function HomeShell() {
  const router = useRouter();
  const [code, setCode] = useState("");
  const [error, setError] = useState("");
  const [nicknameOpen, setNicknameOpen] = useState(false);
  const [destination, setDestination] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  async function enter(name: string) {
    if (busy) return;
    saveNickname(name);
    if (destination) {
      router.push(`/room/${destination}`);
      return;
    }
    setBusy(true);
    setError("");
    try {
      const session = await ensureSession();
      const response = await fetch("/api/rooms", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${session.access_token}`,
        },
        body: JSON.stringify({ nickname: name }),
      });
      const result: unknown = await response.json();
      if (!response.ok) throw new Error("สร้างห้องไม่สำเร็จ กรุณารอสักครู่แล้วลองใหม่");
      const parsed = roomCodeSchema.safeParse(
        typeof result === "object" && result !== null && "code" in result
          ? result.code
          : null,
      );
      if (!parsed.success) throw new Error("ข้อมูลห้องไม่ถูกต้อง");
      router.push(`/room/${parsed.data}`);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "เชื่อมต่อไม่สำเร็จ");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="home-page">
      <a className="skip-link" href="#main-content">
        ข้ามไปเนื้อหา
      </a>
      <header className="site-header page-container">
        <Brand />
        <div className="header-end">
          <span className="demo-badge">สร้างห้องจริงได้แล้ว</span>
          <Link href={`/demo/room/${DEMO_CODE}`} className="text-link">
            ลองดูห้อง <ArrowRight size={16} aria-hidden="true" />
          </Link>
        </div>
      </header>
      <main id="main-content" className="page-container">
        <section className="home-hero">
          <div className="hero-copy">
            <span className="eyebrow">
              <span className="status-dot" /> อยู่คนละที่ ก็มีคืนดี ๆ ด้วยกันได้
            </span>
            <h1>
              จอเดียวกัน
              <br />
              ความสุข<span className="accent">ด้วยกัน.</span>
            </h1>
            <p className="hero-description">
              ชวนเพื่อนมาดูวิดีโอ คุยไป หัวเราะไป
              <br className="desktop-break" />
              ให้ระยะทางเป็นแค่เรื่องเล็ก ๆ ของคืนนี้
            </p>
            <Button
              className="hero-cta"
              disabled={busy}
              onClick={() => {
                setDestination(null);
                setNicknameOpen(true);
              }}
            >
              <Plus aria-hidden="true" />
              {busy ? "กำลังสร้างห้อง…" : "สร้างห้อง"}
              <ArrowRight aria-hidden="true" />
            </Button>
            <p className="small muted hero-hint">
              <Check size={14} aria-hidden="true" /> ไม่ต้องสมัคร · สูงสุด 5 คนต่อห้อง
            </p>
            <form
              className="join-form"
              onSubmit={(event) => {
                event.preventDefault();
                const result = roomCodeSchema.safeParse(code);
                if (!result.success) {
                  setError("กรอกรหัส 6–8 ตัว ใช้ A–Z และ 2–9 โดยไม่ใช้ I/O");
                  return;
                }
                if (busy) return;
                setError("");
                setDestination(result.data);
                setNicknameOpen(true);
              }}
            >
              <label htmlFor="room-code">มีรหัสห้องจากเพื่อนแล้ว?</label>
              <div className="join-input-row">
                <input
                  id="room-code"
                  placeholder="เช่น DMV7K2"
                  maxLength={8}
                  value={code}
                  onChange={(event) =>
                    setCode(event.target.value.toUpperCase())
                  }
                  autoCapitalize="characters"
                  autoComplete="off"
                  spellCheck={false}
                  aria-invalid={Boolean(error)}
                  aria-describedby="join-help"
                />
                <Button type="submit" variant="outline">
                  เข้าห้อง
                  <ArrowRight aria-hidden="true" />
                </Button>
              </div>
              <p
                id="join-help"
                className={error ? "small error-text" : "small muted"}
                role={error ? "alert" : undefined}
              >
                {error || "กรอกรหัสห้องจริงจากเพื่อน · สูงสุด 5 คน"}
              </p>
            </form>
          </div>
          <div className="hero-visual" aria-label="ภาพตัวอย่างห้องดูวิดีโอกับเพื่อน">
            <div className="visual-orbit" />
            <div className="preview-window">
              <div className="preview-titlebar">
                <span className="window-dots">
                  <i />
                  <i />
                  <i />
                </span>
                <span>คืนวันศุกร์ของพวกเรา</span>
                <span className="live-label">
                  <span className="status-dot" /> 4 คน
                </span>
              </div>
              <div className="landscape-art">
                <div className="moon" />
                <div className="mountain mountain-back" />
                <div className="mountain mountain-front" />
                <div className="landscape-caption">
                  <span>พักใจใต้แสงดาว</span>
                  <p>คืนนี้…ไม่ต้องไปไหนไกล</p>
                </div>
                <div className="art-play">
                  <Play fill="currentColor" size={24} />
                </div>
              </div>
              <div className="preview-bottom">
                <div className="avatar-stack">
                  <span>ม</span>
                  <span>ป</span>
                  <span>ฟ</span>
                  <span>ค</span>
                </div>
                <span className="small">เวลาดี ๆ ที่แชร์กันได้</span>
                <span className="sync-tag">
                  <Zap size={12} /> พร้อมกัน
                </span>
              </div>
            </div>
            <div className="floating-chat">
              <span className="avatar mint">ม</span>
              <div>
                <b>มิ้นต์</b>
                <p>ขนมพร้อม คนพร้อม 🍿</p>
              </div>
            </div>
            <span className="visual-note">good friends. great nights.</span>
          </div>
        </section>
        <section className="feature-grid" aria-label="ทำไมต้อง doomovie">
          {[
            {
              icon: Zap,
              title: "กดเล่น แล้วไปพร้อมกัน",
              text: "ออกแบบให้เล่น หยุด และกรอวิดีโอตามกัน ไม่ต้องนับหนึ่งใหม่",
            },
            {
              icon: Users,
              title: "อยู่ใกล้กัน ผ่านบทสนทนา",
              text: "มีแชทและรายชื่อเพื่อนในห้อง คุยกันได้แม้จะดูไม่ได้",
            },
            {
              icon: ShieldCheck,
              title: "พื้นที่เล็ก ๆ ของกลุ่มเพื่อน",
              text: "เจ้าของห้องเลือกสิทธิ์ควบคุมได้ แต่ละคนใช้บัญชีบริการของตัวเอง",
            },
          ].map(({ icon: Icon, title, text }) => (
            <article className="feature" key={title}>
              <span className="feature-icon">
                <Icon aria-hidden="true" size={21} />
              </span>
              <h2>{title}</h2>
              <p>{text}</p>
            </article>
          ))}
        </section>
        <section className="home-bottom">
          <Link2 aria-hidden="true" size={19} />
          <p>แค่มีลิงก์ มีเพื่อน ก็มีคืนที่น่าจดจำ</p>
          <Link href={`/demo/room/${DEMO_CODE}`} className="text-link">
            สำรวจห้องจำลอง <ArrowRight size={16} aria-hidden="true" />
          </Link>
        </section>
      </main>
      <footer className="page-container site-footer">
        <span>doomovie — ช่วงเวลาดี ๆ ดูด้วยกัน</span>
        <span>ใช้เฉพาะวิดีโอที่คุณมีสิทธิ์ใช้งาน</span>
      </footer>
      <NicknameDialog
        open={nicknameOpen}
        onOpenChange={setNicknameOpen}
        description="ตั้งชื่อเล่นก่อนเข้าห้อง ไม่ต้องสมัครสมาชิก"
        submitLabel={destination ? "เข้าห้อง" : "สร้างห้อง"}
        onSave={(name) => {
          void enter(name);
        }}
      />
    </div>
  );
}

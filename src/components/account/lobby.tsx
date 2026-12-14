"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import type { User } from "@supabase/supabase-js";
import { Plus, Users, ArrowRight } from "lucide-react";
import { ProfileButton } from "./profile-button";
import { RoomCreationStat } from "./room-creation-stat";
import { OwnedRooms } from "./owned-rooms";
import { AppAnnouncement } from "./app-announcement";
import { Brand } from "@/components/ui/brand";
import { Button } from "@/components/ui/button";
import { AccountGate } from "./account-gate";
import { ensureSession } from "@/lib/supabase/browser";
import { roomCodeSchema } from "@/lib/room/contracts";
import { saveNickname } from "@/lib/room/nickname";
import { resolveLoginDestination } from "@/lib/account/login-destination";
import styles from "./account.module.css";

export function LobbyContent({ user }: { user: User }) {
  const router = useRouter();
  const [code, setCode] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const nickname =
    typeof user.user_metadata.username === "string"
      ? user.user_metadata.username.slice(0, 20)
      : "สมาชิก";
  async function create() {
    if (busy) return;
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
        body: JSON.stringify({ nickname }),
        signal: AbortSignal.timeout(15_000),
      });
      const value: unknown = await response.json();
      const parsed = roomCodeSchema.safeParse(
        typeof value === "object" && value !== null && "code" in value
          ? value.code
          : null,
      );
      if (!response.ok || !parsed.success)
        throw new Error("สร้างห้องไม่สำเร็จ กรุณาตรวจสอบบัญชีและลองใหม่");
      saveNickname(nickname);
      router.push(`/room/${parsed.data}`);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "เชื่อมต่อไม่สำเร็จ");
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className={`page-container ${styles.page}`}>
      <a className="skip-link" href="#main-content">
        ข้ามไปเนื้อหา
      </a>
      <header className={`site-header ${styles.header} ${styles.lobbyHeader}`}>
        <Brand href="/lobby" />
        <div className={styles.lobbyHeaderActions}>
          <ProfileButton />
        </div>
      </header>
      <main id="main-content" className={styles.lobby}>
        <span className="eyebrow">ยินดีต้อนรับ {nickname}</span>
        <h1>
          คืนนี้ดูด้วยกัน<span className="accent">ไหม?</span>
        </h1>
        <p className="muted">สร้างพื้นที่ของกลุ่มคุณ หรือใส่รหัสห้องจากเพื่อน · สูงสุด 5 คน</p>
        <AppAnnouncement />
        <RoomCreationStat userId={user.id} />
        <div className={styles.lobbyGrid}>
          <section className={styles.card}>
            <span className={styles.cardIcon}>
              <Plus aria-hidden="true" />
            </span>
            <h2>สร้างห้อง</h2>
            <p className="small muted">
              คุณเป็นเจ้าของห้อง เลือกวิดีโอและส่งลิงก์ชวนเพื่อน
            </p>
            <Button
              disabled={busy}
              onClick={() => {
                void create();
              }}
            >
              {busy ? "กำลังดำเนินการ…" : "สร้างห้อง"}
              <ArrowRight size={17} aria-hidden="true" />
            </Button>
          </section>
          <section className={styles.card}>
            <span className={styles.cardIcon}>
              <Users aria-hidden="true" />
            </span>
            <h2>เข้าร่วมห้อง</h2>
            <p className="small muted">มีรหัสจากเพื่อนแล้ว? มาใช้เวลาดี ๆ ด้วยกัน</p>
            <form
              className="form-stack"
              onSubmit={(event) => {
                event.preventDefault();
                if (busy) return;
                setError("");
                const result = roomCodeSchema.safeParse(code);
                if (!result.success) {
                  setError("กรอกรหัส 6–8 ตัว ใช้ A–Z และ 2–9 โดยไม่ใช้ I/O");
                  return;
                }
                saveNickname(nickname);
                router.push(`/room/${result.data}`);
              }}
            >
              <label htmlFor="room-code">รหัสห้อง</label>
              <input
                id="room-code"
                autoCapitalize="characters"
                autoComplete="off"
                spellCheck={false}
                maxLength={8}
                disabled={busy}
                value={code}
                onChange={(event) => setCode(event.target.value.toUpperCase())}
                placeholder="เช่น ABCDEFG2"
              />
              <Button variant="outline" type="submit" disabled={busy}>
                เข้าร่วมห้อง
                <ArrowRight size={17} aria-hidden="true" />
              </Button>
            </form>
          </section>
        </div>
        <OwnedRooms key={user.id} />
        {error && (
          <p className="error-text" role="alert">
            {error}
          </p>
        )}
        <p className={styles.switchLink}>
          <Link className="text-link" href="/demo/room/DMV7K2">
            สำรวจห้องจำลอง
          </Link>
        </p>
      </main>
    </div>
  );
}
export function Lobby() {
  return (
    <AccountGate>
      {(user) => <LobbyDestination key={user.id} user={user} />}
    </AccountGate>
  );
}

function LobbyDestination({ user }: { user: User }) {
  const router = useRouter();
  const [ready, setReady] = useState(false);
  useEffect(() => {
    let active = true;
    void resolveLoginDestination("/lobby").then((destination) => {
      if (!active) return;
      if (destination === "/admin") router.replace("/admin");
      else setReady(true);
    });
    return () => {
      active = false;
    };
  }, [router]);
  if (ready) return <LobbyContent user={user} />;
  return (
    <div className="page-container">
      <header className="site-header">
        <Brand href="/lobby" />
      </header>
      <main className={styles.loading} role="status">
        กำลังเตรียมหน้าของคุณ…
      </main>
    </div>
  );
}

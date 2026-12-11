"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import {
  ArrowLeft,
  ArrowUpRight,
  Check,
  Copy,
  Crown,
  Film,
  Link2,
  LoaderCircle,
  LogOut,
  ShieldCheck,
  Users,
} from "lucide-react";
import { Brand } from "@/components/ui/brand";
import { Button } from "@/components/ui/button";
import { NicknameDialog } from "./nickname-dialog";
import { ensureSession, getBrowserClient } from "@/lib/supabase/browser";
import type { Tables } from "@/lib/supabase/database.types";
import { nicknameSchema, roomError } from "@/lib/room/contracts";
import { readNickname, saveNickname } from "@/lib/room/nickname";
import { useRoomRealtime } from "@/hooks/use-room-realtime";
import { LiveChat } from "./live-chat";
import styles from "./live-room.module.css";

export function LiveRoom({ code }: { code: string | null }) {
  const router = useRouter();
  const [room, setRoom] = useState<Tables<"rooms"> | null>(null);
  const [members, setMembers] = useState<Tables<"room_members">[]>([]);
  const [name, setName] = useState("");
  const [self, setSelf] = useState("");
  const [error, setError] = useState(code ? "" : "รหัสห้องไม่ถูกต้อง");
  const [busy, setBusy] = useState(false);
  const [nicknameOpen, setNicknameOpen] = useState(false);
  const [notice, setNotice] = useState("");
  const active = useRef(true);
  const joining = useRef(false);
  const realtime = useRoomRealtime(room, name, self);

  const join = useCallback(
    async (nickname: string) => {
      if (!code || joining.current) return;
      joining.current = true;
      setBusy(true);
      setError("");
      try {
        const session = await ensureSession();
        const client = getBrowserClient();
        const result = await client.rpc("join_room", {
          p_code: code,
          p_nickname: nickname,
        });
        if (result.error) throw new Error(roomError(result.error.code));
        if (!result.data) throw new Error("ไม่พบห้องนี้");
        const roster = await client
          .from("room_members")
          .select("*")
          .eq("room_id", result.data.id);
        if (roster.error) throw new Error("โหลดสมาชิกไม่สำเร็จ กรุณาลองใหม่");
        if (!active.current) return;
        saveNickname(nickname);
        setName(nickname);
        setSelf(session.user.id);
        setRoom(result.data);
        const now = Date.now();
        setMembers(
          roster.data.filter(
            (member) =>
              !member.left_at &&
              (member.user_id === result.data.host_id ||
                Date.parse(member.last_seen_at) > now - 120_000),
          ),
        );
      } catch (cause) {
        if (active.current)
          setError(cause instanceof Error ? cause.message : roomError());
      } finally {
        joining.current = false;
        if (active.current) setBusy(false);
      }
    },
    [code],
  );

  useEffect(() => {
    active.current = true;
    // Defer until after the StrictMode setup/cleanup probe.
    let cancelled = false;
    void Promise.resolve().then(() => {
      if (cancelled || !code) return;
      const stored = readNickname();
      if (stored) void join(stored);
      else setNicknameOpen(true);
    });
    return () => {
      cancelled = true;
      active.current = false;
    };
  }, [code, join]);

  async function leave() {
    if (!room || busy) return;
    setBusy(true);
    try {
      const result = await getBrowserClient().rpc("leave_room", {
        p_room_id: room.id,
      });
      if (result.error) {
        setError(roomError(result.error.code));
        return;
      }
      realtime.stop();
      router.push("/");
    } catch {
      setError(roomError());
    } finally {
      setBusy(false);
    }
  }

  const present = realtime.snapshot?.members ?? members;
  const liveError = error || (room ? realtime.error : "");
  const onlineMembers =
    realtime.status === "connected" ? realtime.presence : [];
  const connectionLabel = {
    connecting: "กำลังเชื่อมต่อ",
    connected: "เชื่อมต่อแล้ว",
    reconnecting: "กำลังเชื่อมต่อใหม่",
    offline: "ออฟไลน์",
    expired: "กรุณาเข้าห้องใหม่",
  }[realtime.status];
  return (
    <div className={`page-container ${styles.page}`}>
      <a className="skip-link" href="#main-content">
        ข้ามไปเนื้อหา
      </a>
      <header className={`site-header ${styles.header}`}>
        <Brand />
        <Link className={styles.backLink} href="/">
          <ArrowLeft size={16} aria-hidden="true" />
          หน้าแรก
        </Link>
      </header>
      <main id="main-content" className={styles.main} aria-busy={busy}>
        <div className={styles.heading}>
          <div>
            <p className={styles.eyebrow}>พื้นที่ของคุณและเพื่อน</p>
            <h1 className={styles.title}>
              {room
                ? `ห้อง ${room.code}`
                : busy
                  ? "กำลังเข้าห้อง…"
                  : "เข้าห้องดูด้วยกัน"}
            </h1>
            <p className={styles.subtitle}>
              {room
                ? `คุณคือ ${name} · ${self === room.host_id ? "เจ้าของห้อง" : "สมาชิก"} · สูงสุด ${room.max_members} คน`
                : "ตั้งชื่อเล่น แล้วมาใช้เวลาดี ๆ ด้วยกัน"}
            </p>
          </div>
          {room && (
            <Button
              className={styles.inviteButton}
              onClick={async () => {
                try {
                  await navigator.clipboard.writeText(window.location.href);
                  setNotice("คัดลอกลิงก์แล้ว");
                } catch {
                  setNotice("คัดลอกไม่สำเร็จ คัดลอก URL จากแถบที่อยู่ได้");
                }
              }}
            >
              {notice === "คัดลอกลิงก์แล้ว" ? (
                <Check aria-hidden="true" />
              ) : (
                <Link2 aria-hidden="true" />
              )}
              คัดลอกลิงก์เชิญ
            </Button>
          )}
        </div>
        <p className={styles.notice} role="status">
          {notice}
        </p>
        {room && (
          <div className={styles.connectionBar}>
            <span
              className={`${styles.connectionStatus} ${realtime.status === "connected" ? styles.connected : ""}`}
              role="status"
            >
              <span />
              {connectionLabel}
            </span>
            <p>
              Presence {onlineMembers.length}/{room.max_members} คน ·
              ตัวเล่นยังไม่เปิดใช้งาน
            </p>
            {realtime.status !== "connected" && (
              <Button
                size="sm"
                variant="ghost"
                disabled={busy}
                onClick={realtime.recover}
              >
                ลองเชื่อมต่อใหม่
              </Button>
            )}
          </div>
        )}
        {liveError && (
          <div className={styles.error} role="alert">
            <ShieldCheck size={19} aria-hidden="true" />
            <p>{liveError}</p>
            {room && (
              <Button
                variant="outline"
                size="sm"
                disabled={busy}
                onClick={() => {
                  setError("");
                  realtime.recover();
                }}
              >
                เชื่อมต่อใหม่
              </Button>
            )}
          </div>
        )}
        {!room && (
          <section className={styles.entry} aria-label="เข้าห้อง">
            <span className={styles.stageIcon}>
              {busy ? (
                <LoaderCircle size={30} aria-hidden="true" />
              ) : (
                <Users size={30} aria-hidden="true" />
              )}
            </span>
            <h2>
              {busy
                ? "กำลังเตรียมห้องให้คุณ"
                : code
                  ? "พร้อมเข้าห้องหรือยัง?"
                  : "ตรวจสอบรหัสห้องอีกครั้ง"}
            </h2>
            <p>ใช้ลิงก์เชิญจากเพื่อน หรือกลับไปสร้างห้องใหม่ที่หน้าแรก</p>
            {code && !busy ? (
              <Button onClick={() => setNicknameOpen(true)}>
                ตั้งชื่อเล่นและเข้าห้อง <ArrowUpRight aria-hidden="true" />
              </Button>
            ) : (
              !busy && (
                <Link className="text-link" href="/">
                  กลับหน้าแรก
                </Link>
              )
            )}
          </section>
        )}
        {room && (
          <div className={styles.layout}>
            <section className={styles.watchArea} aria-label="พื้นที่ดูวิดีโอ">
              <div className={styles.stage} data-testid="live-room-stage">
                <span className={styles.stageLabel}>
                  <Film size={15} aria-hidden="true" /> พื้นที่ดูด้วยกัน
                </span>
                <div className={styles.stageContent}>
                  <span className={styles.stageIcon}>
                    <Film size={32} strokeWidth={1.5} aria-hidden="true" />
                  </span>
                  <h2>
                    ห้องพร้อมแล้ว
                    <br />
                    <span>คืนดี ๆ เริ่มที่นี่</span>
                  </h2>
                  <p>
                    ส่งลิงก์ชวนเพื่อนมาอยู่ในห้องเดียวกัน
                    <br />
                    คุยในแชทได้ระหว่างรอเปิดใช้งานตัวเล่น
                  </p>
                  <span className={styles.stageBadge}>ตัวเล่นยังไม่เปิดใช้งาน</span>
                </div>
                <span className={styles.stageFootnote}>
                  doomovie · ช่วงเวลาดี ๆ ดูด้วยกัน
                </span>
              </div>
              <div className={styles.watchCaption}>
                <span className={styles.captionIcon}>
                  <ShieldCheck size={20} aria-hidden="true" />
                </span>
                <div>
                  <h3>พื้นที่เล็ก ๆ ของกลุ่มเพื่อน</h3>
                  <p>สิทธิ์ควบคุมเริ่มต้นเฉพาะเจ้าของห้อง · ใช้เฉพาะวิดีโอที่มีสิทธิ์ใช้งาน</p>
                </div>
              </div>
              <LiveChat
                messages={realtime.messages}
                members={present}
                self={self}
                connected={realtime.status === "connected"}
                onSend={realtime.send}
              />
            </section>
            <aside
              className={styles.sidebar}
              aria-labelledby="live-members-title"
            >
              <div className={styles.membersHeading}>
                <h2 id="live-members-title">
                  <Users size={19} aria-hidden="true" /> คนในห้อง
                </h2>
                <span className={styles.count}>
                  {present.length}
                  <span> / {room.max_members}</span>
                </span>
              </div>
              <p className={styles.snapshot}>
                รายชื่อจากฐานข้อมูล · Presence เป็นข้อมูลประกอบ
              </p>
              <ul className={styles.members}>
                {present.map((member) => (
                  <li key={member.user_id} className={styles.member}>
                    <span
                      className={`${styles.avatar} ${member.user_id === room.host_id ? styles.hostAvatar : ""}`}
                      aria-hidden="true"
                    >
                      {Array.from(member.nickname)[0]}
                    </span>
                    <div className={styles.memberInfo}>
                      <p>
                        {member.nickname}
                        {member.user_id === self && (
                          <span className={styles.you}>คุณ</span>
                        )}
                      </p>
                      <span>
                        {member.user_id === room.host_id ? "เจ้าของห้อง · " : ""}
                        {onlineMembers.some(
                          (entry) => entry.userId === member.user_id,
                        )
                          ? "เชื่อมต่ออยู่ · คุยในแชทได้"
                          : "ยังไม่ยืนยันการเชื่อมต่อ"}
                      </span>
                    </div>
                    {member.user_id === room.host_id && (
                      <Crown
                        className={styles.crown}
                        size={17}
                        aria-label="เจ้าของห้อง"
                      />
                    )}
                  </li>
                ))}
              </ul>
              <div className={styles.inviteHint}>
                <Copy size={18} aria-hidden="true" />
                <p>
                  มีที่ให้เพื่อนเสมอ
                  <span>
                    คัดลอกลิงก์ด้านบน แล้วส่งให้เพื่อน
                    <br />
                    ห้องหนึ่งอยู่ด้วยกันได้สูงสุด 5 คน
                  </span>
                </p>
              </div>
              <div className={styles.sidebarFooter}>
                <Button
                  className={styles.leaveButton}
                  variant="ghost"
                  disabled={busy}
                  onClick={() => {
                    void leave();
                  }}
                >
                  <LogOut aria-hidden="true" />
                  ออกจากห้อง
                </Button>
                <p>
                  เมื่อปิดหน้านี้ สมาชิกทั่วไปจะหมดอายุ
                  <br />
                  หากขาดการเชื่อมต่อนานกว่า 2 นาที
                </p>
              </div>
            </aside>
          </div>
        )}
      </main>
      <NicknameDialog
        open={nicknameOpen}
        onOpenChange={setNicknameOpen}
        description="ชื่อเล่นจะเก็บไว้ในเบราว์เซอร์นี้ ไม่ต้องสมัครสมาชิก"
        submitLabel="เข้าห้อง"
        onSave={(nickname) => {
          if (nicknameSchema.safeParse(nickname).success) void join(nickname);
        }}
      />
    </div>
  );
}

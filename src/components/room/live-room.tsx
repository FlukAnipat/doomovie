"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Brand } from "@/components/ui/brand";
import { Button } from "@/components/ui/button";
import { NicknameDialog } from "./nickname-dialog";
import { ensureSession, getBrowserClient } from "@/lib/supabase/browser";
import type { Tables } from "@/lib/supabase/database.types";
import { nicknameSchema, roomError } from "@/lib/room/contracts";
import { readNickname, saveNickname } from "@/lib/room/nickname";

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

  useEffect(() => {
    if (!room) return;
    const roomId = room.id;
    let cancelled = false;
    let pending = false;
    async function heartbeat() {
      if (pending || cancelled) return;
      pending = true;
      try {
        const result = await getBrowserClient().rpc("heartbeat_room", {
          p_room_id: roomId,
          p_nickname: name,
          p_can_play: false,
        });
        if (!cancelled)
          setError(result.error ? roomError(result.error.code) : "");
      } catch {
        if (!cancelled) setError("ขาดการเชื่อมต่อ กรุณาลองเข้าห้องใหม่");
      } finally {
        pending = false;
      }
    }
    const timer = setInterval(() => {
      void heartbeat();
    }, 30_000);
    function visible() {
      if (document.visibilityState === "visible") void heartbeat();
    }
    document.addEventListener("visibilitychange", visible);
    return () => {
      cancelled = true;
      clearInterval(timer);
      document.removeEventListener("visibilitychange", visible);
    };
  }, [room, name]);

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
      router.push("/");
    } catch {
      setError(roomError());
    } finally {
      setBusy(false);
    }
  }

  const present = members;
  return (
    <div className="page-container">
      <header className="site-header">
        <Brand />
        <Link className="text-link" href="/">
          หน้าแรก
        </Link>
      </header>
      <main id="main-content" className="form-stack">
        <h1>
          {room ? `ห้อง ${room.code}` : busy ? "กำลังเข้าห้อง…" : "เข้าห้องดูด้วยกัน"}
        </h1>
        {error && (
          <p role="alert" className="error-text">
            {error}
          </p>
        )}
        {!room && code && !busy && (
          <Button onClick={() => setNicknameOpen(true)}>ลองเข้าห้องอีกครั้ง</Button>
        )}
        {room && (
          <>
            <p>
              คุณคือ {name} · {self === room.host_id ? "เจ้าของห้อง" : "สมาชิก"} ·
              สูงสุด {room.max_members} คน
            </p>
            <div className="preview-window">
              <h2>ห้องพร้อมแล้ว</h2>
              <p>ตัวเล่นและแชทยังไม่เปิดใช้งานในขั้นนี้</p>
            </div>
            <h2>
              สมาชิก ณ เวลาเข้าห้อง ({present.length}/{room.max_members})
            </h2>
            <ul>
              {present.map((member) => (
                <li key={member.user_id}>
                  {member.nickname}
                  {member.user_id === room.host_id ? " · เจ้าของห้อง" : ""}
                </li>
              ))}
            </ul>
            <p className="muted">
              รายชื่อยังไม่อัปเดตสด · สิทธิ์ควบคุมเริ่มต้นเฉพาะเจ้าของห้อง
            </p>
            <Button
              variant="outline"
              onClick={async () => {
                try {
                  await navigator.clipboard.writeText(window.location.href);
                  setNotice("คัดลอกลิงก์แล้ว");
                } catch {
                  setNotice("คัดลอกไม่สำเร็จ คัดลอก URL จากแถบที่อยู่ได้");
                }
              }}
            >
              คัดลอกลิงก์เชิญ
            </Button>
            <Button
              variant="outline"
              disabled={busy}
              onClick={() => {
                void leave();
              }}
            >
              ออกจากห้อง
            </Button>
            {error && (
              <Button
                disabled={busy}
                onClick={() => {
                  void join(name);
                }}
              >
                เชื่อมต่อใหม่
              </Button>
            )}
            <p role="status">{notice}</p>
          </>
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

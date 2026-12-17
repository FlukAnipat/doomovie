"use client";

import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import {
  ArrowUpRight,
  Copy,
  Crown,
  LoaderCircle,
  LogOut,
  ShieldCheck,
  Users,
} from "lucide-react";
import { Brand } from "@/components/ui/brand";
import { ProfileButton } from "@/components/account/profile-button";
import { Button } from "@/components/ui/button";
import { NicknameDialog } from "./nickname-dialog";
import { ensureSession, getBrowserClient } from "@/lib/supabase/browser";
import type { Tables } from "@/lib/supabase/database.types";
import {
  nicknameSchema,
  roomError,
  roomDisplayName,
} from "@/lib/room/contracts";
import { accountRoomName } from "@/lib/account/room-identity";
import { useRoomRealtime } from "@/hooks/use-room-realtime";
import { LiveChat } from "./live-chat";
import { LivePlayer } from "./live-player";
import { InviteButton } from "./invite-button";
import { SourceNavigation } from "./source-navigation";
import { ScreenShare } from "./screen-share";
import { RoomPeopleProvider, RoomPerson, RoomAvatar } from "./room-people";
import { SourceAccessProvider, SourceAccessGate } from "./source-access";
import styles from "./live-room.module.css";

export function LiveRoom({
  code,
  initialNickname = "",
  children,
}: {
  code: string | null;
  initialNickname?: string;
  children?: React.ReactNode;
}) {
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
  const [playerReady, setPlayerReady] = useState(false);
  const realtime = useRoomRealtime(room, name, self, playerReady);
  const refreshRoom = realtime.refresh;
  useEffect(() => {
    window.addEventListener("doomovie:profile-updated", refreshRoom);
    return () =>
      window.removeEventListener("doomovie:profile-updated", refreshRoom);
  }, [refreshRoom]);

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
    void Promise.resolve().then(async () => {
      if (cancelled || !code) return;
      const currentName = await accountRoomName(initialNickname);
      if (!cancelled) void join(currentName);
    });
    return () => {
      cancelled = true;
      active.current = false;
    };
  }, [code, join, initialNickname]);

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
      router.push("/lobby");
    } catch {
      setError(roomError());
    } finally {
      setBusy(false);
    }
  }

  const present = realtime.snapshot?.members ?? members;
  const selfName =
    present.find((member) => member.user_id === self)?.nickname ?? name;
  const connected = realtime.status === "connected";
  const liveError = error || (room && !connected ? realtime.error : "");
  const onlineMembers =
    realtime.status === "connected" ? realtime.presence : [];
  const connectionLabel = {
    connecting: "กำลังเชื่อมต่อ",
    connected: "เชื่อมต่อแล้ว",
    reconnecting: "กำลังเชื่อมต่อใหม่",
    offline: "ออฟไลน์",
    expired: "ห้องไม่พร้อมใช้งาน",
  }[realtime.status];
  return (
    <div
      className={`page-container ${styles.page}`}
      data-testid="live-room-scroll"
    >
      <a className="skip-link" href="#main-content">
        ข้ามไปเนื้อหา
      </a>
      <header className={`site-header ${styles.header}`}>
        <Brand href="/lobby" />
        <div className={styles.roomSummary}>
          <h1 className={styles.title}>
            {room
              ? roomDisplayName(realtime.snapshot?.room ?? room)
              : busy
                ? "กำลังเข้าห้อง…"
                : "เข้าห้องดูด้วยกัน"}
          </h1>
          <p className={styles.subtitle}>
            {room
              ? `คุณคือ ${selfName} · ${self === room.host_id ? "เจ้าของห้อง" : "สมาชิก"} · สูงสุด ${room.max_members} คน`
              : "ตั้งชื่อเล่น แล้วมาใช้เวลาดี ๆ ด้วยกัน"}
          </p>
        </div>
        {room && (
          <div className={styles.connectionBar}>
            <span
              className={`${styles.connectionStatus} ${realtime.status === "connected" ? styles.connected : ""}`}
              role="status"
            >
              <span />
              {connectionLabel}
            </span>
            {connected && realtime.error ? (
              <p role="status">{realtime.error}</p>
            ) : (
              <p>
                {realtime.chatConnected
                  ? `ออนไลน์ ${onlineMembers.length}/${room.max_members} คน · พร้อมดู ${onlineMembers.filter((member) => member.canPlay).length} คน`
                  : "กำลังตรวจสอบสมาชิก…"}
              </p>
            )}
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
        <div className={styles.headerActions}>
          {room && <InviteButton code={room.code} onNotice={setNotice} />}
          <ProfileButton />
        </div>
      </header>
      <main id="main-content" className={styles.main} aria-busy={busy}>
        {notice && (
          <p className={styles.notice} role="status">
            {notice}
          </p>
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
          <RoomPeopleProvider roomId={room.id} connected={connected}>
            <SourceAccessProvider>
              <div className={styles.layout}>
                <section className={styles.watchArea} aria-label="พื้นที่ดูวิดีโอ">
                  <LivePlayer
                    room={realtime.snapshot?.room ?? room}
                    self={self}
                    soloHost={
                      realtime.snapshot?.room.host_id === self &&
                      present.length === 1 &&
                      present[0]?.user_id === self
                    }
                    connected={connected}
                    recovering={[
                      "connecting",
                      "reconnecting",
                      "offline",
                    ].includes(realtime.status)}
                    onReadiness={setPlayerReady}
                    onRefresh={realtime.refresh}
                  >
                    <SourceNavigation code={room.code} />
                    <ScreenShare
                      roomId={room.id}
                      self={self}
                      host={room.host_id}
                      connected={connected}
                    />
                    <SourceAccessGate>{children}</SourceAccessGate>
                  </LivePlayer>
                </section>
                <LiveChat
                  messages={realtime.messages}
                  members={present}
                  self={self}
                  connected={connected && realtime.chatConnected}
                  onlineCount={onlineMembers.length}
                  onSend={realtime.send}
                />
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
                  <p className={styles.snapshot}>สมาชิกในห้องและความพร้อมรับชม</p>
                  <ul className={styles.members}>
                    {present.map((member) => (
                      <li key={member.user_id} className={styles.member}>
                        <RoomAvatar userId={member.user_id} size={36} />
                        <div className={styles.memberInfo}>
                          <p>
                            <RoomPerson
                              userId={member.user_id}
                              fallback={member.nickname}
                              avatar={false}
                            />
                            {member.user_id === self && (
                              <span className={styles.you}>คุณ</span>
                            )}
                          </p>
                          <span>
                            {member.user_id === room.host_id
                              ? "เจ้าของห้อง · "
                              : ""}
                            {onlineMembers.some(
                              (entry) => entry.userId === member.user_id,
                            )
                              ? onlineMembers.some(
                                  (entry) =>
                                    entry.userId === member.user_id &&
                                    entry.canPlay,
                                )
                                ? "พร้อมรับชม"
                                : "คุยในแชทได้"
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
            </SourceAccessProvider>
          </RoomPeopleProvider>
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

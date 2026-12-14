"use client";

import Link from "next/link";
import { useState } from "react";
import {
  AlertTriangle,
  ArrowLeft,
  Check,
  ChevronRight,
  Copy,
  Film,
  Maximize2,
  MessageCircle,
  Minimize2,
  Pause,
  Play,
  Plus,
  Settings2,
  Users,
  Wifi,
  WifiOff,
  SquarePlay,
} from "lucide-react";

import { Brand } from "@/components/ui/brand";
import { Button } from "@/components/ui/button";
import { Modal } from "@/components/ui/modal";
import { SourceDialog } from "@/components/video-source/source-dialog";
import {
  demoMembers,
  demoMessages,
  demoSource,
  demoViewSchema,
  readiness,
  type DemoView,
} from "@/lib/demo/model";
import type { Source } from "@/lib/player/types";
import { Conversation } from "./conversation";
import { ExternalPreview } from "./external-preview";
import { NicknameDialog } from "./nickname-dialog";

export function RoomShell({
  code,
  initialView,
  initialName,
}: {
  code: string;
  initialView: DemoView;
  initialName: string;
}) {
  const [view, setView] = useState(initialView);
  const [source, setSource] = useState<Source | null>(
    initialView === "empty" ? null : demoSource,
  );
  const [name, setName] = useState(initialName);
  const [nicknameOpen, setNicknameOpen] = useState(false);
  const [sourceOpen, setSourceOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [chatOpen, setChatOpen] = useState(false);
  const [theater, setTheater] = useState(false);
  const [canPlay, setCanPlay] = useState(true);
  const [chatOnly, setChatOnly] = useState(false);
  const [hostOnly, setHostOnly] = useState(true);
  const [isHost, setIsHost] = useState(true);
  const [playing, setPlaying] = useState(false);
  const [position, setPosition] = useState(0);
  const [messages, setMessages] = useState(demoMessages);
  const [notice, setNotice] = useState("ยินดีต้อนรับ! ทุกอย่างในห้องนี้เป็นข้อมูลจำลอง");
  const members = demoMembers.map((member) =>
    member.id === "self"
      ? { ...member, name, canPlay, host: isHost }
      : { ...member, host: member.id === "mint" && !isHost },
  );
  const summary = readiness(members);
  const connected = !["reconnecting", "offline"].includes(view);
  const canControl = (isHost || !hostOnly) && connected;
  const title = source?.title || "ห้องยังไม่มีวิดีโอ";

  function sendMessage(text: string) {
    setMessages((current) => [
      ...current,
      {
        id: `local-${current.length + 1}`,
        name,
        text,
        self: true,
        time: new Intl.DateTimeFormat("th-TH", {
          hour: "2-digit",
          minute: "2-digit",
        }).format(new Date()),
      },
    ]);
  }
  function showView(next: DemoView) {
    setView(next);
    setPlaying(false);
    if (next === "empty") setSource(null);
    else if (!source) setSource(demoSource);
  }
  function loadSource(next: Source) {
    setSource(next);
    setPosition(0);
    setPlaying(false);
    setView("ready");
    setNotice(`${name} เปลี่ยนวิดีโอ · แสดงตัวอย่างในเครื่องนี้เท่านั้น`);
  }
  async function copyInvite() {
    try {
      await navigator.clipboard.writeText(
        `${window.location.origin}/room/${code}`,
      );
      setNotice("คัดลอกลิงก์ห้องจำลองแล้ว ลิงก์นี้ยังไม่แชร์สถานะข้ามเครื่อง");
    } catch {
      setNotice("คัดลอกไม่ได้ กรุณาคัดลอกลิงก์จากแถบที่อยู่ของเบราว์เซอร์");
    }
  }
  const conversation = (
    <Conversation members={members} messages={messages} onSend={sendMessage} />
  );

  return (
    <div className={`room-page ${theater ? "theater-mode" : ""}`}>
      <a className="skip-link" href="#room-content">
        ข้ามไปเนื้อหา
      </a>
      <header className="room-header">
        <Brand />
        <div className="room-breadcrumb">
          <ChevronRight size={16} aria-hidden="true" />
          <span>ห้องของพวกเรา</span>
          <span className="code-chip">{code}</span>
        </div>
        <div className="header-end">
          <span className={`connection-label ${connected ? "" : "warning"}`}>
            {connected ? (
              <Wifi size={14} aria-hidden="true" />
            ) : (
              <WifiOff size={14} aria-hidden="true" />
            )}
            {view === "reconnecting"
              ? "กำลังเชื่อมต่อใหม่"
              : view === "offline"
                ? "ออฟไลน์"
                : "เชื่อมต่อจำลอง"}
          </span>
          <Button
            variant="outline"
            onClick={copyInvite}
            aria-label="คัดลอกลิงก์เชิญ"
          >
            <Copy aria-hidden="true" />
            <span className="invite-label">คัดลอกลิงก์เชิญ</span>
          </Button>
        </div>
      </header>
      <div className="demo-strip">
        <span className="demo-badge">ข้อมูลจำลอง</span>
        <span>ลองสำรวจห้องได้เลย ยังไม่มีการเล่นหรือซิงก์ข้ามเครื่อง</span>
      </div>
      {!connected && (
        <div className="connection-banner" role="status">
          <WifiOff size={18} aria-hidden="true" />
          <span>
            {view === "offline"
              ? "ขาดการเชื่อมต่อ กรุณาตรวจอินเทอร์เน็ต"
              : "กำลังเชื่อมต่อใหม่ คำสั่งเล่นถูกพักไว้ ไม่ต้องออกจากห้อง"}
          </span>
          <Button variant="ghost" size="sm" onClick={() => showView("ready")}>
            ลองเชื่อมต่อใหม่
          </Button>
        </div>
      )}
      <main id="room-content" className="room-layout">
        <section className="viewing-area" aria-label="พื้นที่รับชม">
          <div className="room-heading">
            <div>
              <span className="eyebrow">OUR LITTLE CINEMA</span>
              <h1>คืนนี้ ดูด้วยกัน</h1>
            </div>
            <div className="room-actions">
              <Button
                variant="ghost"
                size="icon"
                aria-label="ตั้งค่าห้อง"
                onClick={() => setSettingsOpen(true)}
              >
                <Settings2 aria-hidden="true" />
              </Button>
              <Button
                variant="outline"
                onClick={() => setSourceOpen(true)}
                disabled={!canControl}
              >
                <Plus aria-hidden="true" />
                เพิ่มวิดีโอ
              </Button>
            </div>
          </div>
          {!chatOnly ? (
            <div
              className="player-frame"
              data-testid="player-frame"
              aria-busy={view === "loading"}
            >
              {view === "loading" ? (
                <div className="player-state skeleton-state" role="status">
                  <div className="skeleton skeleton-circle" />
                  <div className="skeleton skeleton-line" />
                  <p>กำลังเตรียมห้องและโหลดวิดีโอ…</p>
                </div>
              ) : view === "error" ? (
                <div className="player-state">
                  <AlertTriangle
                    className="error-text"
                    size={36}
                    aria-hidden="true"
                  />
                  <h2>โหลดวิดีโอไม่ได้</h2>
                  <p>
                    ลิงก์อาจหมดอายุ หรือไฟล์ไม่รองรับ
                    <br />
                    ลองโหลดใหม่ หรือเลือกไฟล์ MP4 / WebM อื่น
                  </p>
                  <Button onClick={() => showView("ready")}>ลองโหลดใหม่</Button>
                  <Button
                    variant="ghost"
                    onClick={() => setSourceOpen(true)}
                    disabled={!canControl}
                  >
                    เลือกวิดีโออื่น
                  </Button>
                </div>
              ) : !source ? (
                <div className="player-state">
                  <span className="empty-icon">
                    <Film aria-hidden="true" size={34} />
                  </span>
                  <h2>ที่นั่งพร้อมแล้ว เหลือแค่วิดีโอ</h2>
                  <p>
                    เพิ่มวิดีโอที่คุณมีสิทธิ์ใช้งาน
                    <br />
                    แล้วชวนเพื่อนมาสร้างคืนดี ๆ ด้วยกัน
                  </p>
                  <Button
                    onClick={() => setSourceOpen(true)}
                    disabled={!canControl}
                  >
                    <Plus aria-hidden="true" />
                    เพิ่มวิดีโอแรก
                  </Button>
                </div>
              ) : source.provider === "external" ? (
                <ExternalPreview key={source.ref} source={source} />
              ) : (
                <div className="mock-video">
                  <div className="landscape-art room-landscape">
                    <div className="moon" />
                    <div className="mountain mountain-back" />
                    <div className="mountain mountain-front" />
                  </div>
                  <div className="video-topline">
                    <span className="video-quality">
                      {source.provider === "youtube" ? (
                        <SquarePlay size={15} aria-hidden="true" />
                      ) : (
                        <Film size={15} aria-hidden="true" />
                      )}
                      {source.provider === "youtube"
                        ? "YouTube · ไม่โหลดจริง"
                        : "วิดีโอในโหมดตัวอย่าง"}
                    </span>
                    <span className="video-quality">16:9</span>
                  </div>
                  <div className="mock-video-center">
                    <span className="eyebrow">A LITTLE ESCAPE</span>
                    <h2>{title}</h2>
                    <p>ให้คืนนี้มีแค่เรา กับท้องฟ้าไกล ๆ</p>
                    <Button
                      className="big-play"
                      size="icon"
                      aria-label={playing ? "หยุดตัวอย่าง" : "เล่นตัวอย่าง"}
                      disabled={!canControl || !canPlay}
                      onClick={() => {
                        setPlaying(!playing);
                        setNotice(
                          `${name} ${playing ? "กดหยุด" : "กดเล่น"} · จำลองเท่านั้น`,
                        );
                      }}
                    >
                      {playing ? (
                        <Pause aria-hidden="true" />
                      ) : (
                        <Play aria-hidden="true" fill="currentColor" />
                      )}
                    </Button>
                    <span className="small">ภาพประกอบ ไม่ใช่วิดีโอจริง</span>
                  </div>
                  <div className="mock-controls">
                    <label className="sr-only" htmlFor="preview-position">
                      ตำแหน่งวิดีโอตัวอย่าง
                    </label>
                    <input
                      id="preview-position"
                      type="range"
                      min={0}
                      max={300}
                      value={position}
                      disabled={!canControl || !canPlay}
                      onChange={(event) =>
                        setPosition(Number(event.target.value))
                      }
                    />
                    <div className="control-row">
                      <span>
                        {playing ? "กำลังเล่นจำลอง" : "หยุดอยู่"} ·{" "}
                        {Math.floor(position / 60)}:
                        {String(position % 60).padStart(2, "0")} / 5:00
                      </span>
                      <span>ไม่มีการโหลดสื่อจริง</span>
                    </div>
                  </div>
                </div>
              )}
            </div>
          ) : (
            <div className="chat-only-card">
              <MessageCircle size={34} aria-hidden="true" />
              <h2>คุยด้วยกันก็เป็นส่วนหนึ่งของคืนนี้</h2>
              <p>โหมดแชทอย่างเดียว · ไม่มีการโหลดวิดีโอ</p>
              <Button variant="outline" onClick={() => setChatOnly(false)}>
                กลับไปพื้นที่รับชม
              </Button>
            </div>
          )}
          <div className="below-player">
            <div>
              <h2>{title}</h2>
              <p className="muted small">
                {source?.provider === "external"
                  ? "เปิดบริการแยก · นับถอยหลังแล้วกดเล่นเอง"
                  : hostOnly
                    ? "เจ้าของห้องควบคุมการเล่น · โหมดตัวอย่าง"
                    : "ทุกคนควบคุมการเล่นได้ · โหมดตัวอย่าง"}
              </p>
            </div>
            <Button
              variant="ghost"
              size="icon"
              aria-label={theater ? "ออกจากโหมดโรงภาพยนตร์" : "โหมดโรงภาพยนตร์"}
              aria-pressed={theater}
              onClick={() => setTheater(!theater)}
            >
              {theater ? (
                <Minimize2 aria-hidden="true" />
              ) : (
                <Maximize2 aria-hidden="true" />
              )}
            </Button>
          </div>
          <div className="action-notice small" role="status" aria-live="polite">
            <Check size={15} aria-hidden="true" />
            {notice}
          </div>
          {isHost && (
            <section className="readiness-card" aria-label="สรุปความพร้อมก่อนเริ่ม">
              <div className="readiness-top">
                <span>
                  <Users size={17} aria-hidden="true" />
                  <b>เพื่อนพร้อมแค่ไหน?</b>
                </span>
                <span className="small muted">ก่อนเริ่มเล่น</span>
              </div>
              <div className="readiness-members">
                {members.map((member) => (
                  <span
                    key={member.id}
                    className={`readiness-person ${member.canPlay ? "" : "unavailable"}`}
                  >
                    <span className={`avatar ${member.color}`}>
                      {Array.from(member.name)[0]}
                    </span>
                    <span>{member.name}</span>
                    {member.canPlay ? (
                      <Check size={13} aria-label={`${member.name} ดูได้`} />
                    ) : (
                      <AlertTriangle
                        size={14}
                        aria-label={`${member.name} ดูไม่ได้`}
                      />
                    )}
                  </span>
                ))}
              </div>
              <p className="small muted">
                ดูได้ {summary.ready}/{summary.total} คน · ดูไม่ได้{" "}
                {summary.unavailable} คน — ทุกคนยังคุยในแชทได้
              </p>
            </section>
          )}
          <div className="viewer-options">
            <Button
              variant="ghost"
              size="sm"
              onClick={() => {
                setCanPlay(!canPlay);
                setPlaying(false);
                setNotice(
                  canPlay
                    ? "แจ้งเพื่อนว่าคุณดูไม่ได้แล้ว ลองโหมดแชทอย่างเดียวได้"
                    : "เปลี่ยนสถานะเป็นดูได้แล้ว",
                );
              }}
            >
              {canPlay ? (
                <AlertTriangle aria-hidden="true" />
              ) : (
                <Check aria-hidden="true" />
              )}
              {canPlay ? "ฉันดูไม่ได้" : "ฉันดูได้แล้ว"}
            </Button>
            <Button
              variant="ghost"
              size="sm"
              onClick={() => setChatOnly(!chatOnly)}
            >
              {chatOnly ? "แสดงพื้นที่รับชม" : "โหมดแชทอย่างเดียว"}
            </Button>
            <Button
              variant="ghost"
              size="sm"
              onClick={() => setNicknameOpen(true)}
            >
              เปลี่ยนชื่อเล่น
            </Button>
          </div>
          <div className="preview-tools">
            <label htmlFor="preview-state">ลองเปลี่ยนสถานะ</label>
            <select
              id="preview-state"
              value={view}
              onChange={(event) => {
                const result = demoViewSchema.safeParse(event.target.value);
                if (result.success) showView(result.data);
              }}
            >
              <option value="ready">พร้อมรับชม</option>
              <option value="empty">ห้องว่าง</option>
              <option value="loading">กำลังโหลด</option>
              <option value="error">เกิดข้อผิดพลาด</option>
              <option value="reconnecting">กำลังเชื่อมต่อใหม่</option>
              <option value="offline">ออฟไลน์</option>
            </select>
            <span className="small muted">ใช้ตรวจหน้าตาเท่านั้น</span>
          </div>
          <Link className="text-link small room-back" href="/">
            <ArrowLeft size={15} aria-hidden="true" />
            กลับหน้าแรก
          </Link>
        </section>
        <aside className="desktop-sidebar" aria-label="แชทและคนในห้อง">
          {conversation}
        </aside>
      </main>
      <button className="mobile-chat-trigger" onClick={() => setChatOpen(true)}>
        <MessageCircle size={20} aria-hidden="true" />
        <span>แชทกับเพื่อน</span>
        <span className="count-badge">{members.length} คน</span>
        <ChevronRight size={17} aria-hidden="true" />
      </button>
      <Modal
        open={chatOpen}
        onOpenChange={setChatOpen}
        title="อยู่ด้วยกันในห้อง"
        description="แชทและรายชื่อเพื่อน · ข้อมูลจำลอง"
        sheet
      >
        {conversation}
      </Modal>
      <NicknameDialog
        open={nicknameOpen}
        onOpenChange={setNicknameOpen}
        onSave={setName}
      />
      <SourceDialog
        open={sourceOpen}
        onOpenChange={setSourceOpen}
        onLoad={loadSource}
      />
      <Modal
        open={settingsOpen}
        onOpenChange={setSettingsOpen}
        title="ตั้งค่าห้อง"
        description="การเปลี่ยนแปลงมีผลกับตัวอย่างในเครื่องนี้เท่านั้น"
      >
        <div className="form-stack">
          <label className="setting-row">
            <span>
              <b>เฉพาะเจ้าของห้องควบคุม</b>
              <small className="muted">ปิดเพื่อให้ทุกคนเล่น หยุด และกรอได้</small>
            </span>
            <input
              type="checkbox"
              role="switch"
              checked={hostOnly}
              disabled={!isHost}
              onChange={(event) => setHostOnly(event.target.checked)}
            />
          </label>
          <label className="setting-row">
            <span>
              <b>จำลองเป็นเจ้าของห้อง</b>
              <small className="muted">ปิดเพื่อทดสอบมุมมองผู้เข้าร่วม</small>
            </span>
            <input
              type="checkbox"
              role="switch"
              checked={isHost}
              onChange={(event) => {
                setIsHost(event.target.checked);
                setPlaying(false);
              }}
            />
          </label>
          <p className="notice small">
            จำนวนสูงสุด 5 คน · ไม่มีการบันทึกการตั้งค่าหรือเรียก backend ในขั้นนี้
          </p>
        </div>
      </Modal>
    </div>
  );
}

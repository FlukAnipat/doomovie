"use client";

import { MessageCircle, Send } from "lucide-react";
import { useEffect, useId, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import type { Member, ReceivedMessage } from "@/lib/room/realtime-model";
import styles from "./live-room.module.css";
import { RoomPerson } from "./room-people";

export function LiveChat({
  messages,
  members,
  self,
  connected,
  onlineCount = 0,
  onSend,
}: {
  messages: ReceivedMessage[];
  members: Member[];
  self: string;
  connected: boolean;
  onlineCount?: number;
  onSend: (text: string) => Promise<string | null>;
}) {
  const [text, setText] = useState("");
  const [error, setError] = useState("");
  const [sending, setSending] = useState(false);
  const log = useRef<HTMLDivElement>(null);
  const atBottom = useRef(true);
  const mounted = useRef(true);
  const id = useId();
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);
  useEffect(() => {
    if (atBottom.current && log.current)
      log.current.scrollTop = log.current.scrollHeight;
  }, [messages]);
  return (
    <section className={styles.chat} aria-labelledby={`${id}-title`}>
      <div className={styles.chatHeading}>
        <h2 id={`${id}-title`}>
          <MessageCircle size={18} aria-hidden="true" />
          แชทกับเพื่อน
        </h2>
        <span className={styles.chatOnline}>
          {connected ? (
            <>
              <i aria-hidden="true" />
              ออนไลน์ {onlineCount} คน · ข้อความชั่วคราว
            </>
          ) : (
            <span role="status">กำลังเชื่อมต่อแชท…</span>
          )}
        </span>
      </div>
      <div
        className={styles.chatLog}
        ref={log}
        role="log"
        aria-label="ข้อความในห้อง"
        aria-live="polite"
        aria-relevant="additions"
        onScroll={() => {
          const el = log.current;
          if (el)
            atBottom.current =
              el.scrollHeight - el.scrollTop - el.clientHeight < 48;
        }}
      >
        {!messages.length && (
          <div className={styles.chatEmpty}>
            <MessageCircle size={25} aria-hidden="true" />
            <p>ทักเพื่อนสักหน่อย</p>
            <span>ข้อความจะปรากฏที่นี่เมื่อมีคนส่งเข้ามา</span>
          </div>
        )}
        {messages.map((message) => (
          <article
            className={`${styles.chatMessage} ${message.senderId === self ? styles.selfMessage : ""}`}
            key={message.id}
          >
            <div>
              <b>
                <RoomPerson
                  userId={message.senderId}
                  fallback={
                    members.find(
                      (member) => member.user_id === message.senderId,
                    )?.nickname ?? "สมาชิกที่ออกแล้ว"
                  }
                />
              </b>
              <time dateTime={new Date(message.receivedAt).toISOString()}>
                {new Intl.DateTimeFormat("th-TH", {
                  hour: "2-digit",
                  minute: "2-digit",
                }).format(message.receivedAt)}
              </time>
            </div>
            <p>{message.text}</p>
          </article>
        ))}
      </div>
      <form
        className={styles.chatForm}
        onSubmit={async (event) => {
          event.preventDefault();
          if (sending || !connected) return;
          setSending(true);
          const result = await onSend(text);
          if (!mounted.current) return;
          setSending(false);
          setError(result ?? "");
          if (!result) {
            setText("");
            atBottom.current = true;
          }
        }}
      >
        <label className="sr-only" htmlFor={id}>
          ข้อความแชท
        </label>
        <div className={styles.chatComposer}>
          <input
            id={id}
            value={text}
            maxLength={500}
            autoComplete="off"
            readOnly={sending}
            onChange={(event) => setText(event.target.value)}
            placeholder={connected ? "คุยกับเพื่อนสักหน่อย…" : "กำลังรอเชื่อมต่อแชท…"}
          />
          <Button
            size="icon"
            type="submit"
            aria-label="ส่งข้อความ"
            disabled={!connected || sending || !text.trim()}
          >
            <Send aria-hidden="true" />
          </Button>
        </div>
        {error && (
          <p className="error-text" role="alert">
            {error}
          </p>
        )}
        <p>{text.length}/500 · ไม่เก็บประวัติ · ข้อความขณะออฟไลน์จะไม่ส่งย้อนหลัง</p>
      </form>
      <p className={styles.chatDisclaimer}>
        ชื่อผู้ส่งเป็นข้อมูลประกอบจากสมาชิก ไม่ใช้ยืนยันตัวตนหรือสิทธิ์ควบคุม
      </p>
    </section>
  );
}

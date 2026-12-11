"use client";

import { Tabs } from "@base-ui/react/tabs";
import { AlertTriangle, Crown, MessageCircle, Send, Users } from "lucide-react";
import { useEffect, useId, useRef, useState } from "react";

import { Button } from "@/components/ui/button";
import {
  chatSchema,
  type DemoMember,
  type DemoMessage,
} from "@/lib/demo/model";

export function Conversation({
  members,
  messages,
  onSend,
}: {
  members: DemoMember[];
  messages: DemoMessage[];
  onSend: (text: string) => void;
}) {
  const [text, setText] = useState("");
  const [error, setError] = useState("");
  const log = useRef<HTMLDivElement>(null);
  const atBottom = useRef(true);
  const inputId = useId();

  useEffect(() => {
    if (atBottom.current && log.current)
      log.current.scrollTop = log.current.scrollHeight;
  }, [messages]);

  return (
    <Tabs.Root defaultValue="chat" className="conversation">
      <Tabs.List className="sidebar-tabs" aria-label="แถบข้างห้อง">
        <Tabs.Tab value="chat">
          <MessageCircle size={17} aria-hidden="true" />
          แชท
        </Tabs.Tab>
        <Tabs.Tab value="people">
          <Users size={17} aria-hidden="true" />
          คนในห้อง <span className="count-badge">{members.length}</span>
        </Tabs.Tab>
      </Tabs.List>
      <Tabs.Panel value="chat" className="chat-panel">
        <div
          className="chat-log"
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
          <p className="chat-day">วันนี้ · ห้องจำลอง</p>
          <p className="system-message">
            <ShieldIcon /> พื้นที่สำหรับเพื่อนของคุณ
            <br />
            ข้อความนี้เป็นข้อมูลตัวอย่าง
          </p>
          {messages.map((message) => (
            <article
              key={message.id}
              className={`chat-message ${message.self ? "self-message" : ""}`}
            >
              <div className="message-meta">
                <b>{message.name}</b>
                <time>{message.time}</time>
              </div>
              <p className="message-bubble">{message.text}</p>
            </article>
          ))}
        </div>
        <form
          className="chat-composer"
          onSubmit={(event) => {
            event.preventDefault();
            const result = chatSchema.safeParse(text);
            if (!result.success) {
              setError("พิมพ์ข้อความ 1–500 ตัวอักษร");
              return;
            }
            onSend(result.data);
            setText("");
            setError("");
            atBottom.current = true;
          }}
        >
          <label className="sr-only" htmlFor={inputId}>
            ข้อความแชท
          </label>
          <div className="composer-row">
            <input
              id={inputId}
              value={text}
              maxLength={500}
              onChange={(event) => setText(event.target.value)}
              placeholder="คุยกับเพื่อนสักหน่อย…"
              autoComplete="off"
            />
            <Button type="submit" size="icon" aria-label="ส่งข้อความ">
              <Send aria-hidden="true" />
            </Button>
          </div>
          <p
            className={error ? "small error-text" : "small muted"}
            role={error ? "alert" : undefined}
          >
            {error || `${text.length}/500 · ส่งในเครื่องนี้เท่านั้น`}
          </p>
        </form>
      </Tabs.Panel>
      <Tabs.Panel value="people" className="people-panel">
        <p className="small muted">อยู่ด้วยกัน {members.length}/5 คน</p>
        <ul className="member-list">
          {members.map((member) => (
            <li key={member.id}>
              <span className={`avatar ${member.color}`}>
                {Array.from(member.name)[0]}
              </span>
              <div className="member-name">
                <b>
                  {member.name}
                  {member.id === "self" ? " (คุณ)" : ""}
                </b>
                <span className="small muted">
                  {member.canPlay ? "พร้อมรับชม" : "ดูไม่ได้ · คุยในแชทได้"}
                </span>
              </div>
              {member.host && (
                <Crown className="accent" size={16} aria-label="เจ้าของห้อง" />
              )}
              {!member.canPlay && (
                <AlertTriangle
                  className="accent"
                  size={18}
                  aria-label={`${member.name} ดูไม่ได้`}
                />
              )}
            </li>
          ))}
        </ul>
        <div className="notice small">
          ดูไม่ได้ก็ไม่ต้องออกจากห้อง เลือกโหมดแชทอย่างเดียวเพื่ออยู่คุยกับเพื่อนได้
        </div>
      </Tabs.Panel>
    </Tabs.Root>
  );
}

function ShieldIcon() {
  return <span className="status-dot" aria-hidden="true" />;
}

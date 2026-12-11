"use client";

import { Tabs } from "@base-ui/react/tabs";
import {
  FileVideo,
  Link2,
  LockKeyhole,
  Upload,
  SquarePlay,
} from "lucide-react";
import { useRef, useState } from "react";

import { Button } from "@/components/ui/button";
import { Modal } from "@/components/ui/modal";
import { previewHttpsUrl } from "@/lib/demo/model";
import type { Source } from "@/lib/player/types";

type SourceTab = "url" | "youtube" | "upload" | "external";
const sourceTabs = [
  { id: "url", label: "ลิงก์วิดีโอ", icon: Link2 },
  { id: "youtube", label: "YouTube", icon: SquarePlay },
  { id: "upload", label: "อัปโหลดไฟล์", icon: Upload },
  { id: "external", label: "บริการสตรีมมิ่ง (Netflix ฯลฯ)", icon: LockKeyhole },
] as const;

function SourceForm({
  kind,
  onLoad,
}: {
  kind: SourceTab;
  onLoad: (source: Source) => void;
}) {
  const [ref, setRef] = useState("");
  const [title, setTitle] = useState("");
  const [rights, setRights] = useState(false);
  const [file, setFile] = useState<File | null>(null);
  const [error, setError] = useState("");
  const fileInput = useRef<HTMLInputElement>(null);
  const help = {
    url: "ใช้ลิงก์ HTTPS ของไฟล์ .mp4 หรือ .webm ที่คุณมีสิทธิ์แชร์",
    youtube: "ใช้รหัสวิดีโอ 11 ตัวอักษร ตัวอย่างนี้ไม่โหลดหรือฝัง YouTube จริง",
    upload: "ไฟล์ MP4 หรือ WebM สูงสุด 50 MB · ขั้นนี้เลือกเพื่อดูหน้าตาเท่านั้น ยังไม่อัปโหลด",
    external:
      "แต่ละคนต้องมีบัญชีของตัวเอง และเว็บนี้ไม่ซิงก์ภาพอัตโนมัติ ตอนนี้รองรับเฉพาะลิงก์ Netflix",
  }[kind];

  return (
    <form
      className="form-stack"
      onSubmit={(event) => {
        event.preventDefault();
        setError("");
        if (!rights) {
          setError("กรุณายืนยันสิทธิ์ใช้งานก่อนโหลดวิดีโอ");
          return;
        }
        let source: Source;
        if (kind === "upload") {
          if (
            !file ||
            !["video/mp4", "video/webm"].includes(file.type) ||
            file.size > 50 * 1024 * 1024
          ) {
            setError("เลือกไฟล์ MP4 หรือ WebM ขนาดไม่เกิน 50 MB");
            return;
          }
          source = {
            provider: "html5",
            ref: `demo-upload/${file.name}`,
            title: title.trim() || file.name,
          };
        } else if (kind === "youtube") {
          if (!/^[A-Za-z0-9_-]{11}$/.test(ref.trim())) {
            setError("ใส่รหัสวิดีโอ YouTube 11 ตัวอักษร");
            return;
          }
          source = {
            provider: "youtube",
            ref: ref.trim(),
            title: title.trim() || "วิดีโอ YouTube ของเรา",
          };
        } else {
          const url = previewHttpsUrl(ref, kind === "external");
          if (!url) {
            setError(
              kind === "external"
                ? "ใช้ลิงก์ HTTPS ของ netflix.com เท่านั้น"
                : "ใช้ลิงก์ HTTPS ที่ไม่มีชื่อผู้ใช้หรือรหัสผ่าน",
            );
            return;
          }
          if (kind === "url" && !/\.(mp4|webm)$/i.test(new URL(url).pathname)) {
            setError("ใช้ลิงก์ไฟล์ที่ลงท้ายด้วย .mp4 หรือ .webm");
            return;
          }
          source = {
            provider: kind === "external" ? "external" : "html5",
            ref: url,
            title:
              title.trim() ||
              (kind === "external" ? "เรื่องที่เราจะดูด้วยกัน" : "วิดีโอของเรา"),
          };
        }
        onLoad(source);
      }}
    >
      <div className={kind === "external" ? "notice" : "source-help"}>
        {help}
      </div>
      <label htmlFor={`source-title-${kind}`}>
        ชื่อเรื่อง <span className="muted small">(ไม่บังคับ)</span>
      </label>
      <input
        id={`source-title-${kind}`}
        value={title}
        onChange={(event) => setTitle(event.target.value)}
        maxLength={120}
        placeholder="ตั้งชื่อเรื่องสำหรับคืนนี้"
      />
      {kind === "upload" ? (
        <div className="upload-box">
          <FileVideo aria-hidden="true" size={30} />
          <label htmlFor="source-file">
            {file ? file.name : "เลือกไฟล์วิดีโอของคุณ"}
          </label>
          <input
            ref={fileInput}
            id="source-file"
            type="file"
            accept="video/mp4,video/webm"
            onChange={(event) => setFile(event.target.files?.[0] ?? null)}
          />
          {file && (
            <Button
              type="button"
              variant="ghost"
              onClick={() => {
                setFile(null);
                if (fileInput.current) fileInput.current.value = "";
              }}
            >
              ยกเลิกการเลือกไฟล์
            </Button>
          )}
        </div>
      ) : (
        <>
          <label htmlFor={`source-ref-${kind}`}>
            {kind === "youtube" ? "รหัสวิดีโอ YouTube" : "ลิงก์วิดีโอ"}
          </label>
          <input
            id={`source-ref-${kind}`}
            value={ref}
            onChange={(event) => setRef(event.target.value)}
            maxLength={2048}
            placeholder={
              kind === "youtube"
                ? "เช่น aqz-KE-bpKQ"
                : kind === "external"
                  ? "https://www.netflix.com/title/…"
                  : "https://example.com/video.mp4"
            }
            autoComplete="off"
            spellCheck={false}
          />
        </>
      )}
      <label className="checkbox-label">
        <input
          type="checkbox"
          checked={rights}
          onChange={(event) => setRights(event.target.checked)}
        />
        <span>
          {kind === "external"
            ? "ฉันมีสิทธิ์รับชม และเข้าใจว่าทุกคนต้องใช้บัญชีของตัวเอง"
            : "ฉันยืนยันว่ามีสิทธิ์ใช้งานและแชร์เนื้อหานี้กับคนในห้อง"}
        </span>
      </label>
      <p className="error-text form-error" role="alert">
        {error}
      </p>
      <Button type="submit" className="full-width">
        โหลดวิดีโอ
      </Button>
      <p className="small muted">แสดงตัวอย่างในเครื่องนี้เท่านั้น ไม่ส่งไฟล์หรือลิงก์ให้ผู้อื่น</p>
    </form>
  );
}

export function SourceDialog({
  open,
  onOpenChange,
  onLoad,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onLoad: (source: Source) => void;
}) {
  return (
    <Modal
      open={open}
      onOpenChange={onOpenChange}
      title="คืนนี้ดูอะไรกันดี?"
      description="เลือกแหล่งวิดีโอที่ทุกคนเข้าถึงได้ · ตัวอย่าง UI ยังไม่เล่นวิดีโอจริง"
    >
      <Tabs.Root defaultValue="url">
        <Tabs.List className="source-tabs" aria-label="แหล่งวิดีโอ">
          {sourceTabs.map(({ id, label, icon: Icon }) => (
            <Tabs.Tab key={id} value={id}>
              <Icon aria-hidden="true" size={16} />
              {label}
            </Tabs.Tab>
          ))}
        </Tabs.List>
        {sourceTabs.map(({ id }) => (
          <Tabs.Panel key={id} value={id}>
            <SourceForm
              kind={id}
              onLoad={(source) => {
                onLoad(source);
                onOpenChange(false);
              }}
            />
          </Tabs.Panel>
        ))}
      </Tabs.Root>
    </Modal>
  );
}

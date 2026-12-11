"use client";

import { Tabs } from "@base-ui/react/tabs";
import { useId, useRef, useState, useEffect } from "react";
import {
  FileVideo,
  Link2,
  SquarePlay,
  Upload,
  LockKeyhole,
} from "lucide-react";
import { Modal } from "@/components/ui/modal";
import { Button } from "@/components/ui/button";
import { classify, type ClassifiedLink } from "@/lib/source/classify";
import { sourceMessages } from "@/lib/source/messages";
import { probeVideo } from "@/lib/source/probe";
import { directVideoUrl } from "@/lib/player/html5-source";
import type { Source } from "@/lib/player/types";
import { YouTubeDisclosure } from "./youtube-consent";
import { YouTubePreview } from "./youtube-preview";
import type { SourceMenu } from "@/lib/source/sections";

const menus = [
  {
    value: "url",
    label: "ลิงก์อื่น ๆ",
    icon: Link2,
    help: "วางลิงก์ไฟล์วิดีโอหรือ HLS ระบบตรวจชนิดให้เอง ไม่ดึงวิดีโอที่ซ่อนอยู่ในหน้าเว็บ",
  },
  {
    value: "youtube",
    label: "YouTube",
    icon: SquarePlay,
    help: "ใช้ลิงก์ watch, youtu.be, embed หรือ shorts · เล่นผ่านตัวเล่นทางการของ YouTube",
  },
  {
    value: "external",
    label: "Netflix",
    icon: LockKeyhole,
    help: "แต่ละคนใช้บัญชีของตัวเอง · เปิดเว็บต้นทาง ไม่ฝังหรือควบคุม Netflix · เพิ่มใน Step 7c",
  },
  {
    value: "upload",
    label: "อัปโหลดไฟล์",
    icon: Upload,
    help: "ไฟล์ MP4 หรือ WebM สูงสุด 50 MB · ยังไม่เปิดอัปโหลดจริงในขั้นนี้",
  },
] as const;
const labels: Record<ClassifiedLink["kind"], string> = {
  youtube: "YouTube",
  hls: "HLS",
  html5: "ไฟล์วิดีโอ",
  external: "Netflix",
  unknown_media: "ลิงก์ไม่ระบุชนิดไฟล์",
  webpage: "หน้าเว็บ",
  invalid: "ลิงก์ไม่ถูกต้อง",
};

function SourcePicker({
  demo,
  canLoad,
  onLoad,
  onClose,
  initialMenu,
  initialUrl,
  initialTitle,
  showMenuTabs,
}: {
  demo: boolean;
  canLoad: boolean;
  onLoad: (source: Source, startAt?: number) => Promise<boolean>;
  onClose: () => void;
  initialMenu: SourceMenu;
  initialUrl: string;
  initialTitle: string;
  showMenuTabs: boolean;
}) {
  const [menu, setMenu] = useState<string>(initialMenu);
  const [url, setUrl] = useState(initialUrl);
  const [title, setTitle] = useState(initialTitle);
  const [rights, setRights] = useState(false);
  const [youtubeConsent, setYoutubeConsent] = useState(false);
  const previewEpoch = useRef(0);
  const [preview, setPreview] = useState<{
    videoId: string;
    startAt?: number;
    key: number;
  } | null>(null);
  const [playable, setPlayable] = useState(false);
  const [result, setResult] = useState<{
    label: string;
    source: Source | null;
  } | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [info, setInfo] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const pending = useRef<AbortController | null>(null);
  const id = useId();
  useEffect(
    () => () => {
      pending.current?.abort();
    },
    [],
  );
  function invalidate() {
    previewEpoch.current++;
    pending.current?.abort();
    pending.current = null;
    setBusy(false);
    setResult(null);
    setError("");
    setInfo("");
    setPreview(null);
    setPlayable(false);
  }
  async function check() {
    invalidate();
    const link = classify(url);
    setResult({ label: labels[link.kind], source: null });
    if (link.kind === "invalid") {
      setError(link.reason);
      return;
    }
    if (link.kind === "webpage") {
      setError(sourceMessages.webpage);
      return;
    }
    if (!rights) {
      setError("ยืนยันสิทธิ์ก่อนตรวจวิดีโอกับต้นทาง ระบบจะเปิดลิงก์จากเบราว์เซอร์ของคุณ");
      return;
    }
    if (link.kind === "youtube") {
      setInfo(
        `ตรวจพบ YouTube${link.startAt === undefined ? "" : ` · เริ่มที่ ${link.startAt} วินาที`} · ${demo ? "ตัวอย่าง UI เท่านั้น" : "กดเล่นตัวอย่างก่อนโหลดเข้าห้อง"}`,
      );
      if (demo)
        setResult({
          label: "YouTube · ตัวอย่าง",
          source: { provider: "youtube", ref: link.videoId },
        });
      else if (!youtubeConsent) setError("ยอมรับนโยบาย YouTube ก่อนเปิดตัวอย่าง");
      else {
        setPreview({ ...link, key: previewEpoch.current });
        setResult({
          label: "YouTube",
          source: { provider: "youtube", ref: link.videoId },
        });
      }
      return;
    }
    if (link.kind === "external") {
      setInfo(
        demo
          ? "ตัวอย่าง UI เท่านั้น ไม่เปิด Netflix จริง"
          : "ตรวจพบ Netflix · รอเปิดใช้งานใน Step 7c",
      );
      if (demo)
        setResult({
          label: "Netflix · ตัวอย่าง",
          source: { provider: "external", ref: link.url },
        });
      return;
    }
    if (link.kind === "hls") {
      setInfo(
        "ตรวจพบ HLS · รอ adapter ใน Step 7d ยังไม่เรียก playlist หรือโหลดสตรีม",
      );
      return;
    }
    let ref: string;
    try {
      ref = directVideoUrl(link.url);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : sourceMessages.webpage);
      return;
    }
    if (demo) {
      if (link.kind === "unknown_media") {
        setInfo("ต้องตรวจ metadata ในห้องจริง · ห้องจำลองไม่ติดต่อเว็บต้นทาง");
        return;
      }
      setResult({
        label: "ไฟล์วิดีโอ · ตัวอย่าง ยังไม่ตรวจต้นทาง",
        source: { provider: "html5", ref },
      });
      return;
    }
    const request = new AbortController();
    pending.current = request;
    setBusy(true);
    try {
      const media = await probeVideo(ref, request.signal);
      if (request.signal.aborted) return;
      if (!Number.isFinite(media.duration)) {
        setError(sourceMessages.live);
        return;
      }
      setResult({
        label: "ไฟล์วิดีโอ · ตรวจ metadata ผ่านแล้ว",
        source: { provider: "html5", ref: media.url },
      });
      setInfo(
        "พร้อมโหลดเข้าห้อง · แต่ละคนต้องเข้าถึงไฟล์ได้เอง ผลตรวจนี้ไม่รับประกันการเล่นบนทุกเครื่อง",
      );
    } catch (cause) {
      if (!request.signal.aborted)
        setError(
          cause instanceof Error ? cause.message : sourceMessages.upstream,
        );
    } finally {
      if (!request.signal.aborted) setBusy(false);
    }
  }
  return (
    <Tabs.Root
      value={menu}
      onValueChange={(value) => {
        invalidate();
        setMenu(String(value));
      }}
    >
      {showMenuTabs ? (
        <>
          <Tabs.List className="source-tabs" aria-label="แหล่งวิดีโอ">
            {menus.map(({ value, label, icon: Icon }) => (
              <Tabs.Tab value={value} key={value}>
                <Icon size={16} aria-hidden="true" />
                {label}
              </Tabs.Tab>
            ))}
          </Tabs.List>
          {menus.map(({ value, help }) => (
            <Tabs.Panel key={value} value={value}>
              <p className="source-help">{help}</p>
            </Tabs.Panel>
          ))}
        </>
      ) : (
        <p className="source-help">
          {menus.find(({ value }) => value === menu)?.help}
        </p>
      )}
      <form
        className="form-stack"
        onSubmit={async (event) => {
          event.preventDefault();
          if (busy || !canLoad) return;
          if (!rights) {
            setError("กรุณายืนยันสิทธิ์ใช้งานก่อนโหลดเข้าห้อง");
            return;
          }
          let source = result?.source;
          if (
            menu === "upload" &&
            demo &&
            file &&
            ["video/mp4", "video/webm"].includes(file.type) &&
            file.size <= 50 * 1024 * 1024
          )
            source = {
              provider: "html5",
              ref: `demo-upload/${file.name}`,
              title: file.name,
            };
          if (!source) {
            setError("กดตรวจลิงก์ให้ผ่านก่อนโหลดเข้าห้อง");
            return;
          }
          if (
            !demo &&
            source.provider === "youtube" &&
            (!youtubeConsent || !playable)
          )
            return;
          const request = new AbortController();
          pending.current = request;
          setBusy(true);
          try {
            const applied = await onLoad(
              {
                ...source,
                ...(title.trim() ? { title: title.trim() } : {}),
              },
              preview?.startAt,
            );
            if (request.signal.aborted) return;
            if (applied) onClose();
            else setError("บันทึกไม่สำเร็จ ตรวจสอบสถานะห้องและสิทธิ์ก่อนลองอีกครั้ง");
          } catch {
            if (!request.signal.aborted) setError("โหลดเข้าห้องไม่สำเร็จ ลองอีกครั้ง");
          } finally {
            if (!request.signal.aborted) setBusy(false);
          }
        }}
      >
        {menu === "upload" ? (
          <div className="upload-box">
            <FileVideo size={30} aria-hidden="true" />
            {demo ? (
              <>
                <label htmlFor={`${id}-file`}>เลือกไฟล์วิดีโอของคุณ (ตัวอย่าง)</label>
                <input
                  id={`${id}-file`}
                  type="file"
                  accept="video/mp4,video/webm"
                  onChange={(event) => {
                    invalidate();
                    setFile(event.target.files?.[0] ?? null);
                  }}
                />
              </>
            ) : (
              <p>ยังไม่เปิดอัปโหลดจริง · ใช้ลิงก์ไฟล์วิดีโอที่มีสิทธิ์แชร์ได้ก่อน</p>
            )}
          </div>
        ) : (
          <>
            <label htmlFor={`${id}-url`}>วางลิงก์วิดีโอ</label>
            <input
              id={`${id}-url`}
              type="text"
              inputMode="url"
              value={url}
              maxLength={4096}
              placeholder="https://…"
              autoComplete="off"
              spellCheck={false}
              onChange={(event) => {
                invalidate();
                setUrl(event.target.value);
              }}
            />
          </>
        )}
        <label htmlFor={`${id}-title`}>ชื่อวิดีโอ (ไม่บังคับ)</label>
        <input
          id={`${id}-title`}
          value={title}
          maxLength={120}
          onChange={(event) => setTitle(event.target.value)}
        />
        <label className="checkbox-label">
          <input
            type="checkbox"
            checked={rights}
            onChange={(event) => {
              invalidate();
              setRights(event.target.checked);
            }}
          />
          ฉันมีสิทธิ์ใช้งานและแชร์วิดีโอนี้กับสมาชิกในห้อง
        </label>
        <p className="small muted">
          {demo
            ? "ห้องจำลอง: ไม่ probe ไม่ส่งลิงก์ไปต้นทาง"
            : "การตรวจลิงก์ติดต่อโฮสต์จากเบราว์เซอร์ของคุณโดยตรง ผู้ให้บริการอาจเห็น IP · ไม่ scrape หรือ proxy"}
        </p>
        {!demo &&
          menu !== "upload" &&
          (menu === "youtube" || classify(url).kind === "youtube") && (
            <>
              <YouTubeDisclosure />
              <label className="checkbox-label">
                <input
                  type="checkbox"
                  checked={youtubeConsent}
                  onChange={(event) => {
                    invalidate();
                    setYoutubeConsent(event.target.checked);
                  }}
                />
                ฉันยอมรับเงื่อนไขและอนุญาตการเชื่อมต่อ YouTube เมื่อตรวจพบลิงก์ YouTube
              </label>
            </>
          )}
        {menu !== "upload" && (
          <Button
            type="button"
            variant="outline"
            disabled={busy || !canLoad || !url.trim()}
            onClick={() => {
              void check();
            }}
          >
            {busy ? "กำลังตรวจ/บันทึก…" : "ตรวจลิงก์"}
          </Button>
        )}
        <div role="status">
          {result && <p>ตรวจพบ: {result.label}</p>}
          {info && <p className="small muted">{info}</p>}
        </div>
        {preview && (
          <YouTubePreview
            key={preview.key}
            videoId={preview.videoId}
            onPlayable={setPlayable}
          />
        )}
        {error && (
          <p className="error-text" role="alert">
            {error}
          </p>
        )}
        <Button
          type="submit"
          disabled={
            busy ||
            !canLoad ||
            !rights ||
            (!demo && result?.source?.provider === "youtube" && !playable) ||
            (menu === "upload" ? !demo || !file : !result?.source)
          }
        >
          โหลดเข้าห้อง
        </Button>
      </form>
    </Tabs.Root>
  );
}

export function LinkSourceDialog({
  open,
  onOpenChange,
  onLoad,
  canLoad = true,
  demo = false,
  initialMenu = "url",
  initialUrl = "",
  initialTitle = "",
  showMenuTabs = true,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onLoad: (source: Source, startAt?: number) => Promise<boolean>;
  canLoad?: boolean;
  demo?: boolean;
  initialMenu?: SourceMenu;
  initialUrl?: string;
  initialTitle?: string;
  showMenuTabs?: boolean;
}) {
  return (
    <Modal
      open={open}
      onOpenChange={onOpenChange}
      title="คืนนี้ดูอะไรกันดี?"
      description="วางลิงก์ครั้งเดียว ระบบตรวจชนิดให้ · ตรวจให้ผ่านก่อนโหลดเข้าห้อง"
    >
      {open && (
        <SourcePicker
          key={`${initialMenu}:${initialUrl}:${initialTitle}`}
          demo={demo}
          canLoad={canLoad}
          onLoad={onLoad}
          onClose={() => onOpenChange(false)}
          initialMenu={initialMenu}
          initialUrl={initialUrl}
          initialTitle={initialTitle}
          showMenuTabs={showMenuTabs}
        />
      )}
    </Modal>
  );
}

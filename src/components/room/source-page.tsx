"use client";
import Image from "next/image";
import { useEffect, useRef, useState } from "react";
import {
  Search,
  SquarePlay,
  Link2,
  LockKeyhole,
  Upload,
  ArrowRight,
  LoaderCircle,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { useRoomSource } from "./room-source-context";
import { YouTubeDisclosure } from "@/components/video-source/youtube-consent";
import {
  youtubeQuery,
  youtubeResults,
  youtubeThumbnail,
  type YouTubeResult,
} from "@/lib/youtube/contracts";
import { ensureSession } from "@/lib/supabase/browser";
import type { SourceSection } from "@/lib/source/sections";
import styles from "./source-pages.module.css";

function YouTubeSearch() {
  const { roomId, canLoad, openSource } = useRoomSource();
  const [configured, setConfigured] = useState<boolean | null>(null);
  const [consent, setConsent] = useState(false);
  const [query, setQuery] = useState("");
  const [items, setItems] = useState<YouTubeResult[]>([]);
  const [busy, setBusy] = useState(false);
  const [searched, setSearched] = useState(false);
  const [error, setError] = useState("");
  const pending = useRef<AbortController | null>(null);
  useEffect(() => {
    const abort = new AbortController();
    void fetch("/api/youtube/config", {
      cache: "no-store",
      signal: AbortSignal.any([abort.signal, AbortSignal.timeout(10_000)]),
    })
      .then((response) => response.json() as Promise<unknown>)
      .then((value) => {
        if (!abort.signal.aborted)
          setConfigured(
            typeof value === "object" &&
              value !== null &&
              "configured" in value &&
              value.configured === true,
          );
      })
      .catch(() => {
        if (!abort.signal.aborted) setConfigured(false);
      });
    return () => {
      abort.abort();
      pending.current?.abort();
    };
  }, []);
  function invalidate() {
    pending.current?.abort();
    pending.current = null;
    setBusy(false);
    setItems([]);
    setSearched(false);
    setError("");
  }
  return (
    <section
      aria-labelledby="youtube-search-title"
      className={styles.searchSection}
    >
      <h3 id="youtube-search-title">
        <Search size={18} aria-hidden="true" />
        ค้นหาวิดีโอหรือเพลง
      </h3>
      {configured === false && (
        <p className={styles.notice} role="status">
          ยังไม่เปิดค้นหาในเว็บ · ผู้ดูแลต้องตั้ง YOUTUBE_API_KEY ก่อน
          คุณยังวางลิงก์ด้านบนได้ตามปกติ
        </p>
      )}
      {configured === null && (
        <p className="small muted" role="status">
          กำลังตรวจการค้นหา…
        </p>
      )}
      <YouTubeDisclosure />
      <label className={`checkbox-label ${styles.searchConsent}`}>
        <input
          type="checkbox"
          checked={consent}
          disabled={!canLoad || configured !== true}
          onChange={(event) => {
            invalidate();
            setConsent(event.target.checked);
          }}
        />
        ยอมรับนโยบายและอนุญาตส่งคำค้นไป YouTube / Google รวมถึงโหลดรูปปก
      </label>
      <form
        className={styles.searchForm}
        onSubmit={async (event) => {
          event.preventDefault();
          if (busy || !canLoad || !consent || configured !== true) return;
          invalidate();
          const parsed = youtubeQuery.safeParse(query);
          if (!parsed.success) {
            setError(parsed.error.issues[0]?.message ?? "คำค้นไม่ถูกต้อง");
            return;
          }
          const abort = new AbortController();
          pending.current = abort;
          setBusy(true);
          try {
            const session = await ensureSession();
            if (abort.signal.aborted) return;
            const response = await fetch(
              `/api/youtube/search?${new URLSearchParams({ roomId, q: parsed.data })}`,
              {
                headers: { Authorization: `Bearer ${session.access_token}` },
                cache: "no-store",
                signal: AbortSignal.any([
                  abort.signal,
                  AbortSignal.timeout(15_000),
                ]),
              },
            );
            const body: unknown = await response.json();
            if (abort.signal.aborted) return;
            if (!response.ok)
              throw new Error(
                typeof body === "object" &&
                  body !== null &&
                  "error" in body &&
                  typeof body.error === "string"
                  ? body.error
                  : "ค้นหาไม่สำเร็จ",
              );
            const results = youtubeResults.safeParse(body);
            if (!results.success) throw new Error("ข้อมูลค้นหาไม่ถูกต้อง");
            setItems(results.data.items);
            setSearched(true);
          } catch (cause) {
            if (!abort.signal.aborted)
              setError(
                cause instanceof Error &&
                  ["AbortError", "TimeoutError"].includes(cause.name)
                  ? "ค้นหาหมดเวลารอ กรุณาลองใหม่"
                  : cause instanceof Error
                    ? cause.message
                    : "ค้นหาไม่สำเร็จ",
              );
          } finally {
            if (!abort.signal.aborted) setBusy(false);
          }
        }}
      >
        <label htmlFor="youtube-query">ค้นหาใน YouTube</label>
        <div className={styles.inputRow}>
          <input
            id="youtube-query"
            value={query}
            maxLength={100}
            autoComplete="off"
            disabled={!canLoad || configured !== true}
            placeholder="ชื่อเพลง วิดีโอ หรือช่องที่อยากดู"
            onChange={(event) => {
              invalidate();
              setQuery(event.target.value);
            }}
          />
          <Button
            type="submit"
            disabled={
              busy ||
              !canLoad ||
              !consent ||
              configured !== true ||
              !query.trim()
            }
          >
            {busy ? (
              <LoaderCircle
                className="animate-spin motion-reduce:animate-none"
                size={17}
                aria-hidden="true"
              />
            ) : (
              <Search size={17} aria-hidden="true" />
            )}
            ค้นหา
          </Button>
        </div>
      </form>
      {error && (
        <p className="error-text" role="alert">
          {error}
        </p>
      )}
      {searched && (
        <p className="small muted" role="status">
          {items.length
            ? `พบ ${items.length} วิดีโอ · เลือกเพื่อเล่นตัวอย่างก่อนโหลดเข้าห้อง`
            : "ไม่พบวิดีโอ ลองเปลี่ยนคำค้นหรือวางลิงก์แทน"}
        </p>
      )}
      <ul className={styles.results} aria-label="ผลค้นหา YouTube">
        {items.map((item) => (
          <li key={item.videoId} className={styles.result}>
            <a
              href={`https://www.youtube.com/watch?v=${item.videoId}`}
              target="_blank"
              rel="noopener"
              aria-label={`เปิด ${item.title} บน YouTube`}
            >
              <Image
                src={youtubeThumbnail(item.videoId)}
                alt=""
                width={320}
                height={180}
                unoptimized
              />
            </a>
            <div>
              <h4>
                <a
                  href={`https://www.youtube.com/watch?v=${item.videoId}`}
                  target="_blank"
                  rel="noopener"
                >
                  {item.title}
                </a>
              </h4>
              <p className="small muted">{item.channel} · YouTube</p>
              <Button
                size="sm"
                variant="outline"
                disabled={!canLoad}
                onClick={() =>
                  openSource(
                    `https://www.youtube.com/watch?v=${item.videoId}`,
                    item.title,
                  )
                }
              >
                เลือกวิดีโอ
                <ArrowRight size={15} aria-hidden="true" />
              </Button>
            </div>
          </li>
        ))}
      </ul>
    </section>
  );
}

export function SourcePage({ section }: { section: SourceSection }) {
  const { canLoad, openSource } = useRoomSource();
  const [url, setUrl] = useState("");
  if (section === "netflix" || section === "uploads") {
    const netflix = section === "netflix";
    const Icon = netflix ? LockKeyhole : Upload;
    return (
      <section
        className={styles.panel}
        aria-label={netflix ? "หน้า Netflix" : "หน้าอัปโหลดไฟล์"}
      >
        <span className={styles.pageIcon}>
          <Icon size={24} aria-hidden="true" />
        </span>
        <h2>{netflix ? "Netflix" : "อัปโหลดไฟล์"}</h2>
        <p>เมนูนี้ยังไม่เปิดใช้งาน</p>
        <p className="small muted">
          {netflix
            ? "แต่ละคนต้องใช้บัญชีและสิทธิ์ของตนเอง · เราไม่ฝัง ดึงสตรีม หรือข้ามข้อจำกัดของ Netflix"
            : "ยังไม่มีการส่งไฟล์หรือใช้พื้นที่ Storage จากหน้านี้ · ใช้เมนูลิงก์อื่น ๆ สำหรับไฟล์วิดีโอที่แชร์ได้"}
        </p>
        <p className={styles.notice}>
          การเปิดเมนูนี้ไม่เปลี่ยนวิดีโอที่กำลังเล่น ทั้งห้องยังดูและคุยต่อได้ตามปกติ
        </p>
      </section>
    );
  }
  const youtube = section === "youtube";
  const Icon = youtube ? SquarePlay : Link2;
  return (
    <section
      className={styles.panel}
      aria-label={youtube ? "หน้า YouTube" : "หน้าลิงก์อื่น ๆ"}
    >
      <div className={styles.panelHeading}>
        <span
          className={`${styles.pageIcon} ${youtube ? styles.youtubeIcon : ""}`}
        >
          <Icon size={25} aria-hidden="true" />
        </span>
        <div>
          <p className="eyebrow">เลือกเรื่องถัดไปของห้อง</p>
          <h2>{youtube ? "YouTube" : "ลิงก์วิดีโออื่น ๆ"}</h2>
        </div>
      </div>
      <p className="small muted">
        {youtube
          ? "วางลิงก์วิดีโอหรือค้นหาสิ่งที่อยากดู แล้วเล่นตัวอย่างก่อนเริ่มพร้อมกัน"
          : "วางลิงก์ไฟล์วิดีโอโดยตรง ระบบตรวจชนิดอัตโนมัติ · ไม่ดึงวิดีโอที่ซ่อนอยู่ในหน้าเว็บ"}
      </p>
      {!canLoad && (
        <p className={styles.notice} role="status">
          รอเจ้าของห้องหรือผู้มีสิทธิ์ควบคุมเลือกวิดีโอ · คุณยังรับชมและใช้แชทได้
        </p>
      )}
      <form
        className={styles.linkForm}
        onSubmit={(event) => {
          event.preventDefault();
          if (canLoad && url.trim()) openSource(url);
        }}
      >
        <label htmlFor="source-page-link">
          {youtube ? "วางลิงก์ YouTube" : "วางลิงก์ไฟล์วิดีโอ"}
        </label>
        <div className={styles.inputRow}>
          <input
            id="source-page-link"
            type="text"
            inputMode="url"
            autoComplete="off"
            spellCheck={false}
            maxLength={4096}
            value={url}
            disabled={!canLoad}
            onChange={(event) => setUrl(event.target.value)}
            placeholder={
              youtube
                ? "https://www.youtube.com/watch?v=…"
                : "https://…/movie.mp4"
            }
          />
          <Button type="submit" disabled={!canLoad || !url.trim()}>
            เตรียมวิดีโอ
            <ArrowRight size={17} aria-hidden="true" />
          </Button>
        </div>
      </form>
      <p className="small muted">
        เมนูช่วยจัดหน้าเท่านั้น ชนิดจริงตรวจจากลิงก์ ·
        การเลือกเมนูหรือกรอกลิงก์ยังไม่เปลี่ยนวิดีโอของห้อง
      </p>
      {youtube ? (
        <YouTubeSearch />
      ) : (
        <p className={styles.notice}>
          รองรับไฟล์ HTML5 ที่ตรวจ metadata ผ่าน · HLS ยังไม่เปิดในรุ่นนี้ ไม่ proxy
          สตรีมและไม่ข้ามสิทธิ์ต้นทาง
        </p>
      )}
    </section>
  );
}

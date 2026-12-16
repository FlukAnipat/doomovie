"use client";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import type { z } from "zod";
import { Clock3, Music2, Trophy, Users, RefreshCw } from "lucide-react";
import { AccountGate } from "./account-gate";
import { Button } from "@/components/ui/button";
import { Modal } from "@/components/ui/modal";
import {
  statisticsRpc,
  statisticsSchema,
  preferencesSchema,
  parseMemberStatistics,
  usageTime,
  levelProgress,
} from "@/lib/account/statistics";
import styles from "./statistics.module.css";
import { StatisticsAvatar, useStatisticsPhotos } from "./statistics-avatar";
import { cosmeticClass } from "./cosmetic-style";

/** Legacy bookmarks still work; normal entry opens in-place from ProfileButton. */
export function MemberStatistics() {
  const router = useRouter();
  return (
    <AccountGate next="/statistics">
      {() => (
        <MemberStatisticsDialog onClose={() => router.replace("/lobby")} />
      )}
    </AccountGate>
  );
}
export function MemberStatisticsDialog({ onClose }: { onClose: () => void }) {
  return (
    <Modal
      open
      title="สถิติสมาชิก"
      description="เวลาใช้แอปและกิจกรรมเพลงสะสม · เรียงตามเวลาใช้งาน"
      className={styles.dialog}
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      <StatisticsContent />
    </Modal>
  );
}
function StatisticsContent() {
  const [data, setData] = useState<z.infer<typeof statisticsSchema> | null>(
    null,
  );
  const [offset, setOffset] = useState(0);
  const [retry, setRetry] = useState(0);
  const [error, setError] = useState("");
  const [genre, setGenre] = useState<string | null>(null);
  const [artist, setArtist] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [notice, setNotice] = useState("");
  const photos = useStatisticsPhotos(data?.items);
  useEffect(() => {
    const abort = new AbortController();
    let busy = false;
    async function load() {
      if (busy || abort.signal.aborted) return;
      busy = true;
      try {
        const result = parseMemberStatistics(
          await statisticsRpc(
            "member_statistics",
            { p_offset: offset },
            AbortSignal.any([abort.signal, AbortSignal.timeout(8000)]),
          ),
        );
        if (!abort.signal.aborted) {
          setData(result);
          setError("");
        }
      } catch (cause) {
        if (!abort.signal.aborted) {
          setData(null);
          setError(cause instanceof Error ? cause.message : "โหลดสถิติไม่สำเร็จ");
        }
      } finally {
        busy = false;
      }
    }
    void load();
    const refresh = () => {
      if (!document.hidden) void load();
    };
    const timer = window.setInterval(refresh, 15000);
    window.addEventListener("focus", refresh);
    return () => {
      abort.abort();
      window.clearInterval(timer);
      window.removeEventListener("focus", refresh);
    };
  }, [offset, retry]);
  async function save() {
    if (saving || !data?.preferences) return;
    setSaving(true);
    setNotice("");
    try {
      const args = preferencesSchema.parse({
        p_genre: genre ?? data.preferences.genre,
        p_artist: artist ?? data.preferences.artist,
      });
      await statisticsRpc(
        "save_music_preferences",
        args,
        AbortSignal.timeout(8000),
      );
      setNotice("บันทึกความชอบแล้ว");
      setRetry((value) => value + 1);
    } catch {
      setNotice("บันทึกไม่สำเร็จ ตรวจข้อมูลแล้วลองใหม่");
    } finally {
      setSaving(false);
    }
  }
  function move(next: number) {
    setData(null);
    setOffset(next);
  }
  return (
    <div className={styles.content}>
      {error ? (
        <div role="alert" className={styles.empty}>
          <p>{error}</p>
          <Button
            variant="outline"
            onClick={() => setRetry((value) => value + 1)}
          >
            <RefreshCw size={16} aria-hidden="true" />
            โหลดสถิติใหม่
          </Button>
        </div>
      ) : !data ? (
        <p role="status" className={styles.empty}>
          กำลังโหลดสถิติ…
        </p>
      ) : (
        <>
          <div className={styles.summary}>
            <div>
              <Users size={22} aria-hidden="true" />
              <span>
                สมาชิกทั้งหมด
                <strong>{data.total.toLocaleString("th-TH")} คน</strong>
              </span>
            </div>
            <div>
              <Trophy size={22} aria-hidden="true" />
              <span>
                อันดับตามเวลาใช้แอป<strong>สะสมตั้งแต่เริ่มนับ</strong>
              </span>
            </div>
          </div>
          <section aria-label="สถิติการใช้งานสมาชิก" className={styles.members}>
            {data.total === 0 && <p className={styles.empty}>ยังไม่มีสถิติสมาชิก</p>}
            <ol start={offset + 1} className={styles.list}>
              {data.items.map((item, index) => (
                <li
                  key={`${offset}:${index}`}
                  className={`${styles.member} ${item.self ? styles.self : ""}`}
                  data-rank={offset + index + 1}
                >
                  <span
                    className={`${styles.rank} ${offset + index < 3 ? styles.podium : ""}`}
                    aria-label={`อันดับ ${offset + index + 1}`}
                  >
                    {offset + index + 1}
                  </span>
                  <div className={styles.profileVisual}>
                    <StatisticsAvatar
                      name={item.displayName}
                      photo={
                        item.presentation?.avatarPath
                          ? (photos[item.presentation.avatarPath] ?? "")
                          : ""
                      }
                      frame={item.presentation?.frame}
                    />
                    {item.presentation && (
                      <span className={styles.level}>
                        Lv. {item.presentation.level}
                      </span>
                    )}
                  </div>
                  <div className={styles.memberBody}>
                    <div className={styles.memberHeading}>
                      <h3
                        className={`${styles.memberName} ${cosmeticClass("color", item.presentation?.color)} ${cosmeticClass("effect", item.presentation?.effect)}`}
                        data-color={item.presentation?.color ?? "none"}
                        data-effect={item.presentation?.effect ?? "none"}
                      >
                        {item.displayName}
                      </h3>
                      {item.self && <span className={styles.you}>คุณ</span>}
                    </div>
                    {item.presentation && (
                      <MemberLevelProgress
                        presentation={item.presentation}
                        name={item.displayName}
                      />
                    )}
                    <div className={styles.metrics}>
                      <span>
                        <Clock3 size={14} aria-hidden="true" />
                        {usageTime(item.seconds)}
                      </span>
                      <span>
                        <Music2 size={14} aria-hidden="true" />
                        {item.songs.toLocaleString("th-TH")} เพลง
                      </span>
                    </div>
                    <div className={styles.tastes}>
                      <span>แนวเพลง: {item.genre || "ยังไม่ระบุ"}</span>
                      <span>ศิลปินที่ชอบ: {item.artist || "ยังไม่ระบุ"}</span>
                    </div>
                    {item.topSong && (
                      <p className={styles.topSong}>
                        เล่นจบบ่อย:{" "}
                        <a
                          href={`https://www.youtube.com/watch?v=${item.topSong.videoId}`}
                          target="_blank"
                          rel="noopener noreferrer"
                        >
                          {item.topSong.title || "ดูวิดีโอบน YouTube"}
                        </a>
                        <span> · {item.topSong.days} วัน</span>
                      </p>
                    )}
                  </div>
                </li>
              ))}
            </ol>
          </section>
          <nav className={styles.pagination} aria-label="หน้าสถิติสมาชิก">
            <Button
              size="sm"
              variant="outline"
              disabled={offset === 0}
              onClick={() => move(Math.max(0, offset - 25))}
            >
              ก่อนหน้า
            </Button>
            <span>หน้า {Math.floor(offset / 25) + 1}</span>
            <Button
              size="sm"
              variant="outline"
              disabled={offset + 25 >= data.total || offset >= 100000}
              onClick={() => move(offset + 25)}
            >
              ถัดไป
            </Button>
          </nav>
          <details className={styles.note}>
            <summary>ข้อมูลนี้นับอย่างไร?</summary>
            <p>
              เริ่มนับหลังเปิดระบบ ไม่ย้อนหลัง · เวลาแสดงหน้าแอปโดยประมาณ ไม่ใช่เวลาฟัง
              และไม่รวมซ่อนแท็บ
            </p>
            <p>
              เพลงนับเมื่อห้องเล่นจบ ไม่รวมกดข้ามหรือเพลงซ้ำในวันเดียวกัน ·
              เพลงที่เล่นจบบ่อยเรียงตามจำนวนวันที่มีบันทึก ไม่ยืนยันว่าได้ยินเสียงจริง
            </p>
            <p>
              แนวเพลงและศิลปินที่ชอบเป็นข้อมูลที่สมาชิกระบุเอง ไม่ใช่การวิเคราะห์ศิลปินที่ฟังบ่อย
            </p>
          </details>
          {data.preferences ? (
            <details className={styles.preferences}>
              <summary>แก้ไขความชอบของฉัน</summary>
              <form
                onSubmit={(event) => {
                  event.preventDefault();
                  void save();
                }}
              >
                <p>ข้อมูลที่คุณระบุเอง แสดงให้สมาชิกเห็น เว้นว่างเพื่อลบข้อมูลได้</p>
                <label>
                  แนวเพลงที่ชอบ
                  <input
                    value={genre ?? data.preferences.genre}
                    maxLength={40}
                    onChange={(event) => setGenre(event.target.value)}
                    placeholder="เช่น ป๊อป / ร็อก"
                  />
                </label>
                <label>
                  ศิลปินที่ชอบ
                  <input
                    value={artist ?? data.preferences.artist}
                    maxLength={80}
                    onChange={(event) => setArtist(event.target.value)}
                  />
                </label>
                <Button type="submit" disabled={saving}>
                  {saving ? "กำลังบันทึก…" : "บันทึกความชอบ"}
                </Button>
                {notice && <p role="status">{notice}</p>}
              </form>
            </details>
          ) : (
            <p className={styles.legacy}>
              ระบบสถิติรุ่นนี้ยังไม่ส่งข้อมูลความชอบส่วนตัว จึงยังแก้ไขจากหน้านี้ไม่ได้
            </p>
          )}
        </>
      )}
    </div>
  );
}

function MemberLevelProgress({
  presentation,
  name,
}: {
  presentation: NonNullable<
    z.infer<typeof statisticsSchema>["items"][number]["presentation"]
  >;
  name: string;
}) {
  const progress = levelProgress(presentation);
  if (!progress) return null;
  return (
    <div className={styles.xpProgress}>
      <div className={styles.xpLabels}>
        <span>
          {progress.max
            ? "ระดับสูงสุดแล้ว"
            : `${progress.earned.toLocaleString("th-TH")} / ${progress.required.toLocaleString("th-TH")} XP`}
        </span>
        {!progress.max && (
          <span>
            อีก {progress.remaining.toLocaleString("th-TH")} XP → Lv.{" "}
            {presentation.level + 1}
          </span>
        )}
      </div>
      <div
        role="progressbar"
        aria-label={`ความคืบหน้าระดับของ ${name}`}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={Math.round(progress.percent)}
        aria-valuetext={
          progress.max
            ? "ระดับสูงสุด"
            : `${progress.earned} จาก ${progress.required} XP`
        }
        className={styles.xpTrack}
      >
        <span style={{ width: `${progress.percent}%` }} />
      </div>
    </div>
  );
}

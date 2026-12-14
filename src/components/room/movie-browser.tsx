"use client";
import Image from "next/image";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import {
  Film,
  Search,
  ArrowLeft,
  ArrowRight,
  LoaderCircle,
  Clapperboard,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { ensureSession } from "@/lib/supabase/browser";
import {
  movieQuery,
  movieSearchResult,
  movieDetail,
  type MovieCard,
  type MovieDetail,
  movieTrailerQuery,
} from "@/lib/omdb/contracts";
import { useRoomSource } from "./room-source-context";
import styles from "./movie-browser.module.css";

function Poster({ movie }: { movie: MovieCard }) {
  const [failed, setFailed] = useState(false);
  return movie.poster && !failed ? (
    <Image
      src={movie.poster}
      alt={`โปสเตอร์ ${movie.title}`}
      width={120}
      height={180}
      unoptimized
      referrerPolicy="no-referrer"
      onError={() => setFailed(true)}
    />
  ) : (
    <span className={styles.placeholder} aria-label="ไม่มีโปสเตอร์">
      <Film aria-hidden="true" />
    </span>
  );
}

export function MovieBrowser() {
  const { roomId, canQueue: connected } = useRoomSource();
  const roomPath = usePathname().split("/").slice(0, 3).join("/");
  const [query, setQuery] = useState("Batman");
  const [submitted, setSubmitted] = useState("");
  const [items, setItems] = useState<MovieCard[]>([]);
  const [page, setPage] = useState(1);
  const [total, setTotal] = useState(0);
  const [searched, setSearched] = useState(false);
  const [movie, setMovie] = useState<MovieDetail | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const pending = useRef<AbortController | null>(null);
  const detailTitle = useRef<HTMLHeadingElement>(null);
  const initialRoom = useRef<string | null>(null);
  useEffect(() => () => pending.current?.abort(), []);
  useEffect(() => {
    if (movie) detailTitle.current?.focus();
  }, [movie]);
  const load = useCallback(
    async (input: { q: string; page: number } | { id: string }) => {
      if (!connected) return;
      pending.current?.abort();
      const abort = new AbortController();
      pending.current = abort;
      setBusy(true);
      setError("");
      try {
        const session = await ensureSession();
        if (abort.signal.aborted) return;
        const params = new URLSearchParams({
          roomId,
          ...("id" in input
            ? { id: input.id }
            : { q: input.q, page: String(input.page) }),
        });
        const response = await fetch(`/api/omdb?${params}`, {
          headers: { Authorization: `Bearer ${session.access_token}` },
          cache: "no-store",
          signal: AbortSignal.any([abort.signal, AbortSignal.timeout(12000)]),
        });
        const body: unknown = await response.json();
        if (abort.signal.aborted) return;
        if (!response.ok) {
          const error =
            typeof body === "object" &&
            body &&
            "error" in body &&
            typeof body.error === "string"
              ? body.error
              : "โหลดข้อมูลหนังไม่สำเร็จ";
          throw new Error(error);
        }
        if ("id" in input) setMovie(movieDetail.parse(body));
        else {
          const result = movieSearchResult.parse(body);
          setItems(result.items);
          setTotal(result.total);
          setPage(result.page);
          setSubmitted(input.q);
          setSearched(true);
          setMovie(null);
        }
      } catch (cause) {
        if (!abort.signal.aborted)
          setError(
            cause instanceof Error && !("issues" in cause)
              ? cause.message
              : "ข้อมูลหนังไม่ถูกต้อง กรุณาลองใหม่",
          );
      } finally {
        if (!abort.signal.aborted) setBusy(false);
      }
    },
    [connected, roomId],
  );
  useEffect(() => {
    let cancelled = false;
    void Promise.resolve().then(() => {
      if (cancelled || !connected || initialRoom.current === roomId) return;
      initialRoom.current = roomId;
      void load({ q: "Batman", page: 1 });
    });
    return () => {
      cancelled = true;
    };
  }, [connected, load, roomId]);
  const trailerLink = (item: MovieCard) =>
    `${roomPath}/youtube?${new URLSearchParams({ q: movieTrailerQuery(item) })}`;
  return (
    <section className={styles.panel} aria-label="ข้อมูลหนัง" aria-busy={busy}>
      <div className={styles.heading}>
        <Film size={20} aria-hidden="true" />
        <div>
          <h2>เลือกหนัง ดูตัวอย่าง</h2>
          <p>โปสเตอร์และเรื่องย่อจาก OMDb · ค้นหา Trailer ผ่าน YouTube</p>
        </div>
      </div>
      <form
        className={styles.search}
        onSubmit={(event) => {
          event.preventDefault();
          const parsed = movieQuery.safeParse(query);
          if (!parsed.success) {
            setError("กรอกชื่อหนัง 2–100 ตัวอักษร");
            return;
          }
          void load({ q: parsed.data, page: 1 });
        }}
      >
        <label htmlFor="movie-search" className="sr-only">
          ค้นหาชื่อหนังหรือซีรีส์
        </label>
        <input
          id="movie-search"
          value={query}
          maxLength={100}
          placeholder="ชื่อหนังหรือซีรีส์ เช่น Batman"
          onChange={(event) => setQuery(event.target.value)}
          disabled={!connected}
        />
        <Button
          type="submit"
          size="icon"
          disabled={!connected || busy}
          aria-label="ค้นหาข้อมูลหนัง"
        >
          <Search size={18} aria-hidden="true" />
        </Button>
      </form>
      <div className={styles.collections} aria-label="เลือกชุดหนังตัวอย่าง">
        {["Batman", "Interstellar", "Harry Potter"].map((title) => (
          <Button
            key={title}
            size="sm"
            variant="ghost"
            aria-pressed={submitted === title}
            disabled={!connected || busy}
            onClick={() => {
              setQuery(title);
              void load({ q: title, page: 1 });
            }}
          >
            {title}
          </Button>
        ))}
      </div>
      {!connected && <p role="status">รอเชื่อมต่อห้องก่อนค้นหาข้อมูลหนัง</p>}
      {error && (
        <p className={styles.error} role="alert">
          {error}
        </p>
      )}
      {busy && (
        <p className={styles.loading} role="status">
          <LoaderCircle size={18} aria-hidden="true" /> กำลังโหลดข้อมูลหนัง…
        </p>
      )}
      <div className={styles.content}>
        {movie ? (
          <article className={styles.detail}>
            <Button
              variant="ghost"
              size="sm"
              onClick={() => {
                pending.current?.abort();
                setBusy(false);
                setMovie(null);
                setError("");
              }}
            >
              <ArrowLeft size={16} aria-hidden="true" /> กลับผลค้นหา
            </Button>
            <div className={styles.hero}>
              <Poster key={movie.id} movie={movie} />
              <div>
                <h3 tabIndex={-1} ref={detailTitle}>
                  {movie.title}
                </h3>
                <p>
                  {[movie.year, movie.runtime, movie.rated]
                    .filter(Boolean)
                    .join(" · ")}
                </p>
                <p>{movie.genre || "ไม่ระบุแนวเรื่อง"}</p>
                <strong>IMDb {movie.rating || "ไม่มีคะแนน"}</strong>
              </div>
            </div>
            <Link
              className={styles.trailer}
              href={trailerLink(movie)}
              scroll={false}
            >
              <Clapperboard size={17} aria-hidden="true" /> ค้นหา Trailer บน
              YouTube
            </Link>
            <p className={styles.trailerHint}>
              เลือกคลิปเองก่อนเข้าคิว · ผลค้นหาอาจไม่ใช่ช่องทางการ · ไม่มีหนังเต็มให้เล่น
            </p>
            <h4>เรื่องย่อ</h4>
            <p className={styles.plot}>{movie.plot || "ยังไม่มีเรื่องย่อ"}</p>
            <dl>
              <dt>ผู้กำกับ</dt>
              <dd>{movie.director || "ไม่ระบุ"}</dd>
              <dt>นักแสดง</dt>
              <dd>{movie.actors || "ไม่ระบุ"}</dd>
              <dt>ภาษา</dt>
              <dd>{movie.language || "ไม่ระบุ"}</dd>
              <dt>ประเทศ</dt>
              <dd>{movie.country || "ไม่ระบุ"}</dd>
            </dl>
            {movie.ratings.length > 0 && (
              <ul className={styles.ratings}>
                {movie.ratings.map((rating, index) => (
                  <li key={`${rating.source}-${index}`}>
                    <span>{rating.source}</span>
                    <strong>{rating.value}</strong>
                  </li>
                ))}
              </ul>
            )}
            <a
              href={`https://www.imdb.com/title/${movie.id}/`}
              target="_blank"
              rel="noopener noreferrer"
            >
              ดูข้อมูลเรื่องนี้บน IMDb ↗
            </a>
          </article>
        ) : (
          <>
            {searched ? (
              <p className={styles.summary}>
                พบ {total.toLocaleString()} เรื่อง · หน้า {page}
              </p>
            ) : (
              <p className={styles.empty}>
                ค้นหาชื่อหนังเพื่อดูโปสเตอร์ เรื่องย่อ นักแสดง และคะแนน
                <br />
                เลือกชุดหนังด้านบน หรือค้นหาด้วยชื่อภาษาอังกฤษเพื่อผลที่ตรงขึ้น
              </p>
            )}
            {searched && !items.length && (
              <p className={styles.empty}>ไม่พบเรื่องที่ค้น ลองเปลี่ยนชื่อหนัง</p>
            )}
            <ul className={styles.results}>
              {items.map((item) => (
                <li key={item.id}>
                  <Poster key={item.id} movie={item} />
                  <div>
                    <h3>{item.title}</h3>
                    <p>
                      {item.year || "ไม่ระบุปี"} ·{" "}
                      {item.type === "movie"
                        ? "ภาพยนตร์"
                        : item.type === "series"
                          ? "ซีรีส์"
                          : "ตอน"}
                    </p>
                    <Button
                      size="sm"
                      variant="outline"
                      disabled={busy || !connected}
                      onClick={() => void load({ id: item.id })}
                      aria-label={`ดูรายละเอียด ${item.title}`}
                    >
                      ดูรายละเอียด <ArrowRight size={14} aria-hidden="true" />
                    </Button>
                    <Link
                      className={styles.trailer}
                      href={trailerLink(item)}
                      scroll={false}
                      aria-label={`ค้นหา Trailer ${item.title}`}
                    >
                      <Clapperboard size={15} aria-hidden="true" /> Trailer
                    </Link>
                  </div>
                </li>
              ))}
            </ul>
            {total > 10 && (
              <nav className={styles.pagination} aria-label="หน้าผลค้นหาหนัง">
                <Button
                  size="sm"
                  variant="outline"
                  disabled={busy || !connected || page <= 1}
                  onClick={() => void load({ q: submitted, page: page - 1 })}
                >
                  ก่อนหน้า
                </Button>
                <span>
                  {page} / {Math.min(100, Math.ceil(total / 10))}
                </span>
                <Button
                  size="sm"
                  variant="outline"
                  disabled={
                    busy ||
                    !connected ||
                    page >= Math.min(100, Math.ceil(total / 10))
                  }
                  onClick={() => void load({ q: submitted, page: page + 1 })}
                >
                  ถัดไป
                </Button>
              </nav>
            )}
          </>
        )}
      </div>
      <footer className={styles.attribution}>
        <a
          href="https://www.omdbapi.com/"
          target="_blank"
          rel="noopener noreferrer"
        >
          ข้อมูลและโปสเตอร์: OMDb
        </a>
        {" · "}
        <a
          href="https://creativecommons.org/licenses/by-nc/4.0/"
          target="_blank"
          rel="noopener noreferrer"
        >
          CC BY-NC 4.0
        </a>
        <span>
          โปสเตอร์โหลดจากผู้ให้บริการภาพเมื่อเปิดรายการ · ข้อมูลอาจเป็นภาษาอังกฤษหรือไม่ครบ
        </span>
      </footer>
    </section>
  );
}

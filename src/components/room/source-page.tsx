"use client";
import Image from "next/image";
import { useSearchParams } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import {
  Search,
  SquarePlay,
  Link2,
  LockKeyhole,
  Upload,
  ArrowRight,
  LoaderCircle,
  Flame,
  ListMusic,
  Heart,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { useRoomSource } from "./room-source-context";
import { YouTubeDisclosure } from "@/components/video-source/youtube-consent";
import {
  youtubeQuery,
  youtubeResults,
  youtubeThumbnail,
  youtubeDuration,
  youtubeViews,
  mergeYouTubeResults,
  type YouTubeResult,
} from "@/lib/youtube/contracts";
import { playbackTime } from "./playback-controls";
import { ensureSession } from "@/lib/supabase/browser";
import type { SourceSection } from "@/lib/source/sections";
import styles from "./source-pages.module.css";
import {
  videoFavoriteLibrary,
  createFavoriteCollection,
  renameFavoriteCollection,
  setFavoriteCollection,
  type FavoriteLibrary,
} from "@/lib/account/favorites";
import { FavoriteCollectionMenu } from "./favorite-collection-menu";
import { FavoriteCollectionEditor } from "./favorite-collection-editor";

function YouTubeSearch() {
  const searchParams = useSearchParams();
  const requested = youtubeQuery.safeParse(searchParams.get("q"));
  const initialQuery = requested.success ? requested.data : "";
  const { roomId, canQueue: canLoad, enqueue } = useRoomSource();
  const [configured, setConfigured] = useState<boolean | null>(null);
  const [query, setQuery] = useState(initialQuery);
  const [items, setItems] = useState<YouTubeResult[]>([]);
  const [nextPage, setNextPage] = useState<string | null>(null);
  const loadedPages = useRef(new Set<string>());
  const [busy, setBusy] = useState(false);
  const [searched, setSearched] = useState(false);
  const [mode, setMode] = useState<"popular" | "search">("popular");
  const [error, setError] = useState("");
  const [favorites, setFavorites] = useState<YouTubeResult[] | null>(null);
  const [library, setLibrary] = useState<
    Pick<FavoriteLibrary, "collections" | "members">
  >({ collections: [], members: [] });
  const [collectionFilter, setCollectionFilter] = useState("all");
  const [editingCollections, setEditingCollections] = useState(false);
  const applyLibrary = useCallback((value: FavoriteLibrary) => {
    setFavorites(value.items);
    setLibrary({ collections: value.collections, members: value.members });
  }, []);
  const [favoriteView, setFavoriteView] = useState(false);
  const [favoriteBusy, setFavoriteBusy] = useState(false);
  const [favoriteError, setFavoriteError] = useState("");
  function editCollections() {
    setFavoriteError("");
    setEditingCollections(true);
  }
  const favoriteRequest = useRef(0);
  const favoriteSaving = useRef(false);
  const loadFavorites = useCallback(async () => {
    if (favoriteSaving.current) return;
    const own = ++favoriteRequest.current;
    try {
      const result = await videoFavoriteLibrary();
      if (own === favoriteRequest.current) {
        applyLibrary(result);
        setFavoriteError("");
      }
    } catch {
      if (own === favoriteRequest.current) setFavorites(null);
    }
  }, [applyLibrary]);
  useEffect(() => {
    let active = true;
    void Promise.resolve().then(() => {
      if (active) void loadFavorites();
    });
    const refresh = () => {
      void loadFavorites();
    };
    window.addEventListener("focus", refresh);
    return () => {
      active = false;
      window.removeEventListener("focus", refresh);
    };
  }, [loadFavorites]);
  async function favorite(item: YouTubeResult) {
    if (!favorites || favoriteSaving.current) return;
    favoriteRequest.current++;
    favoriteSaving.current = true;
    setFavoriteBusy(true);
    setFavoriteError("");
    try {
      applyLibrary(
        await videoFavoriteLibrary(
          item,
          !favorites.some((entry) => entry.videoId === item.videoId),
        ),
      );
    } catch (error) {
      setFavoriteError(
        error instanceof Error ? error.message : "บันทึกรายการโปรดไม่สำเร็จ",
      );
    } finally {
      favoriteSaving.current = false;
      setFavoriteBusy(false);
    }
  }
  async function collectionAction(action: () => Promise<FavoriteLibrary>) {
    if (favoriteSaving.current || favorites === null) return false;
    favoriteRequest.current++;
    favoriteSaving.current = true;
    setFavoriteBusy(true);
    setFavoriteError("");
    try {
      applyLibrary(await action());
      return true;
    } catch (cause) {
      setFavoriteError(
        cause instanceof Error ? cause.message : "บันทึกหมวดไม่สำเร็จ",
      );
      return false;
    } finally {
      favoriteSaving.current = false;
      setFavoriteBusy(false);
    }
  }
  const visibleItems = favoriteView
    ? (favorites ?? []).filter(
        (item) =>
          collectionFilter === "all" ||
          (collectionFilter === "unfiled"
            ? !library.members.some((entry) => entry.videoId === item.videoId)
            : library.members.some(
                (entry) =>
                  entry.videoId === item.videoId &&
                  entry.collectionId === collectionFilter,
              )),
      )
    : items;
  const pending = useRef<AbortController | null>(null);
  const results = useRef<HTMLUListElement>(null);
  const searchTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const composing = useRef(false);
  const automaticRoom = useRef<string | null>(null);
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
      if (searchTimer.current) clearTimeout(searchTimer.current);
    };
  }, []);
  const invalidate = useCallback(() => {
    if (searchTimer.current) clearTimeout(searchTimer.current);
    searchTimer.current = null;
    pending.current?.abort();
    pending.current = null;
    setBusy(false);
    // Cancel the old request and its pagination, but keep the rendered list
    // until the latest query succeeds. Typing must not collapse the page.
    setNextPage(null);
    loadedPages.current.clear();
    setError("");
  }, []);
  const load = useCallback(
    async (next: "popular" | "search", input = query, pageToken?: string) => {
      if (!canLoad || configured !== true) return;
      if (pageToken) {
        if (pending.current || loadedPages.current.has(pageToken)) return;
        setError("");
      } else invalidate();
      setFavoriteView(false);
      const parsed = youtubeQuery.safeParse(input);
      if (next === "search" && !parsed.success) {
        setError(parsed.error.issues[0]?.message ?? "คำค้นไม่ถูกต้อง");
        return;
      }
      const abort = new AbortController();
      pending.current = abort;
      setBusy(true);
      try {
        const session = await ensureSession();
        if (abort.signal.aborted) return;
        const params = new URLSearchParams({
          roomId,
          ...(pageToken ? { pageToken } : {}),
          ...(next === "popular"
            ? { mode: "popular" }
            : { q: parsed.success ? parsed.data : "" }),
        });
        const response = await fetch(`/api/youtube/search?${params}`, {
          headers: { Authorization: `Bearer ${session.access_token}` },
          cache: "no-store",
          signal: AbortSignal.any([abort.signal, AbortSignal.timeout(15_000)]),
        });
        const body: unknown = await response.json();
        if (abort.signal.aborted) return;
        if (!response.ok)
          throw new Error(
            typeof body === "object" &&
              body !== null &&
              "error" in body &&
              typeof body.error === "string"
              ? body.error
              : "โหลดรายการไม่สำเร็จ",
          );
        const result = youtubeResults.safeParse(body);
        if (!result.success) throw new Error("ข้อมูล YouTube ไม่ถูกต้อง");
        setMode(next);
        if (!pageToken && results.current) results.current.scrollTop = 0;
        if (pageToken) loadedPages.current.add(pageToken);
        const following = result.data.nextPageToken;
        setNextPage(
          following && !loadedPages.current.has(following) ? following : null,
        );
        setItems((previous) =>
          mergeYouTubeResults(pageToken ? previous : [], result.data.items),
        );
        setSearched(true);
      } catch (cause) {
        if (!abort.signal.aborted)
          setError(
            cause instanceof Error &&
              ["AbortError", "TimeoutError"].includes(cause.name)
              ? "หมดเวลารอ กรุณาลองใหม่"
              : cause instanceof Error
                ? cause.message
                : "โหลดรายการไม่สำเร็จ",
          );
      } finally {
        if (!abort.signal.aborted) {
          setBusy(false);
          if (pending.current === abort) pending.current = null;
        }
      }
    },
    [canLoad, configured, invalidate, query, roomId],
  );
  useEffect(() => {
    // One initial request per mounted room browser, not per keystroke/player tick.
    let cancelled = false;
    void Promise.resolve().then(() => {
      if (
        cancelled ||
        !canLoad ||
        configured !== true ||
        automaticRoom.current === `${roomId}:${initialQuery}`
      )
        return;
      automaticRoom.current = `${roomId}:${initialQuery}`;
      if (initialQuery) {
        setQuery(initialQuery);
        void load("search", initialQuery);
      } else void load("popular");
    });
    return () => {
      cancelled = true;
    };
  }, [canLoad, configured, initialQuery, load, roomId]);
  function searchWhileTyping(value: string) {
    setFavoriteView(false);
    invalidate();
    setQuery(value);
    if (composing.current || !canLoad || configured !== true) return;
    if (value.trim() && !youtubeQuery.safeParse(value).success) return;
    searchTimer.current = setTimeout(() => {
      void load(value.trim() ? "search" : "popular", value);
    }, 500);
  }
  return (
    <section
      aria-labelledby="youtube-search-title"
      className={styles.searchSection}
    >
      <h3 id="youtube-search-title" className="sr-only">
        ค้นหาวิดีโอหรือเพลง
      </h3>
      <form
        className={styles.searchForm}
        onSubmit={(event) => {
          event.preventDefault();
          if (!composing.current && !busy) void load("search");
        }}
      >
        <label className="sr-only" htmlFor="youtube-query">
          ค้นหาใน YouTube
        </label>
        <div className={styles.inputRow}>
          <input
            id="youtube-query"
            value={query}
            maxLength={100}
            autoComplete="off"
            disabled={!canLoad || configured !== true}
            placeholder="ค้นหาเพลง ศิลปิน หรือชื่อวิดีโอใน YouTube"
            onChange={(event) => searchWhileTyping(event.target.value)}
            onCompositionStart={() => {
              composing.current = true;
              invalidate();
            }}
            onCompositionEnd={(event) => {
              composing.current = false;
              searchWhileTyping(event.currentTarget.value);
            }}
          />
          <Button
            type="submit"
            aria-label="ค้นหา"
            disabled={busy || !canLoad || configured !== true || !query.trim()}
          >
            <Search size={18} aria-hidden="true" />
            <span className="sr-only">ค้นหา</span>
          </Button>
        </div>
      </form>
      <p className={styles.resultCount}>
        ค้นหาเพลง ศิลปิน หรือวิดีโอทั่วโลก · สูงสุดครั้งละ 50 รายการ · โหลดเพิ่มได้
      </p>
      <div className={styles.browseTools}>
        <Button
          size="sm"
          variant={mode === "popular" ? "outline" : "ghost"}
          aria-pressed={!favoriteView && mode === "popular"}
          disabled={!canLoad || configured !== true || busy}
          onClick={() => {
            void load("popular");
          }}
        >
          <Flame size={15} aria-hidden="true" />
          เพลงยอดนิยมไทย
        </Button>
        <Button
          size="sm"
          variant={favoriteView ? "outline" : "ghost"}
          aria-pressed={favoriteView}
          onClick={() => {
            invalidate();
            setFavoriteView(true);
            void loadFavorites();
          }}
        >
          <Heart size={15} aria-hidden="true" />
          รายการโปรดของฉัน
        </Button>
        <span>
          <ListMusic size={14} aria-hidden="true" />
          ค้นหาผ่าน YouTube
        </span>
      </div>
      {favoriteView && (
        <div className={styles.collectionTools}>
          <label className={styles.collectionFilter}>
            หมวดรายการโปรด
            <select
              aria-label="หมวดรายการโปรด"
              value={collectionFilter}
              onChange={(event) => setCollectionFilter(event.target.value)}
            >
              <option value="all">ทั้งหมด</option>
              <option value="unfiled">ยังไม่จัดหมวด</option>
              {library.collections.map((collection) => (
                <option key={collection.id} value={collection.id}>
                  {collection.name}
                </option>
              ))}
            </select>
          </label>
          <Button
            variant="ghost"
            size="sm"
            disabled={
              favorites === null || favoriteBusy || !library.collections.length
            }
            onClick={editCollections}
          >
            แก้ไขชื่อหมวด
          </Button>
        </div>
      )}
      {editingCollections && (
        <FavoriteCollectionEditor
          collections={library.collections}
          initialId={collectionFilter}
          busy={favoriteBusy}
          error={favoriteError}
          onClose={() => setEditingCollections(false)}
          onRename={(id, name, expected) =>
            collectionAction(() => renameFavoriteCollection(id, name, expected))
          }
        />
      )}
      {configured === false && !favoriteView && (
        <p className={styles.notice} role="status">
          การค้นหายังไม่พร้อม คุณยังวางลิงก์ YouTube ด้านล่างได้ตามปกติ
        </p>
      )}
      {configured === null && (
        <p className="small muted" role="status">
          กำลังตรวจการค้นหา…
        </p>
      )}
      <details className={styles.policy}>
        <summary>เกี่ยวกับข้อมูลและนโยบาย YouTube</summary>
        <YouTubeDisclosure />
        <p>
          หน้านี้โหลดเพลงยอดนิยมไทยและรูปปกจาก YouTube อัตโนมัติ คำค้นจะส่งไป Google
          เมื่อหยุดพิมพ์ 0.5 วินาทีหรือกดค้นหา ไม่ใช่เพลงฮิตหรือประวัติของห้อง
        </p>
      </details>
      {error && (
        <p className="error-text" role="alert">
          {error}
        </p>
      )}
      {favoriteError && (
        <p className="error-text" role="alert">
          {favoriteError}
        </p>
      )}
      {favoriteView && favorites === null && (
        <p className={styles.notice} role="status">
          รายการโปรดยังไม่พร้อม กรุณาลองเปิดใหม่อีกครั้ง
        </p>
      )}
      {busy && !searched && (
        <p className={styles.loading} role="status">
          <LoaderCircle
            className="animate-spin motion-reduce:animate-none"
            size={18}
            aria-hidden="true"
          />
          กำลังดึงข้อมูลจาก YouTube…
        </p>
      )}
      {searched && !favoriteView && (
        <p className={styles.resultCount} role="status">
          {busy
            ? "กำลังดึงข้อมูลจาก YouTube…"
            : items.length
              ? `${mode === "popular" ? "เพลงยอดนิยมไทย" : "ผลค้นหา"} · ${items.length} วิดีโอ`
              : "ไม่พบวิดีโอ ลองเปลี่ยนคำค้นหรือวางลิงก์แทน"}
        </p>
      )}
      {favoriteView && favorites !== null && visibleItems.length === 0 && (
        <div className={styles.empty}>
          <Heart size={30} aria-hidden="true" />
          <p>
            {collectionFilter === "all"
              ? "ยังไม่มีรายการโปรด"
              : "ยังไม่มีเพลงในหมวดนี้"}
          </p>
          <span>กดหัวใจที่วิดีโอเพื่อเก็บไว้ดูหรือฟังภายหลัง</span>
        </div>
      )}
      {!favoriteView && !searched && !busy && !error && (
        <div className={styles.empty}>
          <SquarePlay size={32} aria-hidden="true" />
          <p>หาเพลงที่ใช่ แล้วเปิดไปด้วยกัน</p>
          <span>
            รายการจริงจาก YouTube จะแสดงเมื่อระบบพร้อม
            <br />
            หรือวางลิงก์เพื่อเตรียมวิดีโอได้เลย
          </span>
        </div>
      )}
      <ul
        ref={results}
        aria-busy={busy}
        className={styles.results}
        aria-label={favoriteView ? "รายการโปรดของฉัน" : "ผลค้นหา YouTube"}
      >
        {visibleItems.map((item) => {
          const duration = youtubeDuration(item.duration);
          const views = youtubeViews(item.views);
          const saved = !!favorites?.some(
            (entry) => entry.videoId === item.videoId,
          );
          return (
            <li key={item.videoId} className={styles.result}>
              <a
                className={styles.thumbnail}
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
                {duration !== null && <span>{playbackTime(duration)}</span>}
              </a>
              <div className={styles.videoInfo}>
                <h4>
                  <a
                    href={`https://www.youtube.com/watch?v=${item.videoId}`}
                    target="_blank"
                    rel="noopener"
                  >
                    {item.title}
                  </a>
                </h4>
                <p>
                  {item.channel}
                  {views !== null ? ` · ${views} วิว` : ""}
                </p>
                <span className={styles.provider}>YouTube</span>
              </div>
              <div className={styles.resultActions}>
                <div className={styles.favoriteControls}>
                  <Button
                    size="icon"
                    variant="ghost"
                    className={styles.favoriteHeart}
                    aria-pressed={saved}
                    aria-label={`${saved ? "นำออกจาก" : "บันทึก"}รายการโปรด: ${item.title}`}
                    disabled={favorites === null || favoriteBusy}
                    onClick={() => void favorite(item)}
                  >
                    <Heart
                      aria-hidden="true"
                      fill={saved ? "currentColor" : "none"}
                    />
                  </Button>
                  <FavoriteCollectionMenu
                    title={item.title}
                    videoId={item.videoId}
                    library={library}
                    disabled={favorites === null || favoriteBusy}
                    onManage={editCollections}
                    onCreate={(name) =>
                      collectionAction(() => createFavoriteCollection(name))
                    }
                    onSelect={(id, selected) =>
                      collectionAction(() =>
                        setFavoriteCollection(item, id, selected),
                      )
                    }
                  />
                </div>
                <Button
                  size="sm"
                  className={styles.choose}
                  disabled={!canLoad}
                  onClick={() =>
                    void enqueue(
                      `https://www.youtube.com/watch?v=${item.videoId}`,
                      item.title,
                    )
                  }
                >
                  + เข้าคิว
                  <ArrowRight size={14} aria-hidden="true" />
                </Button>
              </div>
            </li>
          );
        })}
      </ul>
      {!favoriteView && nextPage && items.length < 500 && (
        <Button
          variant="outline"
          className={styles.loadMore}
          disabled={busy || !canLoad || configured !== true}
          onClick={() => void load(mode, query, nextPage)}
        >
          {busy ? "กำลังโหลดเพิ่ม…" : "โหลดผลลัพธ์เพิ่ม"}
        </Button>
      )}
      {!favoriteView && items.length >= 500 && (
        <p className={styles.resultCount}>
          แสดงแล้ว 500 รายการ · เพิ่มชื่อเพลงหรือศิลปินในคำค้นเพื่อเจาะจงผลลัพธ์
        </p>
      )}
      {visibleItems.length > 0 && (
        <p className={styles.resultCount}>
          กดเข้าคิวได้ทันที · ห้องว่างเริ่มเล่นอัตโนมัติ · แชร์เฉพาะวิดีโอที่คุณมีสิทธิ์
        </p>
      )}
    </section>
  );
}

export function SourcePage({
  section,
}: {
  section: Exclude<SourceSection, "movies">;
}) {
  const {
    canLoad: canControl,
    canQueue,
    openSource,
    enqueue,
  } = useRoomSource();
  const canLoad = section === "youtube" ? canQueue : canControl;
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
  return (
    <section
      className={styles.panel}
      aria-label={youtube ? "หน้า YouTube" : "หน้าลิงก์อื่น ๆ"}
    >
      {!youtube && (
        <div className={styles.panelHeading}>
          <Link2 size={20} aria-hidden="true" />
          <h2>ลิงก์วิดีโออื่น ๆ</h2>
        </div>
      )}
      {!canLoad && (
        <p className={styles.notice} role="status">
          {youtube
            ? "รอเชื่อมต่อห้องก่อนเพิ่มคิว"
            : "รอเจ้าของห้องหรือผู้มีสิทธิ์ควบคุมเลือกวิดีโอ · คุณยังรับชมและใช้แชทได้"}
        </p>
      )}
      {youtube && <YouTubeSearch />}
      <form
        className={styles.linkForm}
        onSubmit={(event) => {
          event.preventDefault();
          if (canLoad && url.trim()) {
            if (youtube)
              void enqueue(url).then((ok) => {
                if (ok) setUrl("");
              });
            else openSource(url);
          }
        }}
      >
        <label htmlFor="source-page-link">
          <Link2 size={14} aria-hidden="true" />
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
          <Button
            size="sm"
            type="submit"
            variant="outline"
            disabled={!canLoad || !url.trim()}
          >
            {youtube ? "เข้าคิว" : "เตรียมวิดีโอ"}
            <ArrowRight size={15} aria-hidden="true" />
          </Button>
        </div>
      </form>
      {!youtube && (
        <p className={styles.notice}>
          ระบบตรวจลิงก์วิดีโอให้โดยอัตโนมัติ ใช้ได้เฉพาะไฟล์วิดีโอที่รองรับ
          ไม่ดึงวิดีโอที่ซ่อนอยู่จากหน้าเว็บอื่น
        </p>
      )}
    </section>
  );
}

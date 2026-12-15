"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import {
  SquarePlay,
  LockKeyhole,
  Link2,
  Upload,
  Film,
  MonitorUp,
} from "lucide-react";
import { sourceSection } from "@/lib/source/sections";
import { useEffect, useState } from "react";
import type { SupabaseClient } from "@supabase/supabase-js";
import { getBrowserClient } from "@/lib/supabase/browser";
import { z } from "zod";
import styles from "./source-pages.module.css";
const items = [
  { section: "youtube", label: "YouTube", Icon: SquarePlay },
  { section: "movies", label: "ข้อมูลหนัง", Icon: Film },
  { section: "netflix", label: "Netflix", Icon: LockKeyhole },
  { section: "links", label: "ลิงก์อื่น ๆ", Icon: Link2 },
  { section: "screen", label: "แชร์จอ", Icon: MonitorUp },
  { section: "uploads", label: "อัปโหลดไฟล์", Icon: Upload },
] as const;
export function SourceNavigation({ code }: { code: string }) {
  const active = sourceSection(usePathname());
  const [access, setAccess] = useState<Record<string, boolean> | null>(null);
  useEffect(() => {
    const abort = new AbortController();
    const client = getBrowserClient() as unknown as SupabaseClient;
    let refreshing = false;
    async function refresh() {
      if (refreshing || abort.signal.aborted) return;
      refreshing = true;
      try {
        const result = await client
          .rpc("my_source_access")
          .abortSignal(
            AbortSignal.any([abort.signal, AbortSignal.timeout(8000)]),
          );
        const parsed = z
          .object({
            youtube: z.boolean(),
            movies: z.boolean(),
            netflix: z.boolean(),
            links: z.boolean(),
            uploads: z.boolean(),
            screen: z.boolean(),
          })
          .safeParse(result.data);
        if (!abort.signal.aborted && !result.error && parsed.success)
          setAccess(parsed.data);
      } catch {
        // A failed refresh must never re-enable a previously locked menu.
      } finally {
        refreshing = false;
      }
    }
    void refresh();
    function onFocus() {
      void refresh();
    }
    window.addEventListener("focus", onFocus);
    const timer = window.setInterval(() => {
      if (!document.hidden) void refresh();
    }, 5000);
    return () => {
      abort.abort();
      window.clearInterval(timer);
      window.removeEventListener("focus", onFocus);
    };
  }, [code]);
  return (
    <nav className={styles.navigation} aria-label="เลือกแหล่งวิดีโอ">
      {items.map(({ section, label, Icon }) =>
        access?.[section] === false ? (
          <button
            key={section}
            type="button"
            disabled
            className={styles.locked}
            aria-label={label}
          >
            <Icon size={18} aria-hidden="true" />
            <span>{label}</span>
          </button>
        ) : (
          <Link
            key={section}
            href={`/room/${code}/${section}`}
            scroll={false}
            aria-current={active === section ? "page" : undefined}
            className={active === section ? styles.selected : undefined}
          >
            <Icon size={18} aria-hidden="true" />
            <span>{label}</span>
          </Link>
        ),
      )}
    </nav>
  );
}

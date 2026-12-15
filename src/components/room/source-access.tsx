"use client";
import {
  createContext,
  useContext,
  useEffect,
  useState,
  type ReactNode,
} from "react";
import { usePathname } from "next/navigation";
import type { SupabaseClient } from "@supabase/supabase-js";
import { z } from "zod";
import { getBrowserClient } from "@/lib/supabase/browser";
import { sourceSection } from "@/lib/source/sections";
import styles from "./source-pages.module.css";

export const sourceAccessSchema = z.object({
  youtube: z.boolean(),
  movies: z.boolean(),
  netflix: z.boolean(),
  links: z.boolean(),
  uploads: z.boolean(),
  screen: z.boolean(),
});
type Access = z.infer<typeof sourceAccessSchema>;
const denied: Access = {
  youtube: false,
  movies: false,
  netflix: false,
  links: false,
  uploads: false,
  screen: false,
};
const SourceAccess = createContext({ allowed: denied, ready: false });
export function SourceAccessProvider({ children }: { children: ReactNode }) {
  const [value, setValue] = useState({ allowed: denied, ready: false });
  useEffect(() => {
    const abort = new AbortController();
    let busy = false;
    const client = getBrowserClient() as unknown as SupabaseClient;
    async function refresh() {
      if (busy || abort.signal.aborted) return;
      busy = true;
      try {
        const result = await client
          .rpc("my_source_access")
          .abortSignal(
            AbortSignal.any([abort.signal, AbortSignal.timeout(8000)]),
          );
        const parsed = sourceAccessSchema.safeParse(result.data);
        if (!abort.signal.aborted)
          setValue({
            allowed: !result.error && parsed.success ? parsed.data : denied,
            ready: true,
          });
      } catch {
        if (!abort.signal.aborted) setValue({ allowed: denied, ready: true });
      } finally {
        busy = false;
      }
    }
    void refresh();
    const focus = () => {
      if (!document.hidden) void refresh();
    };
    const changed = () => {
      setValue({ allowed: denied, ready: false });
      void refresh();
    };
    const timer = window.setInterval(focus, 5000);
    window.addEventListener("focus", focus);
    document.addEventListener("visibilitychange", focus);
    window.addEventListener("doomovie:source-access-updated", changed);
    return () => {
      abort.abort();
      window.clearInterval(timer);
      window.removeEventListener("focus", focus);
      document.removeEventListener("visibilitychange", focus);
      window.removeEventListener("doomovie:source-access-updated", changed);
    };
  }, []);
  return (
    <SourceAccess.Provider value={value}>{children}</SourceAccess.Provider>
  );
}
export const useSourceAccess = () => useContext(SourceAccess);
export function SourceAccessGate({ children }: { children: ReactNode }) {
  const section = sourceSection(usePathname());
  const { allowed, ready } = useSourceAccess();
  if (!allowed[section])
    return (
      <section className={styles.panel} aria-label="สถานะการใช้งานฟังก์ชัน">
        <p role="status" className={styles.notice}>
          {ready ? "ฟังก์ชันนี้ไม่พร้อมใช้งานชั่วคราว" : "กำลังตรวจสอบการใช้งาน…"}
        </p>
      </section>
    );
  return children;
}

"use client";
import {
  createContext,
  useContext,
  useEffect,
  useState,
  type ReactNode,
} from "react";
import { usePathname } from "next/navigation";
import { playerWindowVisible } from "@/hooks/use-player-window";
import {
  readSourceAccess,
  type EffectiveSourceAccess,
} from "@/lib/source/access";
export { sourceAccessSchema } from "@/lib/source/access";
import { sourceSection } from "@/lib/source/sections";
import styles from "./source-pages.module.css";
import { Button } from "@/components/ui/button";

const denied: EffectiveSourceAccess = {
  youtube: false,
  movies: false,
  netflix: false,
  links: false,
  uploads: false,
  screen: false,
};
const SourceAccess = createContext({
  allowed: denied,
  ready: false,
  failed: false,
  retry: () => {},
});
export function SourceAccessProvider({ children }: { children: ReactNode }) {
  const [value, setValue] = useState({
    allowed: denied,
    ready: false,
    failed: false,
  });
  const [retryVersion, setRetryVersion] = useState(0);
  useEffect(() => {
    const abort = new AbortController();
    let busy = false;
    let dirty = false;
    let verified = false;
    let version = 0;
    async function refresh() {
      if (abort.signal.aborted) return;
      if (busy) {
        dirty = true;
        return;
      }
      busy = true;
      const requestVersion = version;
      try {
        const allowed = await readSourceAccess(
          AbortSignal.any([abort.signal, AbortSignal.timeout(8000)]),
          verified,
        );
        if (!abort.signal.aborted && requestVersion === version) {
          verified = true;
          setValue({
            allowed,
            ready: true,
            failed: false,
          });
        }
      } catch {
        if (!abort.signal.aborted && requestVersion === version) {
          verified = false;
          setValue({ allowed: denied, ready: true, failed: true });
        }
      } finally {
        busy = false;
        if (dirty && !abort.signal.aborted) {
          dirty = false;
          void refresh();
        }
      }
    }
    void refresh();
    const focus = () => {
      if (!document.hidden || playerWindowVisible()) void refresh();
    };
    const changed = () => {
      version++;
      verified = false;
      setValue({ allowed: denied, ready: false, failed: false });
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
  }, [retryVersion]);
  return (
    <SourceAccess.Provider
      value={{
        ...value,
        retry: () => {
          setValue({ allowed: denied, ready: false, failed: false });
          setRetryVersion((version) => version + 1);
        },
      }}
    >
      {children}
    </SourceAccess.Provider>
  );
}
export const useSourceAccess = () => useContext(SourceAccess);
export function SourceAccessGate({ children }: { children: ReactNode }) {
  const section = sourceSection(usePathname());
  const { allowed, ready, failed, retry } = useSourceAccess();
  if (!allowed[section])
    return (
      <section className={styles.panel} aria-label="สถานะการใช้งานฟังก์ชัน">
        <p role="status" className={styles.notice}>
          {!ready
            ? "กำลังตรวจสอบการใช้งาน…"
            : failed
              ? "ตรวจสอบสถานะบริการไม่สำเร็จ กรุณาลองอีกครั้ง"
              : "ฟังก์ชันนี้ไม่พร้อมใช้งานชั่วคราว"}
        </p>
        {failed && (
          <Button size="sm" variant="outline" onClick={retry}>
            ตรวจสถานะอีกครั้ง
          </Button>
        )}
      </section>
    );
  return children;
}

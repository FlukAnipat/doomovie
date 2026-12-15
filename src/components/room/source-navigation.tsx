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
import { useSourceAccess } from "./source-access";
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
  const { allowed: access } = useSourceAccess();
  return (
    <nav className={styles.navigation} aria-label="เลือกแหล่งวิดีโอ">
      {items.map(({ section, label, Icon }) =>
        !access[section] ? (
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

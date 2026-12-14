"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { SquarePlay, LockKeyhole, Link2, Upload, Film } from "lucide-react";
import { sourceSection } from "@/lib/source/sections";
import styles from "./source-pages.module.css";
const items = [
  { section: "youtube", label: "YouTube", Icon: SquarePlay },
  { section: "movies", label: "ข้อมูลหนัง", Icon: Film },
  { section: "netflix", label: "Netflix", Icon: LockKeyhole },
  { section: "links", label: "ลิงก์อื่น ๆ", Icon: Link2 },
  { section: "uploads", label: "อัปโหลดไฟล์", Icon: Upload },
] as const;
export function SourceNavigation({ code }: { code: string }) {
  const active = sourceSection(usePathname());
  return (
    <nav className={styles.navigation} aria-label="เลือกแหล่งวิดีโอ">
      {items.map(({ section, label, Icon }) => (
        <Link
          key={section}
          href={`/room/${code}/${section}`}
          scroll={false}
          aria-current={active === section ? "page" : undefined}
          className={active === section ? styles.selected : undefined}
        >
          <Icon size={18} aria-hidden="true" />
          <span>{label}</span>
          {(section === "netflix" || section === "uploads") && (
            <small>เร็ว ๆ นี้</small>
          )}
        </Link>
      ))}
    </nav>
  );
}

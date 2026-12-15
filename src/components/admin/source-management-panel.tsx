"use client";
import { useCallback, useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { adminConsoleRpc } from "@/lib/admin/console";
import {
  sourceAccessSchema,
  sourceManagement,
  type SourceAccess,
  type ManagementSourceKey,
} from "@/lib/admin/sources";
import styles from "./admin-dashboard.module.css";
import { readSourceAccess } from "@/lib/source/access";

export function SourceManagementPanel({
  section,
}: {
  section: ManagementSourceKey;
}) {
  const [items, setItems] = useState<SourceAccess | null>(null);
  const [busy, setBusy] = useState(true);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const load = useCallback(async () => {
    setBusy(true);
    setItems(null);
    setError("");
    try {
      const result = sourceAccessSchema.safeParse(
        await adminConsoleRpc("admin_source_access"),
      );
      if (!result.success) throw new Error();
      setItems(result.data);
    } catch {
      setError("โหลดการตั้งค่าบริการไม่สำเร็จ กรุณาลองใหม่ภายหลัง");
    } finally {
      setBusy(false);
    }
  }, []);
  useEffect(() => {
    let active = true;
    void Promise.resolve().then(() => {
      if (active) void load();
    });
    return () => {
      active = false;
    };
  }, [load]);
  const item = items?.find((item) => item.key === section);
  const info = sourceManagement[section];
  async function toggle() {
    if (!item || busy) return;
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const result = sourceAccessSchema.safeParse(
        await adminConsoleRpc("save_admin_source_access", {
          p_key: item.key,
          p_revision: item.revision,
          p_locked: !item.locked,
        }),
      );
      if (!result.success) throw new Error("บันทึกไม่สำเร็จ กรุณาโหลดใหม่");
      setItems(result.data);
      try {
        const effective = await readSourceAccess(AbortSignal.timeout(8000));
        if (effective[item.key] !== item.locked) {
          setError(
            "บันทึกการตั้งค่าแล้ว แต่สถานะในห้องยังไม่ตรงกัน กรุณาโหลดการตั้งค่าบริการใหม่",
          );
          return;
        }
      } catch {
        setError("บันทึกการตั้งค่าแล้ว แต่ตรวจสถานะในห้องไม่สำเร็จ กรุณาตรวจสถานะอีกครั้ง");
        return;
      }
      setNotice(
        item.locked
          ? item.available
            ? "เปิดบริการสำหรับสมาชิกแล้ว"
            : "บันทึกให้เปิดเมื่อพัฒนาเสร็จแล้ว ตอนนี้ยังไม่รองรับการใช้งาน"
          : "ล็อกบริการแล้ว ทุกบัญชีจะใช้เมนูนี้ไม่ได้จนกว่าจะปลดล็อก",
      );
    } catch (error) {
      setItems(null);
      setError(
        error instanceof Error ? error.message : "บันทึกไม่สำเร็จ กรุณาโหลดใหม่",
      );
    } finally {
      setBusy(false);
    }
  }
  return (
    <section className={styles.card} aria-label={`จัดการ ${info.title}`}>
      <div className={styles.directoryHeading}>
        <div>
          <h2>{info.title}</h2>
          <p className={styles.subtle}>{info.description}</p>
        </div>
        <Button
          variant="outline"
          size="sm"
          disabled={busy}
          onClick={() => void load()}
        >
          โหลดการตั้งค่าบริการ
        </Button>
      </div>
      <div className={styles.settingsForm}>
        <div className={styles.toggleRow}>
          <div>
            <strong>การเปิดให้สมาชิกใช้งาน</strong>
            <small>
              {!item
                ? "ยังไม่ทราบสถานะ"
                : item.locked
                  ? "ล็อกสำหรับสมาชิก"
                  : item.available
                    ? "เปิดสำหรับสมาชิก"
                    : "ตั้งให้เปิดเมื่อพร้อม"}
            </small>
          </div>
          <Button
            disabled={busy || !item}
            variant="outline"
            onClick={() => void toggle()}
          >
            {item?.locked ? "ปลดล็อกบริการ" : "ล็อกบริการ"}
          </Button>
        </div>
        <div>
          <h3>สิ่งที่รองรับ</h3>
          <p className={styles.subtle}>{info.supported}</p>
        </div>
        <div>
          <h3>ขอบเขตการใช้งาน</h3>
          <p className={styles.subtle}>{info.boundary}</p>
        </div>
        {item && !item.available && (
          <p className={styles.notice}>
            ยังไม่พัฒนา · คุณกำหนดการเปิด–ล็อกล่วงหน้าได้ แต่ยังใช้เล่นวิดีโอจริงไม่ได้
          </p>
        )}
        {busy && <p role="status">กำลังโหลด…</p>}
        {error && (
          <p role="alert" className={styles.error}>
            {error}
          </p>
        )}
        {notice && (
          <p role="status" className={styles.success}>
            {notice}
          </p>
        )}
      </div>
    </section>
  );
}

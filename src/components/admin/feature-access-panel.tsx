"use client";
import { useCallback, useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import {
  adminConsoleRpc,
  featureAccessSchema,
  type FeatureAccess,
} from "@/lib/admin/console";
import styles from "./admin-dashboard.module.css";

const labels = {
  checkin: ["เช็กอินรายวัน", "รับรางวัลวันละครั้ง"],
  app_time: ["เวลาใช้งานเว็บ", "นับเวลาใช้งานแอป ไม่ผูกกับการดู YouTube"],
  levels: ["ระดับและประสบการณ์", "ระดับสมาชิกและรางวัลตามระดับ"],
  shop: ["ร้านค้า", "ซื้อของตกแต่งด้วยเหรียญในเว็บ"],
  inventory: ["คลังของตกแต่ง", "เลือกใช้สีชื่อ เอฟเฟกต์ และกรอบ"],
  leaderboard: ["สถิติสมาชิก", "รายชื่อ เวลาใช้แอป และกิจกรรมเพลงสะสม"],
} as const;

export function FeatureAccessPanel() {
  const [items, setItems] = useState<FeatureAccess | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    setItems(null);
    try {
      setItems(
        featureAccessSchema.parse(
          await adminConsoleRpc("admin_feature_access"),
        ),
      );
    } catch {
      setError("โหลดการเปิด–ล็อกไม่สำเร็จ กรุณาลองใหม่ภายหลัง");
    } finally {
      setLoading(false);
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
  async function save(item: FeatureAccess[number]) {
    if (saving) return;
    setSaving(true);
    setError("");
    setNotice("");
    try {
      const result = featureAccessSchema.safeParse(
        await adminConsoleRpc("save_admin_feature_access", {
          p_key: item.key,
          p_revision: item.revision,
          p_locked: !item.locked,
        }),
      );
      if (!result.success) throw new Error("บันทึกการเปิด–ล็อกไม่สำเร็จ กรุณาโหลดใหม่");
      setItems(result.data);
      setNotice(
        item.locked
          ? item.available
            ? `เปิด ${labels[item.key][0]} ให้สมาชิกแล้ว`
            : `บันทึกให้ ${labels[item.key][0]} เปิดเมื่อพัฒนาเสร็จแล้ว ตอนนี้ยังไม่เปิดบริการ`
          : `ล็อก ${labels[item.key][0]} สำหรับสมาชิกแล้ว`,
      );
    } catch (error) {
      setItems(null);
      setError(
        error instanceof Error ? error.message : "บันทึกไม่สำเร็จ กรุณาโหลดใหม่",
      );
    } finally {
      setSaving(false);
    }
  }
  return (
    <section className={styles.card} aria-label="ควบคุมภารกิจและร้านค้า">
      <div className={styles.directoryHeading}>
        <h2>ภารกิจและร้านค้า</h2>
        <Button
          variant="outline"
          size="sm"
          disabled={loading || saving}
          onClick={() => void load()}
        >
          โหลดการเปิด–ล็อก
        </Button>
      </div>
      <p className={styles.subtle}>
        กำหนดการเปิด–ล็อกได้เอง เมื่อปิดไว้ ทุกบัญชีจะใช้เมนูนั้นไม่ได้
        เวลาใช้งานเป็นเวลาที่เปิดหน้าแอป ไม่ใช่เวลาฟังเพลง และไม่ให้รางวัลจากยอดฟัง
      </p>
      {loading && <p role="status">กำลังโหลด…</p>}
      {error && (
        <p className={styles.error} role="alert">
          {error}
        </p>
      )}
      {notice && (
        <p className={styles.success} role="status">
          {notice}
        </p>
      )}
      <div className={styles.settingsForm}>
        {items?.map((item) => (
          <div key={item.key} className={styles.toggleRow}>
            <div>
              <strong>{labels[item.key][0]}</strong>
              <small>{labels[item.key][1]}</small>
              <small>
                {item.available ? "พร้อมใช้งาน" : "ยังไม่พัฒนา"} ·{" "}
                {item.locked
                  ? "ล็อกสำหรับสมาชิก"
                  : item.available
                    ? "เปิดสำหรับสมาชิก"
                    : "ตั้งให้เปิดเมื่อพร้อม"}
              </small>
            </div>
            <Button
              size="sm"
              variant="outline"
              disabled={saving}
              aria-label={`${item.locked ? "ปลดล็อก" : "ล็อก"}${labels[item.key][0]}`}
              onClick={() => void save(item)}
            >
              {item.locked ? "ปลดล็อก" : "ล็อก"}
            </Button>
          </div>
        ))}
      </div>
    </section>
  );
}

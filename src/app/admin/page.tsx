"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
import { AccountGate } from "@/components/account/account-gate";
import { Brand } from "@/components/ui/brand";
import { Button } from "@/components/ui/button";
import { profileRpc, settingsSchema } from "@/lib/account/profile";
import type { z } from "zod";
import styles from "@/components/account/profile.module.css";

function AdminSettings() {
  const [settings, setSettings] = useState<z.infer<
    typeof settingsSchema
  > | null>(null);
  const [busy, setBusy] = useState(true);
  const [message, setMessage] = useState("");
  async function load() {
    setBusy(true);
    setSettings(null);
    setMessage("");
    try {
      setSettings(settingsSchema.parse(await profileRpc("admin_settings")));
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "ตรวจสิทธิ์ไม่สำเร็จ");
    } finally {
      setBusy(false);
    }
  }
  useEffect(() => {
    let active = true;
    void Promise.resolve().then(() => {
      if (active) void load();
    });
    return () => {
      active = false;
    };
  }, []);
  async function save() {
    if (!settings || busy) return;
    setBusy(true);
    setMessage("");
    try {
      setSettings(
        settingsSchema.parse(
          await profileRpc("save_admin_settings", {
            p_revision: settings.revision,
            p_avatar_upload: settings.avatarUpload,
            p_announcement: settings.announcement,
          }),
        ),
      );
      setMessage("บันทึกแล้ว · ผู้ใช้จะได้รับค่าใหม่เมื่อเปิดโปรไฟล์อีกครั้ง");
    } catch (error) {
      setSettings(null);
      setMessage(error instanceof Error ? error.message : "บันทึกไม่สำเร็จ");
    } finally {
      setBusy(false);
    }
  }
  return (
    <main className={styles.admin}>
      <h1>ตั้งค่าผู้ดูแลระบบ</h1>
      <p className="muted">
        ตรวจ role admin ที่ฐานข้อมูลทุกครั้ง ไม่ใช้ role จากข้อมูลโปรไฟล์ที่แก้ไขเองได้
      </p>
      <div className={styles.form} aria-busy={busy}>
        {busy && <p role="status">กำลังตรวจสอบ…</p>}
        {settings && (
          <>
            <label>
              <input
                type="checkbox"
                checked={settings.avatarUpload}
                disabled={busy}
                onChange={(event) =>
                  setSettings({
                    ...settings,
                    avatarUpload: event.target.checked,
                  })
                }
              />
              เปิดให้อัปโหลดรูปโปรไฟล์
            </label>
            <label>
              ประกาศในโปรไฟล์
              <textarea
                maxLength={200}
                value={settings.announcement}
                disabled={busy}
                onChange={(event) =>
                  setSettings({ ...settings, announcement: event.target.value })
                }
              />
            </label>
            <Button disabled={busy} onClick={() => void save()}>
              บันทึกการตั้งค่า
            </Button>
            <p className="muted">
              Level / ภารกิจ / เหรียญ / ร้านค้า: ยังไม่เปิดใช้
              ไม่สามารถปลดล็อกระบบที่ยังไม่ได้พัฒนา
            </p>
          </>
        )}
        {message && <p role="alert">{message}</p>}
        {!busy && !settings && (
          <Button onClick={() => void load()}>ตรวจสิทธิ์อีกครั้ง</Button>
        )}
      </div>
    </main>
  );
}
export default function AdminPage() {
  return (
    <AccountGate next="/admin">
      {() => (
        <>
          {/* Authorization is enforced by each RPC, not this login gate. */}
          <div className="page-container">
            <header className="site-header">
              <Brand />
              <Link href="/lobby" className="text-link">
                กลับหน้าแรก
              </Link>
            </header>
            <AdminSettings />
          </div>
        </>
      )}
    </AccountGate>
  );
}

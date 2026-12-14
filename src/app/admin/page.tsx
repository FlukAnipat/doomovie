"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
import { AccountGate } from "@/components/account/account-gate";
import { Brand } from "@/components/ui/brand";
import { Button } from "@/components/ui/button";
import {
  profileRpc,
  settingsSchema,
  ProfileRpcError,
} from "@/lib/account/profile";
import type { z } from "zod";
import styles from "@/components/account/profile.module.css";

function AdminSettings({ userId }: { userId: string }) {
  const [settings, setSettings] = useState<z.infer<
    typeof settingsSchema
  > | null>(null);
  const [busy, setBusy] = useState(true);
  const [message, setMessage] = useState("");
  const [denied, setDenied] = useState(false);
  const [setupRequired, setSetupRequired] = useState(false);
  async function load() {
    setBusy(true);
    setSettings(null);
    setMessage("");
    setDenied(false);
    setSetupRequired(false);
    try {
      setSettings(settingsSchema.parse(await profileRpc("admin_settings")));
    } catch (error) {
      setDenied(error instanceof ProfileRpcError && error.code === "42501");
      setSetupRequired(
        error instanceof ProfileRpcError &&
          ["PGRST202", "42883", "42P01", "42703"].includes(error.code),
      );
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
      setDenied(error instanceof ProfileRpcError && error.code === "42501");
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
        {setupRequired && (
          <section className={styles.adminHelp} aria-label="ติดตั้งระบบ Admin">
            <h2>เซิร์ฟเวอร์ยังไม่พร้อมสำหรับระบบ Admin</h2>
            <p>
              ให้เจ้าของโปรเจกต์ตรวจการติดตั้ง migration 010 หลัง 009 บน Supabase
              โปรเจกต์เดียวกับที่เว็บใช้อยู่ แล้วโหลดหน้าใหม่
            </p>
            <code>supabase/migrations/20261214001000_admin_profiles.sql</code>
            <p>
              หากเคยติดตั้งแล้ว ไม่ควรรันซ้ำหรือรัน setup.sql ทับฐานข้อมูลเดิม ให้ตรวจ
              migration และ schema cache ก่อน
            </p>
          </section>
        )}
        {denied && (
          <section className={styles.adminHelp} aria-label="วิธีให้สิทธิ์ผู้ดูแล">
            <h2>ให้สิทธิ์จาก Supabase SQL Editor เท่านั้น</h2>
            <p>
              ติดตั้ง SQL 010 หลัง 009 ก่อน
              แล้วให้เจ้าของโปรเจกต์รันคำสั่งนี้สำหรับบัญชีที่คุณเข้าสู่ระบบอยู่ จากนั้นกดตรวจสิทธิ์อีกครั้ง
              ไม่ต้องส่งรหัสผ่านหรือคีย์ใด ๆ
            </p>
            <pre>
              <code>{`insert into private.app_admins(user_id)\nvalues ('${userId}')\non conflict (user_id) do nothing;`}</code>
            </pre>
            <p>การแก้ user_metadata หรือชื่อผู้ใช้เป็น admin ไม่ได้ให้สิทธิ์ผู้ดูแล</p>
          </section>
        )}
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
      {(user) => (
        <>
          {/* Authorization is enforced by each RPC, not this login gate. */}
          <div className="page-container">
            <header className="site-header">
              <Brand />
              <Link href="/lobby" className="text-link">
                กลับหน้าแรก
              </Link>
            </header>
            <AdminSettings userId={user.id} />
          </div>
        </>
      )}
    </AccountGate>
  );
}

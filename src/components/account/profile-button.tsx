"use client";
import Link from "next/link";
import Image from "next/image";
import { useEffect, useRef, useState } from "react";
import { ChevronDown, Coins, UserRound } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Modal } from "@/components/ui/modal";
import { getBrowserClient, ensureSession } from "@/lib/supabase/browser";
import {
  displayNameSchema,
  prepareAvatar,
  profileRpc,
  profileSchema,
  type Profile,
} from "@/lib/account/profile";
import styles from "./profile.module.css";

async function readProfile() {
  await ensureSession();
  const value = profileSchema.parse(await profileRpc("my_profile"));
  let photo = "";
  if (value.avatarPath) {
    const result = await getBrowserClient()
      .storage.from("avatars")
      .createSignedUrl(value.avatarPath, 300);
    if (!result.error) photo = result.data.signedUrl;
  }
  return { value, photo };
}

export function ProfileButton() {
  const [open, setOpen] = useState(false);
  const [profile, setProfile] = useState<Profile | null>(null);
  const [name, setName] = useState("");
  const [photo, setPhoto] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const request = useRef(0);
  useEffect(() => {
    let active = true;
    const own = ++request.current;
    void readProfile()
      .then(({ value, photo }) => {
        if (!active || own !== request.current) return;
        setProfile(value);
        setName(value.displayName);
        setPhoto(photo);
      })
      .catch(() => {
        // Keep the header usable when SQL 010 is not installed; opening it shows
        // the existing actionable setup error rather than a global room error.
      });
    return () => {
      active = false;
    };
  }, []);
  async function load() {
    const own = ++request.current;
    setBusy(true);
    setMessage("");
    setFile(null);
    try {
      const { value, photo } = await readProfile();
      if (own !== request.current) return;
      setProfile(value);
      setName(value.displayName);
      setPhoto(photo);
    } catch (error) {
      if (own !== request.current) return;
      setProfile(null);
      setPhoto("");
      setMessage(error instanceof Error ? error.message : "โหลดโปรไฟล์ไม่สำเร็จ");
    } finally {
      if (own === request.current) setBusy(false);
    }
  }
  async function save() {
    if (!profile || busy) return;
    setBusy(true);
    setMessage("");
    try {
      const valid = displayNameSchema.safeParse(name);
      if (!valid.success) throw new Error("กรอกชื่อแสดงผล 1–40 ตัวอักษร");
      const session = await ensureSession();
      let path = profile.avatarPath;
      if (file) {
        const blob = await prepareAvatar(file);
        path = `${session.user.id}/avatar.webp`;
        const result = await getBrowserClient()
          .storage.from("avatars")
          .upload(path, blob, {
            upsert: true,
            contentType: "image/webp",
            cacheControl: "0",
          });
        if (result.error)
          throw new Error("อัปโหลดไม่สำเร็จ ฟังก์ชันอาจถูกล็อก กรุณาโหลดใหม่");
      }
      setProfile(
        profileSchema.parse(
          await profileRpc("save_my_profile", {
            p_display_name: valid.data,
            p_avatar_path: path,
          }),
        ),
      );
      await load();
      setMessage("บันทึกโปรไฟล์แล้ว");
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "บันทึกไม่สำเร็จ");
    } finally {
      setBusy(false);
    }
  }
  return (
    <>
      <Button
        variant="ghost"
        className={styles.profileTrigger}
        aria-label="โปรไฟล์"
        aria-haspopup="dialog"
        aria-expanded={open}
        onClick={() => {
          setOpen(true);
          void load();
        }}
      >
        <span className={styles.triggerAvatar} aria-hidden="true">
          {photo ? (
            <Image
              unoptimized
              src={photo}
              alt=""
              width={30}
              height={30}
              onError={() => setPhoto("")}
            />
          ) : (
            <UserRound />
          )}
        </span>
        <span className={styles.triggerInfo}>
          <strong>{profile?.displayName || "โปรไฟล์"}</strong>
          <span
            className={styles.triggerStats}
            title="ระบบ Level และเหรียญยังไม่เปิดใช้งาน"
          >
            <span>Lv —</span>
            <span aria-hidden="true">·</span>
            <span className={styles.triggerCoins}>
              <Coins aria-hidden="true" /> —
            </span>
          </span>
        </span>
        <ChevronDown className={styles.triggerChevron} aria-hidden="true" />
      </Button>
      <Modal
        open={open}
        onOpenChange={(value) => {
          if (!busy) setOpen(value);
        }}
        title="โปรไฟล์ของฉัน"
        description="จัดการชื่อแสดงผลและรูปประจำตัว โดยไม่เปลี่ยนชื่อเข้าสู่ระบบ"
      >
        <div className={styles.form} aria-busy={busy}>
          {busy && <p role="status">กำลังดำเนินการ…</p>}
          {profile && (
            <>
              <div className={styles.identity}>
                {/* Signed private avatar; never a third-party user-supplied URL. */}
                {photo ? (
                  <Image
                    unoptimized
                    src={photo}
                    alt="รูปโปรไฟล์"
                    width={72}
                    height={72}
                  />
                ) : (
                  <UserRound size={48} aria-hidden="true" />
                )}
                <div>
                  <strong>{profile.displayName}</strong>
                  <p>
                    @{profile.username} ·{" "}
                    {profile.role === "admin" ? "ผู้ดูแลระบบ" : "สมาชิก"}
                  </p>
                </div>
              </div>
              {profile.announcement && (
                <p className={styles.notice}>{profile.announcement}</p>
              )}
              <label>
                ชื่อแสดงผล
                <input
                  value={name}
                  maxLength={40}
                  disabled={busy}
                  onChange={(event) => setName(event.target.value)}
                />
              </label>
              <label>
                รูปโปรไฟล์
                <input
                  type="file"
                  accept="image/jpeg,image/png,image/webp"
                  disabled={busy || !profile.avatarUpload}
                  onChange={(event) => setFile(event.target.files?.[0] ?? null)}
                />
              </label>
              <p className="muted">
                {profile.avatarUpload
                  ? "JPEG / PNG / WebP สูงสุด 5 MB · ครอปตรงกลางเป็นสี่เหลี่ยม รูปเก็บแบบส่วนตัว"
                  : "ผู้ดูแลล็อกการอัปโหลดรูปชั่วคราว"}
              </p>
              <Button disabled={busy} onClick={() => void save()}>
                บันทึกโปรไฟล์
              </Button>
              {profile.role === "admin" && (
                <Link href="/admin" className="text-link">
                  ตั้งค่าผู้ดูแลระบบ
                </Link>
              )}
              <p className="muted">
                Level · ภารกิจ · เหรียญ · ร้านค้าของตกแต่ง — ยังไม่เปิดใช้งาน
              </p>
            </>
          )}
          {message && <p role="status">{message}</p>}
          {!profile && !busy && (
            <Button onClick={() => void load()}>ลองใหม่</Button>
          )}
        </div>
      </Modal>
    </>
  );
}

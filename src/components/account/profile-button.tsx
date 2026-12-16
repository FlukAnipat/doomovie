"use client";
import Link from "next/link";
import Image from "next/image";
import { useRouter } from "next/navigation";
import { Menu } from "@base-ui/react/menu";
import { useCallback, useEffect, useId, useRef, useState } from "react";
import {
  ChevronDown,
  Coins,
  UserRound,
  Trophy,
  ListChecks,
  Sparkles,
  ShieldCheck,
  LogOut,
} from "lucide-react";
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
import {
  rewardRpc,
  rewardsSchema,
  type Rewards,
  type RewardSection,
} from "@/lib/account/rewards";
import { RewardsDialog } from "./rewards-dialog";
import { MemberStatisticsDialog } from "./member-statistics";
import { cosmeticClass as sharedCosmeticClass } from "./cosmetic-style";
import {
  statisticsRpc,
  statisticsAccessSchema,
} from "@/lib/account/statistics";

async function readProfile() {
  await ensureSession();
  const parsed = profileSchema.safeParse(await profileRpc("my_profile"));
  if (!parsed.success) throw new Error("โหลดโปรไฟล์ไม่สำเร็จ กรุณาลองใหม่ภายหลัง");
  const value = parsed.data;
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
  const fileInput = useRef<HTMLInputElement>(null);
  const fileHintId = useId();
  const fileNameId = useId();
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [logoutError, setLogoutError] = useState("");
  const [profile, setProfile] = useState<Profile | null>(null);
  const [name, setName] = useState("");
  const [photo, setPhoto] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [rewards, setRewards] = useState<Rewards | null>(null);
  const checkinPending = rewards?.access.daily === true && !rewards.checkedIn;
  const [statisticsAvailable, setStatisticsAvailable] = useState(false);
  const [statisticsOpen, setStatisticsOpen] = useState(false);
  const [rewardSection, setRewardSection] = useState<RewardSection | null>(
    null,
  );
  function cosmeticClass(kind: "color" | "frame" | "effect") {
    const style = rewards?.items.find(
      (item) => item.code === rewards.equipped[kind],
    )?.style;
    return sharedCosmeticClass(kind, style);
  }
  const rewardLoading = useRef(false);
  const loadRewards = useCallback(async () => {
    if (rewardLoading.current) return;
    rewardLoading.current = true;
    try {
      const result = rewardsSchema.safeParse(await rewardRpc("my_rewards"));
      setRewards(result.success ? result.data : null);
    } catch {
      setRewards(null);
    } finally {
      rewardLoading.current = false;
    }
    try {
      const access = statisticsAccessSchema.parse(
        await statisticsRpc(
          "my_statistics_access",
          {},
          AbortSignal.timeout(8000),
        ),
      );
      setStatisticsAvailable(access.statistics);
    } catch {
      setStatisticsAvailable(false);
    }
  }, []);
  useEffect(() => {
    const refresh = () => {
      if (!document.hidden) void loadRewards();
    };
    // Refresh the header reminder too, including after midnight or a check-in
    // on another device. The server remains the authority for today's status.
    const timer = window.setInterval(
      refresh,
      menuOpen || rewardSection ? 5000 : 60000,
    );
    window.addEventListener("focus", refresh);
    document.addEventListener("visibilitychange", refresh);
    return () => {
      window.clearInterval(timer);
      window.removeEventListener("focus", refresh);
      document.removeEventListener("visibilitychange", refresh);
    };
  }, [menuOpen, rewardSection, loadRewards]);
  const request = useRef(0);
  useEffect(() => {
    let active = true;
    void Promise.resolve().then(() => {
      if (active) void loadRewards();
    });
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
  }, [loadRewards]);
  async function load() {
    void loadRewards();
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
      const saved = profileSchema.safeParse(
        await profileRpc("save_my_profile", {
          p_display_name: valid.data,
          p_avatar_path: path,
        }),
      );
      if (!saved.success) throw new Error("บันทึกโปรไฟล์ไม่สำเร็จ กรุณาลองใหม่ภายหลัง");
      setProfile(saved.data);
      window.dispatchEvent(new Event("doomovie:profile-updated"));
      await load();
      setMessage("บันทึกโปรไฟล์แล้ว");
    } catch (error) {
      setMessage(error instanceof Error ? error.message : "บันทึกไม่สำเร็จ");
    } finally {
      setBusy(false);
    }
  }
  async function logout() {
    setLogoutError("");
    try {
      const result = await getBrowserClient().auth.signOut({ scope: "local" });
      if (result.error) throw new Error();
      router.replace("/login");
    } catch {
      setLogoutError("ออกจากระบบไม่สำเร็จ กรุณาลองใหม่");
    }
  }
  return (
    <>
      <Menu.Root
        open={menuOpen}
        modal={false}
        onOpenChange={(value) => {
          setMenuOpen(value);
          if (value) void load();
        }}
      >
        <Menu.Trigger
          render={<Button variant="ghost" />}
          className={styles.profileTrigger}
          aria-label="โปรไฟล์"
        >
          <span
            className={`${styles.triggerAvatar} ${cosmeticClass("frame")}`}
            aria-hidden="true"
          >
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
            <strong
              title={profile?.displayName}
              className={`${cosmeticClass("color")} ${cosmeticClass("effect")}`}
            >
              {profile?.displayName || "โปรไฟล์"}
            </strong>
            <span
              className={styles.triggerStats}
              title={
                rewards
                  ? "ระดับและเหรียญของคุณ"
                  : "ระบบ Level และเหรียญยังไม่เปิดใช้งาน"
              }
            >
              <span>Lv {rewards?.level ?? "—"}</span>
              <span aria-hidden="true">·</span>
              <span
                className={styles.triggerCoins}
                aria-label={
                  rewards ? `เหรียญ: ${rewards.coins}` : "เหรียญ: ยังไม่เปิดใช้งาน"
                }
              >
                <Coins aria-hidden="true" />{" "}
                {rewards?.coins.toLocaleString("th-TH") ?? "—"}
              </span>
            </span>
          </span>
          <ChevronDown className={styles.triggerChevron} aria-hidden="true" />
          {checkinPending && (
            <span
              className={styles.checkinDot}
              data-testid="checkin-reminder"
              aria-hidden="true"
              title="ยังไม่ได้เช็กอินวันนี้"
            />
          )}
        </Menu.Trigger>
        <Menu.Portal>
          <Menu.Positioner
            align="end"
            side="bottom"
            sideOffset={8}
            collisionPadding={12}
            className={styles.menuPositioner}
          >
            <Menu.Popup className={styles.profileMenu} aria-label="เมนูบัญชี">
              <div className={styles.menuHeading}>
                บัญชีของฉัน{" "}
                <span>{profile?.role === "admin" ? "ผู้ดูแลระบบ" : "สมาชิก"}</span>
              </div>
              <Menu.Item
                className={styles.menuItem}
                onClick={() => {
                  setOpen(true);
                  void load();
                }}
              >
                <UserRound aria-hidden="true" />
                โปรไฟล์ของฉัน
              </Menu.Item>
              <div className={styles.menuDivider} role="separator" />
              <Menu.Item
                disabled={!rewards?.access.daily}
                className={styles.menuItem}
                onClick={() => setRewardSection("daily")}
                aria-description={checkinPending ? "ยังไม่ได้เช็กอินวันนี้" : undefined}
              >
                <ListChecks aria-hidden="true" />
                <span>ภารกิจประจำวัน</span>
                {checkinPending && (
                  <span
                    className={styles.checkinDot}
                    data-testid="daily-checkin-reminder"
                    aria-hidden="true"
                  />
                )}
              </Menu.Item>
              <Menu.Item
                disabled={!rewards?.access.achievements}
                className={styles.menuItem}
                onClick={() => setRewardSection("achievements")}
              >
                <Trophy aria-hidden="true" />
                <span>ความสำเร็จและรางวัล</span>
              </Menu.Item>
              <Menu.Item
                disabled={!rewards?.access.shop}
                className={styles.menuItem}
                onClick={() => setRewardSection("shop")}
              >
                <Sparkles aria-hidden="true" />
                <span>ร้านค้าของตกแต่ง</span>
              </Menu.Item>
              <Menu.Item
                disabled={!rewards?.access.wallet}
                className={styles.menuItem}
                onClick={() => setRewardSection("wallet")}
              >
                <Coins aria-hidden="true" />
                <span>เหรียญและสถิติ</span>
              </Menu.Item>
              <Menu.Item
                disabled={!statisticsAvailable}
                className={styles.menuItem}
                onClick={() => setStatisticsOpen(true)}
              >
                <Trophy aria-hidden="true" />
                <span>สถิติสมาชิก</span>
              </Menu.Item>
              {profile?.role === "admin" && (
                <>
                  <div className={styles.menuDivider} role="separator" />
                  <Menu.LinkItem
                    render={<Link href="/admin" />}
                    className={styles.menuItem}
                  >
                    <ShieldCheck aria-hidden="true" />
                    จัดการแอป
                  </Menu.LinkItem>
                </>
              )}
              <div className={styles.menuDivider} role="separator" />
              <Menu.Item
                className={`${styles.menuItem} ${styles.logoutItem}`}
                onClick={() => void logout()}
              >
                <LogOut aria-hidden="true" />
                ออกจากระบบ
              </Menu.Item>
              {busy && (
                <p className={styles.menuFeedback} role="status">
                  กำลังตรวจสอบบัญชี…
                </p>
              )}
              {!busy && !profile && message && (
                <p className={styles.menuFeedback} role="status">
                  {message}
                </p>
              )}
            </Menu.Popup>
          </Menu.Positioner>
        </Menu.Portal>
      </Menu.Root>
      {logoutError && (
        <p role="alert" className={styles.menuFeedback}>
          {logoutError}
        </p>
      )}
      {statisticsOpen && (
        <MemberStatisticsDialog onClose={() => setStatisticsOpen(false)} />
      )}
      <Modal
        open={open}
        onOpenChange={(value) => {
          if (!busy) setOpen(value);
        }}
        title="โปรไฟล์ของฉัน"
        description="เปลี่ยนชื่อแสดงผลและรูป โดยไม่เปลี่ยนชื่อเข้าสู่ระบบ"
        className={styles.profileDialog}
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
              <div className={styles.avatarField}>
                <span className={styles.fieldLabel}>รูปโปรไฟล์</span>
                <input
                  ref={fileInput}
                  hidden
                  aria-label="รูปโปรไฟล์"
                  type="file"
                  accept="image/jpeg,image/png,image/webp"
                  disabled={busy || !profile.avatarUpload}
                  onChange={(event) => {
                    setFile(event.target.files?.[0] ?? null);
                    event.currentTarget.value = "";
                  }}
                />
                <div className={styles.filePicker}>
                  <Button
                    variant="outline"
                    disabled={busy || !profile.avatarUpload}
                    onClick={() => fileInput.current?.click()}
                    aria-describedby={`${fileNameId} ${fileHintId}`}
                  >
                    เลือกรูป
                  </Button>
                  <span
                    id={fileNameId}
                    className={styles.fileName}
                    title={file?.name}
                    role="status"
                  >
                    {file?.name || "ยังไม่ได้เลือกรูป"}
                  </span>
                </div>
              </div>
              <p id={fileHintId} className={styles.fileHint}>
                {profile.avatarUpload
                  ? "JPG / PNG / WebP · ไม่เกิน 5 MB · รูปส่วนตัว"
                  : "ผู้ดูแลล็อกการอัปโหลดรูปชั่วคราว"}
              </p>
              <Button disabled={busy} onClick={() => void save()}>
                บันทึกโปรไฟล์
              </Button>
              {profile.role === "admin" && (
                <Link href="/admin" className="text-link">
                  จัดการแอป
                </Link>
              )}
              {!rewards && (
                <p className={styles.fileHint}>
                  ระบบรางวัลและร้านค้ายังไม่พร้อมใช้งาน
                </p>
              )}
            </>
          )}
          {message && <p role="status">{message}</p>}
          {!profile && !busy && (
            <Button onClick={() => void load()}>ลองใหม่</Button>
          )}
        </div>
      </Modal>
      {rewardSection && rewards && (
        <RewardsDialog
          key={rewardSection}
          section={rewardSection}
          data={rewards}
          displayName={profile?.displayName || "doomovie"}
          photo={photo}
          onClose={() => setRewardSection(null)}
          onUpdate={setRewards}
        />
      )}
    </>
  );
}

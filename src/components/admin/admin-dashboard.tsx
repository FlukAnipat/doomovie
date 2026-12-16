"use client";
import { MemberEditor } from "./member-editor";
import { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import {
  LayoutDashboard,
  Users,
  DoorOpen,
  Settings2,
  SlidersHorizontal,
  Gift,
  ShieldCheck,
  LogOut,
  RefreshCw,
  ArrowRight,
  SquarePlay,
  MonitorPlay,
  Link2,
  Upload,
  Film,
  MonitorUp,
} from "lucide-react";
import { Brand } from "@/components/ui/brand";
import { Button } from "@/components/ui/button";
import { Modal } from "@/components/ui/modal";
import { profileRpc } from "@/lib/account/profile";
import { getBrowserClient } from "@/lib/supabase/browser";
import {
  adminConsoleRpc,
  consoleSettingsSchema,
  overviewSchema,
  accountListSchema,
  roomListSchema,
  type ConsoleSettings,
  type Overview,
  type AccountList,
  type RoomList,
} from "@/lib/admin/console";
import styles from "./admin-dashboard.module.css";
import { FeatureAccessPanel } from "./feature-access-panel";
import { RewardConfigPanel } from "./reward-config-panel";
import { SourceManagementPanel } from "./source-management-panel";
import type { SourceSection } from "@/lib/source/sections";
import { sourceSections } from "@/lib/source/sections";

type Section =
  | "overview"
  | "accounts"
  | "rooms"
  | "settings"
  | "features"
  | "rewards"
  | SourceSection
  | "screen";
const navigation = [
  ["overview", "ภาพรวม", LayoutDashboard],
  ["accounts", "สมาชิก", Users],
  ["rooms", "ห้อง", DoorOpen],
  ["settings", "ตั้งค่าเว็บ", Settings2],
  ["features", "ฟังก์ชัน", SlidersHorizontal],
  ["youtube", "YouTube", SquarePlay],
  ["netflix", "Netflix", MonitorPlay],
  ["links", "URL / ลิงก์วิดีโอ", Link2],
  ["uploads", "อัปโหลดวิดีโอ", Upload],
  ["movies", "ข้อมูลภาพยนตร์", Film],
  ["screen", "แชร์จอ", MonitorUp],
] as const;
const metrics = [
  { key: "accounts", label: "สมาชิกทั้งหมด", Icon: Users },
  { key: "rooms", label: "ห้องในระบบ", Icon: DoorOpen },
  { key: "online", label: "กำลังอยู่ในห้อง", Icon: LayoutDashboard },
  { key: "admins", label: "ผู้ดูแล", Icon: ShieldCheck },
] as const;

export function AdminDashboard({ userId }: { userId: string }) {
  const router = useRouter();
  const [section, setSection] = useState<Section>("overview");
  const [settings, setSettings] = useState<ConsoleSettings | null>(null);
  const [overview, setOverview] = useState<Overview | null>(null);
  const [busy, setBusy] = useState(true);
  const [dirty, setDirty] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const refreshOverview = useCallback(async () => {
    try {
      const result = overviewSchema.safeParse(
        await adminConsoleRpc("admin_overview"),
      );
      setOverview(result.success ? result.data : null);
    } catch {
      setOverview(null);
    }
  }, []);
  const load = useCallback(async () => {
    setBusy(true);
    setError("");
    setMessage("");
    setSettings(null);
    setOverview(null);
    try {
      const parsed = consoleSettingsSchema.safeParse(
        await profileRpc(
          "admin_settings",
          undefined,
          AbortSignal.timeout(10000),
        ),
      );
      if (!parsed.success)
        throw new Error("โหลดการตั้งค่าไม่สำเร็จ กรุณาลองใหม่ภายหลัง");
      setSettings(parsed.data);
      setDirty(false);
      await refreshOverview();
    } catch (error) {
      setError(error instanceof Error ? error.message : "โหลดข้อมูลไม่สำเร็จ");
    } finally {
      setBusy(false);
    }
  }, [refreshOverview]);
  useEffect(() => {
    let active = true;
    void Promise.resolve().then(() => {
      if (active) void load();
    });
    return () => {
      active = false;
    };
  }, [load]);
  function change(next: ConsoleSettings) {
    setSettings(next);
    setDirty(true);
    setMessage("");
  }
  async function save() {
    if (!settings || busy) return;
    setBusy(true);
    setError("");
    setMessage("");
    try {
      const flagsReady =
        settings.youtubeSearch !== undefined &&
        settings.movieSearch !== undefined;
      const value = flagsReady
        ? await adminConsoleRpc("save_app_management", {
            p_revision: settings.revision,
            p_avatar_upload: settings.avatarUpload,
            p_announcement: settings.announcement,
            p_youtube_search: settings.youtubeSearch,
            p_movie_search: settings.movieSearch,
          })
        : await profileRpc("save_admin_settings", {
            p_revision: settings.revision,
            p_avatar_upload: settings.avatarUpload,
            p_announcement: settings.announcement,
          });
      const parsed = consoleSettingsSchema.safeParse(value);
      if (!parsed.success) throw new Error("บันทึกการตั้งค่าไม่สำเร็จ กรุณาลองใหม่");
      setSettings(parsed.data);
      setDirty(false);
      setMessage("บันทึกแล้ว · สมาชิกจะเห็นการเปลี่ยนแปลงเมื่อเปิดหน้าใหม่");
    } catch (error) {
      setSettings(null);
      setDirty(false);
      setError(error instanceof Error ? error.message : "บันทึกไม่สำเร็จ");
    } finally {
      setBusy(false);
    }
  }
  async function logout() {
    try {
      const result = await getBrowserClient().auth.signOut({ scope: "local" });
      if (result.error) throw new Error();
      router.replace("/login");
    } catch {
      setError("ออกจากระบบไม่สำเร็จ กรุณาลองใหม่");
    }
  }
  const title = navigation.find(([key]) => key === section)?.[1] ?? "ภาพรวม";
  return (
    <div className={`page-container ${styles.page}`}>
      <a href="#admin-main" className="skip-link">
        ข้ามไปเนื้อหา
      </a>
      <header className={`site-header ${styles.header}`}>
        <Brand href="/admin" />
        <div className={styles.headerActions}>
          {settings && (
            <span className={styles.adminBadge}>
              <ShieldCheck size={15} aria-hidden="true" />
              ผู้ดูแล
            </span>
          )}
          <Button variant="ghost" size="sm" onClick={() => void logout()}>
            <LogOut size={16} aria-hidden="true" />
            <span>ออกจากระบบ</span>
          </Button>
        </div>
      </header>
      <div className={styles.shell}>
        {settings && (
          <aside className={styles.sidebar}>
            <p className={styles.sidebarLabel}>ศูนย์ดูแลเว็บ</p>
            <nav aria-label="เมนูจัดการเว็บ">
              {navigation.map(([key, label, Icon]) => (
                <button
                  key={key}
                  type="button"
                  aria-current={section === key ? "page" : undefined}
                  onClick={() => setSection(key)}
                >
                  <Icon size={18} aria-hidden="true" />
                  {label}
                </button>
              ))}
              <button
                type="button"
                aria-current={section === "rewards" ? "page" : undefined}
                onClick={() => setSection("rewards")}
              >
                <Gift size={18} aria-hidden="true" />
                <span>
                  ภารกิจและร้านค้า<small>ควบคุมการเปิด–ล็อก</small>
                </span>
              </button>
              <button type="button" onClick={() => router.push("/admin/rooms")}>
                <DoorOpen size={18} aria-hidden="true" />
                ใช้งานห้อง
              </button>
            </nav>
            <div className={styles.sidebarNote}>
              <ShieldCheck size={20} aria-hidden="true" />
              <p>จัดการเฉพาะข้อมูลที่จำเป็น ไม่แสดงรหัสผ่านหรือข้อความแชทส่วนตัว</p>
            </div>
          </aside>
        )}
        <main id="admin-main" className={styles.main} aria-busy={busy}>
          <div className={styles.titleRow}>
            <div>
              <span className={styles.eyebrow}>จัดการแอป</span>
              <h1>จัดการแอป</h1>
              <p>ดูแลสมาชิก ห้อง และการใช้งานเว็บในที่เดียว</p>
            </div>
            <Button
              variant="outline"
              size="sm"
              disabled={busy || dirty}
              onClick={() => void load()}
            >
              <RefreshCw size={15} aria-hidden="true" />
              โหลดข้อมูลใหม่
            </Button>
          </div>
          {busy && (
            <p role="status" className={styles.notice}>
              กำลังโหลดข้อมูล…
            </p>
          )}
          {error && (
            <p role="alert" className={styles.error}>
              {error}
            </p>
          )}
          {message && (
            <p role="alert" className={styles.success}>
              {message}
            </p>
          )}
          {!busy && !settings && (
            <Button onClick={() => void load()}>ตรวจสิทธิ์อีกครั้ง</Button>
          )}
          {settings && (
            <>
              {section === "overview" && (
                <>
                  <div className={styles.stats}>
                    {metrics.map(({ key, label, Icon }) => {
                      const value = overview?.[key];
                      return (
                        <article key={key}>
                          <div>
                            <span>{label}</span>
                            <Icon size={18} aria-hidden="true" />
                          </div>
                          <strong>
                            {typeof value === "number"
                              ? value.toLocaleString("th-TH")
                              : "—"}
                          </strong>
                        </article>
                      );
                    })}
                  </div>
                  {!overview && !busy && (
                    <p className={styles.subtle}>
                      ข้อมูลภาพรวมยังไม่พร้อม ลองโหลดข้อมูลใหม่ภายหลัง
                    </p>
                  )}
                  <section className={styles.card}>
                    <div className={styles.cardHeading}>
                      <ShieldCheck aria-hidden="true" />
                      <div>
                        <h2>พร้อมดูแลเว็บ</h2>
                        <p>เลือกงานที่ต้องการจัดการจากเมนู</p>
                      </div>
                    </div>
                    <div className={styles.quickActions}>
                      <button onClick={() => setSection("accounts")}>
                        <Users aria-hidden="true" />
                        <span>
                          จัดการสมาชิก<small>ค้นหาบัญชีและกำหนดสิทธิ์</small>
                        </span>
                        <ArrowRight aria-hidden="true" />
                      </button>
                      <button onClick={() => setSection("settings")}>
                        <Settings2 aria-hidden="true" />
                        <span>
                          ตั้งค่าเว็บ<small>ประกาศถึงสมาชิกและรูปโปรไฟล์</small>
                        </span>
                        <ArrowRight aria-hidden="true" />
                      </button>
                      <button onClick={() => setSection("features")}>
                        <SlidersHorizontal aria-hidden="true" />
                        <span>
                          เปิด–ปิดฟังก์ชัน<small>ควบคุมบริการที่พร้อมให้ใช้งาน</small>
                        </span>
                        <ArrowRight aria-hidden="true" />
                      </button>
                    </div>
                  </section>
                </>
              )}
              {(section === "accounts" || section === "rooms") && (
                <AdminDirectory
                  key={section}
                  kind={section}
                  userId={userId}
                  onChanged={() => void refreshOverview()}
                />
              )}
              {section === "rewards" && (
                <>
                  <FeatureAccessPanel />
                  <RewardConfigPanel />
                </>
              )}
              {(section === "screen" ||
                sourceSections.includes(section as SourceSection)) && (
                <SourceManagementPanel
                  key={section}
                  section={section as SourceSection | "screen"}
                />
              )}
              {(section === "settings" || section === "features") && (
                <section className={styles.card}>
                  <h2>{title}</h2>
                  <p className={styles.subtle}>
                    {section === "settings"
                      ? "ข้อมูลสำหรับสมาชิก ไม่ใช่ชื่อหรือโปรไฟล์ของผู้ดูแล"
                      : "เปิด–ล็อกสำหรับสมาชิก ผู้ดูแลยังใช้ทดสอบได้ โดยไม่สั่งหยุดเพลงที่กำลังเล่น"}
                  </p>
                  <form
                    className={styles.settingsForm}
                    onSubmit={(event) => {
                      event.preventDefault();
                      void save();
                    }}
                  >
                    {section === "settings" ? (
                      <>
                        <label className={styles.toggleRow}>
                          <div>
                            <strong>เปิดให้อัปโหลดรูปโปรไฟล์</strong>
                            <small>สมาชิกเปลี่ยนรูปของตัวเองได้</small>
                          </div>
                          <input
                            type="checkbox"
                            checked={settings.avatarUpload}
                            disabled={busy}
                            onChange={(event) =>
                              change({
                                ...settings,
                                avatarUpload: event.target.checked,
                              })
                            }
                          />
                        </label>
                        <label className={styles.field}>
                          ประกาศถึงสมาชิก
                          <textarea
                            aria-label="ประกาศถึงสมาชิก"
                            maxLength={200}
                            rows={4}
                            value={settings.announcement}
                            disabled={busy}
                            placeholder="เช่น แจ้งช่วงเวลาปิดปรับปรุง หรือข่าวสารของเว็บ"
                            onChange={(event) =>
                              change({
                                ...settings,
                                announcement: event.target.value,
                              })
                            }
                          />
                          <small>
                            แสดงในหน้าหลักและโปรไฟล์ · เว้นว่างเพื่อไม่แสดงประกาศ
                          </small>
                          <span className={styles.characterCount}>
                            {settings.announcement.length}/200
                          </span>
                        </label>
                      </>
                    ) : (
                      <>
                        <label className={styles.toggleRow}>
                          <div>
                            <strong>ค้นหาเพลงผ่าน YouTube</strong>
                            <small>ปิดเฉพาะการค้นหา ยังวางลิงก์วิดีโอได้</small>
                          </div>
                          <input
                            type="checkbox"
                            aria-label="ค้นหาเพลงผ่าน YouTube"
                            checked={settings.youtubeSearch ?? true}
                            disabled={
                              busy || settings.youtubeSearch === undefined
                            }
                            onChange={(event) =>
                              change({
                                ...settings,
                                youtubeSearch: event.target.checked,
                              })
                            }
                          />
                        </label>
                        <label className={styles.toggleRow}>
                          <div>
                            <strong>ข้อมูลภาพยนตร์</strong>
                            <small>รายการหนัง โปสเตอร์ และรายละเอียด</small>
                          </div>
                          <input
                            type="checkbox"
                            aria-label="ข้อมูลภาพยนตร์"
                            checked={settings.movieSearch ?? true}
                            disabled={
                              busy || settings.movieSearch === undefined
                            }
                            onChange={(event) =>
                              change({
                                ...settings,
                                movieSearch: event.target.checked,
                              })
                            }
                          />
                        </label>
                        {(settings.youtubeSearch === undefined ||
                          settings.movieSearch === undefined) && (
                          <p className={styles.subtle}>
                            ตัวเลือกเพิ่มเติมยังไม่พร้อมใช้งาน
                          </p>
                        )}
                      </>
                    )}
                    <footer className={styles.saveBar}>
                      <span>
                        {dirty ? "มีการแก้ไขที่ยังไม่บันทึก" : "การตั้งค่าปัจจุบัน"}
                      </span>
                      <Button disabled={busy} type="submit">
                        บันทึกการตั้งค่า
                      </Button>
                    </footer>
                  </form>
                </section>
              )}
            </>
          )}
        </main>
      </div>
    </div>
  );
}

function AdminDirectory({
  kind,
  userId,
  onChanged,
}: {
  kind: "accounts" | "rooms";
  userId: string;
  onChanged: () => void;
}) {
  const [query, setQuery] = useState("");
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(1);
  const [reload, setReload] = useState(0);
  const [accounts, setAccounts] = useState<AccountList | null>(null);
  const [editingMember, setEditingMember] = useState<
    AccountList["items"][number] | null
  >(null);
  const [rooms, setRooms] = useState<RoomList | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [selected, setSelected] = useState<AccountList["items"][number] | null>(
    null,
  );
  const [role, setRole] = useState<"admin" | "user">("user");
  const [saving, setSaving] = useState(false);
  const [dialogError, setDialogError] = useState("");
  const [notice, setNotice] = useState("");
  useEffect(() => {
    let active = true;
    void adminConsoleRpc(
      kind === "accounts" ? "admin_accounts" : "admin_rooms",
      { p_query: search, p_page: page },
    )
      .then((value) => {
        if (!active) return;
        if (kind === "accounts") {
          const result = accountListSchema.safeParse(value);
          if (!result.success) throw new Error();
          setAccounts(result.data);
        } else {
          const result = roomListSchema.safeParse(value);
          if (!result.success) throw new Error();
          setRooms(result.data);
        }
        setError("");
      })
      .catch(() => {
        if (active) setError("โหลดรายการไม่สำเร็จ กรุณาลองใหม่ภายหลัง");
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [kind, search, page, reload]);
  function refresh() {
    setLoading(true);
    setError("");
    setReload((value) => value + 1);
  }
  async function saveRole() {
    if (!selected || saving) return;
    setSaving(true);
    setDialogError("");
    try {
      const result = await adminConsoleRpc("admin_set_account_role", {
        p_user_id: selected.id,
        p_expected_role: selected.role,
        p_role: role,
      });
      if (result !== true) throw new Error("เปลี่ยนสิทธิ์ไม่สำเร็จ กรุณาลองใหม่");
      setSelected(null);
      setNotice("เปลี่ยนสิทธิ์แล้ว");
      refresh();
      onChanged();
    } catch (error) {
      setDialogError(
        error instanceof Error ? error.message : "ทำรายการไม่สำเร็จ",
      );
    } finally {
      setSaving(false);
    }
  }
  const data = kind === "accounts" ? accounts : rooms;
  return (
    <section
      className={styles.card}
      aria-label={kind === "accounts" ? "จัดการสมาชิก" : "รายการห้อง"}
    >
      <div className={styles.directoryHeading}>
        <div>
          <h2>{kind === "accounts" ? "สมาชิก" : "ห้องในระบบ"}</h2>
          <p className={styles.subtle}>
            {kind === "accounts"
              ? "กำหนดผู้ที่ดูแลเว็บได้ โดยไม่ต้องแก้บัญชีส่วนตัว"
              : "ดูข้อมูลทั่วไปของห้อง ไม่เปิดเผยคิวหรือข้อความแชท"}
          </p>
        </div>
        <Button variant="ghost" size="sm" disabled={loading} onClick={refresh}>
          โหลดรายการใหม่
        </Button>
      </div>
      <form
        className={styles.search}
        onSubmit={(event) => {
          event.preventDefault();
          setLoading(true);
          setPage(1);
          setSearch(query.trim());
          setReload((value) => value + 1);
        }}
      >
        <input
          aria-label={kind === "accounts" ? "ค้นหาสมาชิก" : "ค้นหาห้อง"}
          placeholder={kind === "accounts" ? "ค้นหาชื่อผู้ใช้" : "ค้นหาชื่อหรือรหัสห้อง"}
          maxLength={kind === "accounts" ? 40 : 60}
          value={query}
          onChange={(event) => setQuery(event.target.value)}
        />
        <Button variant="outline" type="submit" disabled={loading}>
          ค้นหา
        </Button>
      </form>
      {loading && (
        <p role="status" className={styles.subtle}>
          กำลังโหลดรายการ…
        </p>
      )}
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
      {!loading && !error && data?.items.length === 0 && (
        <p className={styles.empty}>ไม่พบรายการที่ค้นหา</p>
      )}
      {!error && kind === "accounts" && accounts && (
        <ul className={styles.directory}>
          {accounts.items.map((account) => (
            <li key={account.id}>
              <div className={styles.accountAvatar}>
                <Users size={18} aria-hidden="true" />
              </div>
              <div className={styles.rowInfo}>
                <strong>@{account.username}</strong>
                <span>
                  {account.rooms} ห้อง · สมัคร{" "}
                  {new Date(account.createdAt).toLocaleDateString("th-TH")}
                </span>
              </div>
              <span
                className={
                  account.role === "admin" ? styles.roleAdmin : styles.roleUser
                }
              >
                {account.role === "admin" ? "ผู้ดูแล" : "สมาชิก"}
              </span>
              <Button
                variant="outline"
                size="sm"
                disabled={loading || account.id === userId}
                title={
                  account.id === userId
                    ? "ไม่สามารถเปลี่ยนสิทธิ์ของตัวเอง"
                    : "เปลี่ยนสิทธิ์บัญชี"
                }
                onClick={() => {
                  setSelected(account);
                  setRole(account.role);
                  setDialogError("");
                }}
              >
                เปลี่ยนสิทธิ์
              </Button>
              <Button
                variant="outline"
                size="sm"
                disabled={loading}
                onClick={() => setEditingMember(account)}
              >
                แก้ไขผู้เล่น
              </Button>
            </li>
          ))}
        </ul>
      )}
      {!error && kind === "rooms" && rooms && (
        <ul className={styles.directory}>
          {rooms.items.map((room) => (
            <li key={room.id}>
              <div className={styles.accountAvatar}>
                <DoorOpen size={18} aria-hidden="true" />
              </div>
              <div className={styles.rowInfo}>
                <strong>{room.title || `ห้อง ${room.code}`}</strong>
                <span>
                  รหัส {room.code} · เจ้าของ @{room.owner}
                </span>
              </div>
              <span className={styles.roleUser}>{room.members}/5 คน</span>
            </li>
          ))}
        </ul>
      )}
      {data && data.total > 20 && (
        <div className={styles.pagination}>
          <Button
            variant="outline"
            size="sm"
            disabled={loading || page <= 1}
            onClick={() => {
              setLoading(true);
              setPage(page - 1);
            }}
          >
            ก่อนหน้า
          </Button>
          <span>หน้า {page}</span>
          <Button
            variant="outline"
            size="sm"
            disabled={loading || page * 20 >= data.total || page >= 10000}
            onClick={() => {
              setLoading(true);
              setPage(page + 1);
            }}
          >
            ถัดไป
          </Button>
        </div>
      )}
      {editingMember && (
        <MemberEditor
          id={editingMember.id}
          username={editingMember.username}
          onClose={() => setEditingMember(null)}
        />
      )}
      <Modal
        open={selected !== null}
        onOpenChange={(open) => {
          if (!open && !saving) setSelected(null);
        }}
        title="เปลี่ยนสิทธิ์สมาชิก"
        description="การให้สิทธิ์ผู้ดูแลจะอนุญาตให้จัดการสมาชิกและตั้งค่าเว็บได้"
      >
        <form
          className={styles.roleForm}
          onSubmit={(event) => {
            event.preventDefault();
            void saveRole();
          }}
        >
          <strong>@{selected?.username}</strong>
          <label>
            สิทธิ์บัญชี
            <select
              aria-label="สิทธิ์บัญชี"
              value={role}
              disabled={saving}
              onChange={(event) =>
                setRole(event.target.value === "admin" ? "admin" : "user")
              }
            >
              <option value="user">สมาชิก</option>
              <option value="admin">ผู้ดูแล</option>
            </select>
          </label>
          {dialogError && (
            <p role="alert" className={styles.error}>
              {dialogError}
            </p>
          )}
          <footer className={styles.dialogActions}>
            <Button
              variant="outline"
              disabled={saving}
              onClick={() => setSelected(null)}
            >
              ยกเลิก
            </Button>
            <Button type="submit" disabled={saving || role === selected?.role}>
              {saving ? "กำลังบันทึก…" : "ยืนยันเปลี่ยนสิทธิ์"}
            </Button>
          </footer>
        </form>
      </Modal>
    </section>
  );
}

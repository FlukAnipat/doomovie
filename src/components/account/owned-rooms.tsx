"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
import { DoorOpen, Pencil, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Modal } from "@/components/ui/modal";
import {
  ownedRoomRpc,
  ownedRoomsSchema,
  roomTitleSchema,
  type OwnedRoom,
} from "@/lib/account/owned-rooms";
import styles from "./account.module.css";

export function OwnedRooms() {
  const [page, setPage] = useState(1);
  const [reload, setReload] = useState(0);
  const [data, setData] = useState<ReturnType<
    typeof ownedRoomsSchema.parse
  > | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [selected, setSelected] = useState<OwnedRoom | null>(null);
  const [mode, setMode] = useState<"edit" | "delete">("edit");
  const [title, setTitle] = useState("");
  const [shared, setShared] = useState(false);
  const [saving, setSaving] = useState(false);
  const [dialogError, setDialogError] = useState("");
  const [notice, setNotice] = useState("");
  useEffect(() => {
    let active = true;
    void ownedRoomRpc("my_owned_rooms", { p_page: page })
      .then((value) => {
        const next = ownedRoomsSchema.parse(value);
        if (active) {
          setData(next);
          setError("");
        }
      })
      .catch(() => {
        if (active) setError("โหลดห้องของคุณไม่สำเร็จ กรุณาลองใหม่ภายหลัง");
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [page, reload]);
  function refresh() {
    setLoading(true);
    setError("");
    setReload((value) => value + 1);
  }
  function choose(room: OwnedRoom, next: "edit" | "delete") {
    setSelected(room);
    setMode(next);
    setTitle(room.title || `ห้อง ${room.code}`);
    setShared(!room.hostOnlyControl);
    setDialogError("");
  }
  async function submit() {
    if (!selected || saving) return;
    setSaving(true);
    setDialogError("");
    try {
      const parsed = roomTitleSchema.safeParse(title);
      if (mode === "edit" && !parsed.success)
        throw new Error("กรอกชื่อห้อง 1–60 ตัวอักษร");
      const result = await ownedRoomRpc(
        mode === "edit" ? "save_owned_room" : "delete_owned_room",
        {
          p_room_id: selected.id,
          p_revision: selected.revision,
          ...(mode === "edit"
            ? { p_title: parsed.data, p_host_only: !shared }
            : {}),
        },
      );
      if (result !== true) throw new Error("ทำรายการไม่สำเร็จ กรุณาลองใหม่");
      setNotice(mode === "edit" ? "บันทึกห้องแล้ว" : "ลบห้องแล้ว");
      setSelected(null);
      if (mode === "delete" && data?.items.length === 1 && page > 1)
        setPage(page - 1);
      refresh();
    } catch (error) {
      setDialogError(
        error instanceof Error ? error.message : "ทำรายการไม่สำเร็จ",
      );
    } finally {
      setSaving(false);
    }
  }
  return (
    <section className={styles.ownedRooms} aria-label="ห้องของฉัน">
      <header className={styles.ownedHeading}>
        <div>
          <h2>ห้องของฉัน</h2>
          <p>กลับเข้าห้องเดิม หรือจัดการห้องที่คุณสร้าง</p>
        </div>
        <Button variant="ghost" size="sm" disabled={loading} onClick={refresh}>
          โหลดใหม่
        </Button>
      </header>
      {notice && <p role="status">{notice}</p>}
      {loading && <p role="status">กำลังโหลดห้องของคุณ…</p>}
      {!loading && error && <p role="alert">{error}</p>}
      {!loading && !error && data?.items.length === 0 && (
        <p className={styles.ownedEmpty}>
          ยังไม่มีห้องของคุณ สร้างห้องแรกแล้วชวนเพื่อนมาฟังด้วยกัน
        </p>
      )}
      {!error && data && data.items.length > 0 && (
        <ul className={styles.ownedList}>
          {data.items.map((room) => (
            <li key={room.id}>
              <div className={styles.ownedRoomInfo}>
                <span className={styles.ownedIcon}>
                  <DoorOpen size={20} aria-hidden="true" />
                </span>
                <div>
                  <h3 title={room.title || `ห้อง ${room.code}`}>
                    {room.title || `ห้อง ${room.code}`}
                  </h3>
                  <p>
                    รหัส {room.code} · สร้าง{" "}
                    {new Date(room.createdAt).toLocaleDateString("th-TH")}
                  </p>
                </div>
              </div>
              <div className={styles.ownedActions}>
                <Link className={styles.enterRoom} href={`/room/${room.code}`}>
                  เข้าห้อง
                </Link>
                <Button
                  variant="ghost"
                  size="icon"
                  disabled={loading}
                  aria-label={`แก้ไขห้อง ${room.title || room.code}`}
                  onClick={() => choose(room, "edit")}
                >
                  <Pencil size={17} aria-hidden="true" />
                </Button>
                <Button
                  variant="ghost"
                  size="icon"
                  disabled={loading}
                  aria-label={`ลบห้อง ${room.title || room.code}`}
                  onClick={() => choose(room, "delete")}
                >
                  <Trash2 size={17} aria-hidden="true" />
                </Button>
              </div>
            </li>
          ))}
        </ul>
      )}
      {data && data.total > 12 && (
        <nav className={styles.ownedPagination} aria-label="หน้ารายการห้อง">
          <Button
            variant="outline"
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
            disabled={loading || page * 12 >= data.total || page >= 10000}
            onClick={() => {
              setLoading(true);
              setPage(page + 1);
            }}
          >
            ถัดไป
          </Button>
        </nav>
      )}
      <Modal
        open={selected !== null}
        onOpenChange={(open) => {
          if (!open && !saving) setSelected(null);
        }}
        title={mode === "edit" ? "แก้ไขห้อง" : "ลบห้องนี้?"}
        description={
          mode === "edit"
            ? "เปลี่ยนชื่อและเลือกผู้ที่ควบคุมการเล่นได้"
            : "ห้องและคิวจะถูกลบ สมาชิกจะใช้ห้องนี้ต่อไม่ได้ และไม่สามารถกู้คืนได้"
        }
        className={styles.roomDialog}
      >
        <form
          className={styles.roomEditForm}
          onSubmit={(event) => {
            event.preventDefault();
            void submit();
          }}
        >
          {mode === "edit" ? (
            <>
              <label>
                ชื่อห้อง
                <input
                  value={title}
                  maxLength={60}
                  disabled={saving}
                  onChange={(event) => setTitle(event.target.value)}
                />
              </label>
              <label className={styles.roomToggle}>
                <input
                  type="checkbox"
                  checked={shared}
                  disabled={saving}
                  onChange={(event) => setShared(event.target.checked)}
                />
                ให้สมาชิกควบคุมการเล่นได้
              </label>
              <p>สมาชิกสูงสุด 5 คน · รหัสห้องเดิมไม่เปลี่ยน</p>
            </>
          ) : (
            <p className={styles.deleteRoomName}>
              {selected?.title || `ห้อง ${selected?.code ?? ""}`}
            </p>
          )}
          {dialogError && <p role="alert">{dialogError}</p>}
          <div className={styles.dialogActions}>
            <Button
              variant="outline"
              disabled={saving}
              onClick={() => setSelected(null)}
            >
              ยกเลิก
            </Button>
            <Button
              className={mode === "delete" ? styles.deleteButton : undefined}
              disabled={saving}
              type="submit"
            >
              {saving
                ? "กำลังดำเนินการ…"
                : mode === "edit"
                  ? "บันทึกห้อง"
                  : "ยืนยันลบห้อง"}
            </Button>
          </div>
        </form>
      </Modal>
    </section>
  );
}

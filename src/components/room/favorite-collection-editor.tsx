"use client";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Modal } from "@/components/ui/modal";
import {
  collectionNameSchema,
  type FavoriteLibrary,
} from "@/lib/account/favorites";
import styles from "./source-pages.module.css";

export function FavoriteCollectionEditor({
  collections,
  initialId,
  busy,
  error,
  onClose,
  onRename,
}: {
  collections: FavoriteLibrary["collections"];
  initialId: string;
  busy: boolean;
  error: string;
  onClose: () => void;
  onRename: (
    id: string,
    name: string,
    expectedName: string,
  ) => Promise<boolean>;
}) {
  const initial =
    collections.find((item) => item.id === initialId) ?? collections[0];
  const [editing, setEditing] = useState(initial);
  const [name, setName] = useState(initial?.name ?? "");
  const [localError, setLocalError] = useState("");
  const [saving, setSaving] = useState(false);
  async function save() {
    if (!editing || saving || busy) return;
    const parsed = collectionNameSchema.safeParse(name);
    if (!parsed.success) return setLocalError("ตั้งชื่อหมวด 1–40 ตัวอักษร");
    if (
      collections.some(
        (item) =>
          item.id !== editing.id &&
          item.name.trim().toLowerCase() === parsed.data.toLowerCase(),
      )
    )
      return setLocalError("มีหมวดชื่อนี้แล้ว กรุณาใช้ชื่ออื่น");
    setLocalError("");
    setSaving(true);
    try {
      if (await onRename(editing.id, parsed.data, editing.name)) onClose();
    } finally {
      setSaving(false);
    }
  }
  return (
    <Modal
      open
      title="แก้ไขชื่อหมวดรายการโปรด"
      description="เปลี่ยนชื่อได้โดยเพลงในหมวดยังคงอยู่เหมือนเดิม"
      onOpenChange={(open) => {
        if (!open && !saving && !busy) onClose();
      }}
    >
      <form
        className={styles.collectionForm}
        onSubmit={(event) => {
          event.preventDefault();
          void save();
        }}
      >
        <label>
          หมวดที่ต้องการแก้ไข
          <select
            aria-label="หมวดที่ต้องการแก้ไข"
            value={editing?.id ?? ""}
            disabled={saving || busy}
            onChange={(event) => {
              const next = collections.find(
                (item) => item.id === event.target.value,
              );
              setEditing(next);
              setName(next?.name ?? "");
              setLocalError("");
            }}
          >
            {collections.map((item) => (
              <option key={item.id} value={item.id}>
                {item.name}
              </option>
            ))}
          </select>
        </label>
        <label>
          ชื่อหมวดใหม่
          <input
            autoFocus
            value={name}
            maxLength={40}
            disabled={saving || busy}
            onChange={(event) => {
              setName(event.target.value);
              setLocalError("");
            }}
          />
        </label>
        {(localError || error) && <p role="alert">{localError || error}</p>}
        <Button
          type="submit"
          disabled={
            saving ||
            busy ||
            !editing ||
            !name.trim() ||
            name.trim() === editing.name
          }
        >
          {saving ? "กำลังบันทึก…" : "บันทึกชื่อหมวด"}
        </Button>
        <Button
          type="button"
          variant="ghost"
          disabled={saving || busy}
          onClick={onClose}
        >
          ยกเลิก
        </Button>
      </form>
    </Modal>
  );
}

"use client";
import { useState } from "react";
import { Menu } from "@base-ui/react/menu";
import { Check, ChevronDown, Plus, Pencil } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Modal } from "@/components/ui/modal";
import {
  collectionNameSchema,
  type FavoriteLibrary,
} from "@/lib/account/favorites";
import styles from "./source-pages.module.css";

export function FavoriteCollectionMenu({
  title,
  videoId,
  library,
  disabled,
  onCreate,
  onSelect,
  onManage,
}: {
  title: string;
  videoId: string;
  library: Pick<FavoriteLibrary, "collections" | "members">;
  disabled: boolean;
  onCreate: (name: string) => Promise<boolean>;
  onSelect: (collectionId: string, selected: boolean) => Promise<boolean>;
  onManage: () => void;
}) {
  const [creating, setCreating] = useState(false);
  const [name, setName] = useState("");
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  async function create() {
    const parsed = collectionNameSchema.safeParse(name);
    if (!parsed.success) {
      setError("ตั้งชื่อหมวด 1–40 ตัวอักษร");
      return;
    }
    setSaving(true);
    setError("");
    try {
      if (await onCreate(parsed.data)) {
        setCreating(false);
        setName("");
      } else setError("สร้างหมวดไม่สำเร็จ กรุณาลองใหม่");
    } finally {
      setSaving(false);
    }
  }
  return (
    <>
      <Menu.Root>
        <Menu.Trigger
          className={styles.collectionTrigger}
          disabled={disabled}
          aria-label={`เลือกหมวดรายการโปรด: ${title}`}
        >
          <ChevronDown size={14} aria-hidden="true" />
        </Menu.Trigger>
        <Menu.Portal>
          <Menu.Positioner side="bottom" align="end" sideOffset={6}>
            <Menu.Popup
              className={styles.collectionMenu}
              aria-label={`หมวดรายการโปรด: ${title}`}
            >
              <p>เก็บไว้ในหมวด</p>
              {library.collections.map((collection) => {
                const selected = library.members.some(
                  (entry) =>
                    entry.collectionId === collection.id &&
                    entry.videoId === videoId,
                );
                return (
                  <Menu.CheckboxItem
                    key={collection.id}
                    checked={selected}
                    disabled={disabled}
                    closeOnClick={false}
                    onCheckedChange={(checked) =>
                      void onSelect(collection.id, checked)
                    }
                    className={styles.collectionItem}
                  >
                    <span className={styles.collectionCheck}>
                      {selected && <Check size={14} aria-hidden="true" />}
                    </span>
                    {collection.name}
                  </Menu.CheckboxItem>
                );
              })}
              {!library.collections.length && <p>ยังไม่มีหมวด สร้างหมวดแรกได้เลย</p>}
              {library.collections.length > 0 && (
                <Menu.Item
                  className={styles.collectionItem}
                  disabled={disabled}
                  onClick={onManage}
                >
                  <Pencil size={16} aria-hidden="true" />
                  แก้ไขชื่อหมวด
                </Menu.Item>
              )}
              <Menu.Item
                className={styles.collectionItem}
                disabled={disabled || library.collections.length >= 20}
                onClick={() => {
                  setCreating(true);
                  setError("");
                }}
              >
                <Plus size={16} aria-hidden="true" />
                สร้างหมวดใหม่
              </Menu.Item>
            </Menu.Popup>
          </Menu.Positioner>
        </Menu.Portal>
      </Menu.Root>
      <Modal
        open={creating}
        onOpenChange={(open) => {
          if (!saving) setCreating(open);
        }}
        title="สร้างหมวดรายการโปรด"
        description="ตั้งชื่อหมวด เช่น เพลง Rock หรือเพลงฟังสบาย"
      >
        <form
          className={styles.collectionForm}
          onSubmit={(event) => {
            event.preventDefault();
            if (!saving) void create();
          }}
        >
          <label>
            ชื่อหมวด
            <input
              value={name}
              onChange={(event) => setName(event.target.value)}
              maxLength={40}
              disabled={saving}
              autoFocus
            />
          </label>
          {error && <p role="alert">{error}</p>}
          <Button type="submit" disabled={saving || !name.trim()}>
            {saving ? "กำลังสร้าง…" : "สร้างหมวด"}
          </Button>
          <p>สร้างแล้วติ๊กหมวดที่ต้องการเพื่อเก็บเพลงนี้ เพลงเดียวเลือกได้หลายหมวด</p>
        </form>
      </Modal>
    </>
  );
}

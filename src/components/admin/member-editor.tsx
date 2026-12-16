"use client";
import { useEffect, useState } from "react";
import type { z } from "zod";
import { Modal } from "@/components/ui/modal";
import { Button } from "@/components/ui/button";
import {
  adminMemberDetail,
  memberDetailSchema,
  memberEditSchema,
} from "@/lib/admin/member-editor";
import styles from "./admin-dashboard.module.css";
export function MemberEditor({
  id,
  username,
  onClose,
}: {
  id: string;
  username: string;
  onClose: () => void;
}) {
  const [data, setData] = useState<z.infer<typeof memberDetailSchema> | null>(
    null,
  );
  const [values, setValues] = useState<z.infer<typeof memberEditSchema> | null>(
    null,
  );
  const [error, setError] = useState("");
  const [reason, setReason] = useState("");
  const [saving, setSaving] = useState(false);
  const [confirm, setConfirm] = useState(false);
  const [notice, setNotice] = useState("");
  useEffect(() => {
    let active = true;
    void adminMemberDetail(id)
      .then((result) => {
        if (active) {
          setData(result);
          setValues(result.values);
        }
      })
      .catch((cause: unknown) => {
        if (active)
          setError(cause instanceof Error ? cause.message : "โหลดไม่สำเร็จ");
      });
    return () => {
      active = false;
    };
  }, [id]);
  async function save() {
    if (!values || !data || saving) return;
    setError("");
    setSaving(true);
    try {
      const result = await adminMemberDetail(id, {
        expected: data.values,
        values,
        reason,
      });
      setData(result);
      setValues(result.values);
      setConfirm(false);
      setReason("");
      setNotice("บันทึกข้อมูลและประวัติการแก้ไขแล้ว");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "บันทึกไม่สำเร็จ");
    } finally {
      setSaving(false);
    }
  }
  const computedLevel =
    values && data
      ? (Array.from({ length: 100 }, (_, i) => i + 1)
          .filter(
            (n) =>
              (n - 1) * data.levelBase +
                ((n - 1) * (n - 2) * data.levelStep) / 2 <=
              values.xp,
          )
          .at(-1) ?? 1)
      : 1;
  return (
    <Modal
      open
      title={`แก้ไขสมาชิก @${username}`}
      description="ปรับข้อมูลและรางวัลโดยมีบันทึกผู้แก้ไข พร้อมตรวจข้อมูลซ้ำก่อนบันทึก"
      onOpenChange={(open) => {
        if (!open && !saving) onClose();
      }}
    >
      {error && <p role="alert">{error}</p>}
      {notice && <p role="status">{notice}</p>}
      {!values || !data ? (
        <p role="status">กำลังโหลดข้อมูลสมาชิก…</p>
      ) : (
        <form
          className={styles.roleForm}
          onSubmit={(event) => {
            event.preventDefault();
            if (!confirm) {
              setConfirm(true);
              return;
            }
            void save();
          }}
        >
          {(
            [
              "displayName",
              "coins",
              "xp",
              "checkins",
              "genre",
              "artist",
            ] as const
          ).map((key) => (
            <label key={key}>
              {
                {
                  displayName: "ชื่อแสดงผล",
                  coins: "เหรียญ",
                  xp: "XP สะสม",
                  checkins: "วันเช็กอินสะสม",
                  genre: "แนวเพลงที่ชอบ",
                  artist: "ศิลปินที่ชอบ",
                }[key]
              }
              <input
                type={typeof values[key] === "number" ? "number" : "text"}
                min={0}
                max={typeof values[key] === "number" ? 2000000000 : undefined}
                step={1}
                maxLength={key === "artist" ? 80 : 40}
                required={!["genre", "artist"].includes(key)}
                disabled={saving || confirm}
                value={values[key]}
                onChange={(event) =>
                  setValues({
                    ...values,
                    [key]:
                      typeof values[key] === "number"
                        ? Number(event.target.value)
                        : event.target.value,
                  })
                }
              />
            </label>
          ))}
          <label>
            Level
            <input
              type="number"
              min={1}
              max={100}
              step={1}
              value={computedLevel}
              disabled={saving || confirm}
              onChange={(event) => {
                const n = Math.max(
                  1,
                  Math.min(100, Math.trunc(Number(event.target.value) || 1)),
                );
                setValues({
                  ...values,
                  xp:
                    (n - 1) * data.levelBase +
                    ((n - 1) * (n - 2) * data.levelStep) / 2,
                });
              }}
            />
          </label>
          <p>
            เปลี่ยน Level จะตั้ง XP เป็นจุดเริ่มระดับนั้น ส่วนกรอก XP จะคำนวณ Level ให้ตรงกัน
          </p>
          <label>
            เหตุผลการแก้ไข
            <input
              value={reason}
              minLength={3}
              maxLength={200}
              required
              disabled={saving || confirm}
              onChange={(event) => setReason(event.target.value)}
            />
          </label>
          {confirm && (
            <p role="status">
              ยืนยันแก้ไข @{username}: {values.coins.toLocaleString("th-TH")} เหรียญ
              · {values.xp.toLocaleString("th-TH")} XP · Lv. {computedLevel}
            </p>
          )}
          <Button type="submit" disabled={saving || reason.trim().length < 3}>
            {saving
              ? "กำลังบันทึก…"
              : confirm
                ? "ยืนยันบันทึกข้อมูลสมาชิก"
                : "ตรวจสอบก่อนบันทึก"}
          </Button>
          {confirm && (
            <Button
              type="button"
              variant="ghost"
              disabled={saving}
              onClick={() => setConfirm(false)}
            >
              กลับไปแก้ไข
            </Button>
          )}
        </form>
      )}
    </Modal>
  );
}

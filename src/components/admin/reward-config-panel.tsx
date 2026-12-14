"use client";
import { useCallback, useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import {
  rewardRpc,
  rewardConfigSchema,
  type RewardConfig,
  type RewardRpc,
} from "@/lib/account/rewards";
import styles from "./admin-dashboard.module.css";

export function RewardConfigPanel() {
  const [config, setConfig] = useState<RewardConfig | null>(null);
  const [busy, setBusy] = useState(true);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const load = useCallback(async () => {
    setBusy(true);
    setError("");
    try {
      const result = rewardConfigSchema.safeParse(
        await rewardRpc("admin_reward_config"),
      );
      if (!result.success) throw new Error();
      setConfig(result.data);
    } catch {
      setError("โหลดการตั้งค่ารางวัลไม่สำเร็จ กรุณาลองใหม่ภายหลัง");
      setConfig(null);
    } finally {
      setBusy(false);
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
  async function save(name: RewardRpc, args: Record<string, unknown>) {
    if (busy) return;
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const result = rewardConfigSchema.safeParse(await rewardRpc(name, args));
      if (!result.success) throw new Error("โหลดการตั้งค่าหลังบันทึกไม่สำเร็จ");
      setConfig(result.data);
      setNotice("บันทึกการตั้งค่ารางวัลแล้ว");
    } catch (error) {
      setConfig(null);
      setError(error instanceof Error ? error.message : "บันทึกไม่สำเร็จ");
    } finally {
      setBusy(false);
    }
  }
  return (
    <section className={styles.card} aria-label="ตั้งค่ารางวัลและร้านค้า">
      <div className={styles.directoryHeading}>
        <h2>ตั้งค่ารางวัลและร้านค้า</h2>
        <Button
          variant="outline"
          size="sm"
          disabled={busy}
          onClick={() => void load()}
        >
          โหลดรางวัลใหม่
        </Button>
      </div>
      <p className={styles.subtle}>
        แก้รางวัลในอนาคตเท่านั้น ไม่เปลี่ยนยอดที่รับแล้ว · ระดับสูงขึ้นใช้ประสบการณ์มากขึ้น ·
        ไม่มีเงินจริงและไม่ให้รางวัลจากการดูวิดีโอ
      </p>
      {busy && <p role="status">กำลังดำเนินการ…</p>}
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
      {config && (
        <>
          <form
            className={styles.settingsForm}
            onSubmit={(event) => {
              event.preventDefault();
              const data = new FormData(event.currentTarget);
              void save("save_reward_settings", {
                p_revision: config.settings.revision,
                p_daily_xp: Number(data.get("dailyXp")),
                p_daily_coins: Number(data.get("dailyCoins")),
                p_level_base: Number(data.get("levelBase")),
                p_level_step: Number(data.get("levelStep")),
              });
            }}
            key={`settings-${config.settings.revision}`}
          >
            {(
              [
                ["dailyXp", "ประสบการณ์จากเช็กอิน", 0],
                ["dailyCoins", "เหรียญจากเช็กอิน", 0],
                ["levelBase", "ประสบการณ์เริ่มต้นต่อระดับ", 10],
                ["levelStep", "ประสบการณ์ที่เพิ่มขึ้นต่อระดับ", 0],
              ] as const
            ).map(([name, label, min]) => (
              <label key={name} className={styles.field}>
                {label}
                <input
                  aria-label={label}
                  name={name}
                  type="number"
                  min={min}
                  max={10000}
                  step={1}
                  required
                  defaultValue={config.settings[name]}
                  disabled={busy}
                />
              </label>
            ))}
            <p className={styles.subtle}>
              การแก้เกณฑ์ระดับจะคำนวณระดับสมาชิกใหม่จากประสบการณ์เดิม กรุณาตรวจค่าก่อนบันทึก
            </p>
            <Button disabled={busy} type="submit">
              บันทึกกติการางวัล
            </Button>
          </form>
          <h3>สินค้าในร้าน</h3>
          {config.items.map((item) => (
            <form
              key={`${item.code}-${item.revision}`}
              className={styles.settingsForm}
              aria-label={`แก้สินค้า ${item.name}`}
              onSubmit={(event) => {
                event.preventDefault();
                const data = new FormData(event.currentTarget);
                void save("save_cosmetic_item", {
                  p_code: item.code,
                  p_revision: item.revision,
                  p_name: String(data.get("name")),
                  p_price: Number(data.get("price")),
                  p_min_level: Number(data.get("level")),
                  p_active: data.get("active") === "on",
                });
              }}
            >
              <label className={styles.field}>
                ชื่อสินค้า
                <input
                  name="name"
                  required
                  maxLength={60}
                  defaultValue={item.name}
                  disabled={busy}
                />
              </label>
              <label className={styles.field}>
                ราคาเหรียญ
                <input
                  name="price"
                  type="number"
                  min={0}
                  max={1000000}
                  step={1}
                  required
                  defaultValue={item.price}
                  disabled={busy}
                />
              </label>
              <label className={styles.field}>
                ระดับขั้นต่ำ
                <input
                  name="level"
                  type="number"
                  min={1}
                  max={100}
                  step={1}
                  required
                  defaultValue={item.minLevel}
                  disabled={busy}
                />
              </label>
              <label>
                <input
                  name="active"
                  type="checkbox"
                  defaultChecked={item.active}
                  disabled={busy}
                />{" "}
                วางขาย
              </label>
              <Button variant="outline" type="submit" disabled={busy}>
                บันทึกสินค้า
              </Button>
            </form>
          ))}
          <h3>ความสำเร็จและรางวัล</h3>
          {config.achievements.map((item) => (
            <form
              key={`${item.code}-${item.revision}`}
              className={styles.settingsForm}
              aria-label={`แก้ความสำเร็จ ${item.name}`}
              onSubmit={(event) => {
                event.preventDefault();
                const data = new FormData(event.currentTarget);
                void save("save_reward_achievement", {
                  p_code: item.code,
                  p_revision: item.revision,
                  p_name: String(data.get("name")),
                  p_target: Number(data.get("target")),
                  p_xp: Number(data.get("xp")),
                  p_coins: Number(data.get("coins")),
                  p_active: data.get("active") === "on",
                });
              }}
            >
              <label className={styles.field}>
                ชื่อความสำเร็จ
                <input
                  name="name"
                  required
                  maxLength={60}
                  defaultValue={item.name}
                  disabled={busy}
                />
              </label>
              <label className={styles.field}>
                {item.metric === "checkins" ? "จำนวนวันเช็กอินสะสม" : "ระดับที่ต้องถึง"}
                <input
                  name="target"
                  required
                  type="number"
                  min={1}
                  max={item.metric === "level" ? 100 : 10000}
                  step={1}
                  defaultValue={item.target}
                  disabled={busy}
                />
              </label>
              <label className={styles.field}>
                ประสบการณ์รางวัล
                <input
                  name="xp"
                  required
                  type="number"
                  min={0}
                  max={10000}
                  step={1}
                  defaultValue={item.xp}
                  disabled={busy}
                />
              </label>
              <label className={styles.field}>
                เหรียญรางวัล
                <input
                  name="coins"
                  required
                  type="number"
                  min={0}
                  max={10000}
                  step={1}
                  defaultValue={item.coins}
                  disabled={busy}
                />
              </label>
              <label>
                <input
                  name="active"
                  type="checkbox"
                  defaultChecked={item.active}
                  disabled={busy}
                />{" "}
                เปิดรับรางวัลนี้
              </label>
              {item.itemCode && (
                <p className={styles.subtle}>
                  ของรางวัล:{" "}
                  {config.items.find((i) => i.code === item.itemCode)?.name ||
                    "ของตกแต่ง"}
                </p>
              )}
              <Button variant="outline" type="submit" disabled={busy}>
                บันทึกความสำเร็จ
              </Button>
            </form>
          ))}
        </>
      )}
    </section>
  );
}

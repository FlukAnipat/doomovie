"use client";
import { useState } from "react";
import { Modal } from "@/components/ui/modal";
import { Button } from "@/components/ui/button";
import {
  rewardRpc,
  rewardsSchema,
  rewardTitles,
  type Rewards,
  type RewardRpc,
  type RewardSection,
} from "@/lib/account/rewards";
import styles from "./rewards.module.css";

export function RewardsDialog({
  section,
  data,
  onClose,
  onUpdate,
}: {
  section: RewardSection;
  data: Rewards;
  onClose: () => void;
  onUpdate: (data: Rewards) => void;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [purchase, setPurchase] = useState<Rewards["items"][number] | null>(
    null,
  );
  const [tab, setTab] = useState<"shop" | "inventory">("shop");
  async function action(
    name: RewardRpc,
    args: Record<string, unknown>,
    message: string,
  ) {
    if (busy) return;
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const result = rewardsSchema.safeParse(await rewardRpc(name, args));
      if (!result.success) throw new Error("โหลดข้อมูลรางวัลไม่สำเร็จ กรุณาลองใหม่");
      onUpdate(result.data);
      setPurchase(null);
      setNotice(message);
    } catch (error) {
      setError(error instanceof Error ? error.message : "ทำรายการไม่สำเร็จ");
    } finally {
      setBusy(false);
    }
  }
  const access = data.access[section];
  return (
    <Modal
      open
      onOpenChange={(open) => {
        if (!open && !busy) onClose();
      }}
      title={rewardTitles[section]}
      description="รางวัลจากการใช้แอป ไม่ผูกกับการดูวิดีโอ ไม่มีการใช้เงินจริง"
      className={styles.dialog}
    >
      <div className={styles.summary}>
        <strong>ระดับ {data.level}</strong>
        <span>{data.xp.toLocaleString("th-TH")} XP</span>
        <strong>{data.coins.toLocaleString("th-TH")} เหรียญ</strong>
      </div>
      <div className={styles.content} aria-busy={busy}>
        {error && (
          <p role="alert" className={styles.error}>
            {error}
          </p>
        )}
        {notice && (
          <p role="status" className={styles.notice}>
            {notice}
          </p>
        )}
        {!access ? (
          <p>ผู้ดูแลล็อกฟังก์ชันนี้ชั่วคราว</p>
        ) : (
          <>
            {section === "daily" && (
              <article className={styles.card}>
                <h3>แวะมาเช็กอินวันนี้</h3>
                <p>
                  รับ {data.dailyXp} XP และ {data.dailyCoins} เหรียญ ·
                  วันใหม่เริ่มเที่ยงคืนตามเวลาไทย
                </p>
                <Button
                  disabled={busy || data.checkedIn}
                  onClick={() =>
                    void action("claim_daily_reward", {}, "รับรางวัลเช็กอินแล้ว")
                  }
                >
                  {data.checkedIn ? "รับรางวัลวันนี้แล้ว" : "เช็กอินรับรางวัล"}
                </Button>
                <small>
                  เช็กอินสะสม {data.checkins} วัน · การเปิดหลายแท็บไม่เพิ่มรางวัล
                </small>
              </article>
            )}
            {section === "achievements" &&
              data.achievements.map((item) => {
                const progress =
                  item.metric === "checkins" ? data.checkins : data.level;
                return (
                  <article key={item.code} className={styles.card}>
                    <h3>{item.name}</h3>
                    <p>
                      {item.metric === "checkins" ? "เช็กอินสะสม" : "ระดับ"}{" "}
                      {Math.min(progress, item.target)}/{item.target}
                    </p>
                    <progress
                      value={Math.min(progress, item.target)}
                      max={Math.max(1, item.target)}
                      aria-label={`ความคืบหน้า ${item.name}`}
                    />
                    <p>
                      {item.xp} XP · {item.coins} เหรียญ
                      {item.itemCode
                        ? ` · ${data.items.find((i) => i.code === item.itemCode)?.name || "ของตกแต่ง"}`
                        : ""}
                    </p>
                    <Button
                      disabled={busy || item.claimed || progress < item.target}
                      onClick={() =>
                        void action(
                          "claim_reward_achievement",
                          { p_code: item.code, p_revision: item.revision },
                          "รับรางวัลความสำเร็จแล้ว",
                        )
                      }
                    >
                      {item.claimed ? "รับแล้ว" : "รับรางวัล"}
                    </Button>
                  </article>
                );
              })}
            {section === "shop" && (
              <>
                <div className={styles.tabs}>
                  <Button
                    variant={tab === "shop" ? "default" : "outline"}
                    onClick={() => setTab("shop")}
                  >
                    ร้านค้า
                  </Button>
                  <Button
                    variant={tab === "inventory" ? "default" : "outline"}
                    disabled={!data.access.inventory}
                    onClick={() => setTab("inventory")}
                  >
                    ของของฉัน
                  </Button>
                </div>
                {tab === "inventory" && (
                  <div className={styles.tabs}>
                    {(["color", "frame", "effect"] as const).map((kind) => (
                      <Button
                        key={kind}
                        variant="outline"
                        size="sm"
                        disabled={busy || !data.equipped[kind]}
                        onClick={() =>
                          void action(
                            "equip_cosmetic",
                            { p_kind: kind, p_code: null },
                            "คืนค่าเริ่มต้นแล้ว",
                          )
                        }
                      >
                        คืนค่า
                        {kind === "color"
                          ? "สีชื่อ"
                          : kind === "frame"
                            ? "กรอบ"
                            : "เอฟเฟกต์"}
                      </Button>
                    ))}
                  </div>
                )}
                <div className={styles.grid}>
                  {data.items
                    .filter((item) =>
                      tab === "inventory" ? item.owned : item.active,
                    )
                    .map((item) => (
                      <article key={item.code} className={styles.card}>
                        <div
                          className={`${styles.preview} ${styles[item.style]}`}
                        >
                          doomovie
                        </div>
                        <h3>{item.name}</h3>
                        <p>
                          {item.price} เหรียญ · ระดับ {item.minLevel}
                        </p>
                        {tab === "shop" ? (
                          <Button
                            disabled={
                              busy ||
                              item.owned ||
                              data.coins < item.price ||
                              data.level < item.minLevel
                            }
                            onClick={() => setPurchase(item)}
                          >
                            {item.owned ? "มีแล้ว" : "ซื้อของตกแต่ง"}
                          </Button>
                        ) : (
                          <Button
                            disabled={
                              busy || data.equipped[item.kind] === item.code
                            }
                            onClick={() =>
                              void action(
                                "equip_cosmetic",
                                { p_kind: item.kind, p_code: item.code },
                                "ใช้ของตกแต่งแล้ว",
                              )
                            }
                          >
                            {data.equipped[item.kind] === item.code
                              ? "กำลังใช้"
                              : "เลือกใช้"}
                          </Button>
                        )}
                      </article>
                    ))}
                </div>
                {tab === "inventory" &&
                  !data.items.some((item) => item.owned) && (
                    <p>ยังไม่มีของตกแต่ง รับรางวัลหรือเลือกซื้อในร้านค้าได้</p>
                  )}
                {purchase && (
                  <section
                    className={styles.confirm}
                    aria-label="ยืนยันซื้อของตกแต่ง"
                  >
                    <h3>ยืนยันซื้อ {purchase.name}</h3>
                    <p>
                      ใช้ {purchase.price} เหรียญ · เหลือ{" "}
                      {Math.max(0, data.coins - purchase.price)} เหรียญ
                    </p>
                    <Button
                      disabled={busy}
                      onClick={() =>
                        void action(
                          "buy_cosmetic",
                          {
                            p_code: purchase.code,
                            p_revision: purchase.revision,
                          },
                          "ซื้อของตกแต่งแล้ว ไปเลือกใช้ในของของฉันได้",
                        )
                      }
                    >
                      ยืนยันซื้อ
                    </Button>
                    <Button
                      disabled={busy}
                      variant="outline"
                      onClick={() => setPurchase(null)}
                    >
                      ยกเลิก
                    </Button>
                  </section>
                )}
              </>
            )}
            {section === "wallet" && (
              <>
                <article className={styles.card}>
                  <h3>ความก้าวหน้าของฉัน</h3>
                  <p>เช็กอินสะสม {data.checkins} วัน</p>
                  <p>
                    {data.nextLevelXp === null
                      ? "ถึงระดับสูงสุดแล้ว"
                      : `อีก ${Math.max(0, data.nextLevelXp - data.xp)} XP ถึงระดับถัดไป`}
                  </p>
                  <Button
                    variant="outline"
                    disabled={busy}
                    onClick={() =>
                      void action("my_rewards", {}, "โหลดข้อมูลล่าสุดแล้ว")
                    }
                  >
                    โหลดข้อมูลล่าสุด
                  </Button>
                </article>
                <h3>รายการล่าสุด</h3>
                {data.history.length === 0 && <p>ยังไม่มีรายการรับหรือใช้เหรียญ</p>}
                {data.history.map((entry, i) => (
                  <article
                    className={styles.history}
                    key={`${entry.createdAt}-${i}`}
                  >
                    <div>
                      <strong>{entry.label}</strong>
                      <small>
                        {new Date(entry.createdAt).toLocaleString("th-TH")}
                      </small>
                    </div>
                    <span>
                      {entry.coins >= 0 ? "+" : ""}
                      {entry.coins} เหรียญ · +{entry.xp} XP
                    </span>
                  </article>
                ))}
              </>
            )}
          </>
        )}
      </div>
    </Modal>
  );
}

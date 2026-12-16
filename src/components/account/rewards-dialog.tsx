"use client";
import { useState } from "react";
import Image from "next/image";
import {
  ArrowDownLeft,
  ArrowUpRight,
  CalendarCheck,
  Check,
  CheckCheck,
  ChevronRight,
  Coins,
  Gift,
  History,
  LockKeyhole,
  Palette,
  RefreshCw,
  ShoppingBag,
  Sparkles,
  TrendingUp,
  Trophy,
  UserRound,
} from "lucide-react";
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
import { DailyMusic } from "./daily-music";
import { cosmeticClass } from "./cosmetic-style";
import type { CosmeticStyle } from "@/lib/account/cosmetics";

const kindNames = { color: "สีชื่อ", frame: "กรอบโปรไฟล์", effect: "เอฟเฟกต์" };
const descriptions = {
  daily: "แวะมาเช็กอิน เก็บรางวัลเล็ก ๆ ได้ทุกวัน",
  achievements: "ทุกความก้าวหน้ามีรางวัลรออยู่",
  shop: "เลือกสไตล์ที่ใช่ ให้โปรไฟล์เป็นคุณมากขึ้น",
  wallet: "ติดตามความก้าวหน้าและเหรียญของคุณ",
};

function ItemPreview({
  item,
  name = "doomovie",
  photo = "",
  outfit = {},
}: {
  item?: Rewards["items"][number] | undefined;
  name?: string;
  photo?: string;
  outfit?: Partial<Record<"color" | "frame" | "effect", CosmeticStyle>>;
}) {
  const [failedPhoto, setFailedPhoto] = useState("");
  const look = item ? { ...outfit, [item.kind]: item.style } : outfit;
  return (
    <div
      className={`${styles.preview} ${item ? styles[`preview_${item.kind}`] : styles.outfitPreview}`}
      aria-label={item ? `ตัวอย่าง ${item.name}` : "ตัวอย่างโปรไฟล์ที่เลือกใช้"}
    >
      <div className={styles.previewDots} aria-hidden="true">
        <i />
        <i />
        <i />
      </div>
      <span
        className={`${styles.sampleAvatar} ${cosmeticClass("frame", look.frame)}`}
      >
        {photo && failedPhoto !== photo ? (
          <Image
            unoptimized
            src={photo}
            alt=""
            width={48}
            height={48}
            onError={() => setFailedPhoto(photo)}
          />
        ) : (
          <UserRound size={22} aria-hidden="true" />
        )}
      </span>
      <strong
        className={`${cosmeticClass("color", look.color)} ${cosmeticClass("effect", look.effect)}`}
      >
        {name}
        <span className={styles.sampleCaption}>โปรไฟล์ของคุณ</span>
      </strong>
      <span className={styles.previewSpark} aria-hidden="true">
        ✧
      </span>
    </div>
  );
}

export function RewardsDialog({
  section,
  data,
  onClose,
  onUpdate,
  displayName = "doomovie",
  photo = "",
}: {
  section: RewardSection;
  data: Rewards;
  onClose: () => void;
  onUpdate: (data: Rewards) => void;
  displayName?: string;
  photo?: string;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [purchase, setPurchase] = useState<Rewards["items"][number] | null>(
    null,
  );
  const [tab, setTab] = useState<"shop" | "inventory">("shop");
  const [trying, setTrying] = useState<string | null>(null);
  const [search, setSearch] = useState("");
  const [sort, setSort] = useState("level");
  const [filter, setFilter] = useState<"all" | "color" | "frame" | "effect">(
    "all",
  );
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
  const completed = data.achievements.filter((item) => item.claimed).length;
  const owned = data.items.filter((item) => item.owned).length;
  const outfit: Partial<Record<"color" | "frame" | "effect", CosmeticStyle>> =
    {};
  for (const kind of ["color", "frame", "effect"] as const) {
    const selected = data.items.find(
      (item) => item.code === data.equipped[kind] && item.owned,
    );
    if (selected) outfit[kind] = selected.style;
  }
  const tried = data.items.find(
    (item) =>
      item.code === trying && (tab === "shop" ? item.active : item.owned),
  );
  const visibleItems = data.items
    .filter(
      (item) =>
        (tab === "inventory" ? item.owned : item.active) &&
        (filter === "all" || item.kind === filter) &&
        item.name
          .toLocaleLowerCase()
          .includes(search.trim().toLocaleLowerCase()),
    )
    .sort((a, b) =>
      sort === "price"
        ? a.price - b.price || a.minLevel - b.minLevel
        : sort === "name"
          ? a.name.localeCompare(b.name, "th")
          : a.minLevel - b.minLevel || a.price - b.price,
    );
  const access = data.access[section];
  return (
    <Modal
      open
      onOpenChange={(open) => {
        if (!open && !busy) onClose();
      }}
      title={rewardTitles[section]}
      description={descriptions[section]}
      className={`${styles.dialog} ${section === "shop" ? styles.shopDialog : ""}`}
    >
      <div className={styles.summary} aria-label="สรุปรางวัลของฉัน">
        <div className={styles.levelMetric}>
          <span className={styles.metricIcon}>
            <TrendingUp size={18} aria-hidden="true" />
          </span>
          <div>
            <small>ระดับสมาชิก</small>
            <strong>ระดับ {data.level}</strong>
          </div>
        </div>
        <div>
          <small>ประสบการณ์</small>
          <strong>
            {data.xp.toLocaleString("th-TH")} <span>XP</span>
          </strong>
        </div>
        <div className={styles.coinMetric}>
          <small>เหรียญของฉัน</small>
          <strong>
            <Coins size={16} aria-hidden="true" />
            {data.coins.toLocaleString("th-TH")} <span>เหรียญ</span>
          </strong>
        </div>
      </div>
      <div
        className={styles.content}
        aria-busy={busy}
        tabIndex={0}
        aria-label={`เนื้อหา${rewardTitles[section]}`}
      >
        {error && (
          <p role="alert" className={styles.error}>
            {error}
          </p>
        )}
        {notice && (
          <p role="status" className={styles.notice}>
            <CheckCheck size={16} aria-hidden="true" />
            {notice}
          </p>
        )}
        {!access ? (
          <div className={styles.empty}>
            <LockKeyhole aria-hidden="true" />
            <h3>ยังไม่เปิดใช้งาน</h3>
            <p>ผู้ดูแลล็อกฟังก์ชันนี้ชั่วคราว</p>
          </div>
        ) : (
          <>
            {section === "daily" && (
              <>
                <article
                  className={`${styles.dailyHero} ${data.checkedIn ? styles.checkedIn : ""}`}
                >
                  <div className={styles.dailyIcon}>
                    {data.checkedIn ? (
                      <CheckCheck size={29} aria-hidden="true" />
                    ) : (
                      <CalendarCheck size={29} aria-hidden="true" />
                    )}
                  </div>
                  <span className={styles.eyebrow}>รางวัลประจำวัน</span>
                  <h3>
                    {data.checkedIn ? "เก็บรางวัลวันนี้แล้ว" : "วันดี ๆ เริ่มที่การเช็กอิน"}
                  </h3>
                  <p>
                    {data.checkedIn
                      ? "พรุ่งนี้แวะมารับรางวัลกันอีกนะ"
                      : "แวะมาทักทาย แล้วรับรางวัลของคุณ"}
                  </p>
                  <div className={styles.rewardPills}>
                    <span>
                      <Sparkles size={15} aria-hidden="true" />+{data.dailyXp}{" "}
                      XP
                    </span>
                    <span>
                      <Coins size={15} aria-hidden="true" />+{data.dailyCoins}{" "}
                      เหรียญ
                    </span>
                  </div>
                  <Button
                    className={styles.dailyButton}
                    disabled={busy || data.checkedIn}
                    onClick={() =>
                      void action("claim_daily_reward", {}, "รับรางวัลเช็กอินแล้ว")
                    }
                  >
                    {data.checkedIn ? (
                      <>
                        <Check size={16} aria-hidden="true" />
                        รับรางวัลวันนี้แล้ว
                      </>
                    ) : (
                      <>
                        <Gift size={16} aria-hidden="true" />
                        เช็กอินรับรางวัล
                      </>
                    )}
                  </Button>
                  <small>รับได้วันละครั้ง · เริ่มวันใหม่เวลา 00:00 น. ตามเวลาไทย</small>
                </article>
                <DailyMusic />
                <div className={styles.dailyFoot}>
                  <span className={styles.smallIcon}>
                    <CalendarCheck size={19} aria-hidden="true" />
                  </span>
                  <div>
                    <strong>เช็กอินสะสม {data.checkins} วัน</strong>
                    <p>สะสมวันเช็กอินเพื่อปลดล็อกรางวัลความสำเร็จ</p>
                  </div>
                  <ChevronRight size={16} aria-hidden="true" />
                </div>
              </>
            )}
            {section === "achievements" && (
              <>
                <div className={styles.sectionHeading}>
                  <div>
                    <h3>เส้นทางความสำเร็จ</h3>
                    <p>ทำครบเงื่อนไขแล้วกดรับรางวัลได้เลย</p>
                  </div>
                  <span className={styles.counter}>
                    {completed}/{data.achievements.length} สำเร็จ
                  </span>
                </div>
                <div className={styles.achievementList}>
                  {data.achievements.map((item) => {
                    const progress =
                      item.metric === "checkins" ? data.checkins : data.level;
                    const eligible = progress >= item.target;
                    return (
                      <article
                        key={item.code}
                        className={`${styles.achievement} ${item.claimed ? styles.achieved : ""}`}
                      >
                        <div className={styles.achievementIcon}>
                          {item.claimed ? (
                            <Check size={21} aria-hidden="true" />
                          ) : item.metric === "level" ? (
                            <Trophy size={21} aria-hidden="true" />
                          ) : (
                            <CalendarCheck size={21} aria-hidden="true" />
                          )}
                        </div>
                        <div className={styles.achievementBody}>
                          <div className={styles.achievementTitle}>
                            <h3>{item.name}</h3>
                            <span>
                              {Math.min(progress, item.target)}/{item.target}
                            </span>
                          </div>
                          <p>
                            {item.metric === "checkins"
                              ? `เช็กอินสะสม ${item.target} วัน`
                              : `ก้าวสู่ระดับ ${item.target}`}
                          </p>
                          <progress
                            value={Math.min(progress, item.target)}
                            max={Math.max(1, item.target)}
                            aria-label={`ความคืบหน้า ${item.name}`}
                          />
                          <div className={styles.achievementBottom}>
                            <div className={styles.rewardText}>
                              <span>
                                <Sparkles size={12} aria-hidden="true" />
                                {item.xp} XP
                              </span>
                              <span>
                                <Coins size={12} aria-hidden="true" />
                                {item.coins} เหรียญ
                              </span>
                              {item.itemCode && (
                                <span>
                                  <Gift size={12} aria-hidden="true" />
                                  {data.items.find(
                                    (i) => i.code === item.itemCode,
                                  )?.name || "ของตกแต่ง"}
                                </span>
                              )}
                            </div>
                            <Button
                              size="sm"
                              variant={
                                item.claimed || !eligible
                                  ? "outline"
                                  : "default"
                              }
                              disabled={busy || item.claimed || !eligible}
                              onClick={() =>
                                void action(
                                  "claim_reward_achievement",
                                  {
                                    p_code: item.code,
                                    p_revision: item.revision,
                                  },
                                  "รับรางวัลความสำเร็จแล้ว",
                                )
                              }
                            >
                              {item.claimed ? (
                                <>
                                  <Check size={14} aria-hidden="true" />
                                  รับแล้ว
                                </>
                              ) : (
                                "รับรางวัล"
                              )}
                            </Button>
                          </div>
                        </div>
                      </article>
                    );
                  })}
                </div>
                {data.achievements.length === 0 && (
                  <div className={styles.empty}>
                    <Trophy aria-hidden="true" />
                    <h3>ยังไม่มีความสำเร็จที่เปิดรับรางวัล</h3>
                    <p>กลับมาดูใหม่ได้ภายหลัง</p>
                  </div>
                )}
              </>
            )}
            {section === "shop" && (
              <>
                <section className={styles.atelier} aria-label="ห้องลองของตกแต่ง">
                  <div className={styles.atelierHeading}>
                    <span>
                      <Sparkles size={15} aria-hidden="true" />
                      แต่งสไตล์ของคุณ
                    </span>
                    <small>
                      {data.items.filter((item) => item.active).length}{" "}
                      แบบให้เลือก
                    </small>
                  </div>
                  <ItemPreview
                    item={tried}
                    name={displayName}
                    photo={photo}
                    outfit={outfit}
                  />
                  <div className={styles.tryCaption}>
                    <span>
                      {tried ? `กำลังลอง: ${tried.name}` : "สไตล์ที่คุณเลือกใช้อยู่"}
                    </span>
                    {tried && (
                      <Button
                        size="sm"
                        variant="ghost"
                        onClick={() => setTrying(null)}
                      >
                        เลิกลอง
                      </Button>
                    )}
                  </div>
                  <p>ลองดูก่อนได้โดยไม่เสียเหรียญ · มีผลจริงเมื่อซื้อและเลือกใช้เท่านั้น</p>
                </section>
                <div className={styles.shopToolbar}>
                  <div
                    className={styles.tabs}
                    role="group"
                    aria-label="เลือกร้านค้าหรือคลัง"
                  >
                    <Button
                      variant="ghost"
                      aria-pressed={tab === "shop"}
                      onClick={() => {
                        setTab("shop");
                        setPurchase(null);
                        setTrying(null);
                      }}
                    >
                      <ShoppingBag size={15} aria-hidden="true" />
                      ร้านค้า
                    </Button>
                    <Button
                      variant="ghost"
                      aria-pressed={tab === "inventory"}
                      disabled={!data.access.inventory}
                      onClick={() => {
                        setTab("inventory");
                        setPurchase(null);
                        setTrying(null);
                      }}
                    >
                      ของของฉัน
                      <span className={styles.tabCount} aria-hidden="true">
                        {owned}
                      </span>
                    </Button>
                  </div>
                  <span className={styles.shopHint}>
                    ของตกแต่งโปรไฟล์ · ไม่ใช้เงินจริง
                  </span>
                </div>
                {purchase ? (
                  <section
                    className={styles.confirm}
                    aria-label="ยืนยันซื้อของตกแต่ง"
                  >
                    <span className={styles.eyebrow}>ตรวจสอบก่อนซื้อ</span>
                    <h3>ยืนยันซื้อ {purchase.name}</h3>
                    <ItemPreview
                      item={purchase}
                      name={displayName}
                      photo={photo}
                      outfit={outfit}
                    />
                    <div className={styles.receipt}>
                      <span>
                        ราคาสินค้า<strong>{purchase.price} เหรียญ</strong>
                      </span>
                      <span>
                        เหรียญคงเหลือหลังซื้อ
                        <strong>
                          {Math.max(0, data.coins - purchase.price)} เหรียญ
                        </strong>
                      </span>
                    </div>
                    <div className={styles.confirmActions}>
                      <Button
                        variant="outline"
                        disabled={busy}
                        onClick={() => setPurchase(null)}
                      >
                        ยกเลิก
                      </Button>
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
                    </div>
                  </section>
                ) : (
                  <>
                    <div
                      className={styles.filters}
                      role="group"
                      aria-label="ประเภทของตกแต่ง"
                    >
                      {(["all", "color", "frame", "effect"] as const).map(
                        (kind) => (
                          <button
                            key={kind}
                            type="button"
                            aria-pressed={filter === kind}
                            onClick={() => setFilter(kind)}
                          >
                            {kind === "all" ? "ทั้งหมด" : kindNames[kind]}
                          </button>
                        ),
                      )}
                    </div>
                    <div className={styles.catalogTools}>
                      <label>
                        ค้นหาของตกแต่ง
                        <input
                          value={search}
                          onChange={(event) => setSearch(event.target.value)}
                          maxLength={60}
                          placeholder="เช่น ออโรร่า / มงกุฎ / ประกาย"
                        />
                      </label>
                      <label>
                        เรียงสินค้า
                        <select
                          value={sort}
                          onChange={(event) => setSort(event.target.value)}
                        >
                          <option value="level">ระดับเริ่มต้นก่อน</option>
                          <option value="price">ราคาน้อยไปมาก</option>
                          <option value="name">ชื่อสินค้า</option>
                        </select>
                      </label>
                    </div>
                    {tab === "inventory" && (
                      <div className={styles.resetRow}>
                        <span>กลับไปใช้สไตล์เริ่มต้น</span>
                        {(["color", "frame", "effect"] as const).map((kind) => (
                          <Button
                            key={kind}
                            variant="ghost"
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
                      {visibleItems.map((item) => {
                        const equipped = data.equipped[item.kind] === item.code;
                        const lowLevel = data.level < item.minLevel;
                        const missingCoins = Math.max(
                          0,
                          item.price - data.coins,
                        );
                        return (
                          <article
                            key={item.code}
                            className={`${styles.product} ${trying === item.code ? styles.tryingProduct : ""}`}
                          >
                            <div className={styles.productPreview}>
                              <ItemPreview
                                item={item}
                                name={displayName}
                                photo={photo}
                              />
                              {item.owned && (
                                <span className={styles.ownedBadge}>
                                  <Check size={11} aria-hidden="true" />
                                  {equipped ? "กำลังใช้" : "มีแล้ว"}
                                </span>
                              )}
                            </div>
                            <div className={styles.productBody}>
                              <span className={styles.productKind}>
                                {kindNames[item.kind]}
                              </span>
                              <h3>{item.name}</h3>
                              <Button
                                variant="ghost"
                                size="sm"
                                aria-pressed={trying === item.code}
                                onClick={() => setTrying(item.code)}
                                aria-label={`ลอง ${item.name}`}
                              >
                                ลองกับโปรไฟล์ของฉัน
                              </Button>
                              <div className={styles.productPrice}>
                                <strong>
                                  <Coins size={14} aria-hidden="true" />
                                  {item.price.toLocaleString("th-TH")}
                                </strong>
                                <span>ระดับ {item.minLevel}</span>
                              </div>
                              {tab === "shop" ? (
                                <Button
                                  variant={item.owned ? "outline" : "default"}
                                  disabled={
                                    busy ||
                                    item.owned ||
                                    missingCoins > 0 ||
                                    lowLevel
                                  }
                                  onClick={() => setPurchase(item)}
                                >
                                  {item.owned ? (
                                    <>
                                      <Check size={14} aria-hidden="true" />
                                      มีแล้ว
                                    </>
                                  ) : (
                                    "ซื้อของตกแต่ง"
                                  )}
                                </Button>
                              ) : (
                                <Button
                                  variant={equipped ? "outline" : "default"}
                                  disabled={busy || equipped}
                                  onClick={() =>
                                    void action(
                                      "equip_cosmetic",
                                      { p_kind: item.kind, p_code: item.code },
                                      "ใช้ของตกแต่งแล้ว",
                                    )
                                  }
                                >
                                  {equipped ? "กำลังใช้" : "เลือกใช้"}
                                </Button>
                              )}
                              <small className={styles.purchaseHint}>
                                {item.owned
                                  ? equipped
                                    ? "แสดงบนโปรไฟล์ของคุณแล้ว"
                                    : "พร้อมเลือกใช้ในของของฉัน"
                                  : lowLevel
                                    ? `ปลดล็อกเมื่อถึงระดับ ${item.minLevel}`
                                    : missingCoins > 0
                                      ? `ยังขาดอีก ${missingCoins.toLocaleString("th-TH")} เหรียญ`
                                      : "พร้อมเป็นสไตล์ใหม่ของคุณ"}
                              </small>
                            </div>
                          </article>
                        );
                      })}
                    </div>
                    {visibleItems.length === 0 && (
                      <div className={styles.empty}>
                        <Palette aria-hidden="true" />
                        <h3>
                          {tab === "inventory"
                            ? "ยังไม่มีของตกแต่งในหมวดนี้"
                            : "ยังไม่มีสินค้าในหมวดนี้"}
                        </h3>
                        <p>
                          {tab === "inventory"
                            ? "สะสมเหรียญจากเช็กอินและรางวัล แล้วเลือกสไตล์ที่ชอบในร้านค้า"
                            : "ลองเลือกหมวดอื่นหรือกลับมาดูใหม่"}
                        </p>
                      </div>
                    )}
                  </>
                )}
              </>
            )}
            {section === "wallet" && (
              <>
                <article className={styles.walletHero}>
                  <div className={styles.walletIcon}>
                    <Coins size={26} aria-hidden="true" />
                  </div>
                  <div>
                    <span className={styles.eyebrow}>ยอดเหรียญคงเหลือ</span>
                    <strong className={styles.balance}>
                      {data.coins.toLocaleString("th-TH")}
                      <span>เหรียญ</span>
                    </strong>
                    <p>ใช้เลือกของตกแต่งในร้านค้าของคุณ</p>
                  </div>
                </article>
                <div className={styles.walletStats}>
                  <article>
                    <CalendarCheck size={18} aria-hidden="true" />
                    <strong>
                      {data.checkins}
                      <small>วัน</small>
                    </strong>
                    <span>เช็กอินสะสม</span>
                  </article>
                  <article>
                    <Trophy size={18} aria-hidden="true" />
                    <strong>
                      {completed}
                      <small>รายการ</small>
                    </strong>
                    <span>ความสำเร็จที่รับแล้ว</span>
                  </article>
                  <article>
                    <ShoppingBag size={18} aria-hidden="true" />
                    <strong>
                      {owned}
                      <small>ชิ้น</small>
                    </strong>
                    <span>ของตกแต่งที่มี</span>
                  </article>
                </div>
                <article className={styles.levelCard}>
                  <div>
                    <TrendingUp size={17} aria-hidden="true" />
                    <h3>ความก้าวหน้าของฉัน</h3>
                    <strong>ระดับ {data.level}</strong>
                  </div>
                  <p>
                    เช็กอินสะสม {data.checkins} วัน ·{" "}
                    {data.nextLevelXp === null
                      ? "ถึงระดับสูงสุดแล้ว"
                      : `อีก ${Math.max(0, data.nextLevelXp - data.xp)} XP ถึงระดับถัดไป`}
                  </p>
                </article>
                <div className={styles.sectionHeading}>
                  <h3>
                    <History size={17} aria-hidden="true" />
                    รายการล่าสุด
                  </h3>
                  <Button
                    size="sm"
                    variant="ghost"
                    disabled={busy}
                    onClick={() =>
                      void action("my_rewards", {}, "โหลดข้อมูลล่าสุดแล้ว")
                    }
                  >
                    <RefreshCw size={14} aria-hidden="true" />
                    โหลดข้อมูลล่าสุด
                  </Button>
                </div>
                {data.history.length === 0 ? (
                  <div className={styles.empty}>
                    <History aria-hidden="true" />
                    <h3>ยังไม่มีรายการรับหรือใช้เหรียญ</h3>
                    <p>เมื่อเช็กอิน รับรางวัล หรือซื้อของ รายการจะแสดงที่นี่</p>
                  </div>
                ) : (
                  <div className={styles.historyList}>
                    {data.history.map((entry, i) => (
                      <article
                        className={styles.history}
                        key={`${entry.createdAt}-${i}`}
                      >
                        <span
                          className={`${styles.historyIcon} ${entry.coins < 0 ? styles.spent : ""}`}
                        >
                          {entry.coins < 0 ? (
                            <ArrowUpRight size={17} aria-hidden="true" />
                          ) : (
                            <ArrowDownLeft size={17} aria-hidden="true" />
                          )}
                        </span>
                        <div>
                          <strong>{entry.label}</strong>
                          <small>
                            {new Date(entry.createdAt).toLocaleString("th-TH", {
                              day: "numeric",
                              month: "short",
                              hour: "2-digit",
                              minute: "2-digit",
                            })}
                          </small>
                        </div>
                        <span
                          className={`${styles.historyAmount} ${entry.coins < 0 ? styles.spentAmount : ""}`}
                        >
                          {entry.coins >= 0 ? "+" : ""}
                          {entry.coins} เหรียญ<small>+{entry.xp} XP</small>
                        </span>
                      </article>
                    ))}
                  </div>
                )}
              </>
            )}
          </>
        )}
      </div>
      <footer className={styles.footer}>
        <LockKeyhole size={12} aria-hidden="true" />
        ไม่มีเงินจริง · ไม่ให้รางวัลจากการดูวิดีโอ
      </footer>
    </Modal>
  );
}

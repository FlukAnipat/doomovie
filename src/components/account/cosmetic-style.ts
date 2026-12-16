import type { CosmeticStyle } from "@/lib/account/cosmetics";
import styles from "./cosmetics.module.css";
export function cosmeticClass(
  kind: "color" | "frame" | "effect",
  style?: CosmeticStyle | null,
) {
  return style
    ? `${styles[kind]} ${styles[kind === "color" ? `color_${style}` : style] ?? ""}`
    : "";
}

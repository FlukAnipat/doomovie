"use client";
import { useEffect, useState } from "react";
import { Megaphone } from "lucide-react";
import { profileRpc, profileSchema } from "@/lib/account/profile";
import styles from "./account.module.css";

export function AppAnnouncement() {
  const [text, setText] = useState("");
  useEffect(() => {
    let active = true;
    const abort = new AbortController();
    void profileRpc(
      "my_profile",
      undefined,
      AbortSignal.any([abort.signal, AbortSignal.timeout(8000)]),
    )
      .then((value) => {
        const profile = profileSchema.safeParse(value);
        if (active && profile.success)
          setText(profile.data.announcement.trim());
      })
      .catch(() => {});
    return () => {
      active = false;
      abort.abort();
    };
  }, []);
  return text ? (
    <aside className={styles.appAnnouncement} aria-label="ประกาศถึงสมาชิก">
      <Megaphone size={18} aria-hidden="true" />
      <p>{text}</p>
    </aside>
  ) : null;
}

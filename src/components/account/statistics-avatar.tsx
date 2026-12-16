"use client";
import Image from "next/image";
import { useEffect, useRef, useState } from "react";
import { UserRound } from "lucide-react";
import type { z } from "zod";
import { getBrowserClient } from "@/lib/supabase/browser";
import type { statisticsSchema } from "@/lib/account/statistics";
import styles from "./statistics.module.css";
import { cosmeticClass } from "./cosmetic-style";

type Rows = z.infer<typeof statisticsSchema>["items"];
const emptyRows: Rows = [];
export function useStatisticsPhotos(items: Rows = emptyRows) {
  const [photos, setPhotos] = useState<Record<string, string>>({});
  const cache = useRef(new Map<string, { url: string; until: number }>());
  useEffect(() => {
    let active = true;
    async function load() {
      const paths = [
        ...new Set(
          items.flatMap((item) =>
            item.presentation?.avatarPath ? [item.presentation.avatarPath] : [],
          ),
        ),
      ];
      const eligible = new Set(paths);
      for (const path of cache.current.keys())
        if (!eligible.has(path)) cache.current.delete(path);
      const missing = paths.filter(
        (path) => (cache.current.get(path)?.until ?? 0) <= Date.now(),
      );
      try {
        if (missing.length) {
          const result = await getBrowserClient()
            .storage.from("avatars")
            .createSignedUrls(missing, 120);
          if (!active) return;
          for (const entry of result.data ?? []) {
            if (
              entry.path &&
              eligible.has(entry.path) &&
              !entry.error &&
              entry.signedUrl
            )
              cache.current.set(entry.path, {
                url: entry.signedUrl,
                until: Date.now() + 90000,
              });
          }
        }
      } catch {
        // The private photo is optional; never block statistics or invent an image.
      }
      if (active)
        setPhotos(
          Object.fromEntries(
            paths.flatMap((path) => {
              const cached = cache.current.get(path);
              return cached && cached.until > Date.now()
                ? [[path, cached.url]]
                : [];
            }),
          ),
        );
    }
    void load();
    return () => {
      active = false;
    };
  }, [items]);
  return photos;
}
export function StatisticsAvatar({
  photo,
  frame,
  name,
}: {
  photo: string;
  frame: NonNullable<Rows[number]["presentation"]>["frame"] | undefined;
  name: string;
}) {
  const [failedPhoto, setFailedPhoto] = useState("");
  return (
    <span
      className={`${styles.avatar} ${cosmeticClass("frame", frame)}`}
      data-frame={frame ?? "none"}
    >
      {photo && failedPhoto !== photo ? (
        <Image
          src={photo}
          alt={`รูปโปรไฟล์ของ ${name}`}
          width={52}
          height={52}
          unoptimized
          onError={() => setFailedPhoto(photo)}
        />
      ) : (
        <UserRound size={24} aria-hidden="true" />
      )}
    </span>
  );
}

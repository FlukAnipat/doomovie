"use client";
import Image from "next/image";
import {
  createContext,
  useContext,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { z } from "zod";
import type { SupabaseClient } from "@supabase/supabase-js";
import { UserRound } from "lucide-react";
import { getBrowserClient } from "@/lib/supabase/browser";
import styles from "./room-people.module.css";
import { subscribeQueueInvalidation } from "@/lib/room/queue-updates";
import { cosmeticStyleSchema } from "@/lib/account/cosmetics";
import { cosmeticClass } from "@/components/account/cosmetic-style";

const style = cosmeticStyleSchema.nullable().catch(null);
export const roomPeopleSchema = z
  .array(
    z.object({
      userId: z.uuid(),
      displayName: z.string().min(1).max(40),
      avatarPath: z.string().max(100).nullable(),
      color: style,
      frame: style,
      effect: style,
    }),
  )
  .max(60);
type Person = z.infer<typeof roomPeopleSchema>[number] & { photo: string };
const People = createContext<Record<string, Person>>({});
export function RoomPeopleProvider({
  roomId,
  connected,
  children,
}: {
  roomId: string;
  connected: boolean;
  children: ReactNode;
}) {
  const [people, setPeople] = useState<Record<string, Person>>({});
  const cache = useRef(new Map<string, { url: string; until: number }>());
  useEffect(() => {
    const abort = new AbortController();
    let running = false;
    const client = getBrowserClient() as unknown as SupabaseClient;
    async function load() {
      if (running || !connected || abort.signal.aborted) return;
      running = true;
      try {
        const result = await client
          .rpc("room_account_profiles", { p_room_id: roomId })
          .abortSignal(
            AbortSignal.any([abort.signal, AbortSignal.timeout(8000)]),
          );
        const parsed = roomPeopleSchema.safeParse(result.data);
        if (result.error || !parsed.success) return;
        const eligible = new Set(
          parsed.data.flatMap((person) =>
            person.avatarPath ? [person.avatarPath] : [],
          ),
        );
        for (const path of cache.current.keys())
          if (!eligible.has(path)) cache.current.delete(path);
        const entries = await Promise.all(
          parsed.data.map(async (person) => {
            let photo = "";
            // Only the canonical private path is eligible, never arbitrary URLs.
            if (person.avatarPath === `${person.userId}/avatar.webp`) {
              const cached = cache.current.get(person.avatarPath);
              if (cached && cached.until > Date.now()) photo = cached.url;
              else {
                const signed = await client.storage
                  .from("avatars")
                  .createSignedUrl(person.avatarPath, 120);
                if (!signed.error && signed.data) {
                  photo = signed.data.signedUrl;
                  cache.current.set(person.avatarPath, {
                    url: photo,
                    until: Date.now() + 90000,
                  });
                }
              }
            }
            return [person.userId, { ...person, photo }] as const;
          }),
        );
        if (!abort.signal.aborted) setPeople(Object.fromEntries(entries));
      } catch {
        /* Protected roster names remain the fallback; never invent cosmetics. */
      } finally {
        running = false;
      }
    }
    void load();
    const refresh = () => {
      if (!document.hidden) void load();
    };
    const profileChanged = () => {
      cache.current.clear();
      refresh();
    };
    const timer = window.setInterval(refresh, 15000);
    window.addEventListener("focus", refresh);
    window.addEventListener("doomovie:profile-updated", profileChanged);
    const unsubscribeQueue = subscribeQueueInvalidation(roomId, refresh);
    return () => {
      abort.abort();
      window.clearInterval(timer);
      window.removeEventListener("focus", refresh);
      window.removeEventListener("doomovie:profile-updated", profileChanged);
      unsubscribeQueue();
    };
  }, [roomId, connected]);
  return <People.Provider value={people}>{children}</People.Provider>;
}
export function RoomPerson({
  userId,
  fallback,
  avatar = true,
}: {
  userId?: string | null;
  fallback: string;
  avatar?: boolean;
}) {
  const person = useContext(People)[userId ?? ""];
  return (
    <span className={styles.person}>
      {avatar && <RoomAvatar userId={userId ?? null} />}
      <span
        className={`${styles.name} ${cosmeticClass("color", person?.color)} ${cosmeticClass("effect", person?.effect)}`}
      >
        {person?.displayName || fallback}
      </span>
    </span>
  );
}
export function RoomAvatar({
  userId,
  size = 24,
}: {
  userId?: string | null;
  size?: 24 | 36;
}) {
  const person = useContext(People)[userId ?? ""];
  const [failedPhoto, setFailedPhoto] = useState("");
  return (
    <span
      className={`${styles.avatar} ${size === 36 ? styles.largeAvatar : ""} ${cosmeticClass("frame", person?.frame)}`}
      aria-hidden="true"
    >
      {person?.photo && failedPhoto !== person.photo ? (
        <Image
          unoptimized
          src={person.photo}
          alt=""
          width={size}
          height={size}
          onError={() => setFailedPhoto(person.photo)}
        />
      ) : (
        <UserRound size={14} />
      )}
    </span>
  );
}

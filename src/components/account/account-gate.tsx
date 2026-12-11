"use client";
import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import type { User } from "@supabase/supabase-js";
import { getBrowserClient } from "@/lib/supabase/browser";
import { accountNext } from "@/lib/account/contracts";
import { Brand } from "@/components/ui/brand";
import styles from "./account.module.css";

export function AccountGate({
  next = "/lobby",
  children,
}: {
  next?: string;
  children: (user: User) => React.ReactNode;
}) {
  const router = useRouter();
  const [user, setUser] = useState<User | null>(null);
  useEffect(() => {
    let active = true;
    let generation = 0;
    const auth = getBrowserClient().auth;
    async function check() {
      const own = ++generation;
      try {
        const { data, error } = await auth.getUser();
        if (!active || own !== generation) return;
        if (error || data.user?.is_anonymous !== false) {
          setUser(null);
          router.replace(
            `/login?next=${encodeURIComponent(accountNext(next))}`,
          );
        } else setUser(data.user);
      } catch {
        if (active && own === generation) {
          setUser(null);
          router.replace(
            `/login?next=${encodeURIComponent(accountNext(next))}`,
          );
        }
      }
    }
    void check();
    const { data } = auth.onAuthStateChange(() => {
      queueMicrotask(() => {
        if (active) void check();
      });
    });
    return () => {
      active = false;
      generation++;
      data.subscription.unsubscribe();
    };
  }, [next, router]);
  return user ? (
    children(user)
  ) : (
    <div className="page-container">
      <header className="site-header">
        <Brand />
      </header>
      <main className={styles.loading} role="status">
        กำลังตรวจสอบบัญชี…
      </main>
    </div>
  );
}

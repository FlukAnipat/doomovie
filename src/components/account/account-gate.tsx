"use client";
import { useEffect, useEffectEvent, useState } from "react";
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
  // The room layout persists between source menus. Keep the latest return
  // path without tearing down the auth subscription on every navigation.
  const redirectToLogin = useEffectEvent(() => {
    setUser(null);
    router.replace(`/login?next=${encodeURIComponent(accountNext(next))}`);
  });
  useEffect(() => {
    let active = true;
    let generation = 0;
    const auth = getBrowserClient().auth;
    async function check() {
      const own = ++generation;
      try {
        const { data, error } = await auth.getUser();
        if (!active || own !== generation) return;
        if (error || data.user?.is_anonymous !== false) redirectToLogin();
        else setUser(data.user);
      } catch {
        if (active && own === generation) redirectToLogin();
      }
    }
    void check();
    const { data } = auth.onAuthStateChange((event) => {
      if (event === "INITIAL_SESSION") return;
      queueMicrotask(() => {
        if (active) void check();
      });
    });
    return () => {
      active = false;
      generation++;
      data.subscription.unsubscribe();
    };
  }, []);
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

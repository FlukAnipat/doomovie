"use client";
import { useEffect } from "react";
import type { SupabaseClient } from "@supabase/supabase-js";
import { getBrowserClient } from "@/lib/supabase/browser";

/** Visible app time only. No playback signals, rewards, or client-supplied duration. */
export function AppPresence() {
  useEffect(() => {
    const abort = new AbortController();
    let busy = false;
    async function ping() {
      if (busy || document.hidden || abort.signal.aborted) return;
      busy = true;
      try {
        const client = getBrowserClient();
        const session = await client.auth.getSession();
        if (
          !session.data.session ||
          session.data.session.user.is_anonymous ||
          abort.signal.aborted
        )
          return;
        await (client as unknown as SupabaseClient)
          .rpc("record_app_presence")
          .abortSignal(
            AbortSignal.any([abort.signal, AbortSignal.timeout(8000)]),
          );
      } catch {
        /* Telemetry must not block sign-in, playback or navigation. */
      } finally {
        busy = false;
      }
    }
    void ping();
    const timer = window.setInterval(() => void ping(), 30000);
    return () => {
      abort.abort();
      window.clearInterval(timer);
    };
  }, []);
  return null;
}

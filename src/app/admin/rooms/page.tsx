"use client";
import Link from "next/link";
import { useEffect, useState } from "react";
import { AccountGate } from "@/components/account/account-gate";
import { LobbyContent } from "@/components/account/lobby";
import { profileRpc, settingsSchema } from "@/lib/account/profile";
import type { User } from "@supabase/supabase-js";

function AdminRooms({ user }: { user: User }) {
  const [allowed, setAllowed] = useState(false);
  const [error, setError] = useState("");
  useEffect(() => {
    const abort = new AbortController();
    void profileRpc(
      "admin_settings",
      undefined,
      AbortSignal.any([abort.signal, AbortSignal.timeout(8000)]),
    )
      .then((value) => {
        if (!settingsSchema.safeParse(value).success) throw new Error();
        if (!abort.signal.aborted) setAllowed(true);
      })
      .catch(() => {
        if (!abort.signal.aborted) setError("เปิดหน้านี้ไม่ได้ กรุณาตรวจสิทธิ์และลองใหม่");
      });
    return () => abort.abort();
  }, []);
  return (
    <>
      <div className="page-container" style={{ paddingTop: 16 }}>
        <Link href="/admin" className="text-link">
          กลับแผงจัดการเว็บ
        </Link>
        {!allowed && (
          <p role={error ? "alert" : "status"}>{error || "กำลังตรวจสิทธิ์…"}</p>
        )}
      </div>
      {allowed && <LobbyContent user={user} />}
    </>
  );
}
export default function AdminRoomsPage() {
  return (
    <AccountGate next="/admin/rooms">
      {(user) => <AdminRooms key={user.id} user={user} />}
    </AccountGate>
  );
}

import { Suspense } from "react";
import { AuthScreen } from "@/components/account/auth-screen";
export function HomeShell() {
  return (
    <Suspense fallback={<p>กำลังโหลด…</p>}>
      <AuthScreen mode="login" />
    </Suspense>
  );
}

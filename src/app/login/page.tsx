import { Suspense } from "react";
import { AuthScreen } from "@/components/account/auth-screen";
export default function LoginPage() {
  return (
    <Suspense fallback={<p>กำลังโหลด…</p>}>
      <AuthScreen mode="login" />
    </Suspense>
  );
}

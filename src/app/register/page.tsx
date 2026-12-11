import { Suspense } from "react";
import { AuthScreen } from "@/components/account/auth-screen";
export default function RegisterPage() {
  return (
    <Suspense fallback={<p>กำลังโหลด…</p>}>
      <AuthScreen mode="register" />
    </Suspense>
  );
}

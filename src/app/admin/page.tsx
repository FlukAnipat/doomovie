"use client";
import { AccountGate } from "@/components/account/account-gate";
import { AdminDashboard } from "@/components/admin/admin-dashboard";

export default function AdminPage() {
  return (
    <AccountGate next="/admin">
      {(user) => <AdminDashboard key={user.id} userId={user.id} />}
    </AccountGate>
  );
}

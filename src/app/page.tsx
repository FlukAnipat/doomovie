import { Clapperboard } from "lucide-react";

import { Button } from "@/components/ui/button";
import { getPublicEnv } from "@/lib/env";

export default function Home() {
  getPublicEnv();

  return (
    <main className="mx-auto flex min-h-svh max-w-3xl items-center px-6 py-12">
      <section
        aria-labelledby="welcome-title"
        className="w-full rounded-2xl border border-border bg-card p-6 sm:p-10"
      >
        <Clapperboard
          aria-hidden="true"
          className="mb-6 size-10 text-primary"
        />
        <p className="mb-2 text-sm font-medium text-primary">doomovie</p>
        <h1
          id="welcome-title"
          className="text-3xl leading-snug font-semibold sm:text-4xl"
        >
          ดูวิดีโอกับเพื่อน พร้อมกัน
        </h1>
        <p className="mt-4 leading-relaxed text-muted-foreground">
          พื้นฐานของเว็บพร้อมแล้ว ขั้นถัดไปจะเพิ่มหน้าสร้างห้อง เข้าห้อง และห้องดูวิดีโอภาษาไทย
        </p>
        <Button className="mt-8" disabled>
          สร้างห้อง (ยังไม่เปิดใช้งาน)
        </Button>
        <p className="mt-4 text-sm text-muted-foreground">
          ขณะนี้ยังไม่เชื่อมต่อ Supabase และยังสร้างห้องไม่ได้
        </p>
      </section>
    </main>
  );
}

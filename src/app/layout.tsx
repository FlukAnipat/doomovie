import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "doomovie — ดูวิดีโอกับเพื่อน",
  description: "ห้องดูวิดีโอกับเพื่อนแบบซิงก์พร้อมกัน",
};

export default function RootLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="th" className="dark">
      <body>{children}</body>
    </html>
  );
}

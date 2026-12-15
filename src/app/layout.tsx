import type { Metadata, Viewport } from "next";
import { Anuphan, Mitr } from "next/font/google";
import "./globals.css";
import { AppPresence } from "@/components/account/app-presence";

const anuphan = Anuphan({
  subsets: ["thai", "latin"],
  variable: "--font-anuphan",
  display: "swap",
});
const mitr = Mitr({
  subsets: ["thai", "latin"],
  weight: ["400", "500", "600"],
  variable: "--font-mitr",
  display: "swap",
});

export const metadata: Metadata = {
  applicationName: "doomovie",
  title: "doomovie — ดูวิดีโอกับเพื่อน",
  description: "ห้องดูวิดีโอกับเพื่อนแบบซิงก์พร้อมกัน",
  appleWebApp: { capable: true, title: "doomovie", statusBarStyle: "black" },
};
export const viewport: Viewport = { themeColor: "#0b1620" };

export default function RootLayout({
  children,
}: Readonly<{ children: React.ReactNode }>) {
  return (
    <html lang="th" className={`dark ${anuphan.variable} ${mitr.variable}`}>
      <body>
        <AppPresence />
        {children}
      </body>
    </html>
  );
}

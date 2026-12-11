import { HomeShell } from "@/components/home/home-shell";
import { getPublicEnv } from "@/lib/env";

export default function Home() {
  getPublicEnv();
  return <HomeShell />;
}

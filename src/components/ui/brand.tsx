import Link from "next/link";
import { Clapperboard } from "lucide-react";

export function Brand() {
  return (
    <Link href="/" className="brand" aria-label="doomovie กลับหน้าแรก">
      <span className="brand-mark">
        <Clapperboard aria-hidden="true" size={22} />
      </span>
      <span>
        doo<span className="accent">movie</span>
        <span className="brand-dot">.</span>
      </span>
    </Link>
  );
}

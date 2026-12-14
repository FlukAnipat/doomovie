import Link from "next/link";
import Image from "next/image";

export function Brand({ href = "/" }: { href?: "/" | "/lobby" | "/admin" }) {
  return (
    <Link href={href} className="brand" aria-label="doomovie กลับหน้าแรก">
      <span className="brand-mark">
        <Image
          src="/icon.svg"
          alt=""
          aria-hidden="true"
          width={39}
          height={39}
          unoptimized
        />
      </span>
      <span>
        doo<span className="accent">movie</span>
        <span className="brand-dot">.</span>
      </span>
    </Link>
  );
}

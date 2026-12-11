import Link from "next/link";

export function YouTubeDisclosure() {
  return (
    <p className="small muted">
      ส่วนนี้ใช้ YouTube API Services · YouTube/Google อาจได้รับ IP และข้อมูลอุปกรณ์ ใช้คุกกี้
      และแสดงโฆษณาตามนโยบายของตน{" "}
      <Link className="text-link" href="/privacy" target="_blank">
        ความเป็นส่วนตัวของ doomovie
      </Link>
      {" · "}
      <Link className="text-link" href="/terms" target="_blank">
        เงื่อนไข doomovie
      </Link>
      {" · "}
      <a
        className="text-link"
        href="https://www.youtube.com/t/terms"
        target="_blank"
        rel="noopener"
      >
        YouTube Terms
      </a>
      {" · "}
      <a
        className="text-link"
        href="https://policies.google.com/privacy"
        target="_blank"
        rel="noopener"
      >
        Google Privacy
      </a>
    </p>
  );
}

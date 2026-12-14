import { sourceMessages } from "./messages";

export type ClassifiedLink =
  | { kind: "youtube"; videoId: string; startAt?: number }
  | { kind: "hls"; url: string }
  | { kind: "html5"; url: string }
  | { kind: "external"; provider: "netflix"; url: string }
  | { kind: "unknown_media"; url: string }
  | { kind: "webpage" }
  | { kind: "invalid"; reason: string };

export const EXTERNAL_HOST_ALLOWLIST = [
  "netflix.com",
  "www.netflix.com",
] as const;
const youtubeHosts = new Set([
  "youtube.com",
  "www.youtube.com",
  "m.youtube.com",
  "music.youtube.com",
]);
const embedHosts = new Set([
  "youtube-nocookie.com",
  "www.youtube-nocookie.com",
]);

/** No network/DNS, DOM or environment reads. Private hosts are denied in all builds. */
export function isPrivateHost(host: string): boolean {
  const name = host.toLowerCase().replace(/\.$/, "");
  if (name.startsWith("[")) {
    const ipv6 = name.slice(1, -1);
    return (
      ipv6 === "::" ||
      ipv6 === "::1" ||
      ipv6.startsWith("::ffff:") ||
      /^(?:fc|fd)/.test(ipv6) ||
      /^fe[89ab]/.test(ipv6) ||
      /^ff/.test(ipv6) ||
      ipv6.startsWith("2001:db8:")
    );
  }
  if (/^\d+\.\d+\.\d+\.\d+$/.test(name)) {
    const [a = 0, b = 0] = name.split(".").map(Number);
    return (
      a === 0 ||
      a === 10 ||
      a === 127 ||
      (a === 169 && b === 254) ||
      (a === 172 && b >= 16 && b <= 31) ||
      (a === 192 && b === 168) ||
      (a === 100 && b >= 64 && b <= 127) ||
      a >= 224 ||
      (a === 192 && b === 0) ||
      (a === 198 && (b === 18 || b === 19 || b === 51)) ||
      (a === 203 && b === 0)
    );
  }
  return (
    !name.includes(".") ||
    /(?:^|\.)(?:localhost|local|internal|lan|home)$/.test(name)
  );
}

function startTime(value: string): number | null {
  if (/^\d+$/.test(value)) {
    const number = Number(value);
    return Number.isSafeInteger(number) ? number : null;
  }
  const match = /^(?:(\d+)h)?(?:(\d+)m)?(?:(\d+)s)?$/i.exec(value);
  if (!match || !value) return null;
  const seconds =
    Number(match[1] ?? 0) * 3600 +
    Number(match[2] ?? 0) * 60 +
    Number(match[3] ?? 0);
  return Number.isSafeInteger(seconds) ? seconds : null;
}

export function classify(input: string): ClassifiedLink {
  const value = input.trim();
  const invalid = (reason: string): ClassifiedLink => ({
    kind: "invalid",
    reason,
  });
  if (value.length > 2048) return invalid("ลิงก์ยาวเกิน 2048 ตัวอักษร");
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    return invalid("กรอกลิงก์ให้ครบ เช่น https://example.com/video.mp4");
  }
  url.hash = "";
  if (url.protocol !== "https:") return invalid(sourceMessages.https);
  if (url.username || url.password) return invalid("ลิงก์ต้องไม่มีชื่อผู้ใช้หรือรหัสผ่าน");
  if (/[\u0000-\u0020\u007f]/.test(value))
    return invalid("ลิงก์มีตัวอักษรที่ใช้ไม่ได้ กรุณาคัดลอกลิงก์ใหม่");
  if (url.href.length > 2048) return invalid("ลิงก์ยาวเกินไป กรุณาใช้ลิงก์ที่สั้นกว่านี้");
  if (isPrivateHost(url.hostname)) return invalid(sourceMessages.privateHost);
  const path = url.pathname;
  if (
    youtubeHosts.has(url.hostname) ||
    url.hostname === "youtu.be" ||
    url.hostname === "www.youtu.be" ||
    embedHosts.has(url.hostname)
  ) {
    if (url.port) return invalid("ลิงก์ YouTube นี้ใช้ไม่ได้ กรุณาคัดลอกลิงก์ใหม่");
    let id: string | null = null;
    if (url.hostname === "youtu.be" || url.hostname === "www.youtu.be")
      id = /^\/([A-Za-z0-9_-]{11})\/?$/.exec(path)?.[1] ?? null;
    else if (path === "/watch" && youtubeHosts.has(url.hostname))
      id = url.searchParams.get("v");
    else
      id =
        /^\/(?:embed|shorts)\/([A-Za-z0-9_-]{11})\/?$/.exec(path)?.[1] ?? null;
    if (
      !id ||
      !/^[A-Za-z0-9_-]{11}$/.test(id) ||
      url.searchParams.getAll("v").length > 1
    )
      return { kind: "webpage" };
    const time = url.searchParams.get("start") ?? url.searchParams.get("t");
    if (time === null) return { kind: "youtube", videoId: id };
    const startAt = startTime(time);
    return startAt === null
      ? invalid("เวลาเริ่มวิดีโอไม่ถูกต้อง กรุณาใช้ลิงก์ที่คัดลอกจาก YouTube")
      : { kind: "youtube", videoId: id, startAt };
  }
  if ((EXTERNAL_HOST_ALLOWLIST as readonly string[]).includes(url.hostname)) {
    if (url.port) return invalid("ลิงก์ Netflix นี้ใช้ไม่ได้ กรุณาคัดลอกลิงก์ใหม่");
    return { kind: "external", provider: "netflix", url: url.href };
  }
  if (/\.m3u8$/i.test(path)) return { kind: "hls", url: url.href };
  if (/\.(mp4|webm|m4v|ogv)$/i.test(path))
    return { kind: "html5", url: url.href };
  const last = path.split("/").at(-1) ?? "";
  return /\.[^/]+$/.test(last)
    ? { kind: "webpage" }
    : { kind: "unknown_media", url: url.href };
}

import { describe, expect, it } from "vitest";
import { classify, EXTERNAL_HOST_ALLOWLIST } from "@/lib/source/classify";
import { sourceMessages } from "@/lib/source/messages";

const id = "aqz-KE-bpKQ";
describe("pure source classifier", () => {
  it.each([
    `https://youtube.com/watch?v=${id}`,
    `https://www.youtube.com/watch?v=${id}&list=PLtest`,
    `https://m.youtube.com/watch?v=${id}`,
    `https://youtu.be/${id}`,
    `https://www.youtu.be/${id}/`,
    `https://youtube.com/embed/${id}`,
    `https://www.youtube-nocookie.com/embed/${id}`,
    `https://youtube.com/shorts/${id}`,
    `  https://www.youtube.com/watch?v=${id}  `,
  ])("recognizes an exact YouTube host: %s", (url) => {
    expect(classify(url)).toEqual({ kind: "youtube", videoId: id });
  });
  it.each([
    ["t=90", 90],
    ["t=1h2m3s", 3723],
    ["t=2m", 120],
    ["start=42", 42],
    ["start=0", 0],
    ["t=1H2M3S", 3723],
    ["start=12&t=90", 12],
  ])("parses YouTube start time %s", (query, startAt) => {
    expect(classify(`https://youtu.be/${id}?${query}#mp4/480p?x=1`)).toEqual({
      kind: "youtube",
      videoId: id,
      startAt,
    });
  });
  it.each(["t=-1", "start=abc", "t=1.5", "t=", "t=99999999999999999999"])(
    "rejects invalid YouTube time: %s",
    (query) => {
      expect(classify(`https://youtu.be/${id}?${query}`).kind).toBe("invalid");
    },
  );
  it.each([
    "https://youtube.com/playlist?list=PLexample",
    "https://youtube.com/watch?list=PLexample",
    "https://youtu.be/not-an-id",
    `https://youtube.com/watch?v=${id}&v=12345678901`,
  ])("rejects playlists without one video ID or invalid paths: %s", (url) => {
    expect(classify(url)).toEqual({ kind: "webpage" });
  });
  it.each([
    [`https://youtube.com.evil.test/watch?v=${id}`, "unknown_media"],
    [`https://evil.test/youtube.com/watch?v=${id}`, "unknown_media"],
    [`https://notyoutube.com/watch?v=${id}`, "unknown_media"],
    [`https://youtube.com@evil.test/watch?v=${id}`, "invalid"],
    [`https://уoutube.com/watch?v=${id}`, "unknown_media"],
    ["https://netflix.com.evil.test/title/1", "unknown_media"],
    ["https://evil.test/netflix.com/title/1", "unknown_media"],
  ])("does not trust words in paths or spoofed domains: %s", (url, kind) => {
    expect(classify(url).kind).toBe(kind);
  });
  it.each([
    [
      "https://media.example/video.MP4?x=1#mp4/480p?x=1",
      "html5",
      "https://media.example/video.MP4?x=1",
    ],
    [
      "https://media.example/film.webm#anything",
      "html5",
      "https://media.example/film.webm",
    ],
    [
      "https://media.example/film.m4v",
      "html5",
      "https://media.example/film.m4v",
    ],
    [
      "https://media.example/film.OGV?q=.m3u8",
      "html5",
      "https://media.example/film.OGV?q=.m3u8",
    ],
    [
      "https://media.example/stream.M3U8?x=.mp4#480p",
      "hls",
      "https://media.example/stream.M3U8?x=.mp4",
    ],
    [
      "https://media.example/asset?id=film.mp4#video.mp4",
      "unknown_media",
      "https://media.example/asset?id=film.mp4",
    ],
    [
      "https://media.example/asset",
      "unknown_media",
      "https://media.example/asset",
    ],
  ])("classifies only the pathname: %s", (input, kind, url) => {
    expect(classify(input)).toEqual({ kind, url });
  });
  it("normalizes Unicode through URL, trims input and strips fragments before persistence", () => {
    const input = " https://例え.テスト/ภาพยนตร์.MP4?ชื่อ=ไทย#mp4/480p?x=1 ";
    const expected = new URL(input.trim());
    expected.hash = "";
    expect(classify(input)).toEqual({ kind: "html5", url: expected.href });
  });
  it.each([".html", ".php", ".pdf", ".mpd", ".mkv", ".mp4.exe"])(
    "recognizes non-media web/file extensions: %s",
    (extension) => {
      expect(classify(`https://example.com/watch${extension}`)).toEqual({
        kind: "webpage",
      });
    },
  );
  it("restricts external services to exact constant hosts", () => {
    expect(EXTERNAL_HOST_ALLOWLIST).toEqual(["netflix.com", "www.netflix.com"]);
    expect(classify("https://www.netflix.com/title/123#anything")).toEqual({
      kind: "external",
      provider: "netflix",
      url: "https://www.netflix.com/title/123",
    });
    expect(classify("https://account.netflix.com/title/123").kind).not.toBe(
      "external",
    );
  });
  it.each([
    "http://example.com/a.mp4",
    "javascript:alert(1)",
    "data:video/mp4;base64,a",
    "blob:https://example.com/id",
    "file:///a.mp4",
    "ftp://example.com/a.mp4",
  ])("rejects forbidden schemes: %s", (url) => {
    expect(classify(url)).toEqual({
      kind: "invalid",
      reason: sourceMessages.https,
    });
  });
  it.each([
    "localhost",
    "localhost.",
    "a.localhost",
    "server.local",
    "server.internal",
    "router",
    "127.0.0.1",
    "127.1",
    "2130706433",
    "0x7f000001",
    "10.1.2.3",
    "192.168.137.1",
    "172.16.1.1",
    "172.31.255.255",
    "169.254.169.254",
    "100.64.0.1",
    "0.0.0.0",
    "[::]",
    "[::1]",
    "[::ffff:127.0.0.1]",
    "[fc00::1]",
    "[fd12::1]",
    "[fe80::1]",
    "[ff02::1]",
  ])("rejects local/private and canonicalized IP hosts: %s", (host) => {
    expect(classify(`https://${host}/film.mp4`)).toEqual({
      kind: "invalid",
      reason: sourceMessages.privateHost,
    });
  });
  it("allows public IP addresses and does not conflate adjacent public IPv4 ranges", () => {
    for (const host of ["8.8.8.8", "172.32.1.1", "[2606:4700:4700::1111]"])
      expect(classify(`https://${host}/film.mp4`).kind).toBe("html5");
  });
  it.each([
    "",
    "film.mp4",
    "/film.mp4",
    "https://",
    "https://user:password@example.com/film.mp4",
    "https://example.com/film.mp4\n?x=1",
    "https://example.com/a b.mp4",
    "https://example.com/" + "a".repeat(2048),
  ])("rejects invalid input safely: %s", (input) => {
    expect(classify(input).kind).toBe("invalid");
  });
});

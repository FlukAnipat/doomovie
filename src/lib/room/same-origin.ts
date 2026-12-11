/** Next.js may reconstruct request.url with its bind address instead of the LAN host. */
export function isSameOrigin(request: Request): boolean {
  const origin = request.headers.get("origin");
  if (!origin) return false;
  try {
    const url = new URL(request.url);
    const expected = new URL(url.origin);
    const host = request.headers.get("host");
    if (host) {
      // Host is the browser's destination authority, not an arbitrary forwarded host.
      if (!/^[a-zA-Z0-9.[\]:-]+$/.test(host)) return false;
      expected.host = host;
      if (expected.host !== host.toLowerCase()) return false;
    }
    return origin === expected.origin;
  } catch {
    return false;
  }
}

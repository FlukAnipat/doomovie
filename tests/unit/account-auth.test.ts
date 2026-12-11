import { beforeEach, describe, expect, it, vi } from "vitest";
import { POST } from "@/app/api/auth/login/route";
import { GET } from "@/app/api/auth/status/route";
import {
  accountNext,
  credentialMessage,
  loginSchema,
  registrationSchema,
} from "@/lib/account/contracts";
const mocks = vi.hoisted(() => ({
  rpc: vi.fn(),
  signInWithPassword: vi.fn(),
  server: vi.fn(),
}));
vi.mock("@/lib/account/server", () => ({
  accountServer: mocks.server,
  accountIpBucket: () => "test-network",
}));
beforeEach(() => {
  vi.resetAllMocks();
  mocks.server.mockReturnValue({
    admin: { rpc: mocks.rpc },
    auth: { signInWithPassword: mocks.signInWithPassword },
    bucket: () => "a".repeat(64),
  });
  mocks.rpc.mockImplementation(async (method: string) => ({
    data: method === "account_login_email" ? "private@example.test" : true,
    error: null,
  }));
  mocks.signInWithPassword.mockResolvedValue({
    data: {
      user: { is_anonymous: false },
      session: { access_token: "access", refresh_token: "refresh" },
    },
    error: null,
  });
});
const request = (
  body: unknown = { identifier: "member", password: "password-for-test" },
) =>
  new Request("http://localhost/api/auth/login", {
    method: "POST",
    headers: { origin: "http://localhost", "content-type": "application/json" },
    body: JSON.stringify(body),
  });
describe("account forms and redirect boundary", () => {
  it("accepts exactly eight password characters and rejects seven", () => {
    const fields = {
      username: "member",
      email: "member@example.test",
      password: "test1234",
      confirmPassword: "test1234",
    };
    expect(registrationSchema.safeParse(fields).success).toBe(true);
    expect(
      registrationSchema.safeParse({
        ...fields,
        password: "test123",
        confirmPassword: "test123",
      }).success,
    ).toBe(false);
  });
  it("normalizes identity fields but preserves passwords verbatim", () => {
    const value = registrationSchema.parse({
      username: " Member_1 ",
      email: " USER@EXAMPLE.COM ",
      password: " secret-pass ",
      confirmPassword: " secret-pass ",
    });
    expect(value.username).toBe("member_1");
    expect(value.email).toBe("user@example.com");
    expect(value.password).toBe(" secret-pass ");
    expect(
      loginSchema.parse({ identifier: " MEMBER_1 ", password: " x " }).password,
    ).toBe(" x ");
  });
  it.each(["aa", "ไทย", "john.doe", "name@", "<script>", "x".repeat(21)])(
    "rejects unsafe/ambiguous usernames: %s",
    (username) => {
      expect(
        registrationSchema.safeParse({
          username,
          email: "a@example.com",
          password: "test-password",
          confirmPassword: "test-password",
        }).success,
      ).toBe(false);
    },
  );
  it("rejects mismatched passwords and unknown login fields", () => {
    expect(
      registrationSchema.safeParse({
        username: "member",
        email: "a@example.com",
        password: "test-password",
        confirmPassword: "other-password",
      }).success,
    ).toBe(false);
    expect(
      loginSchema.safeParse({
        identifier: "member",
        password: "password",
        role: "admin",
      }).success,
    ).toBe(false);
  });
  it.each([
    "https://evil.example",
    "//evil.example",
    "/\\evil",
    "/room/ABCDEFG2?next=https://evil.example",
    "/room/ABCDEFG2#x",
    "/room/BAD01",
    "/api/rooms",
    "%2f%2fevil.example",
  ])("rejects non-room return destinations: %s", (value) =>
    expect(accountNext(value)).toBe("/lobby"),
  );
  it("preserves a valid invite destination", () =>
    expect(accountNext("/room/ABCDEFG2")).toBe("/room/ABCDEFG2"));
  it("preserves only approved room source subpages", () => {
    for (const section of ["youtube", "netflix", "links", "uploads"]) {
      expect(accountNext(`/room/ABCDEFG2/${section}`)).toBe(
        `/room/ABCDEFG2/${section}`,
      );
    }
    expect(accountNext("/room/ABCDEFG2/youtube/../../api")).toBe("/lobby");
    expect(accountNext("/room/ABCDEFG2/other")).toBe("/lobby");
  });
});
describe("server-only username / email password login", () => {
  it("limits before lookup/auth and returns only tokens, never resolved email", async () => {
    const response = await POST(request());
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({
      access_token: "access",
      refresh_token: "refresh",
    });
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(mocks.rpc.mock.calls.map((args) => args[0])).toEqual([
      "consume_account_login",
      "account_login_email",
    ]);
    expect(mocks.signInWithPassword).toHaveBeenCalledWith({
      email: "private@example.test",
      password: "password-for-test",
    });
  });
  it("uses the same limiter for email login without resolving profiles", async () => {
    expect(
      (
        await POST(
          request({ identifier: " MEMBER@EXAMPLE.COM ", password: "password" }),
        )
      ).status,
    ).toBe(200);
    expect(mocks.rpc).toHaveBeenCalledOnce();
    expect(mocks.signInWithPassword).toHaveBeenCalledWith({
      email: "member@example.com",
      password: "password",
    });
  });
  it("unknown usernames take the same auth path and cannot authenticate a dummy account", async () => {
    mocks.rpc.mockImplementation(async (method) => ({
      data: method === "account_login_email" ? null : true,
      error: null,
    }));
    const response = await POST(request());
    expect(response.status).toBe(401);
    expect(await response.json()).toEqual({ error: credentialMessage });
    expect(mocks.signInWithPassword).toHaveBeenCalledOnce();
  });
  it("redacts private backend errors and rejects anonymous identities", async () => {
    mocks.signInWithPassword.mockResolvedValueOnce({
      data: { user: null, session: null },
      error: { message: "private@example.test internal-token" },
    });
    const failed = await POST(request());
    expect(failed.status).toBe(401);
    expect(await failed.text()).not.toContain("private@example");
    mocks.signInWithPassword.mockResolvedValueOnce({
      data: {
        user: { is_anonymous: true },
        session: { access_token: "private" },
      },
      error: null,
    });
    expect((await POST(request())).status).toBe(401);
  });
  it("fails closed on unavailable config/SQL and on rate limits", async () => {
    mocks.server.mockImplementationOnce(() => {
      throw new Error("PRIVATE_SERVER_KEY");
    });
    const missing = await POST(request());
    expect(missing.status).toBe(503);
    expect(await missing.text()).not.toContain("PRIVATE_SERVER_KEY");
    mocks.rpc.mockResolvedValueOnce({ data: false, error: null });
    const limited = await POST(request());
    expect(limited.status).toBe(429);
    expect(limited.headers.get("retry-after")).toBe("600");
    expect(mocks.signInWithPassword).not.toHaveBeenCalled();
  });
  it("rejects cross-origin and oversized input before creating a privileged client", async () => {
    const foreign = request();
    foreign.headers.set("origin", "https://evil.example");
    expect((await POST(foreign)).status).toBe(403);
    expect(
      (
        await POST(
          request({ identifier: "member", password: "x".repeat(3000) }),
        )
      ).status,
    ).toBe(413);
    expect(mocks.server).not.toHaveBeenCalled();
  });
  it("reports configuration availability without echoing errors", async () => {
    expect(await (await GET()).json()).toEqual({ ready: true });
    mocks.server.mockImplementationOnce(() => {
      throw new Error("do-not-leak-key");
    });
    const response = await GET();
    expect(await response.json()).toEqual({
      ready: false,
      reason: "server_config",
    });
  });
  it("distinguishes missing account SQL from connection errors without echoing internals", async () => {
    mocks.rpc.mockResolvedValueOnce({
      data: null,
      error: { code: "PGRST202", message: "private-key-do-not-echo" },
    });
    expect(await (await GET()).json()).toEqual({
      ready: false,
      reason: "account_sql",
    });
    mocks.rpc.mockResolvedValueOnce({
      data: null,
      error: { code: "network", message: "private-key-do-not-echo" },
    });
    expect(await (await GET()).json()).toEqual({
      ready: false,
      reason: "account_connection",
    });
  });
});

import { createServer } from "node:http";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { describe, expect, it } from "vitest";

const run = promisify(execFile);
describe("operator-only username admin provisioning", () => {
  it("creates an account with a non-deliverable alias without printing its password or granting browser privileges", async () => {
    let creations = 0;
    const password = "local-test-password-123";
    const server = createServer(async (request, response) => {
      response.setHeader("Content-Type", "application/json");
      if (request.url === "/rest/v1/rpc/account_login_email")
        return response.end("null");
      if (request.url === "/auth/v1/admin/users") {
        let raw = "";
        for await (const chunk of request) raw += chunk;
        const input = JSON.parse(raw);
        expect(input.password).toBe(password);
        expect(input.email).toMatch(/^[a-f0-9-]+@accounts\.doomovie\.invalid$/);
        expect(input.email_confirm).toBe(true);
        expect(input.user_metadata).toEqual({ username: "test_admin" });
        expect(input.app_metadata).toBeUndefined();
        creations++;
        return response.end(
          JSON.stringify({ id: "00000000-0000-4000-8000-000000000001" }),
        );
      }
      response.statusCode = 500;
      response.end("{}");
    });
    await new Promise<void>((resolve) =>
      server.listen(0, "127.0.0.1", resolve),
    );
    try {
      const address = server.address();
      if (!address || typeof address === "string")
        throw new Error("Missing fixture address");
      const output = await run(
        process.execPath,
        ["scripts/create-admin-account.mjs", "--username", "test_admin"],
        {
          env: {
            ...process.env,
            NEXT_PUBLIC_SUPABASE_URL: `http://127.0.0.1:${address.port}`,
            SUPABASE_SECRET_KEY: "sb_secret_local_test",
            ADMIN_ACCOUNT_PASSWORD: password,
          },
        },
      );
      expect(creations).toBe(1);
      expect(output.stdout).toContain("Administrator access is pending");
      expect(output.stdout).toContain(
        "update public.account_profiles set role = 'admin'",
      );
      expect(output.stdout + output.stderr).not.toContain(password);
      expect(output.stdout + output.stderr).not.toContain(
        "accounts.doomovie.invalid",
      );
      expect(output.stdout + output.stderr).not.toContain(
        "sb_secret_local_test",
      );
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });
  it("refuses an existing username without resetting its password", async () => {
    let creations = 0;
    const server = createServer((request, response) => {
      response.setHeader("Content-Type", "application/json");
      if (request.url === "/rest/v1/rpc/account_login_email")
        return response.end(JSON.stringify("existing@example.test"));
      creations++;
      response.statusCode = 500;
      response.end("{}");
    });
    await new Promise<void>((resolve) =>
      server.listen(0, "127.0.0.1", resolve),
    );
    try {
      const address = server.address();
      if (!address || typeof address === "string")
        throw new Error("Missing fixture address");
      await expect(
        run(
          process.execPath,
          ["scripts/create-admin-account.mjs", "--username", "test_admin"],
          {
            env: {
              ...process.env,
              NEXT_PUBLIC_SUPABASE_URL: `http://127.0.0.1:${address.port}`,
              SUPABASE_SECRET_KEY: "sb_secret_local_test",
              ADMIN_ACCOUNT_PASSWORD: "local-test-password-123",
            },
          },
        ),
      ).rejects.toMatchObject({ code: 1, stdout: "" });
      expect(creations).toBe(0);
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });
});

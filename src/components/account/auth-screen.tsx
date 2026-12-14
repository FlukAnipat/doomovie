"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useEffect, useState, useSyncExternalStore } from "react";
import { ArrowRight, LockKeyhole, Users, Play } from "lucide-react";
import { Brand } from "@/components/ui/brand";
import { Button } from "@/components/ui/button";
import { getBrowserClient } from "@/lib/supabase/browser";
import { resolveLoginDestination } from "@/lib/account/login-destination";
import {
  accountNext,
  accountSetupMessage,
  loginSchema,
  passwordSchema,
  registrationSchema,
  tokenPairSchema,
} from "@/lib/account/contracts";
import styles from "./account.module.css";
const subscribeToOrigin = () => () => {};
const insecureOrigin = () =>
  window.location.protocol === "http:" &&
  !["localhost", "127.0.0.1", "[::1]"].includes(window.location.hostname);

export function AuthScreen({ mode }: { mode: "login" | "register" }) {
  const router = useRouter();
  const search = useSearchParams();
  const next = accountNext(search.get("next"));
  const complete = mode === "register" && search.get("complete") === "1";
  const [identifier, setIdentifier] = useState("");
  const [username, setUsername] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [anonymous, setAnonymous] = useState(false);
  const [replaceAccepted, setReplaceAccepted] = useState(false);
  const [ready, setReady] = useState<boolean | null>(null);
  const [setupReason, setSetupReason] = useState("");
  const insecureLan = useSyncExternalStore(
    subscribeToOrigin,
    insecureOrigin,
    () => false,
  );
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  useEffect(() => {
    let active = true;
    const abort = new AbortController();
    void fetch("/api/auth/status", {
      signal: AbortSignal.any([abort.signal, AbortSignal.timeout(12_000)]),
      cache: "no-store",
    })
      .then((response) => response.json() as Promise<unknown>)
      .then((value) => {
        if (active) {
          setReady(
            typeof value === "object" &&
              value !== null &&
              "ready" in value &&
              value.ready === true,
          );
          if (
            typeof value === "object" &&
            value !== null &&
            "reason" in value
          ) {
            setSetupReason(
              value.reason === "server_config"
                ? "บริการเข้าสู่ระบบยังไม่พร้อม กรุณาลองใหม่ภายหลัง"
                : value.reason === "account_sql"
                  ? "บริการสมัครสมาชิกยังไม่พร้อม กรุณาลองใหม่ภายหลัง"
                  : "เชื่อมต่อระบบบัญชีไม่ได้ กรุณาลองใหม่ภายหลัง",
            );
          }
        }
      })
      .catch(() => {
        if (active) {
          setReady(false);
          setSetupReason(
            "ตรวจการตั้งค่าไม่สำเร็จภายในเวลาที่กำหนด กรุณารีเฟรชแล้วลองใหม่",
          );
        }
      });
    void getBrowserClient()
      .auth.getUser()
      .then(async ({ data }) => {
        if (!active) return;
        setAnonymous(data.user?.is_anonymous === true);
        if (data.user?.is_anonymous === false && !complete) {
          const destination = await resolveLoginDestination(next);
          if (active) router.replace(destination);
        }
      })
      .catch(() => {
        if (active) setError("ตรวจสอบบัญชีไม่สำเร็จ กรุณาลองใหม่");
      });
    return () => {
      active = false;
      abort.abort();
    };
  }, [complete, next, router]);

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    if (busy) return;
    setError("");
    setNotice("");
    if (mode === "login") {
      const parsed = loginSchema.safeParse({ identifier, password });
      if (!parsed.success) {
        setError(parsed.error.issues[0]?.message ?? "กรอกข้อมูลให้ครบ");
        return;
      }
      if (anonymous && !replaceAccepted) {
        setError("ยืนยันก่อนเข้าสู่บัญชีอื่น หรือเลือกสมัครสมาชิกเพื่อเก็บสิทธิ์ห้องเดิม");
        return;
      }
    } else if (complete) {
      const parsed = passwordSchema.safeParse(password);
      if (!parsed.success || password !== confirmPassword) {
        setError(
          !parsed.success
            ? (parsed.error.issues[0]?.message ?? "รหัสผ่านไม่ถูกต้อง")
            : "รหัสผ่านทั้งสองช่องไม่ตรงกัน",
        );
        return;
      }
    } else {
      const parsed = registrationSchema.safeParse({
        username,
        email,
        password,
        confirmPassword,
      });
      if (!parsed.success) {
        setError(parsed.error.issues[0]?.message ?? "กรอกข้อมูลให้ครบ");
        return;
      }
    }
    if (ready !== true) {
      setError(
        ready === null
          ? "กำลังตรวจสอบระบบบัญชี กรุณารอสักครู่แล้วกดอีกครั้ง"
          : setupReason
            ? `${setupReason} · ${accountSetupMessage}`
            : accountSetupMessage,
      );
      return;
    }
    setBusy(true);
    try {
      const auth = getBrowserClient().auth;
      if (mode === "login") {
        const current = await auth.getSession();
        if (current.error)
          throw new Error("ตรวจสอบการเข้าสู่ระบบไม่สำเร็จ กรุณาลองใหม่");
        if (
          current.data.session?.user.is_anonymous === true &&
          !replaceAccepted
        ) {
          setAnonymous(true);
          throw new Error("ยืนยันก่อนเข้าสู่บัญชีอื่น หรือเลือกสมัครสมาชิกเพื่อเก็บสิทธิ์ห้องเดิม");
        }
        const response = await fetch("/api/auth/login", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(loginSchema.parse({ identifier, password })),
          signal: AbortSignal.timeout(15_000),
          cache: "no-store",
        });
        const value: unknown = await response.json();
        if (!response.ok)
          throw new Error(
            typeof value === "object" &&
              value !== null &&
              "error" in value &&
              typeof value.error === "string"
              ? value.error
              : "เข้าสู่ระบบไม่สำเร็จ",
          );
        const tokens = tokenPairSchema.safeParse(value);
        if (!tokens.success) throw new Error("เข้าสู่ระบบไม่สำเร็จ กรุณาลองใหม่");
        const result = await auth.setSession(tokens.data);
        if (result.error) throw new Error("เข้าสู่ระบบไม่สำเร็จ กรุณาลองใหม่");
        const verified = await auth.getUser();
        if (verified.error || verified.data.user?.is_anonymous !== false)
          throw new Error("ยืนยันบัญชีไม่สำเร็จ กรุณาลองใหม่");
        router.replace(await resolveLoginDestination(next));
      } else if (complete) {
        const verified = await auth.getUser();
        if (
          verified.error ||
          verified.data.user?.is_anonymous !== false ||
          !verified.data.user.email_confirmed_at
        )
          throw new Error("กรุณาเปิดลิงก์ยืนยันอีเมลก่อนตั้งรหัสผ่าน");
        const result = await auth.updateUser({ password });
        if (result.error) throw new Error("ตั้งรหัสผ่านไม่สำเร็จ กรุณาลองใหม่");
        const refreshed = await auth.refreshSession();
        if (refreshed.error)
          throw new Error("ตั้งรหัสผ่านแล้ว กรุณาเข้าสู่ระบบใหม่เพื่อใช้งานต่อ");
        router.replace(await resolveLoginDestination(next));
      } else {
        const fields = registrationSchema.parse({
          username,
          email,
          password,
          confirmPassword,
        });
        const current = await auth.getUser();
        const stored = await auth.getSession();
        if (stored.error || (current.error && stored.data.session))
          throw new Error(
            "ตรวจบัญชีเดิมไม่สำเร็จ กรุณาลองใหม่ อย่าออกจากบัญชีเดิมหากยังต้องการสิทธิ์ห้องเดิม",
          );
        if (current.data.user?.is_anonymous === false) {
          router.replace(await resolveLoginDestination(next));
          return;
        }
        if (current.data.user?.is_anonymous === true) {
          // Linking requires verified email BEFORE adding a password. Never store this password.
          const redirect = `${window.location.origin}/register?complete=1&next=${encodeURIComponent(next)}`;
          const result = await auth.updateUser(
            { email: fields.email, data: { username: fields.username } },
            { emailRedirectTo: redirect },
          );
          if (result.error)
            throw new Error(
              "ผูกบัญชีไม่สำเร็จ ชื่อผู้ใช้อาจถูกใช้แล้ว หรือบริการนี้ยังไม่พร้อม กรุณาติดต่อผู้ดูแล",
            );
          setNotice(
            "ส่งคำขอยืนยันอีเมลแล้ว เปิดลิงก์ในอีเมล แล้วตั้งรหัสผ่านอีกครั้งเพื่อเก็บสิทธิ์ห้องเดิมไว้ ไม่ต้องออกจากบัญชีเดิม",
          );
        } else {
          const result = await auth.signUp({
            email: fields.email,
            password: fields.password,
            options: {
              data: { username: fields.username },
              emailRedirectTo: `${window.location.origin}/login?next=${encodeURIComponent(next)}`,
            },
          });
          if (result.error)
            throw new Error(
              "สมัครสมาชิกไม่สำเร็จ ชื่อผู้ใช้อาจถูกใช้แล้ว หรือระบบจำกัดการสมัคร กรุณาตรวจสอบแล้วลองใหม่",
            );
          if (result.data.session)
            router.replace(await resolveLoginDestination(next));
          else
            setNotice(
              "หากสมัครอีเมลนี้ได้ ระบบจะส่งลิงก์ยืนยันให้ กรุณาตรวจอีเมลและโฟลเดอร์สแปม แล้วยืนยันก่อนเข้าสู่ระบบ",
            );
        }
      }
      setPassword("");
      setConfirmPassword("");
    } catch (cause) {
      setError(
        cause instanceof Error ? cause.message : "เชื่อมต่อไม่สำเร็จ กรุณาลองใหม่",
      );
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className={styles.page}>
      <a className="skip-link" href="#main-content">
        ข้ามไปเนื้อหา
      </a>
      <header className={`site-header page-container ${styles.header}`}>
        <Brand />
        <Link className="text-link" href={`/demo/room/DMV7K2`}>
          สำรวจห้องจำลอง <ArrowRight size={16} aria-hidden="true" />
        </Link>
      </header>
      <main id="main-content" className={`page-container ${styles.authLayout}`}>
        <section className={styles.intro}>
          <span className="eyebrow">
            <Users size={16} aria-hidden="true" /> คืนดี ๆ เริ่มที่นี่
          </span>
          <h1>
            {complete
              ? "ตั้งรหัสผ่าน"
              : mode === "login"
                ? "เข้าสู่ระบบ"
                : "สมัครสมาชิก"}
            <span className="accent">.</span>
          </h1>
          <p>
            จอเดียวกัน ความสุขด้วยกัน
            <br />
            เข้าสู่ระบบ แล้วสร้างห้องหรือเข้าร่วมห้องของเพื่อน
          </p>
          <div className={styles.benefit}>
            <Play size={18} aria-hidden="true" /> ดูพร้อมกัน · คุยไปด้วย · สูงสุด 5 คน
          </div>
        </section>
        <section
          className={styles.card}
          aria-label={mode === "login" ? "Login" : "สมัครบัญชี"}
        >
          <div className={styles.cardIcon}>
            <LockKeyhole aria-hidden="true" />
          </div>
          <h2>
            {complete
              ? "ยืนยันอีเมลแล้ว ตั้งรหัสผ่านของคุณ"
              : mode === "login"
                ? "ยินดีต้อนรับกลับ"
                : "สร้างบัญชี doomovie"}
          </h2>
          <p className="small muted">
            {mode === "login"
              ? "ใช้ Username หรืออีเมลที่สมัครไว้"
              : "เก็บบัญชีไว้ เข้าห้องกับเพื่อนได้จากทุกเครื่อง"}
          </p>
          {ready === false && (
            <p className={styles.setupNotice} role="status">
              {setupReason && (
                <>
                  <strong>{setupReason}</strong>
                  <br />
                </>
              )}
              {accountSetupMessage}
            </p>
          )}
          {insecureLan && (
            <p className={styles.setupNotice}>
              การเชื่อมต่อนี้ไม่เข้ารหัส ใช้เฉพาะบัญชีทดสอบ และอย่าใช้รหัสผ่านที่ใช้กับบริการจริง
            </p>
          )}
          {anonymous && (
            <p className={styles.setupNotice}>
              คุณมีบัญชีชั่วคราวเดิมอยู่ · เลือกสมัครสมาชิกเพื่อผูกอีเมลและเก็บสิทธิ์เจ้าของห้องเดิม
              การเข้าสู่บัญชีอื่นไม่โอนสิทธิ์ห้องเดิมให้อัตโนมัติ
            </p>
          )}
          <form
            className="form-stack"
            data-account-ready={
              ready === true ? "ready" : ready === false ? "setup" : "checking"
            }
            aria-busy={busy || ready === null}
            noValidate
            onSubmit={(event) => {
              void submit(event);
            }}
          >
            {mode === "login" ? (
              <>
                <label htmlFor="identifier">Username หรืออีเมล</label>
                <input
                  id="identifier"
                  name="username"
                  autoComplete="username"
                  value={identifier}
                  maxLength={254}
                  required
                  disabled={busy}
                  onChange={(event) => setIdentifier(event.target.value)}
                />
              </>
            ) : (
              !complete && (
                <>
                  <label htmlFor="username">Username</label>
                  <input
                    id="username"
                    name="username"
                    autoComplete="username"
                    autoCapitalize="none"
                    spellCheck={false}
                    value={username}
                    maxLength={20}
                    required
                    disabled={busy}
                    onChange={(event) => setUsername(event.target.value)}
                    aria-describedby="username-help"
                  />
                  <p className="small muted" id="username-help">
                    a–z, 0–9 หรือ _ จำนวน 3–20 ตัว · เปลี่ยนภายหลังไม่ได้
                  </p>
                  <label htmlFor="email">อีเมล</label>
                  <input
                    id="email"
                    name="email"
                    type="email"
                    autoComplete="email"
                    value={email}
                    maxLength={254}
                    required
                    disabled={busy}
                    onChange={(event) => setEmail(event.target.value)}
                  />
                </>
              )
            )}
            <label htmlFor="password">รหัสผ่าน</label>
            <input
              id="password"
              name="password"
              type="password"
              autoComplete={
                mode === "login" ? "current-password" : "new-password"
              }
              value={password}
              maxLength={128}
              required
              disabled={busy}
              onChange={(event) => setPassword(event.target.value)}
            />
            {mode === "register" && (
              <>
                <p className="small muted">
                  อย่างน้อย 8 ตัว · อย่าใช้รหัสผ่านเดียวกับเว็บไซต์อื่น
                </p>
                <label htmlFor="confirm-password">ยืนยันรหัสผ่าน</label>
                <input
                  id="confirm-password"
                  name="confirmPassword"
                  type="password"
                  autoComplete="new-password"
                  value={confirmPassword}
                  maxLength={128}
                  required
                  disabled={busy}
                  onChange={(event) => setConfirmPassword(event.target.value)}
                />
              </>
            )}
            {mode === "login" && anonymous && (
              <label className="checkbox-label">
                <input
                  type="checkbox"
                  checked={replaceAccepted}
                  disabled={busy}
                  onChange={(event) => setReplaceAccepted(event.target.checked)}
                />
                เข้าใจว่าบัญชีอื่นจะไม่ได้สิทธิ์เจ้าของห้องเดิม
              </label>
            )}
            {error && (
              <p className="error-text" role="alert">
                {error}
              </p>
            )}
            {notice && (
              <p role="status" className={styles.success}>
                {notice}
              </p>
            )}
            <Button type="submit" disabled={busy}>
              {busy
                ? "กำลังดำเนินการ…"
                : complete
                  ? "บันทึกรหัสผ่าน"
                  : mode === "login"
                    ? "เข้าสู่ระบบ"
                    : "สมัครสมาชิก"}
              <ArrowRight size={17} aria-hidden="true" />
            </Button>
          </form>
          {!complete && (
            <p className={styles.switchLink}>
              {mode === "login" ? "ยังไม่มีบัญชี?" : "มีบัญชีอยู่แล้ว?"}{" "}
              <Link
                className="text-link"
                href={`${mode === "login" ? "/register" : "/login"}?next=${encodeURIComponent(next)}`}
              >
                {mode === "login" ? "สมัครสมาชิก" : "เข้าสู่ระบบ"}
              </Link>
            </p>
          )}
          <p className="small muted">
            การใช้งานอยู่ภายใต้{" "}
            <Link className="text-link" href="/terms">
              เงื่อนไข
            </Link>{" "}
            และ{" "}
            <Link className="text-link" href="/privacy">
              ความเป็นส่วนตัว
            </Link>
          </p>
        </section>
      </main>
    </div>
  );
}

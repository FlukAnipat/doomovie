"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import { usePathname } from "next/navigation";
import { createPortal } from "react-dom";
import { useRoomSource } from "./room-source-context";
import { useSourceAccess } from "./source-access";
import type { SupabaseClient } from "@supabase/supabase-js";
import {
  MonitorUp,
  Maximize,
  ShieldCheck,
  Radio,
  MonitorPlay,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { getBrowserClient } from "@/lib/supabase/browser";
import {
  screenStatusSchema,
  screenDescriptionSchema,
  screenIceSchema,
  screenCaptureQuality,
  screenCaptureOptions,
} from "@/lib/screen/contracts";
import styles from "./screen-share.module.css";
import { usePlayerFullscreen } from "@/hooks/use-player-fullscreen";
import { directScreenIce, screenIceConfigSchema } from "@/lib/screen/ice";

export function ScreenShare({
  roomId,
  self,
  host,
  connected,
}: {
  roomId: string;
  self: string;
  host: string;
  connected: boolean;
}) {
  const pathname = usePathname();
  const { allowed: sourceAccess } = useSourceAccess();
  const selected = pathname.endsWith("/screen") && sourceAccess.screen;
  const { screenTarget, setScreenActive } = useRoomSource();
  const video = useRef<HTMLVideoElement>(null);
  const mainScreenRoot = useRef<HTMLDivElement>(null);
  const stream = useRef<MediaStream | null>(null);
  const receivedStream = useRef<MediaStream | null>(null);
  const peers = useRef(new Map<string, RTCPeerConnection>());
  const candidates = useRef(new Map<string, RTCIceCandidateInit[]>());
  const session = useRef<{ id: string; owner: string } | null>(null);
  const cursor = useRef(0);
  const watching = useRef(false);
  const generation = useRef(0);
  const starting = useRef(false);
  const mounted = useRef(true);
  const [available, setAvailable] = useState(false);
  const [allowed, setAllowed] = useState(false);
  const [sharing, setSharing] = useState(false);
  const [viewing, setViewing] = useState(false);
  const screenFullscreen = usePlayerFullscreen(
    mainScreenRoot,
    video,
    sharing || viewing,
  );
  const exitScreenFullscreen = screenFullscreen.exitInPage;
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [muted, setMuted] = useState(true);
  const iceConfig = useRef(directScreenIce);
  const prepareNetwork = useCallback(async () => {
    const auth = await client.current.auth.getSession();
    const token = auth.data.session?.access_token;
    if (!token) throw new Error("กรุณาเข้าสู่ระบบใหม่");
    const response = await fetch("/api/screen/ice", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${token}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ roomId }),
      cache: "no-store",
      signal: AbortSignal.timeout(10000),
    });
    if (!response.ok)
      throw new Error("เตรียมเครือข่ายแชร์จอไม่สำเร็จ กรุณาลองใหม่หรือติดต่อผู้ดูแล");
    iceConfig.current = screenIceConfigSchema.parse(await response.json());
  }, [roomId]);
  const [status, setStatus] = useState("");
  const client = useRef(getBrowserClient() as unknown as SupabaseClient);
  const attachVideo = useCallback((element: HTMLVideoElement | null) => {
    video.current = element;
    if (!element) return;
    const media = stream.current ?? receivedStream.current;
    if (!media) return;
    element.srcObject = media;
    element.muted = true;
    void element.play().catch(() => {
      if (mounted.current) setStatus("กดเล่นภาพและเสียงเพื่อเริ่มรับชม");
    });
  }, []);
  const call = useCallback(
    async (name: string, args: Record<string, unknown>) => {
      const result = await client.current
        .rpc(name, args)
        .abortSignal(AbortSignal.timeout(10000));
      if (
        result.error &&
        ["PGRST202", "42883", "42P01"].includes(result.error.code)
      )
        throw new Error("ระบบแชร์จอยังติดตั้งไม่ครบ กรุณาให้ผู้ดูแลตรวจการติดตั้งบริการ");
      if (result.error?.code === "42501")
        throw new Error("แชร์จอไม่ได้ บริการถูกล็อกหรือคุณไม่มีสิทธิ์ในห้องนี้");
      if (result.error)
        throw new Error("เชื่อมต่อการแชร์ไม่สำเร็จ กรุณาตรวจสมาชิกห้องและลองใหม่");
      return result.data as unknown;
    },
    [],
  );
  const clear = useCallback(() => {
    exitScreenFullscreen();
    generation.current++;
    watching.current = false;
    stream.current?.getTracks().forEach((track) => track.stop());
    stream.current = null;
    receivedStream.current?.getTracks().forEach((track) => track.stop());
    receivedStream.current = null;
    peers.current.forEach((pc) => pc.close());
    peers.current.clear();
    candidates.current.clear();
    if (video.current) video.current.srcObject = null;
    if (mounted.current) {
      setSharing(false);
      setViewing(false);
      setStatus("");
    }
  }, [exitScreenFullscreen]);
  const stop = useCallback(async () => {
    const old = session.current;
    clear();
    if (old?.owner === self) {
      setScreenActive(false);
      session.current = null;
      if (mounted.current) setAvailable(false);
      try {
        await call("stop_room_screen", {
          p_room_id: roomId,
          p_session_id: old.id,
        });
      } catch {
        if (mounted.current)
          setError("ปิดการแชร์บนเครื่องแล้ว สถานะห้องจะหมดอายุเมื่อขาดการเชื่อมต่อ");
      }
    }
  }, [call, clear, roomId, self, setScreenActive]);
  const signal = useCallback(
    async (recipient: string, kind: string, payload: unknown) => {
      const current = session.current;
      if (!current) return;
      await call("send_room_screen_signal", {
        p_room_id: roomId,
        p_session_id: current.id,
        p_recipient: recipient,
        p_kind: kind,
        p_payload: payload,
      });
    },
    [call, roomId],
  );
  const createPeer = useCallback(
    (recipient: string) => {
      if (peers.current.size >= 4 && !peers.current.has(recipient))
        throw new Error("ห้องนี้รองรับผู้รับชมไม่เกิน 4 คน");
      peers.current.get(recipient)?.close();
      const pc = new RTCPeerConnection({
        iceServers: iceConfig.current.iceServers.map(
          ({ urls, username, credential }) => ({
            urls,
            ...(username !== undefined ? { username } : {}),
            ...(credential !== undefined ? { credential } : {}),
          }),
        ),
      });
      peers.current.set(recipient, pc);
      pc.onicecandidate = (event) => {
        if (event.candidate && peers.current.get(recipient) === pc)
          void signal(recipient, "ice", event.candidate.toJSON()).catch(
            () => {},
          );
      };
      pc.onconnectionstatechange = () => {
        if (!mounted.current || peers.current.get(recipient) !== pc) return;
        if (pc.connectionState === "connected") {
          setError("");
          setStatus("เชื่อมต่อภาพแล้ว · คุณภาพปรับตามเครือข่าย");
        }
        if (pc.connectionState === "failed")
          setError(
            iceConfig.current.relayConfigured
              ? "เชื่อมต่อภาพไม่ได้ แม้ตั้งค่าเซิร์ฟเวอร์ถ่ายทอดแล้ว ลองเชื่อมต่อใหม่หรือให้ผู้ดูแลตรวจเครือข่าย"
              : "เชื่อมต่อภาพไม่ได้ ระบบยังไม่ได้ตั้งค่าเซิร์ฟเวอร์ถ่ายทอด (TURN) เครือข่ายนี้อาจเชื่อมต่อกันโดยตรงไม่ได้",
          );
      };
      pc.ontrack = (event) => {
        if (peers.current.get(recipient) !== pc) return;
        // Safari may deliver streamless track events. Keep all audio/video tracks.
        const remote =
          event.streams[0] ?? receivedStream.current ?? new MediaStream();
        if (!remote.getTracks().some((track) => track.id === event.track.id))
          remote.addTrack(event.track);
        receivedStream.current = remote;
        if (!video.current) return;
        if (remote) {
          video.current.srcObject = remote;
          void video.current.play().catch(() => {
            if (mounted.current) setStatus("กดเล่นภาพและเสียงเพื่อเริ่มรับชม");
          });
        }
      };
      return pc;
    },
    [signal],
  );
  useEffect(() => {
    mounted.current = true;
    let active = true;
    let timer: ReturnType<typeof setTimeout> | undefined;
    async function poll() {
      const own = generation.current;
      try {
        const result = screenStatusSchema.safeParse(
          await call("room_screen_status", {
            p_room_id: roomId,
            p_after: cursor.current,
            p_live: !!stream.current?.active,
          }),
        );
        if (!active || own !== generation.current) return;
        if (!result.success) throw new Error();
        if (starting.current) return;
        setAllowed(result.data.allowed);
        const next = result.data.session;
        if (next?.id !== session.current?.id) {
          clear();
          cursor.current = 0;
          session.current = next;
        }
        setAvailable(!!next);
        setScreenActive(!!next);
        if (result.data.members) {
          const members = new Set(result.data.members);
          for (const [id, pc] of peers.current) {
            if (!members.has(id)) {
              pc.close();
              peers.current.delete(id);
              candidates.current.delete(id);
            }
          }
        }
        for (const entry of result.data.signals) {
          cursor.current = Math.max(cursor.current, entry.id);
          if (
            !next ||
            (!watching.current && !stream.current) ||
            entry.sender === self
          )
            continue;
          try {
            if (
              entry.kind === "ready" &&
              next.owner === self &&
              stream.current
            ) {
              const pc = createPeer(entry.sender);
              for (const track of stream.current.getTracks()) {
                pc.addTrack(track, stream.current);
              }
              const offer = await pc.createOffer();
              await pc.setLocalDescription(offer);
              for (const sender of pc.getSenders()) {
                if (sender.track?.kind !== "video") continue;
                const params = sender.getParameters();
                if (params.encodings?.length) {
                  params.encodings = params.encodings.map((encoding) => ({
                    ...encoding,
                    maxBitrate: screenCaptureQuality.bitrate,
                    maxFramerate: screenCaptureQuality.frameRate,
                    scaleResolutionDownBy: 1,
                  }));
                  await sender.setParameters(params).catch(() => {});
                }
              }
              await signal(entry.sender, "offer", {
                type: offer.type,
                sdp: offer.sdp,
              });
            } else if (
              entry.kind === "offer" &&
              next.owner === entry.sender &&
              watching.current
            ) {
              const offer = screenDescriptionSchema.parse(entry.payload);
              if (offer.type !== "offer") continue;
              const pc = createPeer(entry.sender);
              await pc.setRemoteDescription(offer);
              for (const ice of candidates.current.get(entry.sender) ?? [])
                await pc.addIceCandidate(ice);
              candidates.current.delete(entry.sender);
              const answer = await pc.createAnswer();
              await pc.setLocalDescription(answer);
              await signal(entry.sender, "answer", {
                type: answer.type,
                sdp: answer.sdp,
              });
            } else if (entry.kind === "answer" && next.owner === self) {
              const answer = screenDescriptionSchema.parse(entry.payload);
              const pc = peers.current.get(entry.sender);
              if (
                pc &&
                answer.type === "answer" &&
                pc.signalingState === "have-local-offer"
              ) {
                await pc.setRemoteDescription(answer);
                for (const ice of candidates.current.get(entry.sender) ?? [])
                  await pc.addIceCandidate(ice);
                candidates.current.delete(entry.sender);
              }
            } else if (entry.kind === "ice") {
              const parsedIce = screenIceSchema.parse(entry.payload);
              const ice: RTCIceCandidateInit = {
                candidate: parsedIce.candidate,
                sdpMid: parsedIce.sdpMid ?? null,
                sdpMLineIndex: parsedIce.sdpMLineIndex ?? null,
                usernameFragment: parsedIce.usernameFragment ?? null,
              };
              const pc = peers.current.get(entry.sender);
              if (pc?.remoteDescription) await pc.addIceCandidate(ice);
              else {
                const queue = candidates.current.get(entry.sender) ?? [];
                if (queue.length < 100)
                  candidates.current.set(entry.sender, [...queue, ice]);
              }
            }
          } catch {
            peers.current.get(entry.sender)?.close();
            peers.current.delete(entry.sender);
            candidates.current.delete(entry.sender);
            if (next.owner === entry.sender) {
              receivedStream.current
                ?.getTracks()
                .forEach((track) => track.stop());
              receivedStream.current = null;
              watching.current = false;
              setViewing(false);
              setError("เชื่อมต่อภาพไม่สำเร็จ ลองกดรับชมใหม่");
            } else setError("เชื่อมต่อผู้รับชมบางคนไม่สำเร็จ คนที่ดูอยู่ยังรับชมต่อได้");
          }
        }
      } catch {
        if (active && (stream.current || watching.current)) {
          const old = session.current;
          clear();
          session.current = null;
          setAvailable(false);
          setError("การเชื่อมต่อแชร์ขัดข้อง หยุดส่งภาพแล้ว กรุณาเริ่มใหม่");
          if (old?.owner === self)
            void call("stop_room_screen", {
              p_room_id: roomId,
              p_session_id: old.id,
            }).catch(() => {});
        }
      } finally {
        if (active) timer = setTimeout(() => void poll(), 1500);
      }
    }
    if (connected) void poll();
    return () => {
      active = false;
      mounted.current = false;
      if (timer) clearTimeout(timer);
      const old = session.current;
      clear();
      setScreenActive(false);
      if (old?.owner === self)
        void call("stop_room_screen", {
          p_room_id: roomId,
          p_session_id: old.id,
        }).catch(() => {});
      session.current = null;
      cursor.current = 0;
    };
  }, [
    call,
    clear,
    connected,
    createPeer,
    roomId,
    self,
    signal,
    setScreenActive,
  ]);
  async function start() {
    if (busy || self !== host) return;
    if (!navigator.mediaDevices?.getDisplayMedia) {
      setError("แชร์จาก Chrome บนคอมพิวเตอร์ผ่าน HTTPS อุปกรณ์นี้อาจไม่รองรับ");
      return;
    }
    setBusy(true);
    setError("");
    starting.current = true;
    const own = generation.current;
    let capture: MediaStream | null = null;
    let started: string | null = null;
    try {
      capture =
        await navigator.mediaDevices.getDisplayMedia(screenCaptureOptions);
      await prepareNetwork();
      if (!mounted.current || generation.current !== own) {
        capture.getTracks().forEach((t) => t.stop());
        return;
      }
      const result = await call("start_room_screen", { p_room_id: roomId });
      if (typeof result !== "string") throw new Error("เริ่มแชร์ไม่สำเร็จ");
      started = result;
      if (!mounted.current || generation.current !== own)
        throw new Error("ยกเลิกการแชร์แล้ว");
      generation.current++;
      session.current = { id: result, owner: self };
      stream.current = capture;
      capture.getVideoTracks().forEach((track) => {
        track.contentHint = "detail";
        track.onended = () => void stop();
      });
      if (video.current) {
        video.current.srcObject = capture;
        video.current.muted = true;
        void video.current.play().catch(() => {});
      }
      setScreenActive(true);
      setAvailable(true);
      setSharing(true);
      setStatus("กำลังแชร์ · รอสมาชิกกดดูหน้าจอ");
    } catch (error) {
      capture?.getTracks().forEach((track) => track.stop());
      if (started)
        void call("stop_room_screen", {
          p_room_id: roomId,
          p_session_id: started,
        }).catch(() => {});
      if (mounted.current)
        setError(
          error instanceof DOMException && error.name === "NotAllowedError"
            ? "ยังไม่ได้อนุญาตแชร์หน้าจอ"
            : error instanceof Error
              ? error.message
              : "เริ่มแชร์ไม่สำเร็จ",
        );
    } finally {
      starting.current = false;
      if (mounted.current) setBusy(false);
    }
  }
  async function watch() {
    const current = session.current;
    if (!current || current.owner === self || busy) return;
    const own = generation.current;
    setBusy(true);
    setError("");
    try {
      await prepareNetwork();
      if (
        !mounted.current ||
        generation.current !== own ||
        session.current?.id !== current.id
      )
        return;
      const old = peers.current.get(current.owner);
      old?.close();
      peers.current.delete(current.owner);
      candidates.current.delete(current.owner);
      receivedStream.current?.getTracks().forEach((track) => track.stop());
      receivedStream.current = null;
      if (video.current) {
        video.current.srcObject = null;
        video.current.muted = true;
      }
      setMuted(true);
      watching.current = true;
      setViewing(true);
      await signal(current.owner, "ready", {});
      setStatus("กำลังเชื่อมต่อภาพ…");
    } catch {
      if (!mounted.current || generation.current !== own) return;
      clear();
      setError("ขอรับชมไม่สำเร็จ กรุณาลองใหม่");
    } finally {
      if (mounted.current) setBusy(false);
    }
  }
  function playWithAudio() {
    setMuted(false);
    if (video.current) {
      video.current.muted = false;
      void video.current.play().catch(() => setError("กดเล่นที่ภาพเพื่อเปิดเสียง"));
    }
  }
  function showFullscreen() {
    void screenFullscreen
      .toggle()
      .catch(() => setError("เปิดเต็มจอไม่ได้ ลองใช้ปุ่มเต็มจอที่วิดีโอ"));
  }
  const mainScreen =
    sharing || viewing ? (
      <div
        ref={mainScreenRoot}
        className={styles.mainStage}
        role="region"
        aria-label="จอหลักสำหรับแชร์หน้าจอ"
        data-player-fullscreen={screenFullscreen.inPage ? "true" : undefined}
      >
        {screenFullscreen.inPage && (
          <button
            className="player-fullscreen-exit"
            onClick={screenFullscreen.exitInPage}
          >
            ออกจากเต็มจอ
          </button>
        )}
        <video
          ref={attachVideo}
          autoPlay
          playsInline
          controls
          muted={sharing || muted}
          className={styles.stageVideo}
          aria-label="ภาพหน้าจอที่แชร์"
        />
        <div className={styles.stageToolbar}>
          <span className={styles.stageLabel}>
            <Radio size={13} aria-hidden="true" />
            {sharing ? "คุณกำลังแชร์หน้าจอ" : "หน้าจอที่เจ้าของห้องแชร์"}
          </span>
          <div>
            {!sharing && (
              <Button
                size="sm"
                variant="ghost"
                disabled={busy}
                onClick={() => void watch()}
              >
                เชื่อมต่อภาพใหม่
              </Button>
            )}
            {!sharing && (
              <Button size="sm" variant="ghost" onClick={playWithAudio}>
                เปิดเสียงจอหลัก
              </Button>
            )}
            <Button
              size="sm"
              variant="ghost"
              aria-label="ขยายจอหลัก"
              onClick={showFullscreen}
            >
              <Maximize size={15} aria-hidden="true" />
            </Button>
            <Button size="sm" variant="outline" onClick={() => void stop()}>
              {sharing ? "หยุดแชร์จอหลัก" : "หยุดดูจอหลัก"}
            </Button>
          </div>
        </div>
        {viewing && status === "กำลังเชื่อมต่อภาพ…" && (
          <div className={styles.connecting}>กำลังเชื่อมต่อภาพและเสียง…</div>
        )}
        {!selected && error && (
          <p role="alert" className={styles.stageError}>
            {error}
          </p>
        )}
      </div>
    ) : available ? (
      <div
        className={styles.mainInvite}
        role="region"
        aria-label="รับชมหน้าจอที่แชร์บนจอหลัก"
      >
        <span className={styles.inviteIcon}>
          <MonitorPlay size={30} aria-hidden="true" />
        </span>
        <span className={styles.liveBadge}>
          <Radio size={12} aria-hidden="true" />
          กำลังแชร์สด
        </span>
        <h2>
          {host === self ? "มีการแชร์จากบัญชีของคุณ" : "เจ้าของห้องกำลังแชร์หน้าจอ"}
        </h2>
        <p>รับชมภาพและเสียงด้วยกันในจอหลักของห้องนี้</p>
        {host === self ? (
          <Button onClick={() => void stop()}>ยุติการแชร์เดิม</Button>
        ) : (
          <Button disabled={!connected} onClick={() => void watch()}>
            <MonitorPlay size={16} aria-hidden="true" />
            รับชมบนจอหลัก
          </Button>
        )}
        <small>ไม่มีการบันทึกวิดีโอ · การเปิดเสียงอาจต้องกดอนุญาตอีกครั้ง</small>
        {!selected && error && (
          <p role="alert" className={styles.stageError}>
            {error}
          </p>
        )}
      </div>
    ) : null;
  return (
    <section
      hidden={!selected}
      className={styles.panel}
      aria-label="แชร์แท็บและหน้าจอ"
    >
      <div>
        <div className={styles.heading}>
          <span className={styles.headingIcon}>
            <MonitorUp size={21} aria-hidden="true" />
          </span>
          <div>
            <h2>แชร์จอ</h2>
            <span>ภาพและเสียง ส่งตรงให้คนในห้อง</span>
          </div>
          {available && (
            <span className={styles.liveBadge}>
              <Radio size={12} aria-hidden="true" />
              สด
            </span>
          )}
        </div>
        <p className={styles.intro}>
          เลือกจอที่ต้องการแชร์ · หากต้องการเสียง ให้เลือกแท็บและเปิดแชร์เสียง
        </p>
        {self === host && (
          <div className={styles.controls}>
            <Button
              disabled={!connected || busy || !allowed}
              onClick={() => void (sharing ? stop() : start())}
            >
              {sharing ? "หยุดแชร์หน้าจอ" : busy ? "กำลังเปิดการแชร์…" : "เริ่มแชร์จอ"}
            </Button>
          </div>
        )}
        {!allowed && <p>การแชร์หน้าจอยังไม่พร้อม หรือผู้ดูแลล็อกไว้</p>}
        {self !== host && available && (
          <Button disabled={viewing} onClick={() => void watch()}>
            ดูหน้าจอที่แชร์
          </Button>
        )}
        {self !== host && !available && (
          <div className={styles.waiting}>
            <MonitorPlay size={30} aria-hidden="true" />
            <p>เจ้าของห้องเป็นผู้เริ่มแชร์หน้าจอ</p>
            <small>เมื่อเริ่มแชร์ คุณจะกดรับชมได้จากหน้านี้</small>
          </div>
        )}
        {mainScreen &&
          (screenTarget ? createPortal(mainScreen, screenTarget) : mainScreen)}
        {(sharing || viewing) && (
          <p className={styles.mainPlayerNotice}>
            <MonitorPlay size={16} aria-hidden="true" />
            ภาพที่แชร์แสดงอยู่ในเครื่องเล่นหลัก
          </p>
        )}
        {viewing && (
          <div className={styles.controls}>
            <Button variant="outline" onClick={playWithAudio}>
              เล่นภาพและเสียง
            </Button>
            <Button variant="outline" onClick={() => void stop()}>
              หยุดรับชมหน้าจอ
            </Button>
          </div>
        )}
        {status && <p role="status">{status}</p>}
        {(sharing || viewing) && (
          <Button
            variant="outline"
            className={styles.fullscreen}
            onClick={showFullscreen}
          >
            <Maximize size={15} aria-hidden="true" />
            ดูเต็มหน้าจอ
          </Button>
        )}
        {error && (
          <p role="alert" className={styles.error}>
            {error}
          </p>
        )}
        <div className={styles.guidance}>
          <ShieldCheck size={15} aria-hidden="true" />
          <small>
            คุณภาพสูงสุดอัตโนมัติตามจอต้นทางและเครือข่าย · ไม่มีการบันทึกวิดีโอ ·
            เนื้อหาป้องกันการจับภาพอาจเป็นจอดำ
          </small>
        </div>
      </div>
    </section>
  );
}

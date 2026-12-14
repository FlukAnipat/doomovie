"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import type { SupabaseClient } from "@supabase/supabase-js";
import { MonitorUp } from "lucide-react";
import { Button } from "@/components/ui/button";
import { getBrowserClient } from "@/lib/supabase/browser";
import {
  screenStatusSchema,
  screenDescriptionSchema,
  screenIceSchema,
  screenQualities,
} from "@/lib/screen/contracts";
import styles from "./screen-share.module.css";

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
  const video = useRef<HTMLVideoElement>(null);
  const stream = useRef<MediaStream | null>(null);
  const peers = useRef(new Map<string, RTCPeerConnection>());
  const candidates = useRef(new Map<string, RTCIceCandidateInit[]>());
  const session = useRef<{ id: string; owner: string } | null>(null);
  const cursor = useRef(0);
  const watching = useRef(false);
  const generation = useRef(0);
  const starting = useRef(false);
  const mounted = useRef(true);
  const [available, setAvailable] = useState(false);
  const [sharing, setSharing] = useState(false);
  const [viewing, setViewing] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [quality, setQuality] =
    useState<keyof typeof screenQualities>("balanced");
  const [muted, setMuted] = useState(false);
  const [status, setStatus] = useState("");
  const client = useRef(getBrowserClient() as unknown as SupabaseClient);
  const call = useCallback(
    async (name: string, args: Record<string, unknown>) => {
      const result = await client.current
        .rpc(name, args)
        .abortSignal(AbortSignal.timeout(10000));
      if (result.error)
        throw new Error("เชื่อมต่อการแชร์ไม่สำเร็จ กรุณาตรวจสมาชิกห้องและลองใหม่");
      return result.data as unknown;
    },
    [],
  );
  const clear = useCallback(() => {
    generation.current++;
    watching.current = false;
    stream.current?.getTracks().forEach((track) => track.stop());
    stream.current = null;
    peers.current.forEach((pc) => pc.close());
    peers.current.clear();
    candidates.current.clear();
    if (video.current) video.current.srcObject = null;
    if (mounted.current) {
      setSharing(false);
      setViewing(false);
      setStatus("");
    }
  }, []);
  const stop = useCallback(async () => {
    const old = session.current;
    clear();
    if (old?.owner === self) {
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
  }, [call, clear, roomId, self]);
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
        iceServers: [{ urls: "stun:stun.l.google.com:19302" }],
      });
      peers.current.set(recipient, pc);
      pc.onicecandidate = (event) => {
        if (event.candidate)
          void signal(recipient, "ice", event.candidate.toJSON()).catch(
            () => {},
          );
      };
      pc.onconnectionstatechange = () => {
        if (!mounted.current) return;
        if (pc.connectionState === "connected")
          setStatus("เชื่อมต่อภาพแล้ว · คุณภาพปรับตามเครือข่าย");
        if (pc.connectionState === "failed")
          setError(
            "เชื่อมต่อภาพไม่ได้ เครือข่ายนี้อาจต้องใช้เซิร์ฟเวอร์ถ่ายทอด ลองเครือข่ายอื่นหรือเชื่อมต่อใหม่",
          );
      };
      pc.ontrack = (event) => {
        if (!video.current) return;
        const remote = event.streams[0];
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
      try {
        const result = screenStatusSchema.safeParse(
          await call("room_screen_status", {
            p_room_id: roomId,
            p_after: cursor.current,
          }),
        );
        if (!active) return;
        if (!result.success) throw new Error();
        if (starting.current) return;
        const next = result.data.session;
        if (next?.id !== session.current?.id) {
          clear();
          cursor.current = 0;
          session.current = next;
        }
        setAvailable(!!next);
        for (const entry of result.data.signals) {
          cursor.current = Math.max(cursor.current, entry.id);
          if (
            !next ||
            (!watching.current && !stream.current) ||
            entry.sender === self
          )
            continue;
          if (entry.kind === "ready" && next.owner === self && stream.current) {
            const pc = createPeer(entry.sender);
            for (const track of stream.current.getTracks()) {
              const sender = pc.addTrack(track, stream.current);
              if (track.kind === "video") {
                const params = sender.getParameters();
                params.encodings = [
                  {
                    maxBitrate: screenQualities[quality].bitrate,
                    maxFramerate: screenQualities[quality].frameRate,
                  },
                ];
                void sender.setParameters(params).catch(() => {});
              }
            }
            const offer = await pc.createOffer();
            await pc.setLocalDescription(offer);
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
        }
      } catch {
        if (active && (stream.current || watching.current))
          setError("การเชื่อมต่อแชร์ขัดข้อง ลองหยุดแล้วเริ่มใหม่");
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
      if (old?.owner === self)
        void call("stop_room_screen", {
          p_room_id: roomId,
          p_session_id: old.id,
        }).catch(() => {});
      session.current = null;
      cursor.current = 0;
    };
  }, [call, clear, connected, createPeer, quality, roomId, self, signal]);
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
      const settings = screenQualities[quality];
      capture = await navigator.mediaDevices.getDisplayMedia({
        video: {
          width: { ideal: settings.width },
          height: { ideal: settings.height },
          frameRate: { ideal: settings.frameRate, max: settings.frameRate },
        },
        audio: true,
      });
      if (!mounted.current || generation.current !== own) {
        capture.getTracks().forEach((t) => t.stop());
        return;
      }
      const result = await call("start_room_screen", { p_room_id: roomId });
      if (typeof result !== "string") throw new Error("เริ่มแชร์ไม่สำเร็จ");
      started = result;
      if (!mounted.current || generation.current !== own)
        throw new Error("ยกเลิกการแชร์แล้ว");
      session.current = { id: result, owner: self };
      stream.current = capture;
      capture.getVideoTracks().forEach((track) => {
        track.contentHint = "motion";
        track.onended = () => void stop();
      });
      if (video.current) {
        video.current.srcObject = capture;
        video.current.muted = true;
        void video.current.play().catch(() => {});
      }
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
    if (!current || current.owner === self) return;
    setError("");
    watching.current = true;
    setViewing(true);
    try {
      await signal(current.owner, "ready", {});
      setStatus("กำลังเชื่อมต่อภาพ…");
    } catch {
      watching.current = false;
      setViewing(false);
      setError("ขอรับชมไม่สำเร็จ กรุณาลองใหม่");
    }
  }
  return (
    <section className={styles.panel} aria-label="แชร์แท็บและหน้าจอ">
      <details>
        <summary className={styles.heading}>
          <MonitorUp size={19} aria-hidden="true" />
          <span>แชร์แท็บ / หน้าจอ</span>
          {available && <span> · กำลังแชร์</span>}
        </summary>
        <p>
          เลือกแท็บ Chrome และติ๊กแชร์เสียงแท็บ เพื่อส่งภาพและเสียงให้คนในห้อง ·
          แชร์เฉพาะเนื้อหาที่คุณมีสิทธิ์
        </p>
        {self === host && (
          <div className={styles.controls}>
            <label>
              คุณภาพ
              <select
                aria-label="คุณภาพการแชร์"
                value={quality}
                disabled={sharing || busy}
                onChange={(event) =>
                  setQuality(event.target.value as keyof typeof screenQualities)
                }
              >
                {Object.entries(screenQualities).map(([key, value]) => (
                  <option key={key} value={key}>
                    {value.label}
                  </option>
                ))}
              </select>
            </label>
            <Button
              disabled={!connected || busy}
              onClick={() => void (sharing ? stop() : start())}
            >
              {sharing
                ? "หยุดแชร์หน้าจอ"
                : busy
                  ? "กำลังเปิดการแชร์…"
                  : "เลือกแท็บเพื่อแชร์"}
            </Button>
          </div>
        )}
        {self !== host && available && (
          <Button disabled={viewing} onClick={() => void watch()}>
            ดูหน้าจอที่แชร์
          </Button>
        )}
        {self !== host && !available && <p>เจ้าของห้องเป็นผู้เริ่มแชร์หน้าจอ</p>}
        <video
          ref={video}
          autoPlay
          playsInline
          controls
          muted={sharing || muted}
          className={sharing || viewing ? styles.video : styles.hidden}
          aria-label="ภาพหน้าจอที่แชร์"
        />
        {viewing && (
          <div className={styles.controls}>
            <Button
              variant="outline"
              onClick={() => {
                setMuted(false);
                if (video.current) {
                  video.current.muted = false;
                  void video.current
                    .play()
                    .catch(() => setError("กดเล่นที่ภาพเพื่อเปิดเสียง"));
                }
              }}
            >
              เล่นภาพและเสียง
            </Button>
            <Button variant="outline" onClick={() => void stop()}>
              หยุดรับชมหน้าจอ
            </Button>
          </div>
        )}
        {status && <p role="status">{status}</p>}
        {error && (
          <p role="alert" className={styles.error}>
            {error}
          </p>
        )}
        <small>
          1080p ส่งให้ 4 คนอาจใช้อัปโหลดราว 20–32 Mbps · ถ้ากระตุกเลือก 720p ·
          บางเครือข่ายยังเชื่อมต่อไม่ได้เมื่อไม่มีเซิร์ฟเวอร์ถ่ายทอด ·
          เนื้อหาป้องกันการจับภาพอาจเป็นจอดำและไม่สามารถข้ามได้ · ไม่มีการบันทึกวิดีโอ
        </small>
      </details>
    </section>
  );
}

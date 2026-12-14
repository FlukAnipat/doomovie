import {
  chatMessageSchema,
  chatTextSchema,
  createMessageId,
  isStateInvalidation,
  parsePresence,
  type ChatMessage,
  type RealtimeView,
  type RoomPresence,
  type RoomSnapshot,
} from "./realtime-model";

export type WireStatus =
  "SUBSCRIBED" | "CHANNEL_ERROR" | "TIMED_OUT" | "CLOSED";
export type WireHandlers = {
  chat: (payload: unknown) => void;
  presence: () => void;
  state: (payload: unknown) => void;
  roomChanged: () => void;
};
export interface RoomWire {
  subscribe: (callback: (status: WireStatus) => void) => void;
  presence: () => unknown;
  track: (presence: RoomPresence) => Promise<string>;
  send: (message: ChatMessage) => Promise<string>;
  close: () => Promise<unknown>;
}
export interface RoomTransport {
  authorize: () => Promise<void>;
  read: () => Promise<RoomSnapshot>;
  heartbeat: (canPlay: boolean) => Promise<void>;
  rejoin: () => Promise<void>;
  open: (
    kind: "chat" | "state",
    snapshot: RoomSnapshot,
    handlers: WireHandlers,
  ) => Promise<RoomWire>;
}
export class MembershipExpired extends Error {}
class ConnectionStageError extends Error {}

/** Owns only this room's two channels; no player logic or global socket teardown. */
export class RoomRealtimeController {
  private view: RealtimeView = {
    status: "connecting",
    snapshot: null,
    presence: [],
    messages: [],
    error: "",
  };
  private stopped = false;
  private online = true;
  private generation = 0;
  private chat: RoomWire | null = null;
  private state: RoomWire | null = null;
  private chatReady = false;
  private stateReady = false;
  private tracked = false;
  private topic = "";
  private refreshing: Promise<void> | null = null;
  private heartbeatPending = false;
  private interval: ReturnType<typeof setInterval> | undefined;
  private retry: ReturnType<typeof setTimeout> | undefined;
  private refreshTimer: ReturnType<typeof setTimeout> | undefined;
  private attempts = 0;
  private lastSend = -Infinity;
  private sending = false;
  private inboundAt = 0;
  private inboundCount = 0;
  private tabId = createMessageId();
  private canPlay = false;
  private tracking = false;
  private trackDirty = false;
  private trackAttempts = 0;
  private trackRetry: ReturnType<typeof setTimeout> | undefined;

  constructor(
    private transport: RoomTransport,
    private self: string,
    private emit: (view: RealtimeView) => void,
  ) {}

  private update(patch: Partial<RealtimeView>) {
    if (this.stopped) return;
    this.view = { ...this.view, ...patch };
    this.emit(this.view);
  }
  private connected() {
    if (this.chatReady && this.stateReady && this.tracked && this.online) {
      this.attempts = 0;
      this.clearRetry();
      this.update({ status: "connected", error: "" });
    }
  }
  async start() {
    if (this.stopped) return;
    this.interval = setInterval(() => {
      void this.maintain();
    }, 30_000);
    await this.refreshAuth();
  }
  async refreshAuth() {
    try {
      await this.transport.authorize();
      if (!this.stopped && this.online) await this.refresh();
    } catch (error) {
      this.fail(error);
    }
  }
  private fail(error: unknown) {
    if (this.stopped) return;
    if (error instanceof MembershipExpired) {
      this.clearRetry();
      this.disconnect();
      this.update({
        status: "expired",
        presence: [],
        error: "ห้องนี้ปิดแล้ว หรือคุณไม่ได้อยู่ในห้องนี้ กดโลโก้เพื่อกลับหน้าหลัก",
      });
      return;
    }
    this.disconnect();
    this.update({
      status: this.online ? "reconnecting" : "offline",
      presence: [],
      error:
        error instanceof ConnectionStageError
          ? error.message
          : "การเชื่อมต่อขัดข้อง กำลังลองใหม่",
    });
    if (this.online && !this.retry) {
      this.retry = setTimeout(
        () => {
          this.retry = undefined;
          void this.refreshAuth();
        },
        Math.min(1000 * 2 ** this.attempts++, 30_000),
      );
    }
  }
  private clearRetry() {
    clearTimeout(this.retry);
    this.retry = undefined;
  }

  /** Coalesce sync bursts; read canonical state after subscribe/reconnect/rotation. */
  async refresh(): Promise<void> {
    if (this.stopped || !this.online || this.view.status === "expired") return;
    if (this.refreshing) return this.refreshing;
    this.refreshing = (async () => {
      try {
        const snapshot = await this.transport.read();
        if (this.stopped || !this.online || this.view.status === "expired")
          return;
        this.update({ snapshot });
        if (
          this.topic !== snapshot.room.channel_id ||
          !this.chat ||
          !this.state
        )
          await this.replaceChannels(snapshot);
        else {
          this.syncPresence(false);
          this.connected();
        }
      } catch (error) {
        if (
          !(error instanceof MembershipExpired) &&
          this.chatReady &&
          this.stateReady &&
          this.tracked &&
          this.online
        ) {
          // A failed HTTP snapshot read does not mean the private sockets died.
          this.update({ error: "โหลดสถานะห้องไม่สำเร็จ กำลังลองใหม่" });
          if (!this.refreshTimer)
            this.refreshTimer = setTimeout(() => {
              this.refreshTimer = undefined;
              void this.refresh();
            }, 2000);
        } else this.fail(error);
      }
    })().finally(() => {
      this.refreshing = null;
    });
    return this.refreshing;
  }
  private scheduleRefresh() {
    if (this.refreshTimer || this.stopped) return;
    this.refreshTimer = setTimeout(() => {
      this.refreshTimer = undefined;
      void this.refresh();
    }, 200);
  }
  private disconnect() {
    this.generation++;
    clearTimeout(this.trackRetry);
    this.trackRetry = undefined;
    this.tracking = this.trackDirty = false;
    this.trackAttempts = 0;
    this.chatReady = this.stateReady = this.tracked = false;
    const channels = [this.chat, this.state];
    this.chat = this.state = null;
    this.topic = "";
    for (const channel of channels)
      if (channel) void channel.close().catch(() => {});
  }
  private async replaceChannels(snapshot: RoomSnapshot) {
    this.disconnect();
    const generation = this.generation;
    const current = () =>
      !this.stopped && this.online && generation === this.generation;
    this.topic = snapshot.room.channel_id;
    this.update({
      status: this.view.status === "connecting" ? "connecting" : "reconnecting",
      presence: [],
    });
    const handlers: WireHandlers = {
      chat: (payload) => {
        if (current()) this.receive(payload);
      },
      presence: () => {
        if (current()) this.syncPresence(true);
      },
      state: (payload) => {
        if (current() && isStateInvalidation(payload, snapshot.room.id))
          this.scheduleRefresh();
      },
      roomChanged: () => {
        if (current()) this.scheduleRefresh();
      },
    };
    const chatWire = await this.transport.open("chat", snapshot, handlers);
    if (!current()) {
      await chatWire.close();
      return;
    }
    this.chat = chatWire;
    const stateWire = await this.transport.open("state", snapshot, handlers);
    if (!current()) {
      await stateWire.close();
      return;
    }
    this.state = stateWire;
    this.chat.subscribe((status) => {
      if (!current()) return;
      this.chatReady = status === "SUBSCRIBED";
      if (!this.chatReady) {
        this.tracked = false;
        this.fail(new ConnectionStageError("แชทขาดการเชื่อมต่อ กำลังเชื่อมต่อใหม่"));
        return;
      }
      void this.trackPresence();
      this.scheduleRefresh();
    });
    if (!current()) return;
    stateWire.subscribe((status) => {
      if (!current()) return;
      this.stateReady = status === "SUBSCRIBED";
      if (this.stateReady) {
        this.connected();
        this.scheduleRefresh();
      } else
        this.fail(new ConnectionStageError("ห้องขาดการเชื่อมต่อ กำลังเชื่อมต่อใหม่"));
    });
  }
  private async trackPresence() {
    if (this.stopped || !this.chatReady || !this.chat) return;
    if (this.tracking || this.trackRetry) {
      this.trackDirty = true;
      return;
    }
    const generation = this.generation;
    const current = () => !this.stopped && generation === this.generation;
    this.tracking = true;
    this.trackDirty = false;
    try {
      const result = await this.chat.track({
        userId: this.self,
        tabId: this.tabId,
        canPlay: this.canPlay,
      });
      if (!current()) return;
      if (result !== "ok") throw new Error("Presence acknowledgement failed");
      this.trackAttempts = 0;
      this.tracked = true;
      this.syncPresence(true);
      this.connected();
    } catch (error) {
      if (!current()) return;
      if (++this.trackAttempts >= 3) this.fail(error);
      else
        this.trackRetry = setTimeout(() => {
          this.trackRetry = undefined;
          if (current()) void this.trackPresence();
        }, this.trackAttempts * 500);
    } finally {
      if (current()) {
        this.tracking = false;
        if (this.trackDirty && !this.trackRetry) void this.trackPresence();
      }
    }
  }
  private syncPresence(refreshRoster: boolean) {
    if (!this.chat || !this.chatReady || !this.view.snapshot) return;
    this.update({
      presence: parsePresence(this.chat.presence(), this.view.snapshot.members),
    });
    if (refreshRoster) this.scheduleRefresh();
  }
  async maintain(recoverExpired = false) {
    if (this.stopped || !this.online || this.heartbeatPending) return;
    if (this.view.status === "expired" && !recoverExpired) return;
    this.heartbeatPending = true;
    try {
      // Never rejoin with a different identity after sign-out/account change.
      await this.transport.authorize();
      if (this.stopped || !this.online) return;
      try {
        await this.transport.heartbeat(this.canPlay);
      } catch (error) {
        if (!(error instanceof MembershipExpired) || !recoverExpired)
          throw error;
        await this.transport.rejoin();
      }
      if (this.stopped) return;
      if (this.view.status === "expired")
        this.update({ status: "reconnecting", error: "" });
      await this.refresh();
    } catch (error) {
      this.fail(error);
    } finally {
      this.heartbeatPending = false;
    }
  }
  setOnline(online: boolean) {
    this.online = online;
    this.clearRetry();
    if (!online) {
      this.disconnect();
      this.update({ status: "offline", presence: [], error: "" });
    } else {
      this.update({ status: "reconnecting" });
      void this.maintain(true);
    }
  }
  expire() {
    this.fail(new MembershipExpired());
  }
  setCanPlay(canPlay: boolean) {
    if (this.stopped || this.canPlay === canPlay) return;
    this.canPlay = canPlay;
    void this.trackPresence();
    // Persist on the next heartbeat; Presence only tracks actual readiness changes.
  }
  private receive(payload: unknown) {
    if (!this.chatReady || !this.view.snapshot) return;
    const parsed = chatMessageSchema.safeParse(payload);
    if (!parsed.success || parsed.data.roomId !== this.view.snapshot.room.id)
      return;
    if (
      !this.view.snapshot.members.some(
        (member) => member.user_id === parsed.data.senderId,
      )
    )
      return;
    const now = Date.now();
    if (now - this.inboundAt >= 1000) {
      this.inboundAt = now;
      this.inboundCount = 0;
    }
    if (++this.inboundCount > 20) return;
    this.append(parsed.data);
  }
  private append(message: ChatMessage) {
    if (this.view.messages.some((existing) => existing.id === message.id))
      return;
    this.update({
      messages: [
        ...this.view.messages,
        { ...message, receivedAt: Date.now() },
      ].slice(-100),
    });
  }
  async send(text: string): Promise<string | null> {
    const parsed = chatTextSchema.safeParse(text);
    if (!parsed.success) return "พิมพ์ข้อความ 1–500 ตัวอักษร";
    if (
      this.stopped ||
      this.view.status !== "connected" ||
      !this.chat ||
      !this.view.snapshot
    )
      return "รอเชื่อมต่อแชทก่อนส่งข้อความ";
    if (this.sending || Date.now() - this.lastSend < 750)
      return "ส่งข้อความเร็วเกินไป กรุณารอสักครู่";
    this.sending = true;
    this.lastSend = Date.now();
    const generation = this.generation;
    const message: ChatMessage = {
      version: 1,
      id: createMessageId(),
      roomId: this.view.snapshot.room.id,
      senderId: this.self,
      text: parsed.data,
    };
    try {
      const result = await this.chat.send(message);
      if (this.stopped || generation !== this.generation)
        return "การเชื่อมต่อเปลี่ยนไป ข้อความอาจส่งไม่ถึง";
      if (result !== "ok") return "ยืนยันการส่งไม่สำเร็จ ข้อความอาจส่งถึงแล้ว";
      this.append(message);
      return null;
    } catch {
      return "ส่งข้อความไม่สำเร็จ กรุณาตรวจสอบการเชื่อมต่อ";
    } finally {
      this.sending = false;
    }
  }
  stop() {
    this.stopped = true;
    clearInterval(this.interval);
    clearTimeout(this.refreshTimer);
    this.clearRetry();
    this.disconnect();
  }
}

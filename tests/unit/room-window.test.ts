import { afterEach, describe, expect, it, vi } from "vitest";
import { reserveRoomWindow } from "@/lib/room/window";

afterEach(() => vi.unstubAllGlobals());

function setup() {
  const popup = {
    closed: false,
    opener: {} as unknown,
    document: { title: "", body: { textContent: "" } },
    location: { replace: vi.fn() },
    focus: vi.fn(),
    close: vi.fn(),
  };
  const open = vi.fn<(...args: unknown[]) => typeof popup | null>(() => popup);
  const matchMedia = vi.fn(() => ({ matches: false }));
  vi.stubGlobal("window", {
    open,
    matchMedia,
    screen: { availWidth: 1920, availHeight: 1080 },
  });
  return { popup, open, matchMedia };
}

describe("visible room window from the entry gesture", () => {
  it("reserves synchronously, severs opener and only navigates to a validated local room", () => {
    const h = setup();
    const room = reserveRoomWindow()!;
    expect(h.open).toHaveBeenCalledExactlyOnceWith(
      "about:blank",
      "_blank",
      "popup=yes,width=720,height=900,left=1200,top=0",
    );
    expect(h.popup.opener).toBeNull();
    expect(h.popup.document.body.textContent).toContain("กำลังเตรียมห้อง");
    expect(h.popup.location.replace).not.toHaveBeenCalled();
    expect(room.navigate("abcdefg2")).toBe(true);
    expect(h.popup.location.replace).toHaveBeenCalledExactlyOnceWith(
      "/room/ABCDEFG2",
    );
    expect(h.popup.focus).toHaveBeenCalledOnce();
  });
  it("uses the original tab on small/touch devices without attempting a popup", () => {
    const h = setup();
    h.matchMedia.mockReturnValue({ matches: true });
    expect(reserveRoomWindow()).toBeNull();
    expect(h.open).not.toHaveBeenCalled();
  });
  it("allows same-tab fallback when the browser blocks or throws on opening", () => {
    const h = setup();
    h.open.mockReturnValue(null);
    expect(reserveRoomWindow()).toBeNull();
    h.open.mockImplementation(() => {
      throw new Error("Blocked");
    });
    expect(reserveRoomWindow()).toBeNull();
  });
  it("closes the reserved window when creation fails and tolerates an already closed window", () => {
    const h = setup();
    const room = reserveRoomWindow()!;
    room.cancel();
    expect(h.popup.close).toHaveBeenCalledOnce();
    h.popup.closed = true;
    expect(room.navigate("ABCDEFG2")).toBe(false);
    room.cancel();
    expect(h.popup.close).toHaveBeenCalledOnce();
  });
  it.each([
    "https://evil.example",
    "//evil.example",
    "javascript:alert(1)",
    "../login",
  ])("never sends a popup to an untrusted destination: %s", (code) => {
    const h = setup();
    const room = reserveRoomWindow()!;
    expect(room.navigate(code)).toBe(false);
    expect(h.popup.location.replace).not.toHaveBeenCalled();
    expect(h.popup.close).toHaveBeenCalledOnce();
  });
  it("falls back after navigation failure, but not after an optional focus failure", () => {
    const h = setup();
    const room = reserveRoomWindow()!;
    h.popup.focus.mockImplementation(() => {
      throw new Error("No focus");
    });
    expect(room.navigate("ABCDEFG2")).toBe(true);
    h.popup.location.replace.mockImplementation(() => {
      throw new Error("Closed");
    });
    expect(room.navigate("ABCDEFG2")).toBe(false);
    expect(h.popup.close).toHaveBeenCalledOnce();
  });
});

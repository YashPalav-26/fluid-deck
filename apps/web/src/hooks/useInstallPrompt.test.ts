// @vitest-environment jsdom
/**
 * The install prompt is a one-shot browser event: `beforeinstallprompt` fires
 * when the app is installable, `prompt()` consumes it, and `appinstalled` (or
 * standalone display mode) means the button is replaced by a badge.
 */
import { act, cleanup, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { useInstallPrompt } from "./useInstallPrompt.ts";

beforeEach(() => {
  if (!window.matchMedia) {
    window.matchMedia = ((query: string) => ({
      matches: false,
      media: query,
      onchange: null,
      addEventListener: () => undefined,
      removeEventListener: () => undefined,
      addListener: () => undefined,
      removeListener: () => undefined,
      dispatchEvent: () => false,
    })) as unknown as typeof window.matchMedia;
  }
});

afterEach(() => cleanup());

function fireInstallPrompt(outcome: "accepted" | "dismissed") {
  const event = new Event("beforeinstallprompt");
  const prompt = vi.fn(async () => undefined);
  Object.assign(event, {
    prompt,
    userChoice: Promise.resolve({ outcome }),
  });
  window.dispatchEvent(event);
  return { event, prompt };
}

describe("useInstallPrompt", () => {
  it("starts not installable and becomes installable on beforeinstallprompt", () => {
    const { result } = renderHook(() => useInstallPrompt());

    expect(result.current.canInstall).toBe(false);
    expect(result.current.installed).toBe(false);

    act(() => {
      fireInstallPrompt("accepted");
    });

    expect(result.current.canInstall).toBe(true);
  });

  it("calls prompt(), resolves true when accepted, and clears canInstall", async () => {
    const { result } = renderHook(() => useInstallPrompt());
    let prompt!: ReturnType<typeof vi.fn>;

    act(() => {
      prompt = fireInstallPrompt("accepted").prompt;
    });

    let accepted = false;
    await act(async () => {
      accepted = await result.current.promptInstall();
    });

    expect(prompt).toHaveBeenCalledTimes(1);
    expect(accepted).toBe(true);
    expect(result.current.canInstall).toBe(false);
  });

  it("resolves false when the user dismisses the prompt", async () => {
    const { result } = renderHook(() => useInstallPrompt());

    act(() => {
      fireInstallPrompt("dismissed");
    });

    let accepted = true;
    await act(async () => {
      accepted = await result.current.promptInstall();
    });

    expect(accepted).toBe(false);
    expect(result.current.canInstall).toBe(false);
  });

  it("marks installed on appinstalled and hides the install button", () => {
    const { result } = renderHook(() => useInstallPrompt());

    act(() => {
      fireInstallPrompt("accepted");
    });
    expect(result.current.canInstall).toBe(true);

    act(() => {
      window.dispatchEvent(new Event("appinstalled"));
    });

    expect(result.current.installed).toBe(true);
    expect(result.current.canInstall).toBe(false);
  });

  it("tracks online/offline events", () => {
    const { result } = renderHook(() => useInstallPrompt());

    act(() => {
      window.dispatchEvent(new Event("offline"));
    });
    expect(result.current.online).toBe(false);

    act(() => {
      window.dispatchEvent(new Event("online"));
    });
    expect(result.current.online).toBe(true);
  });
});

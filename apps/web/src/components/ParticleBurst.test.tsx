// @vitest-environment jsdom
/**
 * Particles mark a completed write. Under reduced motion nothing may be
 * created at all — not a burst that is merely faded out.
 */
import { act, cleanup, render } from "@testing-library/react";
import "@testing-library/jest-dom/vitest";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";

const reduced = vi.hoisted(() => ({ value: true }));

vi.mock("motion/react", async (importOriginal) => {
  const actual = await importOriginal<Record<string, unknown>>();
  return { ...actual, useReducedMotion: () => reduced.value };
});

import { ParticleBurst, fireBurst } from "./ParticleBurst.tsx";

beforeAll(() => {
  // jsdom has no IntersectionObserver, and Motion's `useInView` needs one even
  // when the burst is told not to wait for the viewport.
  if (typeof globalThis.IntersectionObserver === "undefined") {
    class StubObserver {
      readonly root = null;
      readonly rootMargin = "";
      readonly thresholds: number[] = [];
      observe() {}
      unobserve() {}
      disconnect() {}
      takeRecords(): IntersectionObserverEntry[] {
        return [];
      }
    }
    globalThis.IntersectionObserver = StubObserver as unknown as typeof IntersectionObserver;
  }
});

afterEach(() => {
  cleanup();
  reduced.value = true;
});

describe("completion particles", () => {
  it("creates no particle under reduced motion", () => {
    const { container } = render(<ParticleBurst />);
    act(() => fireBurst());
    expect(container.querySelectorAll("[data-particle]")).toHaveLength(0);
  });

  it("bursts six particles for one completed write", () => {
    reduced.value = false;
    const { container } = render(<ParticleBurst />);
    act(() => fireBurst());
    expect(container.querySelectorAll("[data-particle]")).toHaveLength(6);
  });
});

// @vitest-environment jsdom
/**
 * The burst belongs to the item that was just created, and to nothing else:
 * not to an existing row, not to another id, and not at all under reduced
 * motion — there no particle element is ever created.
 */
import { act, cleanup, render } from "@testing-library/react";
import "@testing-library/jest-dom/vitest";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";

const reduced = vi.hoisted(() => ({ value: false }));

vi.mock("motion/react", async (importOriginal) => {
  const actual = await importOriginal<Record<string, unknown>>();
  return { ...actual, useReducedMotion: () => reduced.value };
});

import {
  celebrateCreation,
  resetCreationCelebration,
} from "../../../motion/creation-celebration.ts";
import { CreationParticles } from "./creation-particles.tsx";

beforeAll(() => {
  // jsdom has no IntersectionObserver, and Motion's `useInView` needs one.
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
  resetCreationCelebration();
  reduced.value = false;
});

describe("creation particles", () => {
  it("shows nothing on a row that already existed", () => {
    const { container } = render(<CreationParticles id="res-existing" kind="resource" />);
    expect(container.querySelectorAll("[data-particle]")).toHaveLength(0);
    expect(container.querySelector("[data-creation-particles]")).toBeNull();
  });

  it("bursts around the resource that was just created", () => {
    const { container } = render(<CreationParticles id="res-new" kind="resource" />);
    act(() => celebrateCreation("res-new", "resource"));
    expect(container.querySelector("[data-creation-particles='resource']")).not.toBeNull();
    expect(container.querySelectorAll("[data-particle]")).toHaveLength(6);
  });

  it("stays off a different id and a different kind", () => {
    const { container } = render(
      <>
        <CreationParticles id="res-new" kind="resource" />
        <CreationParticles id="col-new" kind="collection" />
      </>,
    );

    act(() => celebrateCreation("col-new", "collection"));

    // One target at a time: the collection burst, not the resource one.
    expect(container.querySelectorAll("[data-creation-particles='collection']")).toHaveLength(1);
    expect(container.querySelectorAll("[data-creation-particles='resource']")).toHaveLength(0);
    expect(container.querySelectorAll("[data-particle]")).toHaveLength(6);
  });

  it("creates no particle under reduced motion", () => {
    reduced.value = true;
    const { container } = render(<CreationParticles id="res-new" kind="resource" />);
    act(() => celebrateCreation("res-new", "resource"));
    expect(container.querySelector("[data-creation-particles]")).toBeNull();
    expect(container.querySelectorAll("[data-particle]")).toHaveLength(0);
  });
});

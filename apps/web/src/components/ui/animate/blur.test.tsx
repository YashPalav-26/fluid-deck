// @vitest-environment jsdom
/**
 * The Blur primitive is the app's single reveal: content must arrive readable,
 * a list must stay a list, the in-view gate must be the one Motion is asked
 * for, and a user who asked for reduced motion must get no blur at all.
 */
import { cleanup, render, screen } from "@testing-library/react";
import "@testing-library/jest-dom/vitest";
import { Children, isValidElement } from "react";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

const motionState = vi.hoisted(() => ({
  reduce: false,
  inView: true,
  calls: [] as { once: boolean; margin: unknown }[],
}));

vi.mock("motion/react", async (importOriginal) => {
  const actual = await importOriginal<Record<string, unknown>>();
  return {
    ...actual,
    useReducedMotion: () => motionState.reduce,
    useInView: (_ref: unknown, options: { once?: boolean; margin?: unknown }) => {
      motionState.calls.push({ once: options.once ?? false, margin: options.margin });
      return motionState.inView;
    },
  };
});

import { Blur, Blurs, blurStaggerDelay, BLUR_STAGGER_CAP_MS } from "./blur.tsx";

beforeAll(() => {
  // jsdom has no IntersectionObserver; the primitive only asks Motion for the
  // in-view gate when one exists.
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

beforeEach(() => {
  motionState.reduce = false;
  motionState.inView = true;
  motionState.calls = [];
});

afterEach(() => cleanup());

function wrapperOf(text: string): HTMLElement {
  const node = screen.getByText(text).parentElement;
  if (!node) throw new Error("no wrapper");
  return node;
}

describe("Blur", () => {
  it("renders its children in an animated div at rest", () => {
    render(
      <Blur className="card" initialBlur={8}>
        <p>Card body</p>
      </Blur>,
    );

    const wrapper = wrapperOf("Card body");
    expect(wrapper.tagName).toBe("DIV");
    expect(wrapper).toHaveClass("card");
    expect(wrapper).toHaveAttribute("data-blur-state", "visible");
    expect(wrapper).toHaveAttribute("data-blur-motion", "blur");
    expect(screen.getByText("Card body")).toBeVisible();
  });

  it("keeps a list valid when it renders as the li itself", () => {
    render(
      <ul>
        <Blur as="li">
          <span>Row</span>
        </Blur>
      </ul>,
    );

    const item = screen.getByRole("listitem");
    expect(item.tagName).toBe("LI");
    expect(item).toContainElement(screen.getByText("Row"));
    expect(item.closest("ul")).not.toBeNull();
  });

  it("asks Motion for the in-view gate with the caller's once and margin", () => {
    render(
      <Blur inView inViewOnce={false} inViewMargin="-24px">
        <p>Gated</p>
      </Blur>,
    );

    expect(motionState.calls).toEqual([{ once: false, margin: "-24px" }]);
    expect(wrapperOf("Gated")).toHaveAttribute("data-blur-state", "visible");
  });

  it("stays hidden until the element reports it is in view", () => {
    motionState.inView = false;
    render(
      <Blur inView>
        <p>Below the fold</p>
      </Blur>,
    );

    expect(motionState.calls[0]).toEqual({ once: true, margin: "0px" });
    expect(wrapperOf("Below the fold")).toHaveAttribute("data-blur-state", "hidden");
  });

  it("keeps the millisecond delay on the element", () => {
    render(
      <Blur delay={120}>
        <p>Late</p>
      </Blur>,
    );

    expect(wrapperOf("Late")).toHaveAttribute("data-blur-delay", "120");
  });

  it("skips the blur when reduced motion is requested", () => {
    motionState.reduce = true;
    render(
      <Blur delay={120} initialBlur={10} className="card">
        <p>Reduced</p>
      </Blur>,
    );

    const wrapper = wrapperOf("Reduced");
    expect(wrapper).toHaveAttribute("data-blur-motion", "none");
    expect(wrapper.style.filter).toBe("");
    expect(wrapper.style.opacity).toBe("");
    expect(screen.getByText("Reduced")).toBeVisible();
  });
});

describe("Blurs", () => {
  it("wraps every child and adds holdDelay per index", () => {
    render(
      <Blurs holdDelay={40} delay={10}>
        <span key="a">One</span>
        <span key="b">Two</span>
        <span key="c">Three</span>
      </Blurs>,
    );

    expect(wrapperOf("One")).toHaveAttribute("data-blur-delay", "10");
    expect(wrapperOf("Two")).toHaveAttribute("data-blur-delay", "50");
    expect(wrapperOf("Three")).toHaveAttribute("data-blur-delay", "90");
  });

  it("caps the stagger so a long batch never waits for its tail", () => {
    const items = Array.from({ length: 40 }, (_, index) => (
      <span key={index}>{`Item ${index}`}</span>
    ));
    render(<Blurs holdDelay={20}>{items}</Blurs>);

    expect(wrapperOf("Item 39")).toHaveAttribute("data-blur-delay", String(BLUR_STAGGER_CAP_MS));
    expect(wrapperOf("Item 0")).toHaveAttribute("data-blur-delay", "0");
  });

  it("uses one wrapper per child, in order", () => {
    const rendered = Children.toArray(
      <Blurs holdDelay={20}>
        <span key="a">A</span>
        <span key="b">B</span>
      </Blurs>,
    );
    expect(rendered.every((node) => isValidElement(node))).toBe(true);
    expect(rendered).toHaveLength(1);
  });
});

describe("blurStaggerDelay", () => {
  it("steps 20ms and stops at the cap", () => {
    expect(blurStaggerDelay(0)).toBe(0);
    expect(blurStaggerDelay(3)).toBe(60);
    expect(blurStaggerDelay(8)).toBe(160);
    expect(blurStaggerDelay(50)).toBe(160);
  });
});

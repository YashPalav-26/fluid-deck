// @vitest-environment jsdom
/**
 * The blur-fade entrance is decorative, so it has to disappear completely when
 * the user asks for reduced motion: plain wrapper, no transform, no blur, and
 * the content visible. The animation itself is Motion's, so this asserts the
 * reduced-motion branch rather than the interpolated values.
 */
import { cleanup, render, screen } from "@testing-library/react";
import "@testing-library/jest-dom/vitest";
import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("motion/react", async (importOriginal) => {
  const actual = await importOriginal<Record<string, unknown>>();
  return { ...actual, useReducedMotion: () => true };
});

import { BlurFade } from "./blur-fade.tsx";

afterEach(() => cleanup());

describe("BlurFade reduced motion", () => {
  it("renders a plain element with no transform, no blur and full opacity", () => {
    render(
      <BlurFade delay={0.25} className="card">
        <p>Card body</p>
      </BlurFade>,
    );

    const content = screen.getByText("Card body");
    const wrapper = content.parentElement as HTMLElement;

    expect(wrapper.tagName).toBe("DIV");
    expect(wrapper).toHaveClass("card");
    expect(wrapper.style.transform).toBe("");
    expect(wrapper.style.filter).toBe("");
    expect(wrapper.style.opacity).toBe("");
    expect(content).toBeVisible();
  });

  it("keeps the list wrapper valid when it renders as an li", () => {
    render(
      <ul>
        <BlurFade as="li">
          <span>Row</span>
        </BlurFade>
      </ul>,
    );

    expect(screen.getByRole("listitem")).toContainElement(screen.getByText("Row"));
  });
});

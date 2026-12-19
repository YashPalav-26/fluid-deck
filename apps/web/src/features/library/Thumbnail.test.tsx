// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import "@testing-library/jest-dom/vitest";
import { afterEach, describe, expect, it } from "vitest";
import { Thumbnail } from "./Thumbnail.tsx";

afterEach(() => cleanup());

const CAPTURED = "data:image/webp;base64,UklGRiQAAABXRUJQVlA4IBgAAAAwAQCdASoAAQA";

describe("Thumbnail", () => {
  it("prefers the captured page image over the site's og:image", () => {
    render(
      <Thumbnail
        thumbnail={CAPTURED}
        thumbnailUrl="https://cdn.example.com/og.jpg"
        domain="example.com"
      />,
    );

    const image = screen.getByTestId("resource-thumbnail-image");
    expect(image).toHaveAttribute("src", CAPTURED);
    expect(image).toHaveAttribute("loading", "lazy");
    expect(image).toHaveAttribute("decoding", "async");
    expect(image).toHaveAttribute("referrerpolicy", "no-referrer");
    expect(image).toHaveAttribute("draggable", "false");
    expect(image).toHaveClass("object-cover", "object-top");
    expect(screen.queryByTestId("thumbnail-placeholder")).not.toBeInTheDocument();
  });

  it("uses the remote image when there is no capture", () => {
    render(<Thumbnail thumbnailUrl="https://cdn.example.com/og.jpg" domain="example.com" />);

    expect(screen.getByTestId("resource-thumbnail-image")).toHaveAttribute(
      "src",
      "https://cdn.example.com/og.jpg",
    );
  });

  it("paints the deterministic cover when there is no image at all", () => {
    render(<Thumbnail domain="v0.app" />);

    expect(screen.queryByTestId("resource-thumbnail-image")).not.toBeInTheDocument();
    const frame = screen.getByTestId("thumbnail-frame");
    expect(frame).toHaveClass("ring-1", "ring-inset");
    expect(frame.getAttribute("style")).toContain("linear-gradient");
    expect(screen.getByTestId("thumbnail-placeholder")).toHaveTextContent("V");
  });

  it("swaps a broken remote image for the cover and leaves no broken img behind", () => {
    render(<Thumbnail thumbnailUrl="https://broken.example.com/og-404.jpg" domain="gpt.me" />);

    fireEvent.error(screen.getByTestId("resource-thumbnail-image"));

    expect(screen.queryByTestId("resource-thumbnail-image")).not.toBeInTheDocument();
    expect(screen.getByTestId("thumbnail-placeholder")).toHaveTextContent("G");
    expect(screen.getByTestId("thumbnail-frame")).toBeInTheDocument();
  });

  it("does not request a source it already saw fail", () => {
    const url = "https://broken.example.com/once.jpg";
    const first = render(<Thumbnail thumbnailUrl={url} domain="example.com" />);
    fireEvent.error(screen.getByTestId("resource-thumbnail-image"));
    first.unmount();

    // Remount (scroll, filter, view switch): the cover wins without a request.
    render(<Thumbnail thumbnailUrl={url} domain="example.com" />);
    expect(screen.queryByTestId("resource-thumbnail-image")).not.toBeInTheDocument();
    expect(screen.getByTestId("thumbnail-placeholder")).toBeInTheDocument();
  });

  it("never renders a source it cannot validate", () => {
    render(
      <Thumbnail
        thumbnail="data:image/svg+xml;base64,PHN2Zy8+"
        thumbnailUrl="javascript:alert(1)"
        domain="example.com"
      />,
    );

    expect(screen.queryByTestId("resource-thumbnail-image")).not.toBeInTheDocument();
    expect(screen.getByTestId("thumbnail-placeholder")).toBeInTheDocument();
  });

  it("renders the compact row size with the same framing", () => {
    render(<Thumbnail layout="compact" thumbnail={CAPTURED} domain="example.com" />);

    expect(screen.getByTestId("thumbnail-frame")).toHaveClass("h-10", "w-16");
    expect(screen.getByTestId("resource-thumbnail-image")).toHaveClass(
      "object-cover",
      "object-top",
    );
  });

  it("names the site and prints its domain instead of a lone monogram", () => {
    render(<Thumbnail title="APSIT eLearn – Learn smarter" domain="v0.app" />);

    const placeholder = screen.getByTestId("thumbnail-placeholder");
    expect(placeholder).toHaveTextContent("APSIT eLearn");
    expect(placeholder).not.toHaveTextContent("Learn smarter");
    expect(screen.getByText("v0.app")).toBeInTheDocument();
    expect(placeholder.querySelector(".font-sans")).toHaveClass("line-clamp-2", "font-semibold");
  });

  it("names the domain when the title is only the address", () => {
    render(<Thumbnail title="https://gpt.me/" domain="gpt.me" />);

    expect(screen.getByTestId("thumbnail-placeholder")).toHaveTextContent("GPT.me");
    expect(screen.getByText("gpt.me")).toBeInTheDocument();
  });

  it("draws the site favicon on the cover when it is known", () => {
    render(
      <Thumbnail
        title="Example"
        domain="example.com"
        faviconUrl="https://example.com/favicon.ico"
      />,
    );

    const frame = screen.getByTestId("thumbnail-frame");
    expect(frame.querySelector("img")).toHaveAttribute("src", "https://example.com/favicon.ico");
  });

  it("labels the compact frame with the brand only", () => {
    render(<Thumbnail layout="compact" title="GPT.me" domain="gpt.me" />);

    const placeholder = screen.getByTestId("thumbnail-placeholder");
    expect(placeholder).toHaveTextContent("GPT");
    expect(placeholder.textContent).not.toContain("GPT.me");
    expect(placeholder.querySelector(".truncate")).toBeInTheDocument();
  });

  it("keeps a mosaic tile to the gradient with no text to clip", () => {
    render(<Thumbnail layout="tile" title="GPT.me" domain="gpt.me" />);

    expect(screen.getByTestId("thumbnail-frame")).toHaveClass("h-full", "w-full");
    expect(screen.getByTestId("thumbnail-placeholder").textContent).toBe("");
  });

  it("seeds the cover from the GitHub repo URL and gives two repos different colors", () => {
    const first = render(<Thumbnail url="https://github.com/affaan-m/ecc" domain="github.com" />);
    const firstStyle = screen.getByTestId("thumbnail-frame").getAttribute("style");
    first.unmount();

    const second = render(
      <Thumbnail url="https://github.com/XiaomiMiMo/MiMo-Code" domain="github.com" />,
    );
    expect(screen.getByTestId("thumbnail-frame").getAttribute("style")).not.toBe(firstStyle);
    second.unmount();

    render(<Thumbnail url="https://github.com/AFFAAN-M/ECC?tab=readme" domain="github.com" />);
    expect(screen.getByTestId("thumbnail-frame").getAttribute("style")).toBe(firstStyle);
  });

  it("paints a stored coverColor for the same repo and ignores an invalid one", () => {
    const first = render(
      <Thumbnail
        url="https://github.com/affaan-m/ecc"
        domain="github.com"
        coverColor="terracotta"
      />,
    );
    const style = screen.getByTestId("thumbnail-frame").getAttribute("style");
    expect(style).toContain("oklch(0.42 0.15 32)");
    first.unmount();

    const second = render(
      <Thumbnail
        url="https://github.com/XiaomiMiMo/MiMo-Code"
        domain="github.com"
        coverColor="terracotta"
      />,
    );
    expect(screen.getByTestId("thumbnail-frame").getAttribute("style")).toBe(style);
    second.unmount();

    const hashed = render(<Thumbnail url="https://github.com/affaan-m/ecc" domain="github.com" />);
    const hashedStyle = screen.getByTestId("thumbnail-frame").getAttribute("style");
    hashed.unmount();

    render(
      <Thumbnail
        url="https://github.com/affaan-m/ecc"
        domain="github.com"
        coverColor="not-a-swatch"
      />,
    );
    expect(screen.getByTestId("thumbnail-frame").getAttribute("style")).toBe(hashedStyle);
  });

  it("forces the GitHub fallback from the URL without stored images", () => {
    render(
      <Thumbnail
        url="https://github.com/org/repo"
        thumbnail={CAPTURED}
        thumbnailUrl="https://cdn.example.com/banner.jpg"
        domain="github.com"
      />,
    );

    expect(screen.queryByTestId("resource-thumbnail-image")).not.toBeInTheDocument();
    expect(screen.getByTestId("thumbnail-placeholder")).toHaveTextContent("org/repo");
  });
});

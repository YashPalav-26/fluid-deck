/**
 * Records the README demo GIF from the running web app (`pnpm dev:web` on port 5199).
 * Seeds a deterministic library, drives three beats across 15 seconds, and converts
 * Playwright's WebM with ffmpeg's two-pass palette so the result stays crisp and small.
 */
import { chromium } from "@playwright/test";
import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, mkdtempSync, rmSync, statSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { APP_URL, DEMO_REPO, seedLibrary } from "./seed.mjs";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../..");
const OUT = path.join(ROOT, "docs", "demo.gif");

const VIEWPORT = { width: 1280, height: 800 };
const GIF_WIDTH = 800;
const FPS = 10;
const DURATION_S = 15;
const PALETTE_COLORS = 128;
// Deterministic bayer dithering: error diffusion shimmers between frames, which costs bytes.
const DITHER = "bayer:bayer_scale=4";

function findFfmpeg() {
  const candidates = [process.env.FFMPEG_PATH, "ffmpeg"];
  for (const candidate of candidates) {
    if (!candidate) continue;
    const probe = spawnSync(candidate, ["-version"], { encoding: "utf8" });
    if (probe.status === 0) return candidate;
  }
  // This machine has no ffmpeg on PATH; imageio-ffmpeg's bundled binary works for the two-pass flow.
  const fromPython = spawnSync(
    "python",
    ["-c", "import imageio_ffmpeg; print(imageio_ffmpeg.get_ffmpeg_exe())"],
    { encoding: "utf8" },
  );
  const bundled = fromPython.stdout?.trim();
  if (fromPython.status === 0 && bundled && existsSync(bundled)) return bundled;
  throw new Error("ffmpeg not found. Install it or set FFMPEG_PATH.");
}

function runFfmpeg(ffmpeg, args) {
  const result = spawnSync(ffmpeg, ["-hide_banner", "-loglevel", "error", "-y", ...args], {
    encoding: "utf8",
  });
  if (result.status !== 0) {
    throw new Error(`ffmpeg failed (${args.join(" ")}):\n${result.stderr}`);
  }
}

const ease = (t) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);

function createPointer(page) {
  let current = { x: 0, y: 0 };

  async function jump(point) {
    current = point;
    await page.mouse.move(point.x, point.y);
  }

  async function glide(point, durationMs = 600, steps = 20) {
    const from = current;
    steps = Math.max(1, Math.round((durationMs / 1000) * FPS * 2.5));
    for (let step = 1; step <= steps; step += 1) {
      const t = ease(step / steps);
      await page.mouse.move(from.x + (point.x - from.x) * t, from.y + (point.y - from.y) * t);
      if (step < steps) await page.waitForTimeout(durationMs / steps);
    }
    current = point;
  }

  async function click(point) {
    current = point;
    await page.mouse.click(point.x, point.y);
  }

  return {
    jump,
    glide,
    click,
    get position() {
      return current;
    },
  };
}

// Playwright's video has no OS cursor, so draw one that follows real mouse events.
// It lives only inside this recording session; nothing is added to the app source.
async function installDemoCursor(page) {
  await page.evaluate(() => {
    if (document.getElementById("__demo_cursor")) return;
    const style = document.createElement("style");
    style.textContent = `
      #__demo_cursor { position: fixed; left: 0; top: 0; z-index: 2147483647; width: 24px; height: 24px;
        pointer-events: none; will-change: transform; filter: drop-shadow(0 2px 3px rgba(0, 0, 0, 0.55)); }
      #__demo_cursor svg { display: block; transform-origin: 4px 3px; transition: transform 90ms ease; }
      #__demo_cursor.is-down svg { transform: scale(0.84); }
      .__demo_ripple { position: absolute; left: 4px; top: 3px; width: 26px; height: 26px; margin: -13px 0 0 -13px;
        border-radius: 999px; border: 2px solid rgba(255, 255, 255, 0.85); pointer-events: none;
        animation: __demo_ripple 380ms ease-out forwards; }
      @keyframes __demo_ripple { from { opacity: 0.85; transform: scale(0.2); } to { opacity: 0; transform: scale(1); } }
    `;
    document.head.appendChild(style);

    const cursor = document.createElement("div");
    cursor.id = "__demo_cursor";
    cursor.innerHTML =
      '<svg width="24" height="24" viewBox="0 0 24 24"><path d="M4 2.6 L4 19.4 L8.6 15.1 L11.7 21.6 L14.5 20.3 L11.4 14 L17.8 14 Z" ' +
      'fill="#ffffff" stroke="#15161f" stroke-width="1.5" stroke-linejoin="round"/></svg>';
    document.body.appendChild(cursor);

    const place = (event) => {
      cursor.style.transform = `translate(${event.clientX}px, ${event.clientY}px)`;
    };
    window.addEventListener("mousemove", place, { capture: true, passive: true });
    window.addEventListener(
      "mousedown",
      (event) => {
        place(event);
        cursor.classList.add("is-down");
        const ripple = document.createElement("span");
        ripple.className = "__demo_ripple";
        ripple.addEventListener("animationend", () => ripple.remove());
        cursor.appendChild(ripple);
      },
      { capture: true },
    );
    window.addEventListener("mouseup", () => cursor.classList.remove("is-down"), { capture: true });
  });
}

async function centerOf(locator) {
  await locator.waitFor({ state: "visible" });
  const box = await locator.boundingBox();
  if (!box) throw new Error("Element has no bounding box");
  return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
}

const work = mkdtempSync(path.join(tmpdir(), "fluid-deck-demo-"));
let browser;
let trimStartS = 0;

try {
  const ffmpeg = findFfmpeg();
  const rawDir = path.join(work, "raw");
  mkdirSync(rawDir, { recursive: true });

  browser = await chromium.launch();
  const context = await browser.newContext({
    viewport: VIEWPORT,
    colorScheme: "dark",
    deviceScaleFactor: 1,
    recordVideo: { dir: rawDir, size: VIEWPORT },
  });
  context.setDefaultTimeout(15_000);

  // Seed in a throwaway page so the recorded page opens on a ready, populated deck.
  const seedPage = await context.newPage();
  const seeded = await seedLibrary(seedPage);
  if (seeded.total !== 11) throw new Error(`Expected 11 seeded resources, got ${seeded.total}`);
  await seedPage.close();

  const t0 = Date.now();
  const page = await context.newPage();
  const errors = [];
  page.on("pageerror", (error) => errors.push(error.message));
  page.on("console", (message) => {
    if (message.type() === "error") errors.push(message.text());
  });

  await page.goto(APP_URL, { waitUntil: "domcontentloaded" });
  await page.waitForFunction(
    () => document.querySelectorAll('[data-testid="resource-card"]').length === 11,
  );
  await page.waitForTimeout(1800);
  await installDemoCursor(page);

  const cards = page.locator('[data-testid="resource-card"]');
  const beatStart = Date.now();
  const pointer = createPointer(page);
  const at = async (ms) => {
    const remaining = beatStart + ms - Date.now();
    if (remaining > 0) await page.waitForTimeout(remaining);
  };

  // Beat 1 (0-4s): the seeded deck. Hover a card, then head for Add.
  const secondCard = await cards.nth(1).boundingBox();
  if (!secondCard) throw new Error("Seeded cards did not render");
  const hoverCard = (box, yRatio = 0.33) => ({
    x: box.x + box.width * 0.5,
    y: box.y + box.height * yRatio,
  });

  await at(150);
  await pointer.jump({ x: 640, y: 430 });
  await at(350);
  await pointer.glide(hoverCard(secondCard), 650);
  await at(1950);
  const addButton = await centerOf(page.getByRole("button", { name: "Add", exact: true }));
  await pointer.glide(addButton, 650);
  await at(3500);
  await pointer.click(addButton);

  await at(3900);
  const addResourceItem = page.getByRole("button", { name: /^Add resource/ }).first();
  await pointer.glide(await centerOf(addResourceItem), 240);
  await pointer.click(pointer.position);

  // Beat 2 (4-9s): save a GitHub repo by hand — auto-detect, rename, file, confirm.
  const dialog = page.getByRole("dialog", { name: "Add resource" });
  await dialog.waitFor({ state: "visible" });
  await at(4680);
  const urlInput = await centerOf(dialog.getByLabel("URL"));
  await pointer.click(urlInput);
  await at(4780);
  await page.keyboard.type(DEMO_REPO.url, { delay: 18 });
  await at(5600);

  const titleInput = await centerOf(dialog.getByLabel("Title"));
  await pointer.glide(titleInput, 280);
  await pointer.click(titleInput);
  await at(5900);
  await page.keyboard.press("Control+A");
  await page.keyboard.type(DEMO_REPO.title, { delay: 34 });
  await at(6320);

  const collectionTrigger = dialog.locator("button[aria-haspopup='listbox']").nth(1);
  await pointer.glide(await centerOf(collectionTrigger), 260);
  await pointer.click(pointer.position);
  await at(6820);
  const option = page.getByRole("option", { name: DEMO_REPO.collection, exact: true });
  await pointer.glide(await centerOf(option), 260);
  await pointer.click(pointer.position);
  await at(7220);

  const submit = dialog.getByRole("button", { name: "Add resource", exact: true });
  await pointer.glide(await centerOf(submit), 300);
  await at(7680);
  await pointer.click(pointer.position);
  await dialog.waitFor({ state: "hidden" });
  await at(8080);

  const savedCard = await cards.nth(0).boundingBox();
  if (!savedCard) throw new Error("Saved card did not render");
  await pointer.glide(hoverCard(savedCard, 0.34), 520);
  await at(8950);

  // Beat 3 (9-15s): the collection mosaic gets its own beat, then holds for the loop.
  const collectionsNav = page
    .locator("nav")
    .getByRole("button", { name: "Collections", exact: true })
    .first();
  await pointer.glide(await centerOf(collectionsNav), 380);
  await at(9360);
  await pointer.click(pointer.position);

  const collectionsSection = page.locator("section[aria-label='Collections']");
  await collectionsSection.waitFor({ state: "visible" });
  await page.waitForFunction(
    () => document.querySelectorAll("[aria-label^='Open collection ']").length === 3,
  );
  await at(10450);

  const mosaicCards = collectionsSection.locator("article");
  const mosaic1 = await mosaicCards.nth(0).boundingBox();
  const mosaic2 = await mosaicCards.nth(1).boundingBox();
  if (!mosaic1 || !mosaic2) throw new Error("Collection mosaics did not render");

  await pointer.glide(hoverCard(mosaic1, 0.38), 420);
  await at(11450);
  await pointer.glide(hoverCard(mosaic2, 0.38), 460);
  await at(12500);
  await pointer.glide({ x: 760, y: 540 }, 520);
  await at(15000);

  if (errors.length > 0) throw new Error(`App errors during recording:\n${errors.join("\n")}`);

  trimStartS = Math.max(0, (beatStart - t0) / 1000);
  const video = page.video();
  await context.close();
  await browser.close();
  browser = undefined;

  const rawVideo = await video.path();
  const palette = path.join(work, "palette.png");

  // Two passes: build a palette from the trimmed clip, then dither the GIF against it.
  // Playwright's WebM can end a fraction early, so clone the last frame and let -t cut at 15s exactly.
  const padding = "tpad=stop_mode=clone:stop_duration=1.5";
  runFfmpeg(ffmpeg, [
    "-ss",
    String(trimStartS),
    "-t",
    String(DURATION_S),
    "-i",
    rawVideo,
    "-vf",
    `${padding},fps=${FPS},scale=${GIF_WIDTH}:-1:flags=lanczos,palettegen=max_colors=${PALETTE_COLORS}:stats_mode=diff`,
    palette,
  ]);
  mkdirSync(path.dirname(OUT), { recursive: true });
  runFfmpeg(ffmpeg, [
    "-ss",
    String(trimStartS),
    "-t",
    String(DURATION_S),
    "-i",
    rawVideo,
    "-i",
    palette,
    "-lavfi",
    `${padding},fps=${FPS},scale=${GIF_WIDTH}:-1:flags=lanczos[x];[x][1:v]paletteuse=dither=${DITHER}:diff_mode=rectangle`,
    "-loop",
    "0",
    "-t",
    String(DURATION_S),
    OUT,
  ]);

  const bytes = statSync(OUT).size;
  console.log(
    `docs/demo.gif: ${(bytes / 1_000_000).toFixed(2)} MB, ${GIF_WIDTH}px, ${FPS} fps, ${DURATION_S}s ` +
      `(trimmed ${trimStartS.toFixed(2)}s of pre-roll)`,
  );
  if (bytes >= 5_000_000) {
    console.warn("Warning: GIF is over the 5 MB budget. Lower PALETTE_COLORS or FPS.");
  }
} finally {
  if (browser) await browser.close();
  rmSync(work, { recursive: true, force: true });
}

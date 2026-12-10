/**
 * ThemeToggle — one icon, one accessible name, no menu for two options.
 *
 * The switch is Animate UI's theme toggler. Source:
 * `@animate-ui/react/primitives/effects/theme-toggler`
 * (`packages/react/src/primitives/effects/theme-toggler/index.tsx`) and
 * https://animate-ui.com/docs/primitives/animate-ui/theme-toggler. Kept: the
 * new theme is revealed by a clip-path wipe, `inset(0 100% 0 0)` to
 * `inset(0 0 0 0)` for the default left-to-right direction, 700ms on
 * `ease-in-out` on `::view-transition-new(root)`; the `dark` class is set
 * inside the transition callback so the snapshot shows the new theme; the
 * stored theme is written when the wipe finishes. The wipe style that keeps
 * other view-transition names out of the snapshot is copied from the source.
 *
 * Reduced motion, or a browser without the View Transitions API, swaps at
 * once — same persistence, same accessible name, no wipe.
 */
import { flushSync } from "react-dom";
import { useReducedMotion } from "motion/react";
import { Moon, Sun } from "lucide-react";
import { useTheme } from "../contexts/theme.tsx";
import { IconButton } from "./ui/IconButton.tsx";

const WIPE_DURATION = 700;
const WIPE_EASING = "ease-in-out";
const WIPE_TYPE = "animate-ui-theme";
const WIPE_STYLE =
  "::view-transition-old(root), ::view-transition-new(root){animation:none;mix-blend-mode:normal;}" +
  `:root:active-view-transition-type(${WIPE_TYPE}) body, :root:active-view-transition-type(${WIPE_TYPE}) body *{view-transition-name:none !important;}`;

type ViewTransitionDocument = Document & {
  startViewTransition?: (options: { update: () => void; types: string[] }) => {
    ready: Promise<void>;
    finished: Promise<void>;
  };
};

export function ThemeToggle() {
  const { theme, toggleTheme } = useTheme();
  const reduce = useReducedMotion();
  const next = theme === "dark" ? "light" : "dark";

  const switchTheme = () => {
    const doc = document as ViewTransitionDocument;
    if (reduce || !doc.startViewTransition) {
      toggleTheme();
      return;
    }

    // `toggleTheme` flips React state; the class is set here too so the
    // snapshot that the wipe reveals is already the new theme.
    const transition = doc.startViewTransition({
      update: () => {
        flushSync(() => toggleTheme());
        document.documentElement.classList.toggle("dark", next === "dark");
      },
      types: [WIPE_TYPE],
    });

    transition.ready
      .then(() => {
        document.documentElement.animate(
          { clipPath: ["inset(0 100% 0 0)", "inset(0 0 0 0)"] },
          {
            duration: WIPE_DURATION,
            easing: WIPE_EASING,
            pseudoElement: "::view-transition-new(root)",
          },
        );
      })
      .catch(() => undefined);

    transition.finished.catch(() => undefined);
  };

  return (
    <>
      <style>{WIPE_STYLE}</style>
      <IconButton aria-label={`Switch to ${next} theme`} onClick={switchTheme}>
        {theme === "dark" ? (
          <Sun aria-hidden="true" className="h-4 w-4" strokeWidth={1.75} />
        ) : (
          <Moon aria-hidden="true" className="h-4 w-4" strokeWidth={1.75} />
        )}
      </IconButton>
    </>
  );
}

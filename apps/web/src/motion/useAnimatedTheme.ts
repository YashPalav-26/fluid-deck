/**
 * The one theme switch, animated — Animate UI's theme toggler.
 *
 * Source: `@animate-ui/react/primitives/effects/theme-toggler`
 * (`packages/react/src/primitives/effects/theme-toggler/index.tsx`) and
 * https://animate-ui.com/docs/primitives/animate/theme-toggler. Kept: the new
 * theme is revealed by a clip-path wipe, `inset(0 100% 0 0)` to
 * `inset(0 0 0 0)` for the default left-to-right direction, 700ms on
 * `ease-in-out` on `::view-transition-new(root)`; the `dark` class is set
 * inside the transition callback, so the snapshot the wipe reveals is already
 * the new theme; the transition carries the source's type, which the stylesheet
 * uses to keep other view-transition names out of the snapshot.
 *
 * Reduced motion, or a browser without the View Transitions API, swaps at
 * once — same persistence, same accessible names, no wipe.
 *
 * Both theme controls go through this hook: the header's single toggle and the
 * Appearance switch in Settings, so they animate the same way.
 */
import { useCallback } from "react";
import { flushSync } from "react-dom";
import { useReducedMotion } from "motion/react";
import { useTheme, type Theme } from "../contexts/theme.tsx";

export const THEME_WIPE = {
  /** Animate UI's default duration. */
  duration: 700,
  /** Animate UI's default easing. */
  easing: "ease-in-out",
  /** The source's transition type; `index.css` matches on it. */
  type: "animate-ui-theme",
  clipPath: ["inset(0 100% 0 0)", "inset(0 0 0 0)"] as [string, string],
} as const;

type ViewTransitionDocument = Document & {
  startViewTransition?: (options: { update: () => void; types: string[] }) => {
    ready: Promise<void>;
    finished: Promise<void>;
  };
};

export interface AnimatedTheme {
  theme: Theme;
  /** Switch to a named theme through the wipe (Settings' Light/Dark buttons). */
  switchTheme: (next: Theme) => void;
  /** Flip to the other theme through the wipe (the header's one toggle). */
  toggleTheme: () => void;
}

export function useAnimatedTheme(): AnimatedTheme {
  const { theme, setTheme } = useTheme();
  const reduce = useReducedMotion();

  const switchTheme = useCallback(
    (next: Theme) => {
      const doc = document as ViewTransitionDocument;
      if (reduce || !doc.startViewTransition) {
        setTheme(next);
        return;
      }

      // `setTheme` flips React state; the class is set here too so the snapshot
      // that the wipe reveals is already the new theme.
      const transition = doc.startViewTransition({
        update: () => {
          flushSync(() => setTheme(next));
          document.documentElement.classList.toggle("dark", next === "dark");
        },
        types: [THEME_WIPE.type],
      });

      transition.ready
        .then(() => {
          document.documentElement.animate(
            { clipPath: [...THEME_WIPE.clipPath] },
            {
              duration: THEME_WIPE.duration,
              easing: THEME_WIPE.easing,
              pseudoElement: "::view-transition-new(root)",
            },
          );
        })
        .catch(() => undefined);

      transition.finished.catch(() => undefined);
    },
    [reduce, setTheme],
  );

  const toggleTheme = useCallback(() => {
    switchTheme(theme === "dark" ? "light" : "dark");
  }, [switchTheme, theme]);

  return { theme, switchTheme, toggleTheme };
}

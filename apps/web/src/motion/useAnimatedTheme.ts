/** Animate UI theme toggler: 700ms clip-path wipe via View Transitions, swapping at once under reduced motion or without the API. */
import { useCallback } from "react";
import { flushSync } from "react-dom";
import { useReducedMotion } from "motion/react";
import { useTheme, type Theme } from "../contexts/theme.tsx";

export const THEME_WIPE = {
  duration: 700,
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
  switchTheme: (next: Theme) => void;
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

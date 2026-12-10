/**
 * ThemeToggle — one icon, one accessible name, no menu for two options.
 *
 * The switch itself is Animate UI's theme toggler, in `useAnimatedTheme`:
 * the new theme is revealed by a 700ms clip-path wipe, and reduced motion or
 * a browser without the View Transitions API swaps at once. The Settings
 * Appearance switch calls the same hook, so both controls animate identically.
 */
import { Moon, Sun } from "lucide-react";
import { useAnimatedTheme } from "../motion/useAnimatedTheme.ts";
import { IconButton } from "./ui/IconButton.tsx";

export function ThemeToggle() {
  const { theme, toggleTheme } = useAnimatedTheme();
  const next = theme === "dark" ? "light" : "dark";

  return (
    <IconButton aria-label={`Switch to ${next} theme`} onClick={toggleTheme}>
      {theme === "dark" ? (
        <Sun aria-hidden="true" className="h-4 w-4" strokeWidth={1.75} />
      ) : (
        <Moon aria-hidden="true" className="h-4 w-4" strokeWidth={1.75} />
      )}
    </IconButton>
  );
}

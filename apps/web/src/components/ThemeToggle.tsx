/** Theme toggle on Animate UI's clip-path wipe switch; reduced motion or no View Transitions API swaps at once. */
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

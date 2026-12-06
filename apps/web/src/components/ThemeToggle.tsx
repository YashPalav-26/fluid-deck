/** ThemeToggle — one icon, one accessible name, no menu for two options. */
import { Moon, Sun } from "lucide-react";
import { useTheme } from "../contexts/theme.tsx";
import { IconButton } from "./ui/IconButton.tsx";

export function ThemeToggle() {
  const { theme, toggleTheme } = useTheme();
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

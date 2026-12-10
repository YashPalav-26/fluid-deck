/**
 * Chip — a filter that is currently applied. Removable: the × is the only
 * control, and the chip's own label is what screen readers read first.
 */
import { X } from "lucide-react";
import { cn } from "@fluid-deck/ui";

interface ChipProps {
  label: string;
  value?: string;
  onRemove: () => void;
}

export function Chip({ label, value, onRemove }: ChipProps) {
  const text = value ? `${label}: ${value}` : label;
  return (
    <span
      className={cn(
        "inline-flex h-6 items-center gap-1 rounded-full border border-line-strong",
        "bg-surface pr-1 pl-2 text-xs text-ink-2",
      )}
    >
      <span className="max-w-[180px] truncate">{text}</span>
      <button
        type="button"
        aria-label={`Remove filter ${text}`}
        onClick={onRemove}
        className="inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full text-ink-3 transition-[scale] duration-[120ms] hover:bg-hover hover:text-ink active:scale-[0.985]"
      >
        <X aria-hidden="true" className="h-3 w-3" />
      </button>
    </span>
  );
}

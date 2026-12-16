/** Per-resource collections button; the picker mounts only while the popover is open. */
import { useMemo, useState } from "react";
import { FolderPlus } from "lucide-react";
import { IconButton } from "../../components/ui/IconButton.tsx";
import { PopoverContent, PopoverRoot, PopoverTrigger } from "../../components/ui/Popover.tsx";
import { CollectionPicker } from "../collections/CollectionPicker.tsx";

interface CollectionPopoverProps {
  resourceId: string;
  title: string;
  className?: string;
}

export function CollectionPopover({ resourceId, title, className }: CollectionPopoverProps) {
  const [open, setOpen] = useState(false);
  const ids = useMemo(() => [resourceId], [resourceId]);

  return (
    <PopoverRoot open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <IconButton aria-label={`Collections for ${title}`} className={className}>
          <FolderPlus aria-hidden="true" className="h-3.5 w-3.5" strokeWidth={1.75} />
        </IconButton>
      </PopoverTrigger>
      <PopoverContent align="end" className="w-64">
        <CollectionPicker resourceIds={ids} onDone={() => setOpen(false)} />
      </PopoverContent>
    </PopoverRoot>
  );
}

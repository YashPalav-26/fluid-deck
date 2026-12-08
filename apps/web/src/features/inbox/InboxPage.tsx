/**
 * UI-008 — capture inbox view: Dated and Linked tabs over the same resource
 * rows as the grid. The capture extension (M6) feeds this view; today it reads
 * existing Dexie data.
 */
import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { ExternalLink } from "lucide-react";
import { cn } from "@fluid-deck/ui";
import { db } from "../../persistence/db.ts";
import { getDatedResources, getLinkedResources } from "../../services/inbox.ts";
import { useMarkOpened } from "../../hooks/queries.ts";
import { EmptyState } from "../dialogs/EmptyState.tsx";
import { Skeleton } from "../../components/ui/Skeleton.tsx";
import { Thumbnail } from "../library/Thumbnail.tsx";

type InboxTab = "dated" | "linked";

const TABS: { id: InboxTab; label: string }[] = [
  { id: "dated", label: "Dated" },
  { id: "linked", label: "Linked" },
];

export function InboxPage() {
  const [tab, setTab] = useState<InboxTab>("dated");
  const markOpened = useMarkOpened();
  const query = useQuery({
    queryKey: ["inbox", tab],
    queryFn: () => (tab === "dated" ? getDatedResources(db) : getLinkedResources(db)),
  });

  const resources = query.data ?? [];

  return (
    <section aria-label="Capture inbox">
      <header className="mb-5">
        <h2 className="text-xl font-semibold tracking-[-0.01em] text-ink">Capture inbox</h2>
        <p className="mt-0.5 text-sm text-ink-2">
          Newly captured resources land here before they are organized.
        </p>
      </header>

      <div role="tablist" aria-label="Inbox filters" className="mb-4 flex gap-1">
        {TABS.map((item) => (
          <button
            key={item.id}
            type="button"
            role="tab"
            aria-selected={tab === item.id}
            onClick={() => setTab(item.id)}
            className={cn(
              "inline-flex h-8 items-center rounded-control px-3 text-sm",
              "transition-colors duration-[120ms] ease-deck",
              tab === item.id
                ? "bg-raised font-medium text-ink"
                : "text-ink-3 hover:bg-hover hover:text-ink",
            )}
          >
            {item.label}
          </button>
        ))}
      </div>

      {query.isLoading ? (
        <div className="space-y-2">
          {Array.from({ length: 4 }, (_, index) => (
            <Skeleton key={index} className="h-13 w-full" />
          ))}
        </div>
      ) : resources.length === 0 ? (
        <EmptyState
          title="Inbox is empty"
          description="Save a page with the Fluid Deck extension and it will appear here."
        />
      ) : (
        <ul className="divide-y divide-line">
          {resources.map((resource) => (
            <li key={resource.id} className="group flex h-13 items-center gap-3">
              {/* The capture is the proof of what was saved: show it first. */}
              <Thumbnail
                layout="compact"
                thumbnail={resource.thumbnail}
                thumbnailUrl={resource.thumbnailUrl}
                domain={resource.domain}
              />
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-medium text-ink">{resource.title}</p>
                <p className="truncate font-mono text-xs text-ink-3">{resource.domain}</p>
              </div>
              <a
                href={resource.url}
                target="_blank"
                rel="noreferrer noopener"
                onClick={() => markOpened.mutate(resource.id)}
                className="inline-flex h-8 shrink-0 items-center gap-1 rounded-control px-2 text-xs text-ink-3 transition-colors duration-[120ms] hover:bg-hover hover:text-ink"
              >
                Open
                <ExternalLink aria-hidden="true" className="h-3 w-3" strokeWidth={1.75} />
              </a>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

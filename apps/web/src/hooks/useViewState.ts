/** Hand-rolled URL-param routing for one route; view params select a surface outside core ViewState. */
import { useCallback, useEffect, useRef, useState } from "react";
import { decodeViewState, encodeViewState, EMPTY_VIEW_STATE } from "@fluid-deck/core";
import type { ViewState } from "@fluid-deck/core";

export type RoutePage = "inbox" | "settings" | "collections";

export interface RouteState {
  view: ViewState;
  trash: boolean;
  page: RoutePage | null;
}

export function parseRoute(search: string): RouteState {
  const params = new URLSearchParams(search.startsWith("?") ? search.slice(1) : search);
  const view = params.get("view");
  const page =
    view === "inbox" || view === "settings" || view === "collections" ? (view as RoutePage) : null;
  return { view: decodeViewState(search), trash: view === "trash", page };
}

export function buildRouteSearch(route: RouteState): string {
  const params = new URLSearchParams(encodeViewState(route.view));
  if (route.trash) params.set("view", "trash");
  if (route.page) params.set("view", route.page);
  const encoded = params.toString();
  return encoded ? `?${encoded}` : "";
}

export function useViewState(): RouteState & {
  updateView: (patch: Partial<ViewState>, options?: { trash?: boolean }) => void;
  applyView: (view: ViewState) => void;
  goAll: () => void;
  goTrash: () => void;
  goInbox: () => void;
  goSettings: () => void;
  goCollections: () => void;
} {
  const [route, setRoute] = useState<RouteState>(() => parseRoute(window.location.search));
  // Synchronous mirror of `route`. Two writes in the same tick (e.g. a pending
  // search commit followed by a facet click) must merge onto the newest view,
  // not onto the view React rendered last.
  const routeRef = useRef(route);

  const applyRoute = useCallback((next: RouteState) => {
    routeRef.current = next;
    setRoute(next);
  }, []);

  useEffect(() => {
    const onPopState = () => applyRoute(parseRoute(window.location.search));
    window.addEventListener("popstate", onPopState);
    return () => window.removeEventListener("popstate", onPopState);
  }, [applyRoute]);

  const navigate = useCallback(
    (next: RouteState) => {
      const nextSearch = buildRouteSearch(next);
      // Writing the same URL again would add a history entry that back/forward
      // has to step through for no visible change.
      if (nextSearch !== window.location.search) {
        window.history.pushState(null, "", nextSearch || window.location.pathname);
      }
      applyRoute(next);
    },
    [applyRoute],
  );

  const updateView = useCallback(
    (patch: Partial<ViewState>, options: { trash?: boolean } = {}) => {
      const current = routeRef.current;
      navigate({
        view: { ...current.view, ...patch },
        trash: options.trash ?? current.trash,
        page: null,
      });
    },
    [navigate],
  );

  const applyView = useCallback(
    (view: ViewState) =>
      navigate({
        // Re-encode and decode so a stored view cannot smuggle stale fields into the route.
        view: decodeViewState(encodeViewState(view)),
        trash: false,
        page: null,
      }),
    [navigate],
  );
  const goAll = useCallback(
    () => navigate({ view: EMPTY_VIEW_STATE, trash: false, page: null }),
    [navigate],
  );
  // Trash is browse-only (the index excludes soft-deleted rows), so entering
  // it drops the search-specific params but keeps collection/tags/sort.
  const goTrash = useCallback(() => {
    const current = routeRef.current;
    navigate({
      view: {
        ...current.view,
        q: "",
        type: undefined,
        source: undefined,
        domain: undefined,
        date: undefined,
        unorganized: false,
        // Relevance needs a query; trash is browse-only.
        sort: current.view.sort === "relevance" ? "newest" : current.view.sort,
      },
      trash: true,
      page: null,
    });
  }, [navigate]);
  const goInbox = useCallback(
    () => navigate({ view: routeRef.current.view, trash: false, page: "inbox" }),
    [navigate],
  );
  const goSettings = useCallback(
    () => navigate({ view: routeRef.current.view, trash: false, page: "settings" }),
    [navigate],
  );
  const goCollections = useCallback(
    () => navigate({ view: routeRef.current.view, trash: false, page: "collections" }),
    [navigate],
  );

  return { ...route, updateView, applyView, goAll, goTrash, goInbox, goSettings, goCollections };
}

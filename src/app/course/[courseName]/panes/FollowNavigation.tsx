"use client";
import { useEffect, useLayoutEffect, useRef } from "react";
import { useRouter, useRouterState } from "@tanstack/react-router";
import { showPane, usePanes } from "@/components/panes/PaneStrip";
import { currentItemFromPath } from "../currentItem";
import { itemPanes, revisitsItem } from "./itemPanes";
import { parseLayout } from "@/components/panes/paneLink";
import { coursePanes, itemLinkLayout, paneLetters } from "./coursePanes";
import { paneDocKey } from "@/components/panes/paneStore";
import { announcePath, followPaths, followPopOuts, tellInstance, tiedTo, usePopOutPane } from "./popOut";
import { fileMissingEvent } from "@/services/utils/queryClient";

/**
 * What going to another url does to the panes. On a phone, an item opens
 * into its editor and the course into its calendar, whatever was showing
 * before. On a wide window, a link to the course shows its calendar, as the
 * course page always did; the first load keeps the remembered choices. A
 * full instance also tells its pop-outs where it went, and goes where a
 * pop-out went on its own (a link clicked there); a pop-out (see popOut)
 * follows its instance and does nothing to the panes. An item page whose
 * file turns out to be gone (deleted, here or in another window) leaves it
 * for the course page (see fileMissingEvent).
 */
export function FollowNavigation() {
  const pathname = useRouterState({ select: (s) => s.location.pathname });
  const router = useRouter();
  const popOut = usePopOutPane();
  const { narrow, panes, jumpTo, setCollapsed, show, setRow, flash } = usePanes();
  const onItem = !!currentItemFromPath(pathname);
  // a layout in the address (?panes=…, see paneLink) is this window's row from then on. The
  // address then drops it: a reload keeps what the row has become since, and the address
  // isn't left saying a layout the row no longer has (the view menus copy a link to the one it has)
  const inAddress = useRouterState({ select: (s) => (s.location.search as { panes?: string }).panes });
  // a window with no row of its own yet (a link opened in a new tab; a reload has one) opened on an
  // item gets the row for that: the item open. The course page keeps the row last used anywhere.
  const fresh = useRef(typeof sessionStorage !== "undefined" && sessionStorage.getItem(paneDocKey) === null);
  useLayoutEffect(() => {
    const asked = inAddress ?? (fresh.current && onItem ? itemLinkLayout : undefined);
    // once the panes are there to be fitted to the window (they register as they mount)
    if (asked === undefined || (!popOut && !panes.length)) return;
    fresh.current = false;
    const linked = popOut ? undefined : parseLayout(asked, paneLetters);
    if (linked) setRow(linked, coursePanes.map((p) => p.id));
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    if (inAddress !== undefined) router.navigate({ to: ".", search: ((s: any) => ({ ...s, panes: undefined })) as any, replace: true });
    // the action is fresh each render; the address is what matters
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [inAddress, panes.length > 0]);
  useEffect(() => {
    const leave = () => {
      const modules = pathname.indexOf("/modules/");
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      if (onItem && modules > 0) router.navigate({ to: pathname.slice(0, modules) as any });
    };
    window.addEventListener(fileMissingEvent, leave);
    return () => window.removeEventListener(fileMissingEvent, leave);
  }, [onItem, pathname, router]);
  // a pop-out follows the instance it's tied to (its ?pane stays, the route keeps it), and
  // tells it where a link took the pop-out itself; a full instance announces where it goes
  // and goes where its pop-outs went
  const followed = useRef<string>(undefined);
  useEffect(() => {
    if (!popOut) {
      announcePath(pathname);
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      return followPopOuts((path) => router.navigate({ to: path as any }));
    }
    const id = tiedTo();
    if (!id) return;
    if (followed.current !== pathname) tellInstance(id, pathname);
    // the path is whatever the instance went to, so the router can't type it
    return followPaths(id, (path) => {
      followed.current = path;
      // eslint-disable-next-line @typescript-eslint/no-explicit-any
      router.navigate({ to: path as any });
    });
  }, [popOut, pathname, router]);
  const showItem = () => {
    const shows = itemPanes(panes);
    if (shows.expand) setCollapsed(shows.expand, false);
    if (shows.show) show(...shows.show);
    flash(...shows.flash);
  };
  // a click on a link to the item already showing goes nowhere, so the click shows it
  useEffect(() => {
    if (popOut || narrow) return;
    const clicked = (e: MouseEvent) => {
      const link = (e.target as Element | null)?.closest?.("a[href]");
      if (link && e.button === 0 && !e.ctrlKey && !e.metaKey && !e.shiftKey && revisitsItem(new URL((link as HTMLAnchorElement).href).pathname, location.pathname)) showItem();
    };
    // captured, before the app handles the click: that re-renders, which replaces this listener mid-click, and one added then misses the click
    document.addEventListener("click", clicked, true);
    return () => document.removeEventListener("click", clicked, true);
  });
  // the path acted on, on a phone: the first run is during hydration, when
  // the window still counts as wide, so it's acted on once the phone layout is known
  const actedOn = useRef<string>(undefined);
  const previous = useRef<string>(undefined);
  useEffect(() => {
    if (popOut) return;
    if (narrow) {
      if (pathname !== actedOn.current) jumpTo(onItem ? "editor" : "calendar");
      actedOn.current = pathname;
    } else if (previous.current && previous.current !== pathname) {
      // going to an item (within the app: a page loaded or reloaded keeps the panes as they
      // were) shows it (see itemPanes); back to the course page: the calendar
      if (onItem) showItem();
      else showPane("calendar");
    }
    previous.current = pathname;
    // the actions are fresh each render; the path and the layout are what matter
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pathname, narrow, popOut]);
  return null;
}

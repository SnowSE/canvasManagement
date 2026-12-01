import { viewOf } from "@/components/panes/paneStore";
import { currentItemFromPath } from "../currentItem";

type PaneState = { id: string; collapsed: boolean; hidden: boolean };

/**
 * What going to an item does to the panes, as the item page of old did: an
 * Editor or Preview already open is enough (undefined); one of them alone on
 * the page but collapsed is expanded; otherwise (both collapsed, or neither
 * on the page) both are shown, room made for them.
 */
export function itemPanes(panes: PaneState[]): { expand: string } | { show: string[] } | undefined {
  const views = ["editor", "preview"];
  const onPage = panes.filter((p) => views.includes(viewOf(p.id)) && !p.hidden);
  if (onPage.some((p) => !p.collapsed)) return;
  if (onPage.length === 1) return { expand: onPage[0].id };
  return { show: views.flatMap((view) => panes.find((p) => viewOf(p.id) === view)?.id ?? []) };
}

/** Whether a link goes to the item already showing: no navigation, so the click itself shows the item. */
export const revisitsItem = (href: string, pathname: string) => href === pathname && !!currentItemFromPath(pathname);

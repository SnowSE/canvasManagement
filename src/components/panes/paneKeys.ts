/**
 * The navigation keys outside the editor: Ctrl+O gives the keys to the next open pane, and
 * Ctrl+H/J/K/L scroll the pane that has them left, down, up and right (in the editor they move
 * the cursor instead: see homeRowKeys).
 */
const step = 60;
const scrolls: Record<string, ScrollToOptions> = { h: { left: -step }, j: { top: step }, k: { top: -step }, l: { left: step } };
export const scrollOf = (key: string): ScrollToOptions | undefined => scrolls[key];

/** The one after `current`, the first after the last or when there is none. */
export const after = <T>(all: T[], current: T | undefined) => all[(all.indexOf(current as T) + 1) % all.length];

const inEditor = (el: Element | null) => !!el?.closest(".monaco-editor");
const paneOf = (el: Element | null) => el?.closest<HTMLElement>("[data-pane]") ?? undefined;
/** The open panes, left to right as they stand (their CSS order). */
const openPanes = () =>
  [...document.querySelectorAll<HTMLElement>("[data-pane]")]
    .filter((pane) => pane.style.display !== "none" && pane.querySelector("[data-pane-body]") && !pane.querySelector("[inert] [data-pane-body]"))
    .sort((a, b) => Number(a.style.order) - Number(b.style.order));

function scrollable(el: HTMLElement, by: ScrollToOptions) {
  const [size, client, overflow] = by.top ? [el.scrollHeight, el.clientHeight, "overflowY" as const] : [el.scrollWidth, el.clientWidth, "overflowX" as const];
  return size > client + 1 && /auto|scroll/.test(getComputedStyle(el)[overflow]);
}
/** What scrolls that way: the nearest thing around where the keys are, or else the first thing in the pane. */
function scrollerIn(pane: HTMLElement, from: Element | null, by: ScrollToOptions) {
  for (let el = from instanceof HTMLElement && pane.contains(from) ? from : null; el && el !== pane; el = el.parentElement) if (scrollable(el, by)) return el;
  return [...pane.querySelectorAll<HTMLElement>("*")].find((el) => scrollable(el, by));
}

/** Listens for the keys on the whole window; returns how to stop. */
export function listenForPaneKeys() {
  const onKey = (event: KeyboardEvent) => {
    if (!event.ctrlKey || event.altKey || event.metaKey || event.shiftKey) return;
    const key = event.key.toLowerCase();
    const panes = openPanes();
    const current = paneOf(document.activeElement);
    if (key === "o") {
      event.preventDefault();
      const next = after(panes, current);
      // the editor itself, ready for typing, where the pane has one
      (next?.querySelector<HTMLElement>(".monaco-editor textarea, .monaco-editor .native-edit-context") ?? next?.querySelector<HTMLElement>("[data-pane-body]"))?.focus();
      return;
    }
    const by = scrollOf(key);
    if (!by || (event.target instanceof Element && inEditor(event.target))) return;
    event.preventDefault();
    const pane = current ?? panes[0];
    if (pane) scrollerIn(pane, document.activeElement, by)?.scrollBy(by);
  };
  // before the page's own handlers (the editor would take Ctrl+O for itself)
  window.addEventListener("keydown", onKey, true);
  return () => window.removeEventListener("keydown", onKey, true);
}

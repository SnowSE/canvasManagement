"use client";
import { FC, ReactNode, useState } from "react";

/** One filter: a checkbox, its icon, how many it matches, and its name. */
export type FilterLine = { key: string; label: string; Icon?: FC; count?: number; on: boolean; toggle: () => void };

export type SearchLine = {
  label: string;
  /** What the box searches, for its name: "names" (the box is "Search names"). */
  of: string;
  value: string; onChange: (value: string) => void; count?: number; on: boolean; toggle: () => void;
  /** Searches again, for a search that doesn't follow edits on its own (the contents search). */
  refresh?: () => void;
};

/**
 * A pane's filters as one plain list, each line a button marked on or off (the Modules and Help panes): a line per
 * choice, a checkbox with an icon, a count and a name; the lines of a group on are
 * ORed, the groups ANDed. Each search is a line like the others: checked, only
 * what it matches shows, and typing checks it.
 */
export function FilterList({
  groups,
  searches,
  total,
}: {
  groups: FilterLine[][];
  /** The search lines, each ANDed with the rest when on; `label` says what it searches ("names"). */
  searches: SearchLine[];
  /** The bottom line: how many show, and anything to do with them (select them all). */
  total?: { count?: number; action?: ReactNode };
}) {
  const [open, setOpen] = useState(true);
  return (
    <div className="flex flex-col gap-0.5 text-xs text-slate-300">
      {open && (
      <>
      {groups.map((lines, g) => (
        <div key={g} className="flex flex-col">
          {g > 0 && <hr className={rule} />}
          {lines.map((line) => (
            <Line {...line} key={line.key} />
          ))}
        </div>
      ))}
      {searches.map((search) => (
      <div key={search.label} className="flex items-center gap-1.5">
        {/* the line but its box (and ↻) turns the search on and off, as every line does */}
        <button
          className={"unstyled !p-0 !font-normal inline-flex items-center gap-1.5 hover:text-slate-50 " + (search.on ? "text-slate-50" : "")}
          aria-pressed={search.on}
          aria-label={`${search.count ?? ""} ${search.label}`.trim()}
          title={toggleTitle(search.on)}
          onClick={search.toggle}
        >
          <OnMark on={search.on} />
          <span className={countColumn}>{search.count}</span>
          <span className="w-4 text-center">🔍</span>
        </button>
        {/* ↻ beside the search icon, for a search that doesn't follow edits on its own */}
        {search.refresh && (
          <button className="unstyled !p-0 w-4 flex-none text-base leading-none text-slate-300 hover:text-slate-50" title={`Search ${search.of} again, as the items are now (edits since aren't searched until then)`} aria-label={`Search ${search.of} again`} onClick={search.refresh}>
            ↻
          </button>
        )}
        <button
          tabIndex={-1}
          aria-hidden
          className={"unstyled !p-0 !font-normal whitespace-nowrap hover:text-slate-50 " + (search.on ? "text-slate-50" : "")}
          title={toggleTitle(search.on)}
          onClick={search.toggle}
        >
          {search.label}
        </button>
        <input
          type="search"
          aria-label={`Search ${search.of}`}
          value={search.value}
          onChange={(e) => {
            search.onChange(e.target.value);
            if (!search.on && e.target.value) search.toggle();
          }}
          onKeyDown={(e) => {
            if (e.key === "Escape") search.onChange("");
          }}
          className="flex-1 min-w-0 rounded border border-slate-700 bg-gray-950 px-2 py-0.5 text-sm text-slate-200 focus:outline-none focus:border-blue-500"
        />
      </div>
      ))}
      {/* how many show, and what to do with them */}
      {total && (
        <>
        <hr className={rule} />
        <div className="flex items-center gap-1.5">
          <span className="w-3" />
          <span className={countColumn}>{total.count}</span>
          <span className="w-4" />
          <span>shown</span>
          {total.action}
        </div>
        </>
      )}
      </>
      )}
      {/* a thin slab under the block that folds it all away: filters, search and total */}
      <button
        className="unstyled !p-0 h-2 w-full rounded-sm bg-slate-700/60 hover:bg-blue-700/80 flex items-center justify-center"
        aria-expanded={open}
        aria-label={open ? "Fold the filters, search and selection away" : "Show the filters, search and selection"}
        title={open ? "Fold the filters, search and selection away" : "Show the filters, search and selection"}
        onClick={() => setOpen(!open)}
      >
        <span className="text-[8px] leading-none text-slate-300">{open ? "▲" : "▼"}</span>
      </button>
    </div>
  );
}

const rule = "!my-1 border-slate-600";
const toggleTitle = (on: boolean) => (on ? "Showing only what the search matches: click to stop" : "Click to show only what the search matches");
// the counts line up, right-aligned, whatever their width
const countColumn = "tabular-nums text-slate-100 w-6 text-end flex-none";

/** Whether a filter is on: a "+" (it adds to what shows), nothing when off; its room stays, so the counts don't move. */
const OnMark = ({ on }: { on: boolean }) => (
  <span className="w-3 text-center text-base font-bold leading-none text-blue-400">{on ? "+" : ""}</span>
);

function Line({ label, Icon, count, on, toggle }: FilterLine) {
  return (
    <button
      aria-pressed={on}
      title={on ? `Showing only these (with the others on in this group): click to stop` : `Click to show only these (with the others on in this group)`}
      onClick={toggle}
      className={"unstyled !p-0 !font-normal text-start inline-flex items-center gap-1.5 hover:text-slate-50 " + (on ? "text-slate-50" : "") + (count === 0 && !on ? " opacity-60" : "")}
    >
      <OnMark on={on} />
      <span className={countColumn}>{count}</span>
      {Icon && (
        <span className="block w-4">
          <Icon />
        </span>
      )}
      <span>{label}</span>
    </button>
  );
}

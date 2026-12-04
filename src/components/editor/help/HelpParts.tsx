"use client";
import { FC, ReactNode, useEffect, useRef, useState } from "react";
import { copyTextToClipboard } from "@/components/CopyableCommand";
import { PaneHeader, SectionTitle } from "@/components/panes/PaneHeader";
import { FilterList } from "@/components/panes/FilterList";
import { AssignmentIcon, PageIcon, QuizIcon } from "@/app/course/[courseName]/itemIcons";
import { FileIcon } from "@/app/course/[courseName]/modules/[moduleName]/file/fileKind";

/** The kinds of item a help topic is about; a topic with none is about all of them. */
export type HelpType = "assignment" | "quiz" | "page" | "file";
const helpTypes: { value: HelpType; label: string; Icon: FC }[] = [
  { value: "assignment", label: "assignments", Icon: AssignmentIcon },
  { value: "quiz", label: "quizzes", Icon: QuizIcon },
  { value: "page", label: "pages", Icon: PageIcon },
  { value: "file", label: "files", Icon: FileIcon },
];

// The app's --font-mono is DM Sans, which is proportional. Examples need real
// monospace so indentation (rubric ratings, Schedule) lines up the way it does
// in the editor.
const monospace = {
  fontFamily: 'ui-monospace, SFMono-Regular, Menlo, Consolas, "Liberation Mono", monospace',
};

// Text a reader can search for: everything in the element except button labels
// (every Example has a "Copy" button, which would make "copy" match everything).
function searchableTextNodes(root: Element): Text[] {
  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, {
    acceptNode: (node) =>
      node.parentElement?.closest("button")
        ? NodeFilter.FILTER_REJECT
        : NodeFilter.FILTER_ACCEPT,
  });
  const nodes: Text[] = [];
  while (walker.nextNode()) nodes.push(walker.currentNode as Text);
  return nodes;
}

const highlightName = "help-search";

// Marks every occurrence of the search terms with the CSS Custom Highlight API
// (styled by ::highlight(help-search) in globals.css). Browsers without it
// still filter, they just don't highlight.
function highlightTerms(sections: HTMLDetailsElement[], terms: string[]) {
  if (typeof CSS === "undefined" || !("highlights" in CSS)) return;
  CSS.highlights.delete(highlightName);
  if (terms.length === 0) return;
  const ranges = sections.flatMap((section) =>
    searchableTextNodes(section).flatMap((node) => {
      const text = (node.textContent ?? "").toLowerCase();
      return terms.flatMap((term) => {
        const found: Range[] = [];
        for (let i = text.indexOf(term); i !== -1; i = text.indexOf(term, i + term.length)) {
          const range = new Range();
          range.setStart(node, i);
          range.setEnd(node, i + term.length);
          found.push(range);
        }
        return found;
      });
    })
  );
  CSS.highlights.set(highlightName, new Highlight(...ranges));
}

/**
 * Help pane contents: explanations as regular text, syntax as Example blocks.
 * The search box, the type filter and expand/collapse work on the <details>
 * of each HelpSection directly, so sections stay plain uncontrolled elements.
 * The type starts as `defaultType` (the item open, or all of them) and
 * follows it when it changes.
 */
export function HelpPanel({ defaultType = "all", children }: { defaultType?: HelpType | "all"; children: ReactNode }) {
  const sectionsRef = useRef<HTMLDivElement>(null);
  const [query, setQuery] = useState("");
  // the types on (none: every type), and whether the search narrows
  const typesOf = (t: HelpType | "all") => (t === "all" ? [] : [t]);
  const [types, setTypes] = useState<HelpType[]>(typesOf(defaultType));
  const [searchOn, setSearchOn] = useState(true);
  const [noMatches, setNoMatches] = useState(false);
  const [searchCount, setSearchCount] = useState<number>();
  const [shownCount, setShownCount] = useState(0);
  // how many topics are about each type
  const [typeCounts, setTypeCounts] = useState<Partial<Record<HelpType, number>>>({});

  const sections = () => [
    ...(sectionsRef.current?.querySelectorAll<HTMLDetailsElement>(
      "details[data-help-section]"
    ) ?? []),
  ];

  const apply = (value: string, onTypes: HelpType[], narrow = searchOn) => {
    const terms = (narrow ? value : "").toLowerCase().split(/\s+/).filter(Boolean);
    const allTerms = value.toLowerCase().split(/\s+/).filter(Boolean);
    let searched = 0;
    const matching = sections().filter((section) => {
      const tags = section.dataset.helpTags?.split(" ").filter(Boolean) ?? [];
      const ofType = onTypes.length === 0 || tags.length === 0 || tags.some((t) => onTypes.includes(t as HelpType));
      const text = searchableTextNodes(section)
        .map((n) => n.textContent)
        .join(" ")
        .toLowerCase();
      if (allTerms.every((term) => text.includes(term))) searched++;
      const isMatch = ofType && terms.every((term) => text.includes(term));
      section.hidden = !isMatch;
      // a search opens what it found; clearing it goes back to all collapsed
      section.open = terms.length > 0 && isMatch;
      return isMatch;
    });
    setNoMatches(matching.length === 0);
    setSearchCount(searched);
    setShownCount(matching.length);
    setTypeCounts(Object.fromEntries(helpTypes.map((t) => [t.value, sections().filter((x) => x.dataset.helpTags?.split(" ").includes(t.value)).length])));
    highlightTerms(matching, terms);
  };
  const filter = (value: string) => {
    setQuery(value);
    apply(value, types);
  };
  // a new item (a new default) picks its type; the sections are plain DOM,
  // so the filter runs once the type has rendered
  const [lastDefault, setLastDefault] = useState(defaultType);
  if (defaultType !== lastDefault) {
    setLastDefault(defaultType);
    setTypes(typesOf(defaultType));
  }
  useEffect(() => {
    const frame = requestAnimationFrame(() => apply(query, types));
    return () => cancelAnimationFrame(frame);
    // query is read, not followed: typing applies the filter itself
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [types, searchOn]);

  const setAllOpen = (open: boolean) =>
    sections()
      .filter((section) => !section.hidden)
      .forEach((section) => (section.open = open));

  useEffect(() => () => {
    if (typeof CSS !== "undefined" && "highlights" in CSS)
      CSS.highlights.delete(highlightName);
  }, []);

  return (
    <div className="text-sm leading-relaxed pe-2 pb-6">
      <PaneHeader
        pin={{ key: "help-header", label: "the help search and filters" }}
        setAllOpen={setAllOpen}
      >
        <FilterList
          groups={[
            helpTypes.map((t) => ({
              key: t.value,
              label: t.label,
              Icon: t.Icon,
              count: typeCounts[t.value],
              on: types.includes(t.value),
              toggle: () => setTypes((on) => (on.includes(t.value) ? on.filter((x) => x !== t.value) : [...on, t.value])),
            })),
          ]}
          total={{ count: shownCount }}
          searches={[{ label: "matching", of: "help", value: query, onChange: filter, count: searchCount, on: searchOn, toggle: () => setSearchOn((on) => !on) }]}
        />
      </PaneHeader>
      <div ref={sectionsRef}>{children}</div>
      {noMatches && (
        <div className="py-3 text-slate-400 italic">
          Nothing in this help matches &ldquo;{query.trim()}&rdquo;.
        </div>
      )}
    </div>
  );
}

/** One collapsible topic, so the panel reads like a table of contents; `tags` say which item types it's about. */
export function HelpSection({
  title,
  tags,
  children,
}: {
  title: string;
  tags?: HelpType[];
  children: ReactNode;
}) {
  return (
    <details data-help-section data-help-tags={tags?.join(" ")} className="group border-b border-slate-800">
      <summary className="list-none">
        <SectionTitle title={title} />
      </summary>
      <div className="pb-3 ps-5 space-y-2 text-slate-300">{children}</div>
    </details>
  );
}

/** Markdown exactly as it is typed in the editor, with a copy button. */
export function Example({ children }: { children: string }) {
  const [copied, setCopied] = useState(false);
  const text = children.replace(/^\n/, "").replace(/\n\s*$/, "");
  return (
    <div className="relative group/example">
      <pre
        style={monospace}
        className="rounded border border-slate-700 bg-gray-950 px-3 py-2 text-xs leading-relaxed overflow-x-auto whitespace-pre text-slate-200"
      >
        {text}
      </pre>
      <button
        className="unstyled absolute top-1 right-1 rounded px-2 text-xs text-slate-400 bg-gray-900 border border-slate-700 opacity-0 group-hover/example:opacity-100 focus:opacity-100 hover:text-white"
        onClick={async () => {
          await copyTextToClipboard(text);
          setCopied(true);
          setTimeout(() => setCopied(false), 2000);
        }}
      >
        {copied ? "Copied ✓" : "Copy"}
      </button>
    </div>
  );
}

/** Inline syntax inside an explanation. */
export function C({ children }: { children: ReactNode }) {
  return (
    <code style={monospace} className="!px-1 !py-0 !text-xs text-slate-200">
      {children}
    </code>
  );
}

/** Explanatory paragraph (the global p style has too much margin for the pane). */
export function P({ children }: { children: ReactNode }) {
  return <div>{children}</div>;
}

/** Settings-key reference: key on the left, what it does on the right. */
export function KeyList({
  items,
}: {
  items: { name: string; children: ReactNode }[];
}) {
  return (
    <dl className="space-y-1.5">
      {items.map(({ name, children }) => (
        <div key={name}>
          <dt>
            <C>{name}</C>
          </dt>
          <dd className="ps-3 text-slate-400">{children}</dd>
        </div>
      ))}
    </dl>
  );
}

/** Values that come from this course (assignment groups, group sets). */
export function ValueList({
  values,
  empty,
}: {
  values: string[];
  empty: ReactNode;
}) {
  if (values.length === 0) return <span className="italic">{empty}</span>;
  return (
    <span className="inline-flex flex-wrap gap-1 align-middle">
      {values.map((v) => (
        <C key={v}>{v}</C>
      ))}
    </span>
  );
}

export function HelpLinks({
  links,
}: {
  links: { href: string; label: string }[];
}) {
  return (
    <div className="pt-3 flex flex-wrap gap-x-4 gap-y-1">
      {links.map(({ href, label }) => (
        <a
          key={href}
          href={href}
          target="_blank"
          rel="noreferrer"
          className="text-blue-400 underline"
        >
          {label}
        </a>
      ))}
    </div>
  );
}

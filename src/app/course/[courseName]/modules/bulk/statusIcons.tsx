import { FC, ReactNode } from "react";
import { Kind } from "./rules";

// One icon per status filter, drawn as the item icons are (24 px grid, a 2 px stroke).
const Svg: FC<{ label: string; className: string; children: ReactNode }> = ({ label, className, children }) => (
  <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" role="img" aria-label={label} className={className}>
    {children}
  </svg>
);

export const statusIcons: Record<Kind, FC> = {
  // a cloud struck through
  notInCanvas: () => (
    <Svg label="Not in Canvas" className="text-slate-300">
      <path d="M7 18a4 4 0 0 1-.5-8A6 6 0 0 1 17.7 8.5 4.5 4.5 0 0 1 18 18H7z" />
      <path d="M3 3l18 18" />
    </Svg>
  ),
  // two arrows going round
  needsSync: () => (
    <Svg label="Needs sync" className="text-rose-400">
      <path d="M20 11a8 8 0 0 0-14.6-4.5L4 8" />
      <path d="M4 3v5h5" />
      <path d="M4 13a8 8 0 0 0 14.6 4.5L20 16" />
      <path d="M20 21v-5h-5" />
    </Svg>
  ),
  // a pause
  held: () => (
    <Svg label="Held for later" className="text-sky-300">
      <path d="M9 5v14" />
      <path d="M15 5v14" />
    </Svg>
  ),
  // an eye struck through
  unpublished: () => (
    <Svg label="Unpublished" className="text-amber-300">
      <path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12z" />
      <circle cx="12" cy="12" r="3" />
      <path d="M3 3l18 18" />
    </Svg>
  ),
  // a warning triangle
  withErrors: () => (
    <Svg label="With errors" className="text-rose-500">
      <path d="M10.3 3.9 1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0z" />
      <path d="M12 9v4" />
      <path d="M12 17h.01" />
    </Svg>
  ),
};

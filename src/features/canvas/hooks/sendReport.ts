import type { Saved } from "../services/saveItNow";

export type Committed = { message: string; failed: boolean } | undefined;
/** What to tell the user once something was sent to Canvas, and what of it is left for them to do. */
export type SendReport = { text: string; left?: "save it now" | "commit" | "a step"; commitFailure?: string };

const studentsGetNew = "Students get the new questions from now on.";
const studentsGetOld = (stopped: string) =>
  `Students still get the old questions until you click "Save it now" on the quiz page. The app tried to save it for you but could not: ${stopped}.`;

/** One report of a send: what was done, then each thing that followed from it, in the order it happened. */
type Followed = { saved?: Saved; also?: (string | false | undefined)[]; failed?: (string | undefined)[]; committed?: Committed };
export const sendReport = (did: string, { saved, also = [], failed = [], committed }: Followed): SendReport => ({
  text: [did, saved && (saved.saved ? studentsGetNew : studentsGetOld(saved.stopped)), ...also, ...failed, committed?.message].filter(Boolean).join(" "),
  ...(saved?.saved === false ? { left: "save it now" as const } : committed?.failed ? { left: "commit" as const } : failed.some(Boolean) ? { left: "a step" as const } : {}),
  ...(committed?.failed ? { commitFailure: committed.message } : {}),
});

/**
 * After one question was sent from a comparison, which itself shows that it was: only what the comparison
 * can't show. `saveItNow`: the user still has to press it. `error`: the commit failed.
 */
export const leftUnsaid = (sent: string, saved: Saved | undefined, committed: Committed): { saveItNow?: string; error?: string } => ({
  ...(saved?.saved === false ? { saveItNow: `${sent} ${studentsGetOld(saved.stopped)}` } : {}),
  ...(committed?.failed ? { error: committed.message } : {}),
});

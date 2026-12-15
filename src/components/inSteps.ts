/** Where an operation of several steps is shown: each step as it starts, taken down if nothing comes of the operation. */
export type Shown = { step: (at: number, of: number, name: string) => void; clear: () => void };

/** Runs `run`, which says which of `names` it is starting. What was shown is cleared if it throws or gives back nothing. */
export async function inSteps<Name extends string, T>(names: readonly Name[], shown: Shown, run: (step: (name: Name) => void) => Promise<T>): Promise<T> {
  try {
    const made = await run((name) => shown.step(names.indexOf(name) + 1, names.length, name));
    if (made === undefined) shown.clear();
    return made;
  } catch (error) {
    shown.clear();
    throw error;
  }
}

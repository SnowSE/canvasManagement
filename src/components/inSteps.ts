/** Where an operation of several steps is shown: each step as it starts, taken down if the operation fails. */
export type Shown = { step: (at: number, of: number, name: string) => void; clear: () => void };

/** Runs `run`, which names each of its `count` steps as it starts it. */
export async function inSteps<T>(count: number, shown: Shown, run: (step: (name: string) => void) => Promise<T>): Promise<T> {
  let at = 0;
  try {
    return await run((name) => shown.step(++at, count, name));
  } catch (error) {
    shown.clear();
    throw error;
  }
}

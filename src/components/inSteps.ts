export type Step = { name: string; run: () => Promise<void | "stop"> };
export type Says = { step: (at: number, of: number, name: string) => void; clear: () => void };

/** Runs the steps in order, each said as it starts. False when a step stops it; then, and when a step throws, what was said is cleared. */
export async function inSteps(steps: Step[], says: Says): Promise<boolean> {
  try {
    for (const [i, step] of steps.entries()) {
      says.step(i + 1, steps.length, step.name);
      if ((await step.run()) === "stop") {
        says.clear();
        return false;
      }
    }
    return true;
  } catch (error) {
    says.clear();
    throw error;
  }
}

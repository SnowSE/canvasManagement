/** DateForOrdering, or its older name DueDateForOrdering. */
export const extractDateForOrdering = (input: string) =>
  extractLabelValue(input, "DateForOrdering") ||
  extractLabelValue(input, "DueDateForOrdering");

export const extractLabelValue = (input: string, label: string) => {
  // anchored to line start so "LockAt" cannot match inside "UnlockAt"
  const pattern = new RegExp(`^${label}: (.*?)\n`, "m");
  const match = pattern.exec(input);

  if (match && match.length > 1 && match[1]) {
    return match[1].trim();
  }

  return "";
};

// HoldChangesUntil, a header line of any item: read by every kind, and
// written back by every kind, so that moving or renaming an item keeps it.
export const extractHold = (settings: string) => {
  const holdChangesUntil = extractLabelValue(settings, "HoldChangesUntil");
  return holdChangesUntil ? { holdChangesUntil } : {};
};
export const holdLines = ({ holdChangesUntil }: { holdChangesUntil?: string }) =>
  holdChangesUntil ? [`HoldChangesUntil: ${holdChangesUntil}`] : [];

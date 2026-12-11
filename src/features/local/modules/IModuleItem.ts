export interface IModuleItem {
  name: string;
  dueAt: string;
  /** HoldChangesUntil: until then, the file's differences from Canvas are meant for later and are not sent (see heldUntil). */
  holdChangesUntil?: string;
}

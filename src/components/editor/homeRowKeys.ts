import type * as MonacoNs from "monaco-editor";
import type { editor } from "monaco-editor";

/**
 * Ctrl+H/J/K/L move the cursor left, down, up and right, as in a terminal
 * pager or vim, so the hands stay on the home row. Only while `on` says so;
 * then they take the place of Monaco's own Ctrl+H (replace), Ctrl+K (chords)
 * and Ctrl+L (select line). Returns a way to switch them on and off.
 */
export function homeRowKeys(ed: editor.IStandaloneCodeEditor, monaco: typeof MonacoNs, on: boolean) {
  const { KeyMod, KeyCode } = monaco;
  const enabled = ed.createContextKey("homeRowKeys", on);
  const moves: [number, string][] = [
    [KeyCode.KeyH, "cursorLeft"],
    [KeyCode.KeyJ, "cursorDown"],
    [KeyCode.KeyK, "cursorUp"],
    [KeyCode.KeyL, "cursorRight"],
  ];
  // the Ctrl key itself, on a Mac too (where CtrlCmd is Cmd, and Cmd+H hides the app)
  const ctrl = /Mac/.test(navigator.platform) ? KeyMod.WinCtrl : KeyMod.CtrlCmd;
  // actions belong to their editor (a command would go to whichever editor registered last)
  for (const [key, command] of moves)
    ed.addAction({ id: `homeRow.${command}`, label: `Move cursor (${command})`, keybindings: [ctrl | key], precondition: "homeRowKeys", run: (e) => e.trigger("keyboard", command, null) });
  return (now: boolean) => enabled.set(now);
}

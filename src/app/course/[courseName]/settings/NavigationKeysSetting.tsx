"use client";
import { useGlobalSettingsQuery, useUpdateGlobalSettingsMutation } from "@/features/local/globalSettings/globalSettingsHooks";
import { settingsBox } from "./sharedSettings";

/** Key bindings for moving around without the mouse, for every course: off, or on (Ctrl+H/J/K/L and Ctrl+O). */
export default function NavigationKeysSetting() {
  const { data: settings } = useGlobalSettingsQuery();
  const update = useUpdateGlobalSettingsMutation();
  const value = settings.editor?.navigationKeys ?? "off";
  return (
    <div className={settingsBox}>
      <div className="text-center">Navigation keys (every course)</div>
      <hr className="m-1 p-0" />
      <label className="flex items-center gap-2">
        <select
          value={value}
          disabled={update.isPending}
          onChange={(e) => update.mutate({ ...settings, editor: { ...settings.editor, navigationKeys: e.target.value as "off" | "on" } })}
        >
          <option value="off">Off</option>
          <option value="on">On: Ctrl+H/J/K/L move left, down, up, right; Ctrl+O goes to the next pane</option>
        </select>
      </label>
      <p className="text-xs text-slate-400 mt-1">In the editor the four keys move the cursor; in any other pane they scroll it. On replaces the editor&rsquo;s own Ctrl+H (replace: use Ctrl+F and its arrow), Ctrl+K and Ctrl+L.</p>
    </div>
  );
}

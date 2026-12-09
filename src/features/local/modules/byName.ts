// Tables by name, built once from lists that are then asked many times (once
// per item per redraw of the module list): a lookup instead of a search.

/** The first item of each name, as `items.find` would give it. */
export function firstByName<T>(items: T[], nameOf: (item: T) => string): Map<string, T> {
  const table = new Map<string, T>();
  for (const item of items) if (!table.has(nameOf(item))) table.set(nameOf(item), item);
  return table;
}

/** For each item name, the modules whose list holds it, in the modules' order. */
export function modulesByName(moduleNames: string[], lists: ({ name: string }[] | undefined)[]): Map<string, string[]> {
  const table = new Map<string, string[]>();
  moduleNames.forEach((moduleName, i) => {
    for (const name of new Set((lists[i] ?? []).map((item) => item.name))) table.set(name, [...(table.get(name) ?? []), moduleName]);
  });
  return table;
}

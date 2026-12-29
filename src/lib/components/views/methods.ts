import type { models } from "as2mca-api";

const METHOD_TYPE_LABELS: Record<string, string> = {
  C: "Конструктор",
  G: "Списочная",
  M: "Простая",
  R: "Отчёт",
  S: "Групповая",
  Y: "Деструктор",
  O: "Выбор",
  P: "Печать",
};

export function methodLabel(method: models.Method): string {
  return method.name.replaceAll("&", "").trim() || method.shortName;
}

export function methodTypeLabel(type: string): string {
  const code = type.trim().toUpperCase();
  return METHOD_TYPE_LABELS[code] ?? (code || "Операция");
}

export function orderedMethods(methods: models.Method[]): models.Method[] {
  return [...methods].sort((a, b) => methodLabel(a).localeCompare(methodLabel(b), "ru"));
}

export function filterMethods(methods: models.Method[], query: string): models.Method[] {
  const ordered = orderedMethods(methods);
  const q = query.trim().toLowerCase();
  if (!q) return ordered;
  return ordered.filter(
    (method) =>
      methodLabel(method).toLowerCase().includes(q) ||
      method.shortName.toLowerCase().includes(q) ||
      methodTypeLabel(method.type).toLowerCase().includes(q),
  );
}

export function controlLabel(control: models.Control): string {
  return (
    control.caption?.replaceAll("&", "").trim() ||
    control.validateName?.trim() ||
    control.qualifier?.trim() ||
    control.id
  );
}

export function orderedControls(controls: models.Control[]): models.Control[] {
  return [...controls].sort((a, b) => {
    const posDiff = Number(a.position) - Number(b.position);
    if (Number.isFinite(posDiff) && posDiff !== 0) return posDiff;
    const tabDiff = Number(a.tabIndex) - Number(b.tabIndex);
    if (Number.isFinite(tabDiff) && tabDiff !== 0) return tabDiff;
    return Number(a.top) - Number(b.top);
  });
}

export function cloneControlsStates(states: models.ControlState[]): models.ControlState[] {
  return states.map((item) => ({
    id: item.id,
    value: item.value ?? "",
  }));
}

export function upsertControlState(
  states: models.ControlState[],
  controlId: string,
  value: string,
): models.ControlState[] {
  const exists = states.some((item) => item.id === controlId);
  if (!exists) return [...states, { id: controlId, value }];
  return states.map((item) => (item.id === controlId ? { ...item, value } : item));
}

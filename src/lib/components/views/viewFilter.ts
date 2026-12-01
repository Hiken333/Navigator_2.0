import type { models } from "as2mca-api";
import { VIEW_ROWS_LIMIT, type ViewDataQuery } from "$lib/api/views";
import type { GridColumn, GridRow } from "./views";

export type FilterCombinator = "and" | "or";
export type FilterScope = "server" | "local";

export type FilterOperator =
  | "contains"
  | "startsWith"
  | "endsWith"
  | "eq"
  | "neq"
  | "like"
  | "notLike"
  | "gt"
  | "gte"
  | "lt"
  | "lte"
  | "isNull"
  | "isNotNull";

export type FilterOperatorMeta = {
  value: FilterOperator;
  label: string;
  shortLabel: string;
  sqlOperator: string;
  requiresValue: boolean;
  supportsCaseInsensitive: boolean;
};

export const FILTER_OPERATORS: readonly FilterOperatorMeta[] = [
  {
    value: "contains",
    label: "Содержит",
    shortLabel: "содержит",
    sqlOperator: "LIKE",
    requiresValue: true,
    supportsCaseInsensitive: true,
  },
  {
    value: "startsWith",
    label: "Начинается с",
    shortLabel: "начинается с",
    sqlOperator: "LIKE",
    requiresValue: true,
    supportsCaseInsensitive: true,
  },
  {
    value: "endsWith",
    label: "Заканчивается на",
    shortLabel: "заканчивается на",
    sqlOperator: "LIKE",
    requiresValue: true,
    supportsCaseInsensitive: true,
  },
  {
    value: "eq",
    label: "Равно (=)",
    shortLabel: "=",
    sqlOperator: "=",
    requiresValue: true,
    supportsCaseInsensitive: true,
  },
  {
    value: "neq",
    label: "Не равно (<>)",
    shortLabel: "<>",
    sqlOperator: "<>",
    requiresValue: true,
    supportsCaseInsensitive: true,
  },
  {
    value: "like",
    label: "По маске (LIKE)",
    shortLabel: "LIKE",
    sqlOperator: "LIKE",
    requiresValue: true,
    supportsCaseInsensitive: true,
  },
  {
    value: "notLike",
    label: "Не по маске (NOT LIKE)",
    shortLabel: "NOT LIKE",
    sqlOperator: "NOT LIKE",
    requiresValue: true,
    supportsCaseInsensitive: true,
  },
  {
    value: "gt",
    label: "Больше (>)",
    shortLabel: ">",
    sqlOperator: ">",
    requiresValue: true,
    supportsCaseInsensitive: false,
  },
  {
    value: "gte",
    label: "Больше или равно (>=)",
    shortLabel: ">=",
    sqlOperator: ">=",
    requiresValue: true,
    supportsCaseInsensitive: false,
  },
  {
    value: "lt",
    label: "Меньше (<)",
    shortLabel: "<",
    sqlOperator: "<",
    requiresValue: true,
    supportsCaseInsensitive: false,
  },
  {
    value: "lte",
    label: "Меньше или равно (<=)",
    shortLabel: "<=",
    sqlOperator: "<=",
    requiresValue: true,
    supportsCaseInsensitive: false,
  },
  {
    value: "isNull",
    label: "Пусто (IS NULL)",
    shortLabel: "пусто",
    sqlOperator: "IS NULL",
    requiresValue: false,
    supportsCaseInsensitive: false,
  },
  {
    value: "isNotNull",
    label: "Не пусто (IS NOT NULL)",
    shortLabel: "не пусто",
    sqlOperator: "IS NOT NULL",
    requiresValue: false,
    supportsCaseInsensitive: false,
  },
];

const OPERATOR_BY_VALUE = new Map<FilterOperator, FilterOperatorMeta>(
  FILTER_OPERATORS.map((item) => [item.value, item]),
);

export const MIN_ROWS_LIMIT = 1;
export const MAX_ROWS_LIMIT = 100_000;
export const ROWS_LIMIT_PRESETS = [100, 500, 1000, 5000] as const;

export type FilterCondition = {
  id: string;
  columnName: string;
  operator: FilterOperator;
  value: string;
  caseInsensitive: boolean;
};

export type ViewFilterSpec = {
  scope: FilterScope;
  combinator: FilterCombinator;
  conditions: FilterCondition[];
  objectId: string;
  extraFilter: string;
  rowsLimit: number;
};

export type FilterValidationErrors = {
  objectId?: string;
  rowsLimit?: string;
};

export type FilterChip =
  | { key: string; kind: "condition"; conditionId: string; label: string }
  | { key: string; kind: "objectId"; label: string }
  | { key: string; kind: "extraFilter"; label: string }
  | { key: string; kind: "rowsLimit"; label: string };

let nextConditionSeq = 1;

function nextConditionId() {
  return `cond_${nextConditionSeq++}`;
}

export function operatorMeta(operator: FilterOperator): FilterOperatorMeta {
  return OPERATOR_BY_VALUE.get(operator) ?? FILTER_OPERATORS[0];
}

export function isTextColumn(column?: GridColumn): boolean {
  if (!column) return true;
  if (column.isId) return false;
  if (!column.base) return true;
  return column.base === "STRING" || column.base === "MEMO" || column.base === "STATE";
}

export function defaultOperatorForColumn(column?: GridColumn): FilterOperator {
  return isTextColumn(column) ? "contains" : "eq";
}

export function defaultCaseInsensitiveForColumn(column?: GridColumn): boolean {
  return isTextColumn(column);
}

export function pickDefaultFilterColumn(columns: GridColumn[]): GridColumn | undefined {
  return (
    columns.find((col) => col.base === "STRING" && !col.isId) ??
    columns.find((col) => !col.isId) ??
    columns[0]
  );
}

export function createFilterCondition(column?: GridColumn): FilterCondition {
  return {
    id: nextConditionId(),
    columnName: column?.filterName ?? "",
    operator: defaultOperatorForColumn(column),
    value: "",
    caseInsensitive: defaultCaseInsensitiveForColumn(column),
  };
}

export function createEmptyViewFilter(scope: FilterScope = "server"): ViewFilterSpec {
  return {
    scope,
    combinator: "and",
    conditions: [],
    objectId: "",
    extraFilter: "",
    rowsLimit: VIEW_ROWS_LIMIT,
  };
}

export function cloneViewFilter(spec: ViewFilterSpec): ViewFilterSpec {
  return {
    ...spec,
    conditions: spec.conditions.map((condition) => ({ ...condition })),
  };
}

export function isConditionActive(condition: FilterCondition): boolean {
  if (!condition.columnName.trim()) return false;
  const meta = operatorMeta(condition.operator);
  if (!meta.requiresValue) return true;
  return condition.value.trim().length > 0;
}

export function activeConditions(spec: ViewFilterSpec): FilterCondition[] {
  return spec.conditions.filter(isConditionActive);
}

export function hasCustomRowsLimit(spec: ViewFilterSpec): boolean {
  return spec.scope === "server" && spec.rowsLimit !== VIEW_ROWS_LIMIT;
}

export function hasActiveFilter(spec: ViewFilterSpec): boolean {
  if (activeConditions(spec).length > 0) return true;
  if (spec.objectId.trim().length > 0) return true;
  if (spec.scope === "server" && spec.extraFilter.trim().length > 0) return true;
  if (hasCustomRowsLimit(spec)) return true;
  return false;
}

export function activeFilterCount(spec: ViewFilterSpec): number {
  let count = activeConditions(spec).length;
  if (spec.objectId.trim()) count += 1;
  if (spec.scope === "server" && spec.extraFilter.trim()) count += 1;
  if (hasCustomRowsLimit(spec)) count += 1;
  return count;
}

export function validateViewFilter(spec: ViewFilterSpec): FilterValidationErrors {
  const errors: FilterValidationErrors = {};
  const objectId = spec.objectId.trim();
  if (objectId && !/^\d+$/.test(objectId)) {
    errors.objectId = "ID объекта должен состоять только из цифр";
  }

  if (
    spec.scope === "server" &&
    (!Number.isInteger(spec.rowsLimit) ||
      spec.rowsLimit < MIN_ROWS_LIMIT ||
      spec.rowsLimit > MAX_ROWS_LIMIT)
  ) {
    errors.rowsLimit = `Укажите целое число от ${MIN_ROWS_LIMIT} до ${MAX_ROWS_LIMIT.toLocaleString("ru-RU")}`;
  }

  return errors;
}

export function hasValidationErrors(errors: FilterValidationErrors): boolean {
  return Boolean(errors.objectId || errors.rowsLimit);
}

// as2mca-api@0.3.0 собирает XML с processEntities: false и не экранирует &, <, > в атрибутах.
export function escapeXmlFilterAttr(value: string): string {
  return value.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");
}

function formatSqlLikeValue(operator: FilterOperator, rawValue: string): string {
  const trimmed = rawValue.trim();
  if (operator === "contains") {
    return trimmed.includes("%") || trimmed.includes("_") ? trimmed : `%${trimmed}%`;
  }
  if (operator === "startsWith") {
    return trimmed.endsWith("%") ? trimmed : `${trimmed}%`;
  }
  if (operator === "endsWith") {
    return trimmed.startsWith("%") ? trimmed : `%${trimmed}`;
  }
  return trimmed;
}

function toApiFilter(condition: FilterCondition): models.Filter {
  const meta = operatorMeta(condition.operator);
  const columnName = condition.columnName.trim();
  const operator = escapeXmlFilterAttr(meta.sqlOperator);

  if (!meta.requiresValue) {
    return {
      simpleFilter: {
        columnName,
        operator,
      },
    };
  }

  const value = escapeXmlFilterAttr(formatSqlLikeValue(condition.operator, condition.value));
  if (condition.caseInsensitive && meta.supportsCaseInsensitive) {
    return {
      caseInsensitiveFilter: {
        columnName,
        operator,
        value,
      },
    };
  }

  return {
    simpleFilter: {
      columnName,
      operator,
      value,
    },
  };
}

export function buildViewDataQuery(spec: ViewFilterSpec): ViewDataQuery {
  const items = activeConditions(spec).map(toApiFilter);
  const objectId = spec.objectId.trim();
  const extraFilter = spec.extraFilter.trim();

  const userFilter: models.UserFilter | undefined =
    items.length > 0 ? (spec.combinator === "or" ? { or: items } : { and: items }) : undefined;

  return {
    rowsLimit: spec.rowsLimit,
    objectIdFilter: objectId || undefined,
    extraFilter: extraFilter ? escapeXmlFilterAttr(extraFilter) : undefined,
    userFilter,
  };
}

function escapeRegex(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function matchesSqlLike(cellValue: string, pattern: string, caseInsensitive: boolean): boolean {
  const target = caseInsensitive ? cellValue.toLocaleLowerCase("ru") : cellValue;
  const normalizedPattern = caseInsensitive ? pattern.toLocaleLowerCase("ru") : pattern;
  const regexBody = escapeRegex(normalizedPattern).replaceAll("%", ".*").replaceAll("_", ".");
  return new RegExp(`^${regexBody}$`, "s").test(target);
}

function parseComparableNumber(value: string): number | null {
  const normalized = value.trim().replaceAll("\u00a0", "").replaceAll(" ", "").replace(",", ".");
  if (!normalized) return null;
  const parsed = Number(normalized);
  return Number.isFinite(parsed) ? parsed : null;
}

function parseComparableDate(value: string): number | null {
  const trimmed = value.trim();
  if (!trimmed) return null;

  const ruMatch = trimmed.match(
    /^(\d{2})[./](\d{2})[./](\d{4})(?:[ T](\d{2}):(\d{2})(?::(\d{2})(?:\.(\d{1,3}))?)?)?$/,
  );
  if (ruMatch) {
    const [, dd, mm, yyyy, hh = "0", min = "0", ss = "0", ms = "0"] = ruMatch;
    const timestamp = Date.UTC(
      Number(yyyy),
      Number(mm) - 1,
      Number(dd),
      Number(hh),
      Number(min),
      Number(ss),
      Number(ms.padEnd(3, "0")),
    );
    return Number.isFinite(timestamp) ? timestamp : null;
  }

  if (/^\d{4}-\d{2}-\d{2}/.test(trimmed)) {
    const timestamp = Date.parse(trimmed);
    return Number.isFinite(timestamp) ? timestamp : null;
  }

  return null;
}

function compareValues(
  cellValue: string,
  expectedValue: string,
  column: GridColumn | undefined,
  caseInsensitive: boolean,
): number {
  if (column?.base === "DATE") {
    const leftDate = parseComparableDate(cellValue);
    const rightDate = parseComparableDate(expectedValue);
    if (leftDate !== null && rightDate !== null) {
      return leftDate - rightDate;
    }
  }

  if (column?.base === "NUMBER" || column?.isId) {
    const leftNum = parseComparableNumber(cellValue);
    const rightNum = parseComparableNumber(expectedValue);
    if (leftNum !== null && rightNum !== null) {
      return leftNum - rightNum;
    }
  }

  const leftNum = parseComparableNumber(cellValue);
  const rightNum = parseComparableNumber(expectedValue);
  if (leftNum !== null && rightNum !== null) {
    return leftNum - rightNum;
  }

  const leftDate = parseComparableDate(cellValue);
  const rightDate = parseComparableDate(expectedValue);
  if (leftDate !== null && rightDate !== null) {
    return leftDate - rightDate;
  }

  const left = caseInsensitive ? cellValue.toLocaleLowerCase("ru") : cellValue;
  const right = caseInsensitive ? expectedValue.toLocaleLowerCase("ru") : expectedValue;
  return left.localeCompare(right, "ru");
}

function resolveCellValue(
  row: GridRow,
  condition: FilterCondition,
  columnByFilterName: Map<string, GridColumn>,
): string {
  const column = columnByFilterName.get(condition.columnName);
  if (column) return row.cells[column.name] ?? "";
  return (
    row.cells[condition.columnName] ?? (condition.columnName === "ID" ? (row.objectId ?? "") : "")
  );
}

function matchesConditionLocally(
  row: GridRow,
  condition: FilterCondition,
  columnByFilterName: Map<string, GridColumn>,
): boolean {
  const column = columnByFilterName.get(condition.columnName);
  const cellValue = resolveCellValue(row, condition, columnByFilterName);
  const meta = operatorMeta(condition.operator);
  const ci = condition.caseInsensitive && meta.supportsCaseInsensitive;

  switch (condition.operator) {
    case "isNull":
      return cellValue.trim().length === 0;
    case "isNotNull":
      return cellValue.trim().length > 0;
    case "contains":
    case "startsWith":
    case "endsWith":
    case "like":
      return matchesSqlLike(cellValue, formatSqlLikeValue(condition.operator, condition.value), ci);
    case "notLike":
      return !matchesSqlLike(
        cellValue,
        formatSqlLikeValue(condition.operator, condition.value),
        ci,
      );
    case "eq": {
      const target = condition.value.trim();
      if (ci) return cellValue.toLocaleLowerCase("ru") === target.toLocaleLowerCase("ru");
      return cellValue === target;
    }
    case "neq": {
      const target = condition.value.trim();
      if (ci) return cellValue.toLocaleLowerCase("ru") !== target.toLocaleLowerCase("ru");
      return cellValue !== target;
    }
    case "gt":
      return (
        cellValue.trim().length > 0 &&
        compareValues(cellValue, condition.value.trim(), column, false) > 0
      );
    case "gte":
      return (
        cellValue.trim().length > 0 &&
        compareValues(cellValue, condition.value.trim(), column, false) >= 0
      );
    case "lt":
      return (
        cellValue.trim().length > 0 &&
        compareValues(cellValue, condition.value.trim(), column, false) < 0
      );
    case "lte":
      return (
        cellValue.trim().length > 0 &&
        compareValues(cellValue, condition.value.trim(), column, false) <= 0
      );
  }
}

export function filterGridRowsLocally(
  rows: GridRow[],
  columns: GridColumn[],
  spec: ViewFilterSpec,
): GridRow[] {
  const conditions = activeConditions(spec);
  const objectId = spec.objectId.trim();
  if (conditions.length === 0 && !objectId) return rows;

  const columnByFilterName = new Map<string, GridColumn>();
  for (const column of columns) {
    columnByFilterName.set(column.filterName, column);
    columnByFilterName.set(column.name, column);
  }

  return rows.filter((row) => {
    if (objectId && (row.objectId ?? row.cells.ID ?? "") !== objectId) {
      return false;
    }
    if (conditions.length === 0) return true;
    if (spec.combinator === "or") {
      return conditions.some((condition) =>
        matchesConditionLocally(row, condition, columnByFilterName),
      );
    }
    return conditions.every((condition) =>
      matchesConditionLocally(row, condition, columnByFilterName),
    );
  });
}

export function summarizeViewFilter(spec: ViewFilterSpec, columns: GridColumn[]): FilterChip[] {
  const chips: FilterChip[] = [];
  const columnTitleByName = new Map<string, string>();
  for (const column of columns) {
    columnTitleByName.set(column.filterName, column.title);
    columnTitleByName.set(column.name, column.title);
  }

  for (const condition of activeConditions(spec)) {
    const meta = operatorMeta(condition.operator);
    const title = columnTitleByName.get(condition.columnName) ?? condition.columnName;
    const label = meta.requiresValue
      ? `${title} ${meta.shortLabel} «${condition.value.trim()}»`
      : `${title}: ${meta.shortLabel}`;
    chips.push({
      key: `condition:${condition.id}`,
      kind: "condition",
      conditionId: condition.id,
      label,
    });
  }

  const objectId = spec.objectId.trim();
  if (objectId) {
    chips.push({
      key: "objectId",
      kind: "objectId",
      label: `ID = ${objectId}`,
    });
  }

  const extraFilter = spec.extraFilter.trim();
  if (spec.scope === "server" && extraFilter) {
    const preview = extraFilter.length > 36 ? `${extraFilter.slice(0, 36)}…` : extraFilter;
    chips.push({
      key: "extraFilter",
      kind: "extraFilter",
      label: `SQL: ${preview}`,
    });
  }

  if (hasCustomRowsLimit(spec)) {
    chips.push({
      key: "rowsLimit",
      kind: "rowsLimit",
      label: `Лимит: ${spec.rowsLimit.toLocaleString("ru-RU")}`,
    });
  }

  return chips;
}

export function removeFilterChip(spec: ViewFilterSpec, chip: FilterChip): ViewFilterSpec {
  const next = cloneViewFilter(spec);
  switch (chip.kind) {
    case "condition":
      next.conditions = next.conditions.filter((item) => item.id !== chip.conditionId);
      break;
    case "objectId":
      next.objectId = "";
      break;
    case "extraFilter":
      next.extraFilter = "";
      break;
    case "rowsLimit":
      next.rowsLimit = VIEW_ROWS_LIMIT;
      break;
  }
  return next;
}

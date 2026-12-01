import type { models } from "as2mca-api";
import { get, writable } from "svelte/store";
import { classViewsGet, viewGridGet, viewRowsGet } from "$lib/api/views";
import {
  buildViewDataQuery,
  cloneViewFilter,
  createEmptyViewFilter,
  hasActiveFilter,
  type ViewFilterSpec,
} from "$lib/components/views/viewFilter";
import { pickDefaultView } from "$lib/components/views/views";

type View = models.View;
type Column = models.Column;
type RowItem = models.RowItem;

export type ClassViewsState = {
  classId: string | null;
  views: View[];
  selectedViewId: string | null;
  columns: Column[];
  rows: RowItem[][];
  baseRows: RowItem[][];
  filter: ViewFilterSpec;
  viewsLoading: boolean;
  gridLoading: boolean;
  viewsError: string;
  gridError: string;
};

const empty: ClassViewsState = {
  classId: null,
  views: [],
  selectedViewId: null,
  columns: [],
  rows: [],
  baseRows: [],
  filter: createEmptyViewFilter(),
  viewsLoading: false,
  gridLoading: false,
  viewsError: "",
  gridError: "",
};

export const classViews = writable<ClassViewsState>(empty);

let viewsGeneration = 0;
let gridGeneration = 0;

export function clearClassViews() {
  viewsGeneration += 1;
  gridGeneration += 1;
  classViews.set({
    ...empty,
    filter: createEmptyViewFilter(),
  });
}

export async function openClassViews(sessionId: string, classId: string) {
  const viewsToken = ++viewsGeneration;
  const gridToken = ++gridGeneration;

  classViews.set({
    ...empty,
    classId,
    filter: createEmptyViewFilter(),
    viewsLoading: true,
  });

  try {
    const views = await classViewsGet(sessionId, classId);
    if (viewsToken !== viewsGeneration) return;

    const selected = pickDefaultView(views);
    classViews.set({
      classId,
      views,
      selectedViewId: selected?.id ?? null,
      columns: [],
      rows: [],
      baseRows: [],
      filter: createEmptyViewFilter(),
      viewsLoading: false,
      gridLoading: Boolean(selected),
      viewsError: "",
      gridError: "",
    });

    if (selected) await loadGrid(sessionId, classId, selected, gridToken);
  } catch (error) {
    if (viewsToken !== viewsGeneration) return;
    classViews.set({
      ...empty,
      classId,
      filter: createEmptyViewFilter(),
      viewsError: error instanceof Error ? error.message : "Не удалось загрузить представления",
    });
  }
}

export async function selectClassView(sessionId: string, viewId: string) {
  const gridToken = ++gridGeneration;
  let classId: string | null = null;
  let view: View | undefined;

  classViews.update((state) => {
    classId = state.classId;
    view = state.views.find((item) => item.id === viewId);
    return {
      ...state,
      selectedViewId: viewId,
      columns: [],
      rows: [],
      baseRows: [],
      filter: createEmptyViewFilter(),
      gridLoading: true,
      gridError: "",
    };
  });

  if (!classId || !view) return;
  await loadGrid(sessionId, classId, view, gridToken);
}

export async function applyViewFilter(sessionId: string, nextFilter: ViewFilterSpec) {
  const state = get(classViews);
  const view = state.views.find((item) => item.id === state.selectedViewId);
  if (!state.classId || !view) return;

  const filter = cloneViewFilter(nextFilter);
  const active = hasActiveFilter(filter);

  if (!active) {
    await resetViewFilter(sessionId);
    return;
  }

  if (filter.scope === "local") {
    if (state.baseRows.length > 0 || !hasActiveFilter(state.filter)) {
      classViews.update((current) => ({
        ...current,
        rows: current.baseRows.length > 0 ? current.baseRows : current.rows,
        filter,
        gridError: "",
      }));
      return;
    }

    const gridToken = ++gridGeneration;
    classViews.update((current) => ({
      ...current,
      filter,
      gridLoading: true,
      gridError: "",
    }));

    try {
      const rows = await viewRowsGet(sessionId, state.classId, view);
      if (gridToken !== gridGeneration) return;
      classViews.update((current) => ({
        ...current,
        rows,
        baseRows: rows,
        filter,
        gridLoading: false,
        gridError: "",
      }));
    } catch (error) {
      if (gridToken !== gridGeneration) return;
      classViews.update((current) => ({
        ...current,
        gridLoading: false,
        gridError:
          error instanceof Error ? error.message : "Не удалось загрузить данные представления",
      }));
    }
    return;
  }

  const gridToken = ++gridGeneration;
  classViews.update((current) => ({
    ...current,
    filter,
    gridLoading: true,
    gridError: "",
  }));

  try {
    const rows = await viewRowsGet(sessionId, state.classId, view, buildViewDataQuery(filter));
    if (gridToken !== gridGeneration) return;
    classViews.update((current) => ({
      ...current,
      rows,
      filter,
      gridLoading: false,
      gridError: "",
    }));
  } catch (error) {
    if (gridToken !== gridGeneration) return;
    classViews.update((current) => ({
      ...current,
      gridLoading: false,
      gridError:
        error instanceof Error ? error.message : "Не удалось применить фильтр представления",
    }));
  }
}

export async function resetViewFilter(sessionId: string) {
  const state = get(classViews);
  const view = state.views.find((item) => item.id === state.selectedViewId);
  const cleared = createEmptyViewFilter(state.filter.scope);

  if (!state.classId || !view) {
    classViews.update((current) => ({
      ...current,
      filter: cleared,
      gridError: "",
    }));
    return;
  }

  if (state.baseRows.length > 0) {
    gridGeneration += 1;
    classViews.update((current) => ({
      ...current,
      rows: current.baseRows,
      filter: cleared,
      gridLoading: false,
      gridError: "",
    }));
    return;
  }

  const gridToken = ++gridGeneration;
  classViews.update((current) => ({
    ...current,
    filter: cleared,
    gridLoading: true,
    gridError: "",
  }));

  try {
    const rows = await viewRowsGet(sessionId, state.classId, view);
    if (gridToken !== gridGeneration) return;
    classViews.update((current) => ({
      ...current,
      rows,
      baseRows: rows,
      filter: cleared,
      gridLoading: false,
      gridError: "",
    }));
  } catch (error) {
    if (gridToken !== gridGeneration) return;
    classViews.update((current) => ({
      ...current,
      gridLoading: false,
      gridError:
        error instanceof Error ? error.message : "Не удалось загрузить данные представления",
    }));
  }
}

async function loadGrid(sessionId: string, classId: string, view: View, gridToken: number) {
  try {
    const { columns, rows } = await viewGridGet(sessionId, classId, view);
    if (gridToken !== gridGeneration) return;
    classViews.update((state) => ({
      ...state,
      columns,
      rows,
      baseRows: rows,
      gridLoading: false,
      gridError: "",
    }));
  } catch (error) {
    if (gridToken !== gridGeneration) return;
    classViews.update((state) => ({
      ...state,
      columns: [],
      rows: [],
      baseRows: [],
      gridLoading: false,
      gridError:
        error instanceof Error ? error.message : "Не удалось загрузить данные представления",
    }));
  }
}

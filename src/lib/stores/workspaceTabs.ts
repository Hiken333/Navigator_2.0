import type { models } from "as2mca-api";
import { derived, get, writable } from "svelte/store";
import type { MethodMetadata } from "$lib/api/operations";
import { cloneControlsStates, upsertControlState } from "$lib/components/views/methods";
import {
  cloneViewFilter,
  createEmptyViewFilter,
  type ViewFilterSpec,
} from "$lib/components/views/viewFilter";
import type { GridColumn, GridRow } from "$lib/components/views/views";
import { isWorkerAbortError, TabWorkerClient } from "$lib/workers/tabWorkerClient";

export type TabPanelMode = "views" | "operations";
export type TabWorkerStatus = "ready" | "busy" | "error";

export type TabOperationsState = {
  methods: models.Method[];
  methodsLoading: boolean;
  methodsError: string;
  selectedMethodId: string | null;
  metadata: MethodMetadata | null;
  metadataLoading: boolean;
  metadataError: string;
  activeFrameId: string | null;
  activeMethodId: string | null;
  lockedObjectId: string | null;
  controlsStates: models.ControlState[];
  running: boolean;
  runError: string;
  lockMessage: string;
  lastResult: models.MethodResult | null;
  debugText: string;
};

export type WorkspaceTabState = {
  id: string;
  threadId: number;
  workerStatus: TabWorkerStatus;
  workerError: string;
  activeTaskCount: number;
  lastDurationMs: number | null;
  lastUsedCache: boolean;
  classId: string | null;
  title: string;
  panelMode: TabPanelMode;
  views: models.View[];
  selectedViewId: string | null;
  columns: GridColumn[];
  rows: GridRow[];
  baseRowCount: number;
  filter: ViewFilterSpec;
  selectedRowObjectId: string | null;
  viewsLoading: boolean;
  gridLoading: boolean;
  viewsError: string;
  gridError: string;
  operations: TabOperationsState;
};

export type WorkspaceTabsStoreState = {
  tabs: WorkspaceTabState[];
  activeTabId: string | null;
};

export type TabViewLayout = {
  scroll: { left: number; top: number };
  columnWidths: Record<string, number>;
};

type TabRuntime = {
  worker: TabWorkerClient;
  sessionId: string;
  openToken: number;
  viewsToken: number;
  gridToken: number;
  methodsToken: number;
  metadataToken: number;
  viewsRequestId: number;
  gridRequestId: number;
  methodsRequestId: number;
  metadataRequestId: number;
};

type SpareWorker = {
  sessionId: string;
  worker: TabWorkerClient;
};

const EMPTY_TITLE = "Новая вкладка";

const runtimes = new Map<string, TabRuntime>();
const layouts = new Map<string, TabViewLayout>();
const fatalErrorHandlers = new Map<number, (message: string) => void>();
let spareWorker: SpareWorker | null = null;
let prewarmHandle: number | null = null;
let prewarmUsesIdle = false;
let nextTabSeq = 1;
let currentSessionId = "";

function createEmptyOperations(): TabOperationsState {
  return {
    methods: [],
    methodsLoading: false,
    methodsError: "",
    selectedMethodId: null,
    metadata: null,
    metadataLoading: false,
    metadataError: "",
    activeFrameId: null,
    activeMethodId: null,
    lockedObjectId: null,
    controlsStates: [],
    running: false,
    runError: "",
    lockMessage: "",
    lastResult: null,
    debugText: "",
  };
}

function createEmptyTab(
  id: string,
  threadId: number,
  classId: string | null,
  title: string,
): WorkspaceTabState {
  return {
    id,
    threadId,
    workerStatus: "ready",
    workerError: "",
    activeTaskCount: 0,
    lastDurationMs: null,
    lastUsedCache: false,
    classId,
    title,
    panelMode: "views",
    views: [],
    selectedViewId: null,
    columns: [],
    rows: [],
    baseRowCount: 0,
    filter: createEmptyViewFilter(),
    selectedRowObjectId: null,
    viewsLoading: false,
    gridLoading: false,
    viewsError: "",
    gridError: "",
    operations: createEmptyOperations(),
  };
}

export const workspaceTabs = writable<WorkspaceTabsStoreState>({
  tabs: [],
  activeTabId: null,
});

export const activeWorkspaceTab = derived(
  workspaceTabs,
  ($state) => $state.tabs.find((tab) => tab.id === $state.activeTabId) ?? null,
);

function layoutKey(tabId: string, viewId: string): string {
  return `${tabId}::${viewId}`;
}

function clearTabLayouts(tabId: string) {
  const prefix = `${tabId}::`;
  for (const key of layouts.keys()) {
    if (key.startsWith(prefix)) layouts.delete(key);
  }
}

export function getTabViewLayout(tabId: string, viewId: string | null): TabViewLayout {
  if (!viewId) return { scroll: { left: 0, top: 0 }, columnWidths: {} };
  return layouts.get(layoutKey(tabId, viewId)) ?? { scroll: { left: 0, top: 0 }, columnWidths: {} };
}

// Stored outside the reactive Svelte store so high-frequency scroll events never re-render tabs.
export function saveTabViewLayout(
  tabId: string,
  viewId: string | null,
  patch: Partial<TabViewLayout>,
) {
  if (!viewId) return;
  const key = layoutKey(tabId, viewId);
  const previous = layouts.get(key) ?? { scroll: { left: 0, top: 0 }, columnWidths: {} };
  layouts.set(key, {
    scroll: patch.scroll ? { ...patch.scroll } : previous.scroll,
    columnWidths: patch.columnWidths ? { ...patch.columnWidths } : previous.columnWidths,
  });
}

function updateTab(tabId: string, updater: (tab: WorkspaceTabState) => WorkspaceTabState) {
  workspaceTabs.update((state) => {
    const index = state.tabs.findIndex((tab) => tab.id === tabId);
    if (index === -1) return state;
    const nextTabs = [...state.tabs];
    nextTabs[index] = updater(state.tabs[index]);
    return { ...state, tabs: nextTabs };
  });
}

function updateTabOperations(
  tabId: string,
  updater: (operations: TabOperationsState) => TabOperationsState,
) {
  updateTab(tabId, (tab) => ({
    ...tab,
    operations: updater(tab.operations),
  }));
}

function beginTask(tabId: string) {
  updateTab(tabId, (tab) => {
    const activeTaskCount = tab.activeTaskCount + 1;
    return {
      ...tab,
      activeTaskCount,
      workerStatus: tab.workerStatus === "error" ? "error" : "busy",
    };
  });
}

function endTask(tabId: string, durationMs?: number, usedCache = false) {
  updateTab(tabId, (tab) => {
    const activeTaskCount = Math.max(0, tab.activeTaskCount - 1);
    return {
      ...tab,
      activeTaskCount,
      workerStatus: tab.workerStatus === "error" ? "error" : activeTaskCount > 0 ? "busy" : "ready",
      lastDurationMs: durationMs ?? tab.lastDurationMs,
      lastUsedCache: durationMs !== undefined ? usedCache : tab.lastUsedCache,
    };
  });
}

function cancelPrewarm() {
  if (prewarmHandle === null) return;
  if (prewarmUsesIdle && typeof cancelIdleCallback === "function") {
    cancelIdleCallback(prewarmHandle);
  } else {
    globalThis.clearTimeout(prewarmHandle);
  }
  prewarmHandle = null;
}

function disposeSpareWorker() {
  cancelPrewarm();
  if (!spareWorker) return;
  const target = spareWorker.worker;
  spareWorker = null;
  fatalErrorHandlers.delete(target.threadId);
  void target.dispose(false);
}

function createManagedWorker(sessionId: string): TabWorkerClient {
  const worker: TabWorkerClient = new TabWorkerClient(sessionId, {
    onFatalError: (message) => {
      const handler = fatalErrorHandlers.get(worker.threadId);
      if (handler) {
        handler(message);
        return;
      }
      if (spareWorker?.worker === worker) {
        spareWorker = null;
        void worker.dispose(false);
      }
    },
  });
  return worker;
}

// Keep one idle initialized worker ready so opening the next tab skips module parse cold start.
function schedulePrewarm(sessionId: string) {
  if (!sessionId || typeof Worker === "undefined") return;
  if (spareWorker?.sessionId === sessionId || prewarmHandle !== null) return;

  const run = () => {
    prewarmHandle = null;
    if (!currentSessionId || currentSessionId !== sessionId || spareWorker) return;
    spareWorker = {
      sessionId,
      worker: createManagedWorker(sessionId),
    };
  };

  if (typeof requestIdleCallback === "function") {
    prewarmUsesIdle = true;
    prewarmHandle = requestIdleCallback(run, { timeout: 1000 });
  } else {
    prewarmUsesIdle = false;
    prewarmHandle = Number(globalThis.setTimeout(run, 150));
  }
}

function spawnTab(sessionId: string, classId: string | null = null, title = EMPTY_TITLE) {
  const id = `tab_${nextTabSeq++}`;
  let worker: TabWorkerClient;
  if (spareWorker && spareWorker.sessionId === sessionId) {
    worker = spareWorker.worker;
    spareWorker = null;
  } else {
    if (spareWorker) disposeSpareWorker();
    worker = createManagedWorker(sessionId);
  }

  fatalErrorHandlers.set(worker.threadId, (message) => {
    updateTab(id, (tab) => ({
      ...tab,
      workerStatus: "error",
      workerError: message,
      activeTaskCount: 0,
      viewsLoading: false,
      gridLoading: false,
      operations: {
        ...tab.operations,
        methodsLoading: false,
        metadataLoading: false,
        running: false,
      },
    }));
  });

  runtimes.set(id, {
    worker,
    sessionId,
    openToken: 0,
    viewsToken: 0,
    gridToken: 0,
    methodsToken: 0,
    metadataToken: 0,
    viewsRequestId: 0,
    gridRequestId: 0,
    methodsRequestId: 0,
    metadataRequestId: 0,
  });

  schedulePrewarm(sessionId);
  return createEmptyTab(id, worker.threadId, classId, title);
}

function shouldUnlockSessionObjects(tabId: string): boolean {
  return !get(workspaceTabs).tabs.some(
    (tab) => tab.id !== tabId && Boolean(tab.operations.lockedObjectId),
  );
}

function disposeTabRuntime(
  tabId: string,
  tab: WorkspaceTabState | undefined,
  unlockObjects = shouldUnlockSessionObjects(tabId),
) {
  const runtime = runtimes.get(tabId);
  runtimes.delete(tabId);
  clearTabLayouts(tabId);
  if (!runtime) return;
  fatalErrorHandlers.delete(runtime.worker.threadId);

  const hasActiveOperation = Boolean(
    tab?.operations.activeFrameId || tab?.operations.lockedObjectId || tab?.operations.running,
  );
  void runtime.worker.dispose(hasActiveOperation, { unlockObjects });
}

function cancelInFlightRequests(runtime: TabRuntime) {
  if (runtime.viewsRequestId > 0) {
    void runtime.worker.cancel(runtime.viewsRequestId);
    runtime.viewsRequestId = 0;
  }
  if (runtime.gridRequestId > 0) {
    void runtime.worker.cancel(runtime.gridRequestId);
    runtime.gridRequestId = 0;
  }
  if (runtime.methodsRequestId > 0) {
    void runtime.worker.cancel(runtime.methodsRequestId);
    runtime.methodsRequestId = 0;
  }
  if (runtime.metadataRequestId > 0) {
    void runtime.worker.cancel(runtime.metadataRequestId);
    runtime.metadataRequestId = 0;
  }
}

export function ensureInitialTab(sessionId: string) {
  currentSessionId = sessionId;
  const state = get(workspaceTabs);
  if (state.tabs.length > 0) {
    for (const runtime of runtimes.values()) {
      if (runtime.sessionId !== sessionId) {
        runtime.sessionId = sessionId;
        void runtime.worker.setSession(sessionId).catch(() => {});
      }
    }
    if (spareWorker && spareWorker.sessionId !== sessionId) {
      spareWorker.sessionId = sessionId;
      void spareWorker.worker.setSession(sessionId).catch(() => {});
    }
    schedulePrewarm(sessionId);
    return;
  }
  const tab = spawnTab(sessionId);
  workspaceTabs.set({
    tabs: [tab],
    activeTabId: tab.id,
  });
}

export function syncTabsSession(sessionId: string | null) {
  if (!sessionId) {
    terminateAllTabs();
    return;
  }
  currentSessionId = sessionId;
  for (const runtime of runtimes.values()) {
    if (runtime.sessionId !== sessionId) {
      runtime.sessionId = sessionId;
      void runtime.worker.setSession(sessionId).catch(() => {});
    }
  }
  if (spareWorker && spareWorker.sessionId !== sessionId) {
    spareWorker.sessionId = sessionId;
    void spareWorker.worker.setSession(sessionId).catch(() => {});
  }
  schedulePrewarm(sessionId);
}

export function createTab(options?: {
  sessionId?: string;
  classId?: string;
  title?: string;
  activate?: boolean;
}): string {
  const sessionId = options?.sessionId ?? currentSessionId;
  if (options?.sessionId) currentSessionId = options.sessionId;
  const activate = options?.activate ?? true;
  const tab = spawnTab(sessionId, options?.classId ?? null, options?.title ?? EMPTY_TITLE);

  workspaceTabs.update((state) => ({
    tabs: [...state.tabs, tab],
    activeTabId: activate ? tab.id : (state.activeTabId ?? tab.id),
  }));

  if (options?.classId && sessionId) {
    void openClassInTab(sessionId, tab.id, options.classId, options.title ?? options.classId);
  }
  return tab.id;
}

export function activateTab(tabId: string) {
  workspaceTabs.update((state) => {
    if (!state.tabs.some((tab) => tab.id === tabId)) return state;
    return { ...state, activeTabId: tabId };
  });
}

export function closeTab(tabId: string) {
  const state = get(workspaceTabs);
  const index = state.tabs.findIndex((tab) => tab.id === tabId);
  if (index === -1) return;

  const closing = state.tabs[index];
  disposeTabRuntime(tabId, closing);

  const remaining = state.tabs.filter((tab) => tab.id !== tabId);
  if (remaining.length === 0) {
    const fresh = spawnTab(currentSessionId);
    workspaceTabs.set({
      tabs: [fresh],
      activeTabId: fresh.id,
    });
    return;
  }

  let nextActiveId = state.activeTabId;
  if (state.activeTabId === tabId) {
    const fallback = remaining[index] ?? remaining[index - 1] ?? remaining[0];
    nextActiveId = fallback?.id ?? null;
  }

  workspaceTabs.set({
    tabs: remaining,
    activeTabId: nextActiveId,
  });
}

export function terminateAllTabs() {
  const state = get(workspaceTabs);
  const unlockTabId =
    state.tabs.find((tab) => Boolean(tab.operations.lockedObjectId))?.id ??
    state.tabs.find((tab) => tab.operations.running)?.id ??
    null;
  for (const tab of state.tabs) {
    disposeTabRuntime(tab.id, tab, tab.id === unlockTabId);
  }
  disposeSpareWorker();
  for (const [id, runtime] of runtimes.entries()) {
    runtimes.delete(id);
    fatalErrorHandlers.delete(runtime.worker.threadId);
    void runtime.worker.dispose(false);
  }
  fatalErrorHandlers.clear();
  layouts.clear();
  currentSessionId = "";
  workspaceTabs.set({
    tabs: [],
    activeTabId: null,
  });
}

export function openClassInNewTab(sessionId: string, classId: string, title: string): string {
  return createTab({ sessionId, classId, title, activate: true });
}

export async function openClassInTab(
  sessionId: string,
  tabId: string,
  classId: string,
  title: string,
) {
  currentSessionId = sessionId;
  const runtime = runtimes.get(tabId);
  if (!runtime) return;

  const openToken = ++runtime.openToken;
  if (runtime.sessionId !== sessionId) {
    await runtime.worker.setSession(sessionId).catch(() => {});
    if (openToken !== runtime.openToken || runtimes.get(tabId) !== runtime) return;
    runtime.sessionId = sessionId;
  }

  const prevTab = get(workspaceTabs).tabs.find((tab) => tab.id === tabId);
  if (prevTab?.operations.activeFrameId || prevTab?.operations.lockedObjectId) {
    void runtime.worker
      .endMethod({ unlockObjects: shouldUnlockSessionObjects(tabId) })
      .promise.catch(() => {});
  }

  cancelInFlightRequests(runtime);
  clearTabLayouts(tabId);

  const viewsToken = ++runtime.viewsToken;
  const gridToken = ++runtime.gridToken;
  runtime.methodsToken += 1;
  runtime.metadataToken += 1;

  updateTab(tabId, (tab) => ({
    ...tab,
    classId,
    title,
    workerStatus: tab.workerStatus === "error" ? "ready" : tab.workerStatus,
    workerError: "",
    views: [],
    selectedViewId: null,
    columns: [],
    rows: [],
    baseRowCount: 0,
    filter: createEmptyViewFilter(),
    selectedRowObjectId: null,
    viewsLoading: true,
    gridLoading: false,
    viewsError: "",
    gridError: "",
    operations: createEmptyOperations(),
  }));

  const loadViews = async () => {
    beginTask(tabId);
    const call = runtime.worker.loadClassViews(classId);
    runtime.viewsRequestId = call.requestId;
    try {
      const result = await call.promise;
      if (viewsToken !== runtime.viewsToken) {
        endTask(tabId);
        return;
      }
      runtime.viewsRequestId = 0;
      endTask(tabId, result.durationMs, false);

      updateTab(tabId, (tab) => ({
        ...tab,
        views: result.views,
        selectedViewId: result.selectedViewId,
        viewsLoading: false,
        gridLoading: Boolean(result.selectedViewId),
        viewsError: "",
      }));

      if (result.selectedViewId) {
        await loadGrid(tabId, classId, result.selectedViewId, gridToken);
      }
    } catch (error) {
      endTask(tabId);
      if (viewsToken !== runtime.viewsToken || isWorkerAbortError(error)) return;
      runtime.viewsRequestId = 0;
      updateTab(tabId, (tab) => ({
        ...tab,
        viewsLoading: false,
        gridLoading: false,
        viewsError: error instanceof Error ? error.message : "Не удалось загрузить представления",
      }));
    }
  };

  await loadViews();
}

export async function selectTabView(tabId: string, viewId: string) {
  const runtime = runtimes.get(tabId);
  const tab = get(workspaceTabs).tabs.find((item) => item.id === tabId);
  if (!runtime || !tab?.classId) return;

  if (runtime.gridRequestId > 0) {
    void runtime.worker.cancel(runtime.gridRequestId);
    runtime.gridRequestId = 0;
  }

  const gridToken = ++runtime.gridToken;
  updateTab(tabId, (current) => ({
    ...current,
    selectedViewId: viewId,
    columns: [],
    rows: [],
    baseRowCount: 0,
    filter: createEmptyViewFilter(),
    selectedRowObjectId: null,
    gridLoading: true,
    gridError: "",
  }));

  await loadGrid(tabId, tab.classId, viewId, gridToken);
}

export async function refreshTabView(tabId: string) {
  const tab = get(workspaceTabs).tabs.find((item) => item.id === tabId);
  if (!tab?.classId || !tab.selectedViewId) return;
  await selectTabView(tabId, tab.selectedViewId);
}

export async function applyTabFilter(tabId: string, nextFilter: ViewFilterSpec) {
  const runtime = runtimes.get(tabId);
  const tab = get(workspaceTabs).tabs.find((item) => item.id === tabId);
  if (!runtime || !tab?.classId || !tab.selectedViewId) return;

  if (runtime.gridRequestId > 0) {
    void runtime.worker.cancel(runtime.gridRequestId);
    runtime.gridRequestId = 0;
  }

  const filter = cloneViewFilter(nextFilter);
  const gridToken = ++runtime.gridToken;
  updateTab(tabId, (current) => ({
    ...current,
    filter,
    gridLoading: true,
    gridError: "",
  }));

  beginTask(tabId);
  const call = runtime.worker.applyViewFilter(filter);
  runtime.gridRequestId = call.requestId;

  try {
    const result = await call.promise;
    if (gridToken !== runtime.gridToken) {
      endTask(tabId);
      return;
    }
    runtime.gridRequestId = 0;
    endTask(tabId, result.durationMs, result.usedCache);
    updateTab(tabId, (current) => ({
      ...current,
      columns: result.columns,
      rows: result.rows,
      baseRowCount: result.baseRowCount,
      filter: result.filter,
      gridLoading: false,
      gridError: "",
    }));
  } catch (error) {
    endTask(tabId);
    if (gridToken !== runtime.gridToken || isWorkerAbortError(error)) return;
    runtime.gridRequestId = 0;
    updateTab(tabId, (current) => ({
      ...current,
      gridLoading: false,
      gridError:
        error instanceof Error ? error.message : "Не удалось применить фильтр представления",
    }));
  }
}

export async function resetTabFilter(tabId: string) {
  const runtime = runtimes.get(tabId);
  const tab = get(workspaceTabs).tabs.find((item) => item.id === tabId);
  if (!runtime || !tab?.classId || !tab.selectedViewId) return;

  if (runtime.gridRequestId > 0) {
    void runtime.worker.cancel(runtime.gridRequestId);
    runtime.gridRequestId = 0;
  }

  const gridToken = ++runtime.gridToken;
  updateTab(tabId, (current) => ({
    ...current,
    gridLoading: true,
    gridError: "",
  }));

  beginTask(tabId);
  const call = runtime.worker.resetViewFilter();
  runtime.gridRequestId = call.requestId;

  try {
    const result = await call.promise;
    if (gridToken !== runtime.gridToken) {
      endTask(tabId);
      return;
    }
    runtime.gridRequestId = 0;
    endTask(tabId, result.durationMs, result.usedCache);
    updateTab(tabId, (current) => ({
      ...current,
      columns: result.columns,
      rows: result.rows,
      baseRowCount: result.baseRowCount,
      filter: result.filter,
      gridLoading: false,
      gridError: "",
    }));
  } catch (error) {
    endTask(tabId);
    if (gridToken !== runtime.gridToken || isWorkerAbortError(error)) return;
    runtime.gridRequestId = 0;
    updateTab(tabId, (current) => ({
      ...current,
      gridLoading: false,
      gridError:
        error instanceof Error ? error.message : "Не удалось загрузить данные представления",
    }));
  }
}

export function cancelTabGridRequest(tabId: string) {
  const runtime = runtimes.get(tabId);
  if (!runtime || runtime.gridRequestId <= 0) return;
  const targetId = runtime.gridRequestId;
  runtime.gridRequestId = 0;
  runtime.gridToken += 1;
  void runtime.worker.cancel(targetId);
  updateTab(tabId, (current) => ({
    ...current,
    gridLoading: false,
    gridError: "Загрузка отменена",
  }));
}

export function setTabPanelMode(tabId: string, panelMode: TabPanelMode) {
  updateTab(tabId, (tab) => ({ ...tab, panelMode }));
}

export function selectTabRow(tabId: string, objectId: string | null) {
  updateTab(tabId, (tab) => ({
    ...tab,
    selectedRowObjectId: tab.selectedRowObjectId === objectId ? null : objectId,
  }));
}

export async function selectTabMethod(tabId: string, methodId: string) {
  const runtime = runtimes.get(tabId);
  if (!runtime) return;

  if (runtime.metadataRequestId > 0) {
    void runtime.worker.cancel(runtime.metadataRequestId);
    runtime.metadataRequestId = 0;
  }

  const metadataToken = ++runtime.metadataToken;
  updateTabOperations(tabId, (ops) => ({
    ...ops,
    selectedMethodId: methodId,
    metadata: null,
    metadataLoading: true,
    metadataError: "",
    runError: "",
    lastResult: null,
  }));

  beginTask(tabId);
  const call = runtime.worker.loadMethodMetadata(methodId);
  runtime.metadataRequestId = call.requestId;

  try {
    const result = await call.promise;
    if (metadataToken !== runtime.metadataToken) {
      endTask(tabId);
      return;
    }
    runtime.metadataRequestId = 0;
    endTask(tabId, result.durationMs, false);
    updateTabOperations(tabId, (ops) => ({
      ...ops,
      metadata: result.metadata,
      metadataLoading: false,
      metadataError: "",
    }));
  } catch (error) {
    endTask(tabId);
    if (metadataToken !== runtime.metadataToken || isWorkerAbortError(error)) return;
    runtime.metadataRequestId = 0;
    updateTabOperations(tabId, (ops) => ({
      ...ops,
      metadataLoading: false,
      metadataError:
        error instanceof Error ? error.message : "Не удалось загрузить описание операции",
    }));
  }
}

export async function beginTabMethod(
  tabId: string,
  methodId: string,
  options?: { lockObject?: boolean; readOnly?: boolean },
) {
  const runtime = runtimes.get(tabId);
  const tab = get(workspaceTabs).tabs.find((item) => item.id === tabId);
  if (!runtime || !tab) return;

  updateTabOperations(tabId, (ops) => ({
    ...ops,
    selectedMethodId: methodId,
    running: true,
    runError: "",
    lockMessage: "",
    lastResult: null,
    debugText: "",
  }));

  beginTask(tabId);
  try {
    const result = await runtime.worker.beginMethod(methodId, {
      objectId: tab.selectedRowObjectId ?? undefined,
      lockObject: options?.lockObject,
      readOnly: options?.readOnly,
      unlockPrevious: shouldUnlockSessionObjects(tabId),
    }).promise;
    endTask(tabId, result.durationMs, false);
    updateTabOperations(tabId, (ops) => ({
      ...ops,
      running: false,
      activeFrameId: result.frameId,
      activeMethodId: result.methodId,
      lockedObjectId: result.lockedObjectId,
      lockMessage: result.lockMessage ?? "",
      controlsStates: cloneControlsStates(result.validation.controlsStates),
      debugText: result.validation.debugText ?? "",
      runError: "",
    }));
  } catch (error) {
    endTask(tabId);
    if (isWorkerAbortError(error)) return;
    updateTabOperations(tabId, (ops) => ({
      ...ops,
      running: false,
      activeFrameId: null,
      activeMethodId: null,
      lockedObjectId: null,
      runError: error instanceof Error ? error.message : "Не удалось запустить операцию",
    }));
  }
}

export async function validateTabMethod(
  tabId: string,
  controlsStates: models.ControlState[],
  info?: string,
) {
  const runtime = runtimes.get(tabId);
  if (!runtime) return;

  updateTabOperations(tabId, (ops) => ({
    ...ops,
    controlsStates: cloneControlsStates(controlsStates),
    running: true,
    runError: "",
  }));

  beginTask(tabId);
  try {
    const result = await runtime.worker.validateMethod(controlsStates, info).promise;
    endTask(tabId, result.durationMs, false);
    updateTabOperations(tabId, (ops) => ({
      ...ops,
      running: false,
      controlsStates: cloneControlsStates(result.validation.controlsStates),
      debugText: result.validation.debugText ?? ops.debugText,
      runError: "",
    }));
  } catch (error) {
    endTask(tabId);
    if (isWorkerAbortError(error)) return;
    updateTabOperations(tabId, (ops) => ({
      ...ops,
      running: false,
      runError: error instanceof Error ? error.message : "Не удалось проверить параметры операции",
    }));
  }
}

export async function executeTabMethod(tabId: string, controlsStates: models.ControlState[]) {
  const runtime = runtimes.get(tabId);
  if (!runtime) return;

  updateTabOperations(tabId, (ops) => ({
    ...ops,
    controlsStates: cloneControlsStates(controlsStates),
    running: true,
    runError: "",
    lastResult: null,
  }));

  beginTask(tabId);
  try {
    const result = await runtime.worker.executeMethod(controlsStates).promise;
    endTask(tabId, result.durationMs, false);
    updateTabOperations(tabId, (ops) => ({
      ...ops,
      running: false,
      controlsStates: cloneControlsStates(result.result.controlsStates),
      lastResult: result.result,
      runError: "",
    }));
  } catch (error) {
    endTask(tabId);
    if (isWorkerAbortError(error)) return;
    updateTabOperations(tabId, (ops) => ({
      ...ops,
      running: false,
      runError: error instanceof Error ? error.message : "Не удалось выполнить операцию",
    }));
  }
}

export async function endTabMethod(tabId: string) {
  const runtime = runtimes.get(tabId);
  if (!runtime) return;

  updateTabOperations(tabId, (ops) => ({
    ...ops,
    running: true,
    runError: "",
  }));

  beginTask(tabId);
  try {
    const result = await runtime.worker.endMethod({
      unlockObjects: shouldUnlockSessionObjects(tabId),
    }).promise;
    endTask(tabId, result.durationMs, false);
    updateTabOperations(tabId, (ops) => ({
      ...ops,
      running: false,
      activeFrameId: null,
      activeMethodId: null,
      lockedObjectId: null,
      controlsStates: [],
      lockMessage: "",
      debugText: "",
    }));
  } catch (error) {
    endTask(tabId);
    if (isWorkerAbortError(error)) return;
    updateTabOperations(tabId, (ops) => ({
      ...ops,
      running: false,
      activeFrameId: null,
      activeMethodId: null,
      lockedObjectId: null,
      runError: error instanceof Error ? error.message : "Не удалось закрыть форму операции",
    }));
  }
}

export function updateTabControlValue(tabId: string, controlId: string, value: string) {
  updateTabOperations(tabId, (ops) => ({
    ...ops,
    controlsStates: upsertControlState(ops.controlsStates, controlId, value),
  }));
}

async function loadGrid(tabId: string, classId: string, viewId: string, gridToken: number) {
  const runtime = runtimes.get(tabId);
  if (!runtime) return;

  beginTask(tabId);
  const call = runtime.worker.loadViewGrid(classId, viewId);
  runtime.gridRequestId = call.requestId;

  try {
    const result = await call.promise;
    if (gridToken !== runtime.gridToken) {
      endTask(tabId);
      return;
    }
    runtime.gridRequestId = 0;
    endTask(tabId, result.durationMs, result.usedCache);
    updateTab(tabId, (tab) => ({
      ...tab,
      columns: result.columns,
      rows: result.rows,
      baseRowCount: result.baseRowCount,
      filter: result.filter,
      gridLoading: false,
      gridError: "",
    }));
  } catch (error) {
    endTask(tabId);
    if (gridToken !== runtime.gridToken || isWorkerAbortError(error)) return;
    runtime.gridRequestId = 0;
    updateTab(tabId, (tab) => ({
      ...tab,
      columns: [],
      rows: [],
      baseRowCount: 0,
      gridLoading: false,
      gridError:
        error instanceof Error ? error.message : "Не удалось загрузить данные представления",
    }));
  }
}

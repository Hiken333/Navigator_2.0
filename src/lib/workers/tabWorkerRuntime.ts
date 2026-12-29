import { ApiError, HttpError, type Client, type models } from "as2mca-api";
import { createApiClient } from "$lib/api/client";
import { isAbortError } from "$lib/api/errors";
import {
  classMethodsGet,
  methodBegin,
  methodEnd,
  methodExecute,
  methodMetadataGet,
  methodValidate,
  methodValidateDefault,
  objectsLock,
  objectsUnlock,
} from "$lib/api/operations";
import { classViewsGet, viewGridGet, viewRowsGet } from "$lib/api/views";
import {
  buildViewDataQuery,
  cloneViewFilter,
  createEmptyViewFilter,
  filterGridRowsLocally,
  hasActiveFilter,
  type ViewFilterSpec,
} from "$lib/components/views/viewFilter";
import {
  gridRows,
  pickDefaultView,
  resolveGridColumns,
  type GridColumn,
  type GridRow,
} from "$lib/components/views/views";
import type {
  GridPayload,
  TabWorkerCommand,
  TabWorkerEnvelope,
  TabWorkerError,
  TabWorkerRequestMap,
  TabWorkerResponse,
} from "./tabProtocol";

export type TabWorkerClientFactory = (baseUrl: string, signal?: AbortSignal) => Client;

function nowMs(): number {
  return typeof performance !== "undefined" ? performance.now() : Date.now();
}

function elapsedMs(startedAt: number): number {
  return Math.max(0, Math.round(nowMs() - startedAt));
}

function classifyError(error: unknown): TabWorkerError {
  if (isAbortError(error)) {
    return { code: "aborted", message: "Запрос отменён" };
  }
  const cause = error instanceof Error ? error.cause : undefined;
  if (error instanceof ApiError || cause instanceof ApiError) {
    return {
      code: "api",
      message: error instanceof Error ? error.message : "Ошибка API",
    };
  }
  if (error instanceof HttpError || cause instanceof HttpError) {
    return {
      code: "network",
      message: error instanceof Error ? error.message : "Не удалось связаться с сервером",
    };
  }
  if (error instanceof Error && error.message === "SESSION_INVALID") {
    return { code: "session", message: "Сессия недействительна" };
  }
  return {
    code: "unknown",
    message: error instanceof Error ? error.message : "Неизвестная ошибка потока",
  };
}

export function createTabWorkerRuntime(
  postResponse: (response: TabWorkerResponse) => void,
  clientFactory: TabWorkerClientFactory = createApiClient,
) {
  let baseUrl = "";
  let sessionId = "";

  let currentClassId: string | null = null;
  let views: models.View[] = [];
  let currentView: models.View | null = null;
  let rawColumns: models.Column[] = [];
  let rawBaseRows: models.RowItem[][] = [];
  let rawRows: models.RowItem[][] = [];
  let baseGridRows: GridRow[] = [];
  let currentFilter: ViewFilterSpec = createEmptyViewFilter();

  let methods: models.Method[] = [];
  let activeFrameId: string | null = null;
  let activeMethodId: string | null = null;
  let lockedObjectId: string | null = null;

  const inFlight = new Map<number, AbortController>();

  function requireSession(): string {
    if (!baseUrl) {
      throw new Error("Поток вкладки не инициализирован");
    }
    if (!sessionId) {
      throw new Error("SESSION_INVALID");
    }
    return sessionId;
  }

  function clearViewCache() {
    currentView = null;
    rawColumns = [];
    rawBaseRows = [];
    rawRows = [];
    baseGridRows = [];
    currentFilter = createEmptyViewFilter();
  }

  function abortRequest(requestId: number): boolean {
    const controller = inFlight.get(requestId);
    if (!controller) return false;
    controller.abort();
    inFlight.delete(requestId);
    return true;
  }

  function abortAllRequests() {
    for (const controller of inFlight.values()) {
      controller.abort();
    }
    inFlight.clear();
  }

  function buildGridPayload(
    classId: string,
    viewId: string,
    columns: GridColumn[],
    rows: GridRow[],
    filter: ViewFilterSpec,
    usedCache: boolean,
    startedAt: number,
  ): GridPayload {
    return {
      classId,
      viewId,
      columns,
      rows,
      baseRowCount: rawBaseRows.length,
      filter: cloneViewFilter(filter),
      usedCache,
      durationMs: elapsedMs(startedAt),
    };
  }

  function computeColumns(): GridColumn[] {
    const schemaRows = rawRows.length > 0 ? rawRows : rawBaseRows;
    return resolveGridColumns(rawColumns, schemaRows);
  }

  async function releaseActiveOperation(apiClient: Client, unlockObjects = true): Promise<boolean> {
    const frameId = activeFrameId;
    const hasLock = lockedObjectId !== null;
    const activeSession = sessionId;

    activeFrameId = null;
    activeMethodId = null;
    lockedObjectId = null;

    if (!activeSession || (!frameId && !hasLock)) {
      return false;
    }

    if (frameId) {
      try {
        await methodEnd(activeSession, frameId, apiClient);
      } catch (error) {
        if (isAbortError(error)) throw error;
      }
    }

    // Multiple tabs share one 2MCA sessionId, so only unlock when no other tab holds a lock.
    if (hasLock && unlockObjects) {
      try {
        await objectsUnlock(activeSession, false, apiClient);
      } catch (error) {
        if (isAbortError(error)) throw error;
      }
    }

    return true;
  }

  async function execute<K extends TabWorkerCommand>(
    command: K,
    payload: TabWorkerRequestMap[K]["input"],
    signal: AbortSignal,
  ): Promise<TabWorkerRequestMap[K]["output"]> {
    const apiClient = clientFactory(baseUrl || "http://127.0.0.1:8080/", signal);

    switch (command) {
      case "init": {
        const input = payload as TabWorkerRequestMap["init"]["input"];
        baseUrl = input.baseUrl;
        sessionId = input.sessionId;
        return { ready: true } as TabWorkerRequestMap[K]["output"];
      }
      case "setSession": {
        const input = payload as TabWorkerRequestMap["setSession"]["input"];
        sessionId = input.sessionId;
        return { updated: true } as TabWorkerRequestMap[K]["output"];
      }
      case "cancel": {
        const input = payload as TabWorkerRequestMap["cancel"]["input"];
        return {
          cancelled: abortRequest(input.targetRequestId),
        } as TabWorkerRequestMap[K]["output"];
      }
      case "loadClassViews": {
        const sid = requireSession();
        const input = payload as TabWorkerRequestMap["loadClassViews"]["input"];
        const startedAt = nowMs();

        if (currentClassId !== input.classId) {
          currentClassId = input.classId;
          views = [];
          methods = [];
          clearViewCache();
        }

        const loadedViews = await classViewsGet(sid, input.classId, apiClient);
        if (signal.aborted) throw new DOMException("Aborted", "AbortError");
        if (currentClassId !== input.classId) {
          throw new DOMException("Aborted", "AbortError");
        }

        views = loadedViews;
        const selected = pickDefaultView(loadedViews);
        return {
          classId: input.classId,
          views: loadedViews,
          selectedViewId: selected?.id ?? null,
          durationMs: elapsedMs(startedAt),
        } as TabWorkerRequestMap[K]["output"];
      }
      case "loadViewGrid": {
        const sid = requireSession();
        const input = payload as TabWorkerRequestMap["loadViewGrid"]["input"];
        const startedAt = nowMs();
        const view = views.find((item) => item.id === input.viewId);
        if (!view) {
          throw new Error("Представление не найдено в текущем классе");
        }

        const { columns, rows } = await viewGridGet(sid, input.classId, view, undefined, apiClient);
        if (signal.aborted) throw new DOMException("Aborted", "AbortError");
        if (currentClassId !== input.classId) {
          throw new DOMException("Aborted", "AbortError");
        }

        currentView = view;
        rawColumns = columns;
        rawBaseRows = rows;
        rawRows = rows;
        currentFilter = createEmptyViewFilter();

        const resolvedColumns = resolveGridColumns(columns, rows);
        const mappedRows = gridRows(resolvedColumns, rows);
        baseGridRows = mappedRows;

        return buildGridPayload(
          input.classId,
          view.id,
          resolvedColumns,
          mappedRows,
          currentFilter,
          false,
          startedAt,
        ) as TabWorkerRequestMap[K]["output"];
      }
      case "applyViewFilter": {
        const sid = requireSession();
        const input = payload as TabWorkerRequestMap["applyViewFilter"]["input"];
        const startedAt = nowMs();

        if (!currentClassId || !currentView) {
          throw new Error("Представление не выбрано");
        }

        const nextFilter = cloneViewFilter(input.filter);
        if (!hasActiveFilter(nextFilter)) {
          return execute("resetViewFilter", {}, signal) as Promise<
            TabWorkerRequestMap[K]["output"]
          >;
        }

        if (nextFilter.scope === "local") {
          // Filter directly against cached base rows inside the worker thread so large
          // datasets never cross postMessage back and forth on filter edits.
          if (rawBaseRows.length === 0 && hasActiveFilter(currentFilter)) {
            const loadedRows = await viewRowsGet(
              sid,
              currentClassId,
              currentView,
              undefined,
              apiClient,
            );
            if (signal.aborted) throw new DOMException("Aborted", "AbortError");
            rawBaseRows = loadedRows;
            rawRows = loadedRows;
            const columns = resolveGridColumns(rawColumns, loadedRows);
            baseGridRows = gridRows(columns, loadedRows);
          }

          currentFilter = nextFilter;
          rawRows = rawBaseRows;
          const columns = computeColumns();
          const sourceRows =
            baseGridRows.length > 0 ? baseGridRows : gridRows(columns, rawBaseRows);
          const filteredRows = filterGridRowsLocally(sourceRows, columns, nextFilter);
          return buildGridPayload(
            currentClassId,
            currentView.id,
            columns,
            filteredRows,
            nextFilter,
            true,
            startedAt,
          ) as TabWorkerRequestMap[K]["output"];
        }

        const query = buildViewDataQuery(nextFilter);
        const serverRows = await viewRowsGet(sid, currentClassId, currentView, query, apiClient);
        if (signal.aborted) throw new DOMException("Aborted", "AbortError");

        rawRows = serverRows;
        currentFilter = nextFilter;
        const columns = computeColumns();
        const mappedRows = gridRows(columns, serverRows);
        return buildGridPayload(
          currentClassId,
          currentView.id,
          columns,
          mappedRows,
          nextFilter,
          false,
          startedAt,
        ) as TabWorkerRequestMap[K]["output"];
      }
      case "resetViewFilter": {
        const sid = requireSession();
        const startedAt = nowMs();

        if (!currentClassId || !currentView) {
          throw new Error("Представление не выбрано");
        }

        const cleared = createEmptyViewFilter(currentFilter.scope);
        if (rawBaseRows.length > 0) {
          rawRows = rawBaseRows;
          currentFilter = cleared;
          const columns = computeColumns();
          const rows = baseGridRows.length > 0 ? baseGridRows : gridRows(columns, rawBaseRows);
          return buildGridPayload(
            currentClassId,
            currentView.id,
            columns,
            rows,
            cleared,
            true,
            startedAt,
          ) as TabWorkerRequestMap[K]["output"];
        }

        const serverRows = await viewRowsGet(
          sid,
          currentClassId,
          currentView,
          undefined,
          apiClient,
        );
        if (signal.aborted) throw new DOMException("Aborted", "AbortError");

        rawBaseRows = serverRows;
        rawRows = serverRows;
        currentFilter = cleared;
        const columns = resolveGridColumns(rawColumns, serverRows);
        const mappedRows = gridRows(columns, serverRows);
        baseGridRows = mappedRows;
        return buildGridPayload(
          currentClassId,
          currentView.id,
          columns,
          mappedRows,
          cleared,
          false,
          startedAt,
        ) as TabWorkerRequestMap[K]["output"];
      }
      case "loadClassMethods": {
        const sid = requireSession();
        const input = payload as TabWorkerRequestMap["loadClassMethods"]["input"];
        const startedAt = nowMs();
        const loadedMethods = await classMethodsGet(sid, input.classId, apiClient);
        if (signal.aborted) throw new DOMException("Aborted", "AbortError");
        if (currentClassId === input.classId || currentClassId === null) {
          currentClassId = input.classId;
          methods = loadedMethods;
        }
        return {
          classId: input.classId,
          methods: loadedMethods,
          durationMs: elapsedMs(startedAt),
        } as TabWorkerRequestMap[K]["output"];
      }
      case "loadMethodMetadata": {
        const sid = requireSession();
        const input = payload as TabWorkerRequestMap["loadMethodMetadata"]["input"];
        const startedAt = nowMs();
        const method = methods.find((item) => item.id === input.methodId);
        if (!method) {
          throw new Error("Операция не найдена в текущем классе");
        }
        const metadata = await methodMetadataGet(sid, method, apiClient);
        if (signal.aborted) throw new DOMException("Aborted", "AbortError");
        return {
          methodId: method.id,
          metadata,
          durationMs: elapsedMs(startedAt),
        } as TabWorkerRequestMap[K]["output"];
      }
      case "beginMethod": {
        const sid = requireSession();
        const input = payload as TabWorkerRequestMap["beginMethod"]["input"];
        const startedAt = nowMs();

        if (!currentClassId) {
          throw new Error("Класс не выбран");
        }

        if (activeFrameId || lockedObjectId) {
          await releaseActiveOperation(apiClient, input.unlockPrevious ?? true);
        }

        let lockMessage: string | undefined;
        let currentLockId: string | null = null;
        if (input.lockObject && input.objectId) {
          lockMessage = await objectsLock(
            sid,
            [{ id: input.objectId, classId: currentClassId }],
            apiClient,
          );
          if (lockMessage) {
            throw new Error(lockMessage);
          }
          currentLockId = input.objectId;
          lockedObjectId = currentLockId;
        }

        let frameId: string | null = null;
        try {
          frameId = (await methodBegin(sid, input.methodId, apiClient)) ?? null;
          activeFrameId = frameId;
          activeMethodId = input.methodId;

          const validation = await methodValidateDefault(
            sid,
            {
              methodId: input.methodId,
              classId: currentClassId,
              objectId: input.objectId ? [input.objectId] : undefined,
              readOnly: input.readOnly ?? false,
            },
            apiClient,
          );

          return {
            methodId: input.methodId,
            frameId,
            lockedObjectId: currentLockId,
            lockMessage,
            validation,
            durationMs: elapsedMs(startedAt),
          } as TabWorkerRequestMap[K]["output"];
        } catch (error) {
          await releaseActiveOperation(clientFactory(baseUrl), input.unlockPrevious ?? true);
          throw error;
        }
      }
      case "validateMethod": {
        const sid = requireSession();
        const input = payload as TabWorkerRequestMap["validateMethod"]["input"];
        const startedAt = nowMs();
        if (!activeMethodId) {
          throw new Error("Нет активной операции для проверки");
        }

        const validation = await methodValidate(
          sid,
          {
            methodId: activeMethodId,
            controlsStates: input.controlsStates,
            info: input.info ?? "",
            doCommit: input.doCommit ?? true,
          },
          apiClient,
        );
        return {
          validation,
          durationMs: elapsedMs(startedAt),
        } as TabWorkerRequestMap[K]["output"];
      }
      case "executeMethod": {
        const sid = requireSession();
        const input = payload as TabWorkerRequestMap["executeMethod"]["input"];
        const startedAt = nowMs();
        if (!activeMethodId) {
          throw new Error("Нет активной операции для выполнения");
        }

        const result = await methodExecute(
          sid,
          {
            methodId: activeMethodId,
            controlsStates: input.controlsStates,
            doCommit: input.doCommit ?? true,
          },
          apiClient,
        );
        return {
          result,
          durationMs: elapsedMs(startedAt),
        } as TabWorkerRequestMap[K]["output"];
      }
      case "endMethod": {
        const input = payload as TabWorkerRequestMap["endMethod"]["input"];
        const startedAt = nowMs();
        const ended = await releaseActiveOperation(apiClient, input.unlockObjects ?? true);
        return { ended, durationMs: elapsedMs(startedAt) } as TabWorkerRequestMap[K]["output"];
      }
      case "dispose": {
        const input = payload as TabWorkerRequestMap["dispose"]["input"];
        abortAllRequests();
        await releaseActiveOperation(
          clientFactory(baseUrl || "http://127.0.0.1:8080/"),
          input.unlockObjects ?? true,
        );
        return { disposed: true } as TabWorkerRequestMap[K]["output"];
      }
    }
  }

  async function handleMessage(envelope: TabWorkerEnvelope): Promise<void> {
    const controller = new AbortController();
    const trackCancellation = envelope.command !== "cancel" && envelope.command !== "dispose";
    if (trackCancellation) {
      inFlight.set(envelope.id, controller);
    }

    try {
      const result = await execute(envelope.command, envelope.payload, controller.signal);
      postResponse({ kind: "result", id: envelope.id, payload: result });
    } catch (error) {
      postResponse({ kind: "error", id: envelope.id, error: classifyError(error) });
    } finally {
      if (trackCancellation) {
        inFlight.delete(envelope.id);
      }
    }
  }

  return { handleMessage };
}

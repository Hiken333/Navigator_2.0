import type { models } from "as2mca-api";
import { resolveApiBaseUrl } from "$lib/api/client";
import { cloneControlsStates } from "$lib/components/views/methods";
import { cloneViewFilter, type ViewFilterSpec } from "$lib/components/views/viewFilter";
import type {
  TabWorkerCommand,
  TabWorkerEnvelope,
  TabWorkerError,
  TabWorkerRequestMap,
  TabWorkerResponse,
} from "./tabProtocol";

const DISPOSE_TIMEOUT_MS = 1500;

export class TabWorkerRpcError extends Error {
  readonly code: TabWorkerError["code"];

  constructor(error: TabWorkerError) {
    super(error.message);
    this.name = error.code === "aborted" ? "AbortError" : "TabWorkerRpcError";
    this.code = error.code;
  }
}

export function isWorkerAbortError(error: unknown): boolean {
  if (error instanceof TabWorkerRpcError) return error.code === "aborted";
  return error instanceof Error && error.name === "AbortError";
}

type PendingCall = {
  command: TabWorkerCommand;
  resolve: (value: unknown) => void;
  reject: (reason: unknown) => void;
};

let nextThreadId = 1;

export type TabWorkerLike = {
  postMessage(message: TabWorkerEnvelope): void;
  terminate(): void;
  onmessage: ((event: MessageEvent<TabWorkerResponse>) => void) | null;
  onerror: ((event: ErrorEvent) => void) | null;
  onmessageerror: ((event: MessageEvent) => void) | null;
};

export class TabWorkerClient {
  readonly threadId: number;
  private readonly worker: TabWorkerLike;
  private readonly pending = new Map<number, PendingCall>();
  private readonly onFatalError?: (message: string) => void;
  private nextRequestId = 1;
  private disposed = false;

  constructor(
    sessionId: string,
    options?: {
      baseUrl?: string;
      workerFactory?: () => TabWorkerLike;
      onFatalError?: (message: string) => void;
    },
  ) {
    this.threadId = nextThreadId++;
    this.onFatalError = options?.onFatalError;
    this.worker = options?.workerFactory
      ? options.workerFactory()
      : new Worker(new URL("./tab.worker.ts", import.meta.url), { type: "module" });

    this.worker.onmessage = (event: MessageEvent<TabWorkerResponse>) => {
      this.handleResponse(event.data);
    };

    this.worker.onerror = (event: ErrorEvent) => {
      const message = event.message || "Сбой рабочего потока вкладки";
      const error = new TabWorkerRpcError({ code: "unknown", message });
      this.onFatalError?.(message);
      this.rejectAll(error);
    };

    this.worker.onmessageerror = () => {
      const message = "Не удалось прочитать ответ рабочего потока";
      const error = new TabWorkerRpcError({ code: "unknown", message });
      this.onFatalError?.(message);
      this.rejectAll(error);
    };

    void this.send("init", {
      baseUrl: options?.baseUrl ?? resolveApiBaseUrl(),
      sessionId,
    }).promise.catch((error: unknown) => {
      const message = error instanceof Error ? error.message : "Не удалось запустить поток вкладки";
      this.onFatalError?.(message);
    });
  }

  private handleResponse(message: TabWorkerResponse) {
    const entry = this.pending.get(message.id);
    if (!entry) return;
    this.pending.delete(message.id);

    if (message.kind === "error") {
      entry.reject(new TabWorkerRpcError(message.error));
      return;
    }
    entry.resolve(message.payload);
  }

  private rejectAll(error: TabWorkerRpcError) {
    for (const entry of this.pending.values()) {
      entry.reject(error);
    }
    this.pending.clear();
  }

  private send<K extends TabWorkerCommand>(
    command: K,
    payload: TabWorkerRequestMap[K]["input"],
  ): { requestId: number; promise: Promise<TabWorkerRequestMap[K]["output"]> } {
    if (this.disposed && command !== "dispose") {
      return {
        requestId: -1,
        promise: Promise.reject(
          new TabWorkerRpcError({ code: "aborted", message: "Вкладка закрыта" }),
        ),
      };
    }

    const requestId = this.nextRequestId++;
    const envelope: TabWorkerEnvelope<K> = { id: requestId, command, payload };
    const promise = new Promise<TabWorkerRequestMap[K]["output"]>((resolve, reject) => {
      this.pending.set(requestId, {
        command,
        resolve: (value) => resolve(value as TabWorkerRequestMap[K]["output"]),
        reject,
      });
    });

    this.worker.postMessage(envelope);
    return { requestId, promise };
  }

  setSession(sessionId: string) {
    return this.send("setSession", { sessionId }).promise;
  }

  cancel(targetRequestId: number) {
    if (targetRequestId <= 0 || this.disposed) return Promise.resolve({ cancelled: false });
    return this.send("cancel", { targetRequestId }).promise;
  }

  loadClassViews(classId: string) {
    return this.send("loadClassViews", { classId });
  }

  loadViewGrid(classId: string, viewId: string) {
    return this.send("loadViewGrid", { classId, viewId });
  }

  applyViewFilter(filter: ViewFilterSpec) {
    // Strip Svelte 5 reactive proxies before structured cloning across postMessage.
    return this.send("applyViewFilter", { filter: cloneViewFilter(filter) });
  }

  resetViewFilter() {
    return this.send("resetViewFilter", {});
  }

  loadClassMethods(classId: string) {
    return this.send("loadClassMethods", { classId });
  }

  loadMethodMetadata(methodId: string) {
    return this.send("loadMethodMetadata", { methodId });
  }

  beginMethod(
    methodId: string,
    options?: {
      objectId?: string;
      lockObject?: boolean;
      readOnly?: boolean;
      unlockPrevious?: boolean;
    },
  ) {
    return this.send("beginMethod", {
      methodId,
      objectId: options?.objectId,
      lockObject: options?.lockObject,
      readOnly: options?.readOnly,
      unlockPrevious: options?.unlockPrevious,
    });
  }

  validateMethod(controlsStates: models.ControlState[], info?: string, doCommit = true) {
    return this.send("validateMethod", {
      controlsStates: cloneControlsStates(controlsStates),
      info,
      doCommit,
    });
  }

  executeMethod(controlsStates: models.ControlState[], doCommit = true) {
    return this.send("executeMethod", {
      controlsStates: cloneControlsStates(controlsStates),
      doCommit,
    });
  }

  endMethod(options?: { unlockObjects?: boolean }) {
    return this.send("endMethod", { unlockObjects: options?.unlockObjects });
  }

  async dispose(graceful: boolean, options?: { unlockObjects?: boolean }): Promise<void> {
    if (this.disposed) return;
    this.disposed = true;

    if (graceful) {
      let timer: ReturnType<typeof setTimeout> | undefined;
      try {
        const disposePromise = this.send("dispose", {
          unlockObjects: options?.unlockObjects,
        }).promise;
        const timeoutPromise = new Promise<never>((_, reject) => {
          timer = setTimeout(() => reject(new Error("dispose timeout")), DISPOSE_TIMEOUT_MS);
        });
        await Promise.race([disposePromise, timeoutPromise]);
      } catch {
        // Best-effort cleanup; worker termination below releases resources immediately.
      } finally {
        if (timer !== undefined) clearTimeout(timer);
      }
    }

    this.rejectAll(new TabWorkerRpcError({ code: "aborted", message: "Вкладка закрыта" }));
    this.worker.terminate();
  }
}

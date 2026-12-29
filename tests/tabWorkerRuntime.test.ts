import { describe, expect, test } from "bun:test";
import type { Client, models } from "as2mca-api";
import { createEmptyViewFilter } from "$lib/components/views/viewFilter";
import type { TabWorkerEnvelope, TabWorkerResponse } from "$lib/workers/tabProtocol";
import {
  isWorkerAbortError,
  TabWorkerClient,
  type TabWorkerLike,
} from "$lib/workers/tabWorkerClient";
import { createTabWorkerRuntime } from "$lib/workers/tabWorkerRuntime";

function makeFakeClient(overrides?: Partial<Record<keyof Client, unknown>>): Client {
  const base = {
    classViewsGet: async () =>
      [
        {
          id: "v1",
          name: "&Основное",
          shortName: "VW_MAIN",
          isDefault: true,
        } as models.View,
      ] satisfies models.View[],
    viewColumnsGet: async () =>
      [
        {
          name: "ID",
          position: "1",
          align: "2",
          width: "10",
          isInvisible: "0",
          isSizeable: true,
          abilityPerformOperation: true,
        } as models.Column,
        {
          name: "Название",
          position: "2",
          align: "0",
          width: "30",
          isInvisible: "0",
          isSizeable: true,
          abilityPerformOperation: true,
          base: "STRING",
        } as models.Column,
      ] satisfies models.Column[],
    viewDataGetCancelable: async () =>
      [
        [
          { columnName: "ID", value: "1" },
          { columnName: "C_2", value: "Кредитный договор" },
        ],
        [
          { columnName: "ID", value: "2" },
          { columnName: "C_2", value: "Депозит срочный" },
        ],
      ] satisfies models.RowItem[][],
    classMethodsGet: async () =>
      [
        {
          id: "m1",
          name: "&Открыть карточку",
          shortName: "OPEN_CARD",
          type: "M",
        } as models.Method,
      ] satisfies models.Method[],
    methodParametersGet: async () => [],
    methodVariablesGet: async () => [],
    methodControlsGet: async () => [],
    methodClientScriptGet: async () => undefined,
    objectsLock: async () => undefined,
    objectsUnlock: async () => undefined,
    methodBegin: async () => "frame_42",
    methodEnd: async () => undefined,
    methodValidateDefault: async () => ({
      debugText: "init ok",
      controlsStates: [{ id: "ctrl_1", value: "alpha" }],
    }),
    methodValidate: async () => ({
      debugText: "validated",
      controlsStates: [{ id: "ctrl_1", value: "ALPHA" }],
    }),
    methodExecute: async () => ({
      value: "OK",
      controlsStates: [{ id: "ctrl_1", value: "ALPHA" }],
    }),
  };

  return { ...base, ...overrides } as unknown as Client;
}

function createHarness(clientFactory: (baseUrl: string, signal?: AbortSignal) => Client) {
  const responses: TabWorkerResponse[] = [];
  const runtime = createTabWorkerRuntime((res) => responses.push(res), clientFactory);

  async function call<K extends TabWorkerEnvelope["command"]>(
    id: number,
    command: K,
    payload: TabWorkerEnvelope<K>["payload"],
  ) {
    const start = responses.length;
    await runtime.handleMessage({ id, command, payload });
    return responses.slice(start).find((item) => item.id === id)!;
  }

  return { runtime, responses, call };
}

describe("tabWorkerRuntime", () => {
  test("loads view grid and runs local filter from worker cache without extra network call", async () => {
    let viewDataCalls = 0;
    const client = makeFakeClient({
      viewDataGetCancelable: async () => {
        viewDataCalls += 1;
        return [
          [
            { columnName: "ID", value: "1" },
            { columnName: "C_2", value: "Кредит" },
          ],
          [
            { columnName: "ID", value: "2" },
            { columnName: "C_2", value: "Депозит" },
          ],
        ];
      },
    });
    const h = createHarness(() => client);

    await h.call(1, "init", { baseUrl: "http://127.0.0.1:3000/platform2mca/", sessionId: "S1" });
    const viewsRes = await h.call(2, "loadClassViews", { classId: "DOC" });
    expect(viewsRes.kind).toBe("result");
    expect(viewDataCalls).toBe(0);

    const gridRes = await h.call(3, "loadViewGrid", { classId: "DOC", viewId: "v1" });
    expect(gridRes.kind).toBe("result");
    if (gridRes.kind === "result") {
      const payload = gridRes.payload as { rows: unknown[]; baseRowCount: number };
      expect(payload.rows.length).toBe(2);
      expect(payload.baseRowCount).toBe(2);
    }
    expect(viewDataCalls).toBe(1);

    const filter = createEmptyViewFilter("local");
    filter.conditions = [
      { id: "c1", columnName: "C_2", operator: "contains", value: "кред", caseInsensitive: true },
    ];
    const filteredRes = await h.call(4, "applyViewFilter", { filter });
    expect(filteredRes.kind).toBe("result");
    if (filteredRes.kind === "result") {
      const payload = filteredRes.payload as {
        rows: Array<{ objectId?: string }>;
        usedCache: boolean;
        baseRowCount: number;
      };
      expect(payload.usedCache).toBe(true);
      expect(payload.baseRowCount).toBe(2);
      expect(payload.rows.map((r) => r.objectId)).toEqual(["1"]);
    }
    expect(viewDataCalls).toBe(1);
  });

  test("executes full operation lifecycle and releases frame and lock on dispose", async () => {
    const events: string[] = [];
    const client = makeFakeClient({
      objectsLock: async () => {
        events.push("lock");
        return undefined;
      },
      methodBegin: async () => {
        events.push("begin");
        return "frame_77";
      },
      methodValidateDefault: async () => {
        events.push("validateDefault");
        return { controlsStates: [{ id: "ctrl_1", value: "start" }] };
      },
      methodValidate: async () => {
        events.push("validate");
        return { controlsStates: [{ id: "ctrl_1", value: "START" }] };
      },
      methodExecute: async () => {
        events.push("execute");
        return { value: "DONE", controlsStates: [{ id: "ctrl_1", value: "START" }] };
      },
      methodEnd: async (_sid: string, frameId: string) => {
        events.push(`end:${frameId}`);
        return undefined;
      },
      objectsUnlock: async () => {
        events.push("unlock");
      },
    });
    const h = createHarness(() => client);

    await h.call(1, "init", { baseUrl: "http://127.0.0.1:3000/platform2mca/", sessionId: "S1" });
    await h.call(2, "loadClassMethods", { classId: "DOC" });
    const beginRes = await h.call(3, "beginMethod", {
      methodId: "m1",
      objectId: "100",
      lockObject: true,
    });
    expect(beginRes.kind).toBe("result");
    await h.call(4, "validateMethod", { controlsStates: [{ id: "ctrl_1", value: "start" }] });
    await h.call(5, "executeMethod", { controlsStates: [{ id: "ctrl_1", value: "START" }] });
    await h.call(6, "dispose", {});

    expect(events).toEqual([
      "lock",
      "begin",
      "validateDefault",
      "validate",
      "execute",
      "end:frame_77",
      "unlock",
    ]);
  });

  test("skips objectsUnlock when another tab in the same session still holds a lock", async () => {
    const events: string[] = [];
    const client = makeFakeClient({
      objectsLock: async () => {
        events.push("lock");
        return undefined;
      },
      methodBegin: async () => {
        events.push("begin");
        return "frame_88";
      },
      methodValidateDefault: async () => ({ controlsStates: [] }),
      methodEnd: async (_sid: string, frameId: string) => {
        events.push(`end:${frameId}`);
        return undefined;
      },
      objectsUnlock: async () => {
        events.push("unlock");
      },
    });
    const h = createHarness(() => client);

    await h.call(1, "init", { baseUrl: "http://127.0.0.1:3000/platform2mca/", sessionId: "S1" });
    await h.call(2, "loadClassMethods", { classId: "DOC" });
    await h.call(3, "beginMethod", { methodId: "m1", objectId: "100", lockObject: true });
    await h.call(4, "dispose", { unlockObjects: false });

    expect(events).toEqual(["lock", "begin", "end:frame_88"]);
  });

  test("isolates state across parallel tab worker runtimes", async () => {
    const clientA = makeFakeClient({
      classViewsGet: async () => [
        { id: "vA", name: "A", shortName: "VA", isDefault: true } as models.View,
      ],
    });
    const clientB = makeFakeClient({
      classViewsGet: async () => [
        { id: "vB", name: "B", shortName: "VB", isDefault: true } as models.View,
      ],
    });

    const tabA = createHarness(() => clientA);
    const tabB = createHarness(() => clientB);

    await Promise.all([
      tabA.call(1, "init", { baseUrl: "http://127.0.0.1:3000/platform2mca/", sessionId: "S1" }),
      tabB.call(1, "init", { baseUrl: "http://127.0.0.1:3000/platform2mca/", sessionId: "S1" }),
    ]);

    const [resA, resB] = await Promise.all([
      tabA.call(2, "loadClassViews", { classId: "CLASS_A" }),
      tabB.call(2, "loadClassViews", { classId: "CLASS_B" }),
    ]);

    expect(
      resA.kind === "result" && (resA.payload as { selectedViewId: string }).selectedViewId,
    ).toBe("vA");
    expect(
      resB.kind === "result" && (resB.payload as { selectedViewId: string }).selectedViewId,
    ).toBe("vB");
  });

  test("aborts in-flight request when cancel command arrives", async () => {
    let sawAbort = false;
    const h = createHarness((_url, signal) => {
      signal?.addEventListener("abort", () => {
        sawAbort = true;
      });
      return makeFakeClient({
        classViewsGet: () =>
          new Promise<models.View[]>((_resolve, reject) => {
            signal?.addEventListener("abort", () => {
              reject(new DOMException("Aborted", "AbortError"));
            });
          }),
      });
    });

    await h.call(1, "init", { baseUrl: "http://127.0.0.1:3000/platform2mca/", sessionId: "S1" });
    const pendingViews = h.call(2, "loadClassViews", { classId: "SLOW" });
    const cancelRes = await h.call(3, "cancel", { targetRequestId: 2 });
    const viewsRes = await pendingViews;

    expect(sawAbort).toBe(true);
    expect(
      cancelRes.kind === "result" && (cancelRes.payload as { cancelled: boolean }).cancelled,
    ).toBe(true);
    expect(viewsRes.kind === "error" && viewsRes.error.code).toBe("aborted");
  });
});

describe("TabWorkerClient", () => {
  test("assigns unique thread ids and rejects pending calls on terminate/dispose", async () => {
    const createMockWorker = () => {
      let terminated = false;
      const worker: TabWorkerLike = {
        onmessage: null,
        onerror: null,
        onmessageerror: null,
        postMessage(message: TabWorkerEnvelope) {
          if (terminated) return;
          if (message.command === "init") {
            queueMicrotask(() => {
              worker.onmessage?.({
                data: { kind: "result", id: message.id, payload: { ready: true } },
              } as MessageEvent<TabWorkerResponse>);
            });
          }
        },
        terminate() {
          terminated = true;
        },
      };
      return worker;
    };

    const client1 = new TabWorkerClient("S1", {
      baseUrl: "http://127.0.0.1:3000/platform2mca/",
      workerFactory: createMockWorker,
    });
    const client2 = new TabWorkerClient("S1", {
      baseUrl: "http://127.0.0.1:3000/platform2mca/",
      workerFactory: createMockWorker,
    });

    expect(client2.threadId).toBeGreaterThan(client1.threadId);
    const pending = client1.loadClassViews("DOC").promise;
    await client1.dispose(false);
    await client2.dispose(false);

    let caught: unknown;
    try {
      await pending;
    } catch (error) {
      caught = error;
    }
    expect(isWorkerAbortError(caught)).toBe(true);
  });
});

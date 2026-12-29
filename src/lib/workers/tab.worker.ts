import type { TabWorkerEnvelope, TabWorkerResponse } from "./tabProtocol";
import { createTabWorkerRuntime } from "./tabWorkerRuntime";

type WorkerScope = {
  onmessage: ((event: MessageEvent<TabWorkerEnvelope>) => void) | null;
  postMessage: (message: TabWorkerResponse) => void;
};

const scope = globalThis as unknown as WorkerScope;

const runtime = createTabWorkerRuntime((message) => {
  scope.postMessage(message);
});

scope.onmessage = (event: MessageEvent<TabWorkerEnvelope>) => {
  void runtime.handleMessage(event.data);
};

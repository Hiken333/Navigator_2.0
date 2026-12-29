import type { models } from "as2mca-api";
import type { MethodMetadata } from "$lib/api/operations";
import type { ViewFilterSpec } from "$lib/components/views/viewFilter";
import type { GridColumn, GridRow } from "$lib/components/views/views";

export type TabWorkerErrorCode = "aborted" | "session" | "api" | "network" | "unknown";

export type TabWorkerError = {
  message: string;
  code: TabWorkerErrorCode;
};

export type GridPayload = {
  classId: string;
  viewId: string;
  columns: GridColumn[];
  rows: GridRow[];
  baseRowCount: number;
  filter: ViewFilterSpec;
  usedCache: boolean;
  durationMs: number;
};

export type ClassViewsPayload = {
  classId: string;
  views: models.View[];
  selectedViewId: string | null;
  durationMs: number;
};

export type ClassMethodsPayload = {
  classId: string;
  methods: models.Method[];
  durationMs: number;
};

export type MethodMetadataPayload = {
  methodId: string;
  metadata: MethodMetadata;
  durationMs: number;
};

export type BeginMethodPayload = {
  methodId: string;
  frameId: string | null;
  lockedObjectId: string | null;
  lockMessage?: string;
  validation: models.Validate;
  durationMs: number;
};

export type ValidateMethodPayload = {
  validation: models.Validate;
  durationMs: number;
};

export type ExecuteMethodPayload = {
  result: models.MethodResult;
  durationMs: number;
};

export type TabWorkerRequestMap = {
  init: {
    input: { baseUrl: string; sessionId: string };
    output: { ready: true };
  };
  setSession: {
    input: { sessionId: string };
    output: { updated: true };
  };
  cancel: {
    input: { targetRequestId: number };
    output: { cancelled: boolean };
  };
  loadClassViews: {
    input: { classId: string };
    output: ClassViewsPayload;
  };
  loadViewGrid: {
    input: { classId: string; viewId: string };
    output: GridPayload;
  };
  applyViewFilter: {
    input: { filter: ViewFilterSpec };
    output: GridPayload;
  };
  resetViewFilter: {
    input: Record<string, never>;
    output: GridPayload;
  };
  loadClassMethods: {
    input: { classId: string };
    output: ClassMethodsPayload;
  };
  loadMethodMetadata: {
    input: { methodId: string };
    output: MethodMetadataPayload;
  };
  beginMethod: {
    input: {
      methodId: string;
      objectId?: string;
      lockObject?: boolean;
      readOnly?: boolean;
      unlockPrevious?: boolean;
    };
    output: BeginMethodPayload;
  };
  validateMethod: {
    input: {
      controlsStates: models.ControlState[];
      info?: string;
      doCommit?: boolean;
    };
    output: ValidateMethodPayload;
  };
  executeMethod: {
    input: {
      controlsStates: models.ControlState[];
      doCommit?: boolean;
    };
    output: ExecuteMethodPayload;
  };
  endMethod: {
    input: { unlockObjects?: boolean };
    output: { ended: boolean; durationMs: number };
  };
  dispose: {
    input: { unlockObjects?: boolean };
    output: { disposed: true };
  };
};

export type TabWorkerCommand = keyof TabWorkerRequestMap;

export type TabWorkerEnvelope<K extends TabWorkerCommand = TabWorkerCommand> = {
  id: number;
  command: K;
  payload: TabWorkerRequestMap[K]["input"];
};

export type TabWorkerResponse =
  | {
      kind: "result";
      id: number;
      payload: TabWorkerRequestMap[TabWorkerCommand]["output"];
    }
  | {
      kind: "error";
      id: number;
      error: TabWorkerError;
    };

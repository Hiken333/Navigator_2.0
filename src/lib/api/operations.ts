import type { Client, models } from "as2mca-api";
import { client } from "./client";
import { isAbortError, mapApiError } from "./errors";

export type MethodMetadata = {
  parameters: models.MethodParameter[];
  variables: models.MethodVariable[];
  controls: models.Control[];
  clientScript?: string;
};

export async function classMethodsGet(
  sessionId: string,
  classId: string,
  apiClient: Client = client,
): Promise<models.Method[]> {
  try {
    return await apiClient.classMethodsGet(sessionId, classId);
  } catch (error) {
    if (isAbortError(error)) throw error;
    throw new Error(mapApiError(error, "Не удалось загрузить операции"), { cause: error });
  }
}

export async function methodMetadataGet(
  sessionId: string,
  method: models.Method,
  apiClient: Client = client,
): Promise<MethodMetadata> {
  const formId = method.formId || method.id;
  const [paramsResult, varsResult, controlsResult, scriptResult] = await Promise.allSettled([
    apiClient.methodParametersGet(sessionId, method.id),
    apiClient.methodVariablesGet(sessionId, method.id),
    apiClient.methodControlsGet(sessionId, formId),
    method.scriptId
      ? apiClient.methodClientScriptGet(sessionId, method.id)
      : Promise.resolve(undefined),
  ]);

  const aborted = [paramsResult, varsResult, controlsResult, scriptResult].find(
    (item): item is PromiseRejectedResult =>
      item.status === "rejected" && isAbortError(item.reason),
  );
  if (aborted) throw aborted.reason;

  const coreRejected = [paramsResult, varsResult, controlsResult].filter(
    (item): item is PromiseRejectedResult => item.status === "rejected",
  );
  if (coreRejected.length === 3) {
    throw new Error(mapApiError(coreRejected[0].reason, "Не удалось загрузить описание операции"), {
      cause: coreRejected[0].reason,
    });
  }

  return {
    parameters: paramsResult.status === "fulfilled" ? paramsResult.value : [],
    variables: varsResult.status === "fulfilled" ? varsResult.value : [],
    controls: controlsResult.status === "fulfilled" ? controlsResult.value : [],
    clientScript: scriptResult.status === "fulfilled" ? scriptResult.value : undefined,
  };
}

export async function objectsLock(
  sessionId: string,
  objects: models.Object[],
  apiClient: Client = client,
): Promise<string | undefined> {
  try {
    return await apiClient.objectsLock(sessionId, objects);
  } catch (error) {
    if (isAbortError(error)) throw error;
    throw new Error(mapApiError(error, "Не удалось заблокировать объект"), { cause: error });
  }
}

export async function objectsUnlock(
  sessionId: string,
  clearAllLocks = false,
  apiClient: Client = client,
): Promise<void> {
  try {
    await apiClient.objectsUnlock(sessionId, clearAllLocks);
  } catch (error) {
    if (isAbortError(error)) throw error;
    throw new Error(mapApiError(error, "Не удалось снять блокировку"), { cause: error });
  }
}

export async function methodBegin(
  sessionId: string,
  methodId: string,
  apiClient: Client = client,
): Promise<string | undefined> {
  try {
    return await apiClient.methodBegin(sessionId, methodId);
  } catch (error) {
    if (isAbortError(error)) throw error;
    throw new Error(mapApiError(error, "Не удалось открыть форму операции"), { cause: error });
  }
}

export async function methodEnd(
  sessionId: string,
  frameId: string,
  apiClient: Client = client,
): Promise<string | undefined> {
  try {
    return await apiClient.methodEnd(sessionId, frameId);
  } catch (error) {
    if (isAbortError(error)) throw error;
    throw new Error(mapApiError(error, "Не удалось закрыть форму операции"), { cause: error });
  }
}

export async function methodValidateDefault(
  sessionId: string,
  params: models.MethodValidateDefault,
  apiClient: Client = client,
): Promise<models.Validate> {
  try {
    return await apiClient.methodValidateDefault(sessionId, params);
  } catch (error) {
    if (isAbortError(error)) throw error;
    throw new Error(mapApiError(error, "Не удалось инициализировать операцию"), { cause: error });
  }
}

export async function methodValidate(
  sessionId: string,
  params: models.MethodValidate,
  apiClient: Client = client,
): Promise<models.Validate> {
  try {
    return await apiClient.methodValidate(sessionId, params);
  } catch (error) {
    if (isAbortError(error)) throw error;
    throw new Error(mapApiError(error, "Не удалось проверить параметры операции"), {
      cause: error,
    });
  }
}

export async function methodExecute(
  sessionId: string,
  params: models.MethodExecute,
  apiClient: Client = client,
): Promise<models.MethodResult> {
  try {
    return await apiClient.methodExecute(sessionId, params);
  } catch (error) {
    if (isAbortError(error)) throw error;
    throw new Error(mapApiError(error, "Не удалось выполнить операцию"), { cause: error });
  }
}

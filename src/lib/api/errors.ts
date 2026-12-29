import { ApiError, HttpError } from "as2mca-api";

export function isAbortError(error: unknown): boolean {
  if (error instanceof Error) return error.name === "AbortError";
  return (
    typeof DOMException !== "undefined" &&
    error instanceof DOMException &&
    error.name === "AbortError"
  );
}

export function mapApiError(error: unknown, fallback: string) {
  if (error instanceof ApiError) {
    return error.message || fallback;
  }
  if (error instanceof HttpError) {
    return "Не удалось связаться с сервером";
  }
  return fallback;
}

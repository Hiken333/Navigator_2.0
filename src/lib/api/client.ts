import {
  Client,
  type HttpAdapter,
  type HttpApiResponse,
  type HttpAuthBasicResponse,
} from "as2mca-api";

export function resolveApiBaseUrl(): string {
  const configured = import.meta.env.VITE_AS2MCA_API_URL || "/platform2mca/";
  if (/^https?:\/\//i.test(configured)) {
    return configured.endsWith("/") ? configured : `${configured}/`;
  }
  const origin =
    typeof globalThis.location?.origin === "string" && globalThis.location.origin !== "null"
      ? globalThis.location.origin
      : "http://127.0.0.1:8080";
  const path = configured.startsWith("/") ? configured : `/${configured}`;
  return new URL(path, `${origin}/`).href;
}

// as2mca-api@0.3.0 дублирует теги <AND>/<OR> для массивов в UserFilter — склеиваем соседние в один блок.
export function normalizeUserFilterXml(xml: string): string {
  return xml.replace(
    /<UserFilter\b([^>]*)>([\s\S]*?)<\/UserFilter>/,
    (_, attrs: string, inner: string) => {
      const merged = inner.replaceAll("</AND><AND>", "").replaceAll("</OR><OR>", "");
      return `<UserFilter${attrs}>${merged}</UserFilter>`;
    },
  );
}

// Custom HttpAdapter avoids FetchHttpAdapter's tough-cookie fallback inside Web Workers,
// where typeof window === "undefined" but native fetch still shares the origin cookie jar.
export class ProtocolHttpAdapter implements HttpAdapter {
  private readonly fetchImpl: typeof fetch;
  private readonly signal?: AbortSignal;

  constructor(options?: { fetchImpl?: typeof fetch; signal?: AbortSignal }) {
    this.fetchImpl = options?.fetchImpl ?? globalThis.fetch.bind(globalThis);
    this.signal = options?.signal;
  }

  async authbasic(url: string, headers?: Record<string, string>): Promise<HttpAuthBasicResponse> {
    const response = await this.fetchImpl(url, {
      method: "GET",
      headers,
      credentials: "include",
      signal: this.signal,
    });
    return {
      status: response.status,
      statusText: response.statusText,
    };
  }

  async api(url: string, body: string, headers?: Record<string, string>): Promise<HttpApiResponse> {
    const response = await this.fetchImpl(url, {
      method: "POST",
      headers,
      body: normalizeUserFilterXml(body),
      credentials: "include",
      signal: this.signal,
    });
    const text = await response.text();
    return {
      status: response.status,
      statusText: response.statusText,
      body: text,
    };
  }
}

export function createApiClient(baseUrl: string, signal?: AbortSignal): Client {
  return new Client(baseUrl, new ProtocolHttpAdapter({ signal }));
}

export const client = createApiClient(resolveApiBaseUrl());

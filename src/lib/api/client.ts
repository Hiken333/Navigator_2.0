import { Client, FetchHttpAdapter, type HttpAdapter } from "as2mca-api";

function apiBaseUrl() {
  const configured = import.meta.env.VITE_AS2MCA_API_URL || "/platform2mca/";
  if (/^https?:\/\//i.test(configured)) {
    return configured.endsWith("/") ? configured : `${configured}/`;
  }
  const origin = typeof window === "undefined" ? "http://127.0.0.1:8080" : window.location.origin;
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

class ProtocolHttpAdapter implements HttpAdapter {
  private readonly inner = new FetchHttpAdapter(
    typeof window === "undefined" ? undefined : { fetchImpl: window.fetch.bind(window) },
  );

  authbasic(url: string, headers?: Record<string, string>) {
    return this.inner.authbasic(url, headers);
  }

  api(url: string, body: string, headers?: Record<string, string>) {
    return this.inner.api(url, normalizeUserFilterXml(body), headers);
  }
}

export const client = new Client(apiBaseUrl(), new ProtocolHttpAdapter());

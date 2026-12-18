export const isLocal = import.meta.env.VITE_SOLARWIN_LOCAL === "1";
export const isStaging = import.meta.env.VITE_SOLARWIN_STAGING === "1";
export const siteUrl =
  import.meta.env.VITE_SOLARWIN_SITE_URL ||
  (isLocal || isStaging
    ? `http://127.0.0.1:${import.meta.env.VITE_SOLARWIN_SITE_PORT || "3000"}`
    : "https://solarwin.com.vn");
export const thumb = (id: string, size = "thumb") => `/api/admin/media/${id}/preview/${size}`;

export class ApiError extends Error {
  constructor(
    message: string,
    public readonly status: number,
  ) {
    super(message);
  }
}

export async function api<T>(path: string, options: RequestInit = {}): Promise<T> {
  const headers = new Headers(options.headers);
  if (typeof options.body === "string") headers.set("Content-Type", "application/json");
  const response = await fetch(`/api/admin${path}`, {
    ...options,
    headers,
    signal: options.signal ?? AbortSignal.timeout(15_000),
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok)
    throw new ApiError(data.error || "Dịch vụ tạm thời không phản hồi.", response.status);
  return data;
}

export function change<T>(path: string, body?: unknown, method = "POST") {
  return api<T>(path, { method, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
}

export const formatDate = (value: string) =>
  new Intl.DateTimeFormat("vi-VN", { dateStyle: "short", timeStyle: "short" }).format(
    new Date(value.includes("T") ? value : value.replace(" ", "T") + "Z"),
  );

export function formatBytes(bytes: number) {
  if (bytes < 1000) return `${bytes} B`;
  return bytes < 1_000_000
    ? `${(bytes / 1000).toFixed(0)} KB`
    : `${(bytes / 1_000_000).toFixed(1)} MB`;
}

export function errorText(error: unknown) {
  return error instanceof Error ? error.message : "Thao tác chưa hoàn tất.";
}

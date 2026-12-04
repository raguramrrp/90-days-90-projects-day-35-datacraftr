import { useAuthStore } from '../store/useAuthStore';

const API_BASE = import.meta.env.VITE_API_BASE_URL || '/api/v1';

export class ApiError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

export async function apiFetch<T>(path: string, init: RequestInit = {}): Promise<T> {
  const token = useAuthStore.getState().token;
  const headers = new Headers(init.headers);
  if (token) {
    headers.set('Authorization', `Bearer ${token}`);
  }
  if (!(init.body instanceof FormData) && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }

  const res = await fetch(`${API_BASE}${path}`, { ...init, headers });
  if (res.status === 401) {
    useAuthStore.getState().logout();
  }
  if (!res.ok) {
    let detail = `Request failed (${res.status})`;
    try {
      const data = await res.json();
      detail = data.detail || data.message || detail;
    } catch {
      // ignore non-JSON body
    }
    throw new ApiError(res.status, detail);
  }
  if (res.status === 204) {
    return undefined as T;
  }
  return (await res.json()) as T;
}

export function fileStreamUrl(fileId: number, thumb = false): string {
  const token = useAuthStore.getState().token || '';
  const params = new URLSearchParams();
  if (thumb) params.set('thumb', 'true');
  if (token) params.set('token', token);
  return `${API_BASE}/files/${fileId}/raw?${params.toString()}`;
}

export function exportDownloadUrl(jobId: number): string {
  const token = useAuthStore.getState().token || '';
  return `${API_BASE}/exports/${jobId}/download?token=${encodeURIComponent(token)}`;
}

const RAW_API_BASE = (import.meta.env.VITE_API_BASE_URL ?? '').trim().replace(/\/+$/, '');

export function apiUrl(path: string): string {
  const normalized = path.startsWith('/') ? path : `/${path}`;
  return RAW_API_BASE ? `${RAW_API_BASE}${normalized}` : normalized;
}

export async function readApiJson<T>(
  response: Response
): Promise<{ data: T | null; error: string | null }> {
  const contentType = response.headers.get('content-type') || '';
  const text = await response.text();

  if (!contentType.includes('application/json')) {
    if (response.status === 404) {
      return {
        data: null,
        error:
          'Endpoint API tidak ditemukan (404). Pastikan backend Node.js/API aktif atau konfigurasi VITE_API_BASE_URL sudah benar.',
      };
    }
    return {
      data: null,
      error: `Respons server bukan JSON (HTTP ${response.status}). Pastikan backend UnduhKlip berjalan dengan benar.`,
    };
  }

  try {
    const parsed = JSON.parse(text) as T;
    return { data: parsed, error: null };
  } catch {
    return {
      data: null,
      error: `Gagal membaca respons server (HTTP ${response.status}).`,
    };
  }
}

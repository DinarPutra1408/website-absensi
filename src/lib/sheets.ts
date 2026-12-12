// Akses Google Sheets (Apps Script). HANYA untuk kode server (API route / frontmatter halaman),
// jangan diimpor dari <script> halaman: URL Apps Script dan password akun tidak boleh sampai ke browser.
import { bacaEnv } from './fcm';

export type Akun = Record<string, unknown>;

export interface DataSheets {
  users: Akun[];
  settings?: Record<string, unknown>;
  jadwalKegiatan?: { data?: unknown[] };
  keuangan?: unknown;
  rab?: unknown;
}

export function urlSheets(): string {
  // PUBLIC_... hanya cadangan selama nama env di Vercel belum diganti
  return bacaEnv('SECRET_SHEETS_API_URL') || bacaEnv('PUBLIC_SECRET_SHEETS_API_URL');
}

let cache: { data: DataSheets; waktu: number } | null = null;

/** maksUmur > 0 boleh memakai data yang baru saja diambil (dipakai untuk cek sesi saat menulis) */
export async function ambilData(maksUmur = 0): Promise<{ data: DataSheets; dariCache: boolean }> {
  if (cache && Date.now() - cache.waktu < maksUmur) return { data: cache.data, dariCache: true };
  const url = urlSheets();
  if (!url) throw new Error('SECRET_SHEETS_API_URL belum diatur');
  const res = await fetch(url, { redirect: 'follow' });
  const data = (await res.json()) as DataSheets;
  if (!Array.isArray(data?.users)) throw new Error('Data users tidak ditemukan');
  cache = { data, waktu: Date.now() };
  return { data, dariCache: false };
}

/** Kirim perintah tulis; balasannya teks dari Apps Script (mis. "KATA_KUNCI_SUKSES: ...") */
export async function kirimSheets(isi: Record<string, string>): Promise<string> {
  const url = urlSheets();
  if (!url) throw new Error('SECRET_SHEETS_API_URL belum diatur');
  try {
    const res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: new URLSearchParams(isi).toString(),
      redirect: 'follow',
    });
    return await res.text();
  } finally {
    cache = null;
  }
}

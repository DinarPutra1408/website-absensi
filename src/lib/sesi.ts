// Sesi login: cookie HttpOnly yang ditandatangani server (HMAC) dan ikut password,
// jadi password diganti -> sesi lama otomatis tidak berlaku. Peran selalu dibaca ulang dari Sheets.
// HANYA untuk kode server.
import { createHmac, timingSafeEqual } from 'node:crypto';
import type { AstroCookies } from 'astro';
import { bacaEnv } from './fcm';
import { ambilData, type Akun, type DataSheets } from './sheets';

const COOKIE = 'mm_sesi';
const HARI = 24 * 60 * 60 * 1000;

/** Admin & pengurus inti: akses semua panel */
export const INTI = ['Admin', 'Ketua Umum', 'Wakil Ketua'];
export const PENGURUS = [...INTI, 'Ketua', 'Sekretaris', 'Bendahara'];
/** Tugas mengingatkan anggota & menghubungi pengajar; tidak ikut mengurus proposal */
export const PENEROBOS = 'Penerobos';

// Peran bisa rangkap, dipisah koma di kolom Role, mis. "Ketua, Sekretaris"
export const peranDari = (a: Akun) => String(a.Role || a.role || 'User').split(',').map((r) => r.trim()).filter(Boolean);
export const punya = (a: Akun, boleh: string[]) => peranDari(a).some((r) => boleh.includes(r));
export const idDari = (a: Akun) => String(a.ID_User || a.id_user || '').trim();
export const kelompokDari = (a: Akun) => String(a.Kelompok || a.NamaKelompok || a.Nama_Kelompok || a.kelompok || '').trim();
export const passwordDari = (a: Akun) => String(a.Password || a.password || '').trim();

/** Data akun yang boleh dilihat browser */
export const profil = (a: Akun) => ({
  id: idDari(a),
  nama: String(a.Nama || a.nama || 'Muda Mudi'),
  role: String(a.Role || a.role || 'User'),
  kelompok: kelompokDari(a),
});

export const rahasiaSesi = () => bacaEnv('SESSION_SECRET') || bacaEnv('CRON_SECRET');

const tanda = (rahasia: string, isi: string, password: string) =>
  createHmac('sha256', rahasia).update(`sesi\n${isi}\n${password}`).digest('base64url');

export function pasangSesi(cookies: AstroCookies, id: string, password: string, ingat: boolean): void {
  const umur = (ingat ? 7 : 1) * HARI;
  const isi = `${Date.now() + umur}.${ingat ? 1 : 0}.${Buffer.from(id).toString('base64url')}`;
  cookies.set(COOKIE, `${isi}.${tanda(rahasiaSesi(), isi, password)}`, {
    path: '/',
    httpOnly: true,
    sameSite: 'lax',
    secure: import.meta.env.PROD,
    // Tanpa "ingat saya": cookie hilang saat browser ditutup
    ...(ingat ? { maxAge: umur / 1000 } : {}),
  });
}

export function hapusSesi(cookies: AstroCookies): void {
  cookies.delete(COOKIE, { path: '/' });
}

export interface Sesi {
  akun: Akun;
  data: DataSheets;
  ingat: boolean;
}

/** null = belum login / sesi tidak sah. Melempar error kalau Sheets tidak bisa dihubungi. */
export async function bacaSesi(cookies: AstroCookies, maksUmur = 0): Promise<Sesi | null> {
  const rahasia = rahasiaSesi();
  const [habisTeks, ingatTeks, idKode, ttd] = String(cookies.get(COOKIE)?.value ?? '').split('.');
  const habis = Number(habisTeks);
  if (!rahasia || !ttd || !(habis > Date.now())) return null;
  const id = Buffer.from(idKode, 'base64url').toString();
  const isi = `${habisTeks}.${ingatTeks}.${idKode}`;
  const cocok = (data: DataSheets): Sesi | null => {
    const akun = data.users.find((u) => idDari(u) === id);
    const password = akun ? passwordDari(akun) : '';
    if (!akun || !password) return null;
    const a = Buffer.from(ttd);
    const b = Buffer.from(tanda(rahasia, isi, password));
    return a.length === b.length && timingSafeEqual(a, b) ? { akun, data, ingat: ingatTeks === '1' } : null;
  };

  const pertama = await ambilData(maksUmur);
  const hasil = cocok(pertama.data);
  // Data cache bisa ketinggalan (password baru saja diganti): pastikan lagi dengan data segar
  if (hasil || !pertama.dariCache) return hasil;
  return cocok((await ambilData()).data);
}

/**
 * Penjaga halaman (dipakai di frontmatter): kembalikan sesi, atau Response untuk langsung dikembalikan
 * (belum login / peran tidak cocok -> halaman login).
 */
export async function jagaHalaman(cookies: AstroCookies, boleh?: string[], maksUmur = 0): Promise<Sesi | Response> {
  const keLogin = () => new Response(null, { status: 302, headers: { Location: '/' } });
  try {
    const sesi = await bacaSesi(cookies, maksUmur);
    if (!sesi || (boleh && !punya(sesi.akun, boleh))) return keLogin();
    return sesi;
  } catch (e) {
    console.error('[sesi]', (e as Error).message);
    return new Response('Gagal memeriksa akun. Periksa internet lalu muat ulang halaman.', {
      status: 503,
      headers: { 'Content-Type': 'text/plain; charset=utf-8' },
    });
  }
}

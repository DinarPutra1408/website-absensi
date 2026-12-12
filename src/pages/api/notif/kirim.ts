// Kirim notifikasi manual oleh pengurus (Admin, Ketua Umum, Wakil Ketua, Sekretaris).
// Karena login website hanya di browser, pengirim dicek ulang di server: ID + password + peran dari Sheets.
import type { APIRoute } from 'astro';
import { adaKunciFirebase, bacaEnv, kirimKeTopik } from '../../../lib/fcm';
import { TOPIK_SEMUA, topikUser } from '../../../lib/pengingat';

export const prerender = false;

const BOLEH = ['Admin', 'Ketua Umum', 'Wakil Ketua', 'Sekretaris'];
const POLA_ID = /^[A-Za-z]{2,4}\d{1,8}$/;

interface Akun {
  ID_User?: string;
  Nama?: string;
  Password?: unknown;
  Role?: string;
}

function balas(data: object, status = 200): Response {
  return new Response(JSON.stringify(data), { status, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' } });
}

export const POST: APIRoute = async ({ request }) => {
  let body: { userId?: unknown; password?: unknown; judul?: unknown; isi?: unknown; semua?: unknown; tujuan?: unknown };
  try {
    body = JSON.parse(await request.text());
  } catch {
    return balas({ ok: false, pesan: 'Format data salah' }, 400);
  }

  const userId = String(body.userId ?? '').trim();
  const password = String(body.password ?? '').trim();
  const judul = String(body.judul ?? '').trim().slice(0, 80);
  const isi = String(body.isi ?? '').trim().slice(0, 500);
  const semua = body.semua === true;
  const tujuan = Array.isArray(body.tujuan) ? [...new Set(body.tujuan.map(String))].filter((id) => POLA_ID.test(id)).slice(0, 500) : [];

  if (!userId || !password) return balas({ ok: false, pesan: 'Masukkan password akunmu' }, 400);
  if (!judul || !isi) return balas({ ok: false, pesan: 'Judul dan isi pesan wajib diisi' }, 400);
  if (!semua && tujuan.length === 0) return balas({ ok: false, pesan: 'Pilih minimal 1 penerima' }, 400);

  const apiUrl = bacaEnv('SECRET_SHEETS_API_URL') || bacaEnv('PUBLIC_SECRET_SHEETS_API_URL') || String(import.meta.env.PUBLIC_SECRET_SHEETS_API_URL ?? '');
  let pengirim: Akun | undefined;
  try {
    const res = await fetch(apiUrl, { redirect: 'follow' });
    const data = (await res.json()) as { users?: Akun[] };
    pengirim = (data.users ?? []).find((u) => String(u.ID_User).trim() === userId);
  } catch (e) {
    console.error('[notif/kirim] ambil akun', (e as Error).message);
    return balas({ ok: false, pesan: 'Gagal memeriksa akun, coba lagi' }, 502);
  }

  if (!pengirim || String(pengirim.Password ?? '').trim() !== password) return balas({ ok: false, pesan: 'Password salah' }, 403);
  const peran = String(pengirim.Role ?? '').split(',').map((r) => r.trim());
  if (!peran.some((r) => BOLEH.includes(r))) return balas({ ok: false, pesan: 'Akun ini tidak boleh mengirim notifikasi' }, 403);
  if (!adaKunciFirebase()) return balas({ ok: false, pesan: 'Notifikasi belum diatur di server' }, 503);

  try {
    const h = await kirimKeTopik(semua ? [TOPIK_SEMUA] : tujuan.map(topikUser), {
      judul,
      isi: `${isi}\n— ${String(pengirim.Nama ?? 'Pengurus').trim()}`,
      tag: `manual-${Date.now()}`,
      ttl: 24 * 60 * 60,
      url: '/',
    });
    console.log('[notif/kirim]', userId, semua ? 'semua' : `${tujuan.length} orang`, `ok=${h.ok} gagal=${h.gagal}`);
    if (h.gagal) {
      console.error('[notif/kirim]', h.galat.join(' | '));
      return balas({ ok: false, pesan: 'Sebagian atau semua kiriman gagal, coba lagi' }, 502);
    }
    return balas({ ok: true });
  } catch (e) {
    console.error('[notif/kirim]', (e as Error).message);
    return balas({ ok: false, pesan: 'Gagal menghubungi Firebase' }, 502);
  }
};

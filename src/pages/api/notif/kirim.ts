// Kirim notifikasi manual oleh pengurus (Admin, Ketua Umum, Wakil Ketua, Sekretaris).
// Karena login website hanya di browser, pengirim dicek ulang di server: peran dari Sheets + tiket login
// (lib/tiket.ts) atau password. { hanyaTiket: true } dipakai halaman login untuk minta tiket.
import type { APIRoute } from 'astro';
import { adaKunciFirebase, bacaEnv, kirimKeTopik } from '../../../lib/fcm';
import { TOPIK_SEMUA, topikUser } from '../../../lib/pengingat';
import { buatTiket, tiketSah } from '../../../lib/tiket';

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
  let body: { userId?: unknown; password?: unknown; judul?: unknown; isi?: unknown; semua?: unknown; tujuan?: unknown; tiket?: unknown; hanyaTiket?: unknown };
  try {
    body = JSON.parse(await request.text());
  } catch {
    return balas({ ok: false, pesan: 'Format data salah' }, 400);
  }

  const userId = String(body.userId ?? '').trim();
  const password = String(body.password ?? '').trim();
  const tiket = String(body.tiket ?? '');
  const hanyaTiket = body.hanyaTiket === true;
  const judul = String(body.judul ?? '').trim().slice(0, 80);
  const isi = String(body.isi ?? '').trim().slice(0, 500);
  const semua = body.semua === true;
  const tujuan = Array.isArray(body.tujuan) ? [...new Set(body.tujuan.map(String))].filter((id) => POLA_ID.test(id)).slice(0, 500) : [];

  if (!userId || (!password && !tiket)) return balas({ ok: false, pesan: 'Masukkan password akunmu', butuhPassword: true }, 400);
  if (!hanyaTiket && (!judul || !isi)) return balas({ ok: false, pesan: 'Judul dan isi pesan wajib diisi' }, 400);
  if (!hanyaTiket && !semua && tujuan.length === 0) return balas({ ok: false, pesan: 'Pilih minimal 1 penerima' }, 400);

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

  const rahasia = bacaEnv('CRON_SECRET');
  const sandi = String(pengirim?.Password ?? '').trim();
  const sah = !!pengirim && !!sandi && (password ? sandi === password : tiketSah(rahasia, tiket, userId, sandi));
  if (!pengirim || !sah) {
    return balas({ ok: false, pesan: password ? 'Password salah' : 'Sesi habis, masukkan password sekali lagi', butuhPassword: true }, 403);
  }
  const peran = String(pengirim.Role ?? '').split(',').map((r) => r.trim());
  // Tiket saja boleh untuk Ketua & Bendahara (dipakai halaman proposal)
  const diizinkan = hanyaTiket ? [...BOLEH, 'Ketua', 'Bendahara'] : BOLEH;
  if (!peran.some((r) => diizinkan.includes(r))) return balas({ ok: false, pesan: 'Akun ini tidak boleh mengirim notifikasi' }, 403);
  const tiketBaru = rahasia ? buatTiket(rahasia, userId, sandi) : '';
  if (hanyaTiket) return balas({ ok: true, tiket: tiketBaru });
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
    return balas({ ok: true, tiket: tiketBaru });
  } catch (e) {
    console.error('[notif/kirim]', (e as Error).message);
    return balas({ ok: false, pesan: 'Gagal menghubungi Firebase' }, 502);
  }
};

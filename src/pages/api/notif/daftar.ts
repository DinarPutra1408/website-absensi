// Mendaftarkan HP (token FCM) ke topik "semua" dan topik pribadi user, supaya bisa menerima pengingat kegiatan.
// aksi "keluar": melepas HP dari topik saat user keluar akun (mis. HP dipinjam orang lain).
import type { APIRoute } from 'astro';
import { adaKunciFirebase, aturTopik } from '../../../lib/fcm';
import { TOPIK_SEMUA, topikUser } from '../../../lib/pengingat';

export const prerender = false;

const POLA_ID = /^[A-Za-z]{2,4}\d{1,8}$/;

function balas(data: object, status = 200): Response {
  return new Response(JSON.stringify(data), { status, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' } });
}

export const POST: APIRoute = async ({ request }) => {
  let body: { token?: unknown; userId?: unknown; userIdLama?: unknown; aksi?: unknown };
  try {
    body = JSON.parse(await request.text());
  } catch {
    return balas({ ok: false, pesan: 'Format data salah' }, 400);
  }

  const token = String(body.token ?? '');
  const userId = String(body.userId ?? '').trim();
  const lama = String(body.userIdLama ?? '').trim();
  if (token.length < 100 || token.length > 4096 || /\s/.test(token)) return balas({ ok: false, pesan: 'Token tidak valid' }, 400);
  if (!POLA_ID.test(userId)) return balas({ ok: false, pesan: 'ID user tidak valid' }, 400);
  if (!adaKunciFirebase()) return balas({ ok: false, pesan: 'Notifikasi belum diatur di server' }, 503);

  try {
    const topik = [TOPIK_SEMUA, topikUser(userId)];
    let galat: string[];
    if (body.aksi === 'keluar') {
      galat = await aturTopik(token, topik, 'hapus');
    } else {
      galat = await aturTopik(token, topik, 'tambah');
      if (lama && lama !== userId && POLA_ID.test(lama)) galat.push(...(await aturTopik(token, [topikUser(lama)], 'hapus')));
    }
    if (galat.length) console.warn('[notif/daftar]', galat.join(' | '));
    return balas({ ok: galat.length === 0, galat }, galat.length ? 502 : 200);
  } catch (e) {
    console.error('[notif/daftar]', (e as Error).message);
    return balas({ ok: false, pesan: 'Gagal menghubungi Firebase' }, 502);
  }
};

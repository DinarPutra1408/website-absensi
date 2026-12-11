// Dipanggil penjadwal GitHub Actions tiap ±10 menit (butuh header Authorization: Bearer CRON_SECRET).
// Mengirim pengingat kegiatan: agenda baru, H-1 hari, H-3 jam, H-30 menit.
//   ?dari=ISO&sampai=ISO  -> jendela waktu putaran ini (waktu mulai putaran sebelumnya s/d putaran ini)
//   ?uji=USR055           -> kirim 1 notifikasi tes ke user itu saja
import type { APIRoute } from 'astro';
import { adaKunciFirebase, bacaEnv, kirimKeTopik } from '../../../lib/fcm';
import { pengingatJatuhTempo, topikUser, type Kegiatan } from '../../../lib/pengingat';

export const prerender = false;

const MENIT = 60_000;

function balas(data: object, status = 200): Response {
  return new Response(JSON.stringify(data), { status, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' } });
}

export const GET: APIRoute = async ({ request, url }) => {
  const rahasia = bacaEnv('CRON_SECRET');
  if (!rahasia || request.headers.get('authorization') !== `Bearer ${rahasia}`) return balas({ ok: false }, 401);
  if (!adaKunciFirebase()) return balas({ ok: false, pesan: 'FIREBASE_SERVICE_ACCOUNT belum diatur' }, 503);

  const uji = (url.searchParams.get('uji') || '').trim();
  if (uji) {
    if (!/^[A-Za-z]{2,4}\d{1,8}$/.test(uji)) return balas({ ok: false, pesan: 'ID user tidak valid' }, 400);
    const h = await kirimKeTopik([topikUser(uji)], {
      judul: '✅ Tes notifikasi MM Tandes',
      isi: 'Kalau pesan ini muncul, pengingat kegiatan sudah aktif di HP ini.',
      tag: 'tes-notif',
      ttl: 3600,
    });
    if (h.galat.length) console.error('[notif/pengingat] uji', h.galat.join(' | '));
    return balas({ ok: h.gagal === 0, dikirim: h.ok, gagal: h.gagal });
  }

  const sekarang = Date.now();
  let sampai = Date.parse(url.searchParams.get('sampai') || '');
  if (Number.isNaN(sampai) || Math.abs(sampai - sekarang) > 60 * MENIT) sampai = sekarang;
  let dari = Date.parse(url.searchParams.get('dari') || '');
  if (Number.isNaN(dari)) dari = sampai - 10 * MENIT;
  // Penjadwal mati lama -> jangan kirim pengingat yang sudah basi
  dari = Math.max(dari, sampai - 3 * 60 * MENIT);
  if (dari >= sampai) return balas({ ok: true, dikirim: 0, pesan: 'Jendela kosong' });

  const apiUrl = bacaEnv('SECRET_SHEETS_API_URL') || bacaEnv('PUBLIC_SECRET_SHEETS_API_URL') || String(import.meta.env.PUBLIC_SECRET_SHEETS_API_URL ?? '');
  if (!apiUrl) return balas({ ok: false, pesan: 'URL API Sheets belum diatur' }, 503);

  let kegiatan: Kegiatan[];
  try {
    const res = await fetch(apiUrl, { redirect: 'follow' });
    const data = (await res.json()) as { jadwalKegiatan?: { data?: Kegiatan[] } };
    kegiatan = Array.isArray(data.jadwalKegiatan?.data) ? data.jadwalKegiatan.data : [];
  } catch (e) {
    console.error('[notif/pengingat] ambil jadwal', (e as Error).message);
    return balas({ ok: false, pesan: 'Gagal mengambil jadwal' }, 502);
  }

  const daftar = pengingatJatuhTempo(kegiatan, dari, sampai, sekarang);
  let dikirim = 0;
  let gagal = 0;
  for (const p of daftar) {
    const h = await kirimKeTopik(p.topik, { judul: p.judul, isi: p.isi, tag: p.tag, ttl: p.ttl, penting: p.penting, url: '/' });
    dikirim += h.ok;
    gagal += h.gagal;
    if (h.galat.length) console.error('[notif/pengingat]', p.id, p.jenis, h.galat.join(' | '));
    else console.log('[notif/pengingat] terkirim', p.id, p.jenis, `${p.topik.length} topik`);
  }

  return balas(
    {
      ok: gagal === 0,
      dari: new Date(dari).toISOString(),
      sampai: new Date(sampai).toISOString(),
      kegiatan: kegiatan.length,
      pengingat: daftar.map((p) => `${p.id}:${p.jenis}`),
      dikirim,
      gagal,
    },
    gagal ? 502 : 200,
  );
};

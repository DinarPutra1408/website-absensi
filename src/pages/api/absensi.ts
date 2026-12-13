// Absensi per agenda (sheet "Absensi" lewat Apps Script).
//   GET  ?agenda=ID                      daftar hadir/izin agenda itu (Panel Admin & Sekretaris)
//   POST {agenda, idUser, status}        status: Hadir | Izin | Hapus (Panel Admin)
import type { APIRoute } from 'astro';
import { daftarAgenda, hariJakarta } from '../../lib/agenda';
import { isianLog } from '../../lib/aktivitas';
import { perintahBerkunci } from '../../lib/berkunci';
import { bacaSesi, bisaPanel } from '../../lib/sesi';

export const prerender = false;

function balas(data: object, status = 200): Response {
  return new Response(JSON.stringify(data), { status, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' } });
}

export const GET: APIRoute = async ({ url, cookies }) => {
  try {
    const sesi = await bacaSesi(cookies, 60_000);
    if (!sesi) return balas({ ok: false, pesan: 'Sesi habis, silakan login lagi' }, 401);
    if (!bisaPanel(sesi.akun, 'absen') && !bisaPanel(sesi.akun, 'sekretaris')) return balas({ ok: false, pesan: 'Akunmu tidak boleh melihat absensi' }, 403);
    const agenda = String(url.searchParams.get('agenda') ?? '').trim().slice(0, 60);
    const h = await perintahBerkunci('absensi_daftar', { agenda_id: agenda });
    return balas(h, h.ok ? 200 : 409);
  } catch (e) {
    console.error('[absensi] ambil', (e as Error).message);
    return balas({ ok: false, pesan: 'Gagal menghubungi server, coba lagi' }, 502);
  }
};

export const POST: APIRoute = async ({ request, cookies }) => {
  let body: Record<string, unknown>;
  try {
    body = JSON.parse(await request.text());
  } catch {
    return balas({ ok: false, pesan: 'Format data salah' }, 400);
  }
  const teks = (k: string) => String(body[k] ?? '').trim().slice(0, 60);
  try {
    const sesi = await bacaSesi(cookies, 60_000);
    if (!sesi) return balas({ ok: false, pesan: 'Sesi habis, silakan login lagi' }, 401);
    if (!bisaPanel(sesi.akun, 'absen')) return balas({ ok: false, pesan: 'Akunmu tidak boleh mencatat absensi' }, 403);
    const status = teks('status');
    if (!['Hadir', 'Izin', 'Hapus'].includes(status)) return balas({ ok: false, pesan: 'Status tidak dikenal' }, 400);
    const agenda = daftarAgenda(sesi.data).find((a) => a.id === teks('agenda'));
    if (!agenda) return balas({ ok: false, pesan: 'Agenda tidak ditemukan. Muat ulang halaman.' }, 404);
    const h = await perintahBerkunci('absensi_catat', {
      agenda_id: agenda.id,
      id_user: teks('idUser'),
      status,
      hari_ini: agenda.tanggal === hariJakarta() ? '1' : '0',
      ...isianLog(sesi.akun, 'absensi', `mencatat absensi "${agenda.judul}"`, `absensi:${agenda.id}`),
    });
    return balas(h, h.ok ? 200 : 409);
  } catch (e) {
    console.error('[absensi] catat', (e as Error).message);
    return balas({ ok: false, pesan: 'Gagal menghubungi server, coba lagi' }, 502);
  }
};

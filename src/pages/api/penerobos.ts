// Kontak pengajar / pembina / keimaman dan centang "sudah dihubungi" per agenda.
// Nomor HP hanya dikirim ke Penerobos dan pengurus inti.
import type { APIRoute } from 'astro';
import { daftarAgenda } from '../../lib/agenda';
import { isianLog } from '../../lib/aktivitas';
import { perintahBerkunci } from '../../lib/berkunci';
import { bacaSesi, bisaPanel } from '../../lib/sesi';

export const prerender = false;

function balas(data: object, status = 200): Response {
  return new Response(JSON.stringify(data), { status, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' } });
}

export const POST: APIRoute = async ({ request, cookies }) => {
  let body: Record<string, unknown>;
  try {
    body = JSON.parse(await request.text());
  } catch {
    return balas({ ok: false, pesan: 'Format data salah' }, 400);
  }
  const teks = (k: string, maks = 100) => String(body[k] ?? '').trim().slice(0, maks);
  const aksi = teks('aksi');

  try {
    const sesi = await bacaSesi(cookies, 60_000);
    if (!sesi) return balas({ ok: false, pesan: 'Sesi habis, silakan login lagi' }, 401);
    if (!bisaPanel(sesi.akun, 'penerobos')) return balas({ ok: false, pesan: 'Khusus Penerobos dan pengurus inti' }, 403);
    const oleh = String(sesi.akun.Nama ?? '').trim();

    let h: any;
    if (aksi === 'daftar') h = await perintahBerkunci('terobos_daftar', { agenda: teks('agenda') });
    else if (aksi === 'tandai') {
      const judul = daftarAgenda(sesi.data).find((a) => a.id === teks('agenda'))?.judul ?? 'agenda';
      h = await perintahBerkunci('terobos_tandai', {
        agenda: teks('agenda'), kontak_id: teks('kontakId'), sudah: body.sudah === true ? '1' : '0', nama: oleh,
        ...isianLog(sesi.akun, 'penerobos', `menghubungi pengajar/penasehat untuk "${judul}"`, `terobos:${teks('agenda')}`),
      });
    }
    else if (aksi === 'simpan') h = await perintahBerkunci('kontak_simpan', { id: teks('id'), kategori: teks('kategori'), nama: teks('nama'), nomor: teks('nomor', 30), oleh, ...isianLog(sesi.akun, 'penerobos', `menyimpan nomor kontak ${teks('nama')}`) });
    else if (aksi === 'hapus') h = await perintahBerkunci('kontak_hapus', { id: teks('id'), ...isianLog(sesi.akun, 'penerobos', 'menghapus satu nomor kontak') });
    else return balas({ ok: false, pesan: 'Perintah tidak dikenal' }, 400);
    return balas(h, h.ok ? 200 : 409);
  } catch (e) {
    console.error('[penerobos]', (e as Error).message);
    return balas({ ok: false, pesan: 'Gagal menghubungi server, coba lagi' }, 502);
  }
};

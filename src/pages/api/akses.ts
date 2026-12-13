// Hak Akses: hanya Ketua Umum yang boleh mengubah jabatan dan izin panel anggota.
import type { APIRoute } from 'astro';
import { isianLog } from '../../lib/aktivitas';
import { perintahBerkunci } from '../../lib/berkunci';
import { bacaSesi, idDari, JABATAN_DIATUR, PANEL, peranDari, punya } from '../../lib/sesi';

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
  const daftar = (k: string) => (Array.isArray(body[k]) ? (body[k] as unknown[]).map(String) : []);
  try {
    const sesi = await bacaSesi(cookies);
    if (!sesi) return balas({ ok: false, pesan: 'Sesi habis, silakan login lagi' }, 401);
    if (!punya(sesi.akun, ['Ketua Umum'])) return balas({ ok: false, pesan: 'Hanya Ketua Umum yang bisa mengatur hak akses' }, 403);
    const sasaran = sesi.data.users.find((u) => idDari(u) === String(body.id ?? '').trim());
    if (!sasaran) return balas({ ok: false, pesan: 'Anggota tidak ditemukan' }, 404);
    const lama = peranDari(sasaran);
    if (lama.includes('Admin')) return balas({ ok: false, pesan: 'Akun Admin tidak bisa diubah' }, 403);

    // Jabatan di luar daftar (mis. Ketua Umum) dibiarkan; urutan lama dipertahankan
    const diminta = JABATAN_DIATUR.filter((j) => daftar('jabatan').includes(j));
    const tetap = lama.filter((j) => j !== 'User' && (!JABATAN_DIATUR.includes(j) || diminta.includes(j)));
    const jabatan = [...tetap, ...diminta.filter((j) => !tetap.includes(j))];
    // Izin panel yang sudah didapat dari jabatan tidak perlu disimpan lagi
    const akses = PANEL.filter((p) => daftar('akses').includes(p.kunci) && !p.jabatan.some((j) => jabatan.includes(j))).map((p) => p.kunci);

    const h = await perintahBerkunci('akses_simpan', {
      id_user: idDari(sasaran),
      role: jabatan.join(', ') || 'User',
      akses: akses.join(','),
      ...isianLog(sesi.akun, 'akses', `mengubah hak akses ${String(sasaran.Nama ?? '').trim()}`),
    });
    if (!h.ok) return balas(h, 409);
    return balas({ ok: true, role: jabatan.join(', ') || 'User', akses: akses.join(',') });
  } catch (e) {
    console.error('[akses]', (e as Error).message);
    return balas({ ok: false, pesan: 'Gagal menghubungi server, coba lagi' }, 502);
  }
};

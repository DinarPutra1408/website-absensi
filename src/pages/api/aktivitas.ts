// Lonceng riwayat: apa saja yang dilakukan pengurus. Sekalian mengirim profil terbaru
// (jabatan & hak akses bisa diubah Ketua Umum kapan saja) untuk menyusun menu panel.
import type { APIRoute } from 'astro';
import { perintahBerkunci } from '../../lib/berkunci';
import { bacaSesi, profil, punya, punyaPanel } from '../../lib/sesi';

export const prerender = false;

function balas(data: object, status = 200): Response {
  return new Response(JSON.stringify(data), { status, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' } });
}

export const GET: APIRoute = async ({ cookies }) => {
  try {
    const sesi = await bacaSesi(cookies, 60_000);
    if (!sesi) return balas({ ok: false }, 401);
    const akun = profil(sesi.akun);
    // Anggota biasa tidak mendapat riwayat
    if (!punyaPanel(sesi.akun)) return balas({ ok: true, akun, daftar: null });
    const h = await perintahBerkunci('aktivitas_daftar');
    if (!h.ok) return balas({ ok: true, akun, daftar: null, pesan: h.pesan });
    // Perubahan hak akses hanya terlihat oleh Ketua Umum
    const ketum = punya(sesi.akun, ['Ketua Umum']);
    return balas({ ok: true, akun, daftar: (h.daftar as { jenis: string }[]).filter((x) => ketum || x.jenis !== 'akses') });
  } catch (e) {
    console.error('[aktivitas]', (e as Error).message);
    return balas({ ok: false }, 502);
  }
};

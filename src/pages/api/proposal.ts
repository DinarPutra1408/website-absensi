// Pengajuan & persetujuan proposal. Data disimpan di sheet "Proposal" lewat Apps Script;
// pengirim dicek di server (peran dari Sheets + tiket login atau password) seperti kirim notifikasi.
// Disetujui kalau Ketua Umum DAN Bendahara sudah setuju.
import type { APIRoute } from 'astro';
import { adaKunciFirebase, bacaEnv, kirimKeTopik } from '../../lib/fcm';
import { topikUser } from '../../lib/pengingat';
import { buatTiket, tiketSah } from '../../lib/tiket';

export const prerender = false;

const PENGURUS = ['Admin', 'Ketua Umum', 'Wakil Ketua', 'Ketua', 'Sekretaris', 'Bendahara'];

interface Akun {
  ID_User?: string;
  Nama?: string;
  Password?: unknown;
  Role?: string;
}

const peranDari = (u: Akun) => String(u.Role ?? '').split(',').map((r) => r.trim());

function balas(data: object, status = 200): Response {
  return new Response(JSON.stringify(data), { status, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' } });
}

export const POST: APIRoute = async ({ request }) => {
  let body: Record<string, unknown>;
  try {
    body = JSON.parse(await request.text());
  } catch {
    return balas({ ok: false, pesan: 'Format data salah' }, 400);
  }
  const teks = (k: string) => String(body[k] ?? '').trim();
  const userId = teks('userId');
  const password = teks('password');
  const tiket = teks('tiket');
  const aksi = teks('aksi');
  if (!userId || (!password && !tiket)) return balas({ ok: false, pesan: 'Masukkan password akunmu', butuhPassword: true }, 400);

  const apiUrl = bacaEnv('SECRET_SHEETS_API_URL') || bacaEnv('PUBLIC_SECRET_SHEETS_API_URL') || String(import.meta.env.PUBLIC_SECRET_SHEETS_API_URL ?? '');
  const kunci = bacaEnv('PROPOSAL_SECRET');
  const rahasia = bacaEnv('CRON_SECRET');
  if (!kunci) return balas({ ok: false, pesan: 'Persetujuan online belum diatur di server' }, 503);

  let users: Akun[];
  try {
    const data = (await (await fetch(apiUrl, { redirect: 'follow' })).json()) as { users?: Akun[] };
    users = data.users ?? [];
  } catch {
    return balas({ ok: false, pesan: 'Gagal memeriksa akun, coba lagi' }, 502);
  }

  const akun = users.find((u) => String(u.ID_User).trim() === userId);
  const sandi = String(akun?.Password ?? '').trim();
  const sah = !!akun && !!sandi && (password ? sandi === password : tiketSah(rahasia, tiket, userId, sandi));
  if (!akun || !sah) return balas({ ok: false, pesan: password ? 'Password salah' : 'Sesi habis, masukkan password sekali lagi', butuhPassword: true }, 403);
  const peran = peranDari(akun);
  if (!peran.some((r) => PENGURUS.includes(r))) return balas({ ok: false, pesan: 'Khusus pengurus' }, 403);

  async function sheets(perintah: string, isi: Record<string, string> = {}): Promise<any> {
    const res = await fetch(apiUrl, {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: new URLSearchParams({ action: perintah, kunci, ...isi }).toString(),
      redirect: 'follow',
    });
    const t = await res.text();
    if (t.includes('Perintah tidak dikenal')) return { ok: false, pesan: 'Apps Script belum di-redeploy' };
    try {
      return JSON.parse(t);
    } catch {
      return { ok: false, pesan: 'Spreadsheet tidak merespons dengan benar' };
    }
  }

  // Notifikasi gagal tidak membatalkan pengajuan / keputusan
  async function beriTahu(ids: string[], judul: string, isi: string) {
    if (!adaKunciFirebase() || !ids.length) return;
    try {
      await kirimKeTopik(ids.map(topikUser), { judul, isi, url: '/proposal', tag: `proposal-${Date.now()}`, ttl: 3 * 24 * 60 * 60 });
    } catch (e) {
      console.error('[proposal] notif', (e as Error).message);
    }
  }

  const namaAkun = String(akun.Nama ?? '').trim();
  const tiketBaru = rahasia ? buatTiket(rahasia, userId, sandi) : '';
  const sukses = (data: object) => balas({ ...data, tiket: tiketBaru });

  try {
    if (aksi === 'daftar') {
      const h = await sheets('proposal_daftar');
      return h.ok ? sukses(h) : balas(h, 502);
    }
    if (aksi === 'ambil') {
      const h = await sheets('proposal_ambil', { id: teks('id') });
      return h.ok ? sukses(h) : balas(h, 404);
    }
    if (aksi === 'ajukan') {
      const judul = teks('judul').slice(0, 200);
      const h = await sheets('proposal_simpan', {
        id: teks('id'),
        judul,
        total: teks('total').slice(0, 30),
        data: teks('data'),
        pengaju_id: userId,
        pengaju_nama: namaAkun,
      });
      if (!h.ok) return balas(h, 400);
      const penyetuju = users.filter((u) => peranDari(u).some((r) => r === 'Ketua Umum' || r === 'Bendahara')).map((u) => String(u.ID_User));
      await beriTahu(penyetuju, '📝 Proposal menunggu persetujuan', `${judul}\nDiajukan oleh ${namaAkun}`);
      return sukses(h);
    }
    if (aksi === 'putuskan') {
      const sebagai = teks('sebagai');
      const boleh = sebagai === 'ketua' ? peran.includes('Ketua Umum') : sebagai === 'bendahara' && peran.includes('Bendahara');
      if (!boleh) return balas({ ok: false, pesan: 'Yang bisa memutuskan hanya Ketua Umum dan Bendahara' }, 403);
      const keputusan = teks('keputusan');
      const h = await sheets('proposal_putuskan', {
        id: teks('id'),
        versi: teks('versi'),
        peran: sebagai,
        keputusan,
        nama: namaAkun,
        catatan: teks('catatan').slice(0, 500),
      });
      if (!h.ok) return balas(h, 409);
      const hasil =
        h.status === 'Disetujui' ? '✅ Proposal disetujui' : h.status === 'Revisi' ? '✏️ Proposal perlu revisi' : h.status === 'Ditolak' ? '❌ Proposal ditolak' : '👍 Satu persetujuan masuk';
      await beriTahu([String(h.pengaju_id)], hasil, `${h.judul}\nOleh ${namaAkun}${teks('catatan') ? `: ${teks('catatan')}` : ''}`);
      return sukses(h);
    }
    return balas({ ok: false, pesan: 'Perintah tidak dikenal' }, 400);
  } catch (e) {
    console.error('[proposal]', (e as Error).message);
    return balas({ ok: false, pesan: 'Gagal menghubungi server, coba lagi' }, 502);
  }
};

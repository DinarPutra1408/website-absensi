// Pengajuan & persetujuan proposal (sheet "Proposal" lewat Apps Script). Wajib sudah login.
// Alur: diajukan (Menunggu) -> diperiksa Bendahara, boleh mengubah RAB saja (Diperiksa)
//       -> di-ACC Ketua Umum (Disetujui). Bendahara / Ketua Umum bisa mengembalikan (Revisi).
import type { APIRoute } from 'astro';
import { perintahBerkunci } from '../../lib/berkunci';
import { adaKunciFirebase, kirimKeTopik } from '../../lib/fcm';
import { topikUser } from '../../lib/pengingat';
import { bacaSesi, idDari, PENGURUS, peranDari, punya } from '../../lib/sesi';
import type { Akun } from '../../lib/sheets';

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
  const teks = (k: string) => String(body[k] ?? '').trim();
  const aksi = teks('aksi');

  try {
    const sesi = await bacaSesi(cookies);
    if (!sesi) return balas({ ok: false, pesan: 'Sesi habis, silakan login lagi' }, 401);
    const { akun, data } = sesi;
    if (!punya(akun, PENGURUS)) return balas({ ok: false, pesan: 'Khusus pengurus' }, 403);
    const userId = idDari(akun);
    const namaAkun = String(akun.Nama ?? '').trim();

    const idPeran = (peran: string) => data.users.filter((u: Akun) => peranDari(u).includes(peran)).map(idDari);
    // Notifikasi gagal tidak membatalkan pengajuan / keputusan
    const beriTahu = async (ids: string[], judul: string, isi: string, url = '/proposal') => {
      if (!adaKunciFirebase() || !ids.length) return;
      try {
        await kirimKeTopik(ids.map(topikUser), { judul, isi, url, tag: `proposal-${Date.now()}`, ttl: 3 * 24 * 60 * 60 });
      } catch (e) {
        console.error('[proposal] notif', (e as Error).message);
      }
    };

    if (aksi === 'daftar') {
      const h = await perintahBerkunci('proposal_daftar');
      return balas(h, h.ok ? 200 : 502);
    }
    if (aksi === 'ambil') {
      const h = await perintahBerkunci('proposal_ambil', { id: teks('id') });
      return balas(h, h.ok ? 200 : 404);
    }
    if (aksi === 'ajukan') {
      const judul = teks('judul').slice(0, 200);
      const h = await perintahBerkunci('proposal_simpan', {
        id: teks('id'),
        versi: teks('versi'),
        judul,
        total: teks('total').slice(0, 30),
        data: teks('data'),
        pengaju_id: userId,
        pengaju_nama: namaAkun,
      });
      if (!h.ok) return balas(h, 409);
      await beriTahu(idPeran('Bendahara'), '📝 Proposal perlu dicek', `${judul}\nDiajukan oleh ${namaAkun}`, '/bendahara/dashboard');
      return balas(h);
    }

    if (aksi === 'rab' || aksi === 'putuskan') {
      const sebagai = aksi === 'rab' ? 'bendahara' : teks('sebagai');
      const boleh = sebagai === 'ketua' ? punya(akun, ['Ketua Umum']) : sebagai === 'bendahara' && punya(akun, ['Bendahara']);
      if (!boleh) return balas({ ok: false, pesan: 'Yang bisa memutuskan hanya Bendahara dan Ketua Umum' }, 403);

      if (aksi === 'rab') {
        const h = await perintahBerkunci('proposal_rab', {
          id: teks('id'),
          versi: teks('versi'),
          anggaran: teks('anggaran'),
          total: teks('total').slice(0, 30),
          nama: namaAkun,
        });
        if (!h.ok) return balas(h, 409);
        await beriTahu([String(h.pengaju_id)], '💰 RAB proposalmu diubah Bendahara', `${h.judul}\nOleh ${namaAkun}`);
        return balas(h);
      }

      const keputusan = teks('keputusan');
      const catatan = teks('catatan').slice(0, 500);
      const h = await perintahBerkunci('proposal_putuskan', { id: teks('id'), versi: teks('versi'), peran: sebagai, keputusan, nama: namaAkun, catatan });
      if (!h.ok) return balas(h, 409);
      const hasil =
        h.status === 'Disetujui' ? '✅ Proposal di-ACC Ketua Umum' : h.status === 'Diperiksa' ? '👍 RAB sudah dicek Bendahara' : h.status === 'Revisi' ? '✏️ Proposal dikembalikan' : '❌ Proposal ditolak';
      const keterangan = `${h.judul}\nOleh ${namaAkun}${catatan ? `: ${catatan}` : ''}`;
      await beriTahu([String(h.pengaju_id)], hasil, keterangan);
      if (h.status === 'Diperiksa') await beriTahu(idPeran('Ketua Umum'), '📝 Proposal menunggu ACC', keterangan);
      return balas(h);
    }
    return balas({ ok: false, pesan: 'Perintah tidak dikenal' }, 400);
  } catch (e) {
    console.error('[proposal]', (e as Error).message);
    return balas({ ok: false, pesan: 'Gagal menghubungi server, coba lagi' }, 502);
  }
};

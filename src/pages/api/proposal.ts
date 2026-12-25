// Pengajuan & persetujuan proposal (sheet "Proposal" lewat Apps Script). Wajib sudah login.
// Alur: diajukan (Menunggu) -> diperiksa Bendahara, boleh mengubah RAB saja (Diperiksa)
//       -> di-ACC Ketua Umum atau Wakil Ketua (Disetujui). Bendahara / Ketua Umum / Wakil Ketua bisa mengembalikan (Revisi).
// Ketua Umum dan Wakil Ketua juga boleh mengubah RAB, termasuk setelah ACC.
import type { APIRoute } from 'astro';
import { isianLog } from '../../lib/aktivitas';
import { perintahBerkunci } from '../../lib/berkunci';
import { adaKunciFirebase, kirimKeTopik } from '../../lib/fcm';
import { topikUser } from '../../lib/pengingat';
import { bacaSesi, bisaPanel, cekAcc, cekRab, idDari, jabatanAcc, peranDari } from '../../lib/sesi';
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
    if (!bisaPanel(akun, 'proposal') && !bisaPanel(akun, 'bendahara')) return balas({ ok: false, pesan: 'Khusus pengurus' }, 403);
    const userId = idDari(akun);
    const namaAkun = String(akun.Nama ?? '').trim();

    const idPeran = (...peran: string[]) => data.users.filter((u: Akun) => peranDari(u).some((r) => peran.includes(r))).map(idDari);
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
        ...isianLog(akun, 'proposal', `mengajukan proposal "${judul}"`),
      });
      if (!h.ok) return balas(h, 409);
      const pemeriksa = data.users.filter(cekRab).map(idDari);
      await beriTahu(pemeriksa, '📝 Proposal perlu dicek', `${judul}\nDiajukan oleh ${namaAkun}`, '/bendahara/dashboard');
      return balas(h);
    }

    if (aksi === 'rab' || aksi === 'putuskan') {
      const sebagai = teks('sebagai') || (aksi === 'rab' ? 'bendahara' : '');
      const boleh = sebagai === 'ketua' ? cekAcc(akun) : sebagai === 'bendahara' && cekRab(akun);
      if (!boleh) return balas({ ok: false, pesan: 'Yang bisa memutuskan hanya Bendahara, Ketua Umum, dan Wakil Ketua' }, 403);
      // Jabatan ikut dicatat (Ketua Umum / Wakil Ketua) supaya cap persetujuan di dokumen jelas siapa yang ACC
      const jabatan = sebagai === 'ketua' ? jabatanAcc(akun) : 'Bendahara';
      const namaCatat = sebagai === 'ketua' ? `${namaAkun} (${jabatan})` : namaAkun;

      if (aksi === 'rab') {
        const h = await perintahBerkunci('proposal_rab', {
          id: teks('id'),
          versi: teks('versi'),
          anggaran: teks('anggaran'),
          total: teks('total').slice(0, 30),
          nama: namaAkun,
          peran: sebagai,
          ...isianLog(akun, 'proposal', 'mengubah RAB proposal "{judul}" (diajukan {pengaju})'),
        });
        if (!h.ok) return balas(h, 409);
        await beriTahu([String(h.pengaju_id)], `💰 RAB proposalmu diubah ${jabatan}`, `${h.judul}\nOleh ${namaAkun}`);
        return balas(h);
      }

      const keputusan = teks('keputusan');
      const catatan = teks('catatan').slice(0, 500);
      const kalimat =
        keputusan === 'setuju'
          ? sebagai === 'ketua' ? `meng-ACC proposal "{judul}" sebagai ${jabatan}` : 'meneruskan proposal "{judul}" ke Ketua Umum / Wakil Ketua'
          : keputusan === 'revisi' ? 'mengembalikan proposal "{judul}"' : 'menolak proposal "{judul}"';
      const h = await perintahBerkunci('proposal_putuskan', {
        id: teks('id'), versi: teks('versi'), peran: sebagai, keputusan, nama: namaCatat, catatan,
        ...isianLog(akun, 'proposal', `${kalimat} (diajukan {pengaju})${catatan ? `: ${catatan}` : ''}`),
      });
      if (!h.ok) return balas(h, 409);
      const hasil =
        h.status === 'Disetujui' ? `✅ Proposal di-ACC ${jabatan}` : h.status === 'Diperiksa' ? '👍 RAB sudah dicek Bendahara' : h.status === 'Revisi' ? '✏️ Proposal dikembalikan' : '❌ Proposal ditolak';
      const keterangan = `${h.judul}\nOleh ${namaAkun}${catatan ? `: ${catatan}` : ''}`;
      await beriTahu([String(h.pengaju_id)], hasil, keterangan);
      if (h.status === 'Diperiksa') await beriTahu(idPeran('Ketua Umum', 'Wakil Ketua'), '📝 Proposal menunggu ACC', keterangan);
      return balas(h);
    }
    return balas({ ok: false, pesan: 'Perintah tidak dikenal' }, 400);
  } catch (e) {
    console.error('[proposal]', (e as Error).message);
    return balas({ ok: false, pesan: 'Gagal menghubungi server, coba lagi' }, 502);
  }
};

// Data rekap kehadiran, sudah dibatasi sesuai hak orang yang membuka:
//   semua    -> seluruh anggota      kelompok -> Ketua: kelompoknya sendiri      sendiri -> dirinya saja
// ?id=USR... mempersempit ke satu orang (harus termasuk yang boleh dilihat).
import type { APIRoute } from 'astro';
import { daftarAgenda, hariJakarta } from '../../lib/agenda';
import { perintahBerkunci } from '../../lib/berkunci';
import type { AgendaRekap, Catatan, OrangRekap } from '../../lib/rekap';
import { bacaSesi, idDari, kelompokDari, lingkupRekap, peranDari } from '../../lib/sesi';

export const prerender = false;

function balas(data: object, status = 200): Response {
  return new Response(JSON.stringify(data), { status, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' } });
}

export const GET: APIRoute = async ({ url, cookies }) => {
  try {
    const sesi = await bacaSesi(cookies, 60_000);
    if (!sesi) return balas({ ok: false, pesan: 'Sesi habis, silakan login lagi' }, 401);
    const { akun, data } = sesi;
    const lingkup = lingkupRekap(akun);
    const kelompok = kelompokDari(akun);
    const saya = idDari(akun);

    let orang = data.users.filter((u) => {
      if (!idDari(u) || peranDari(u).includes('Admin')) return false;
      if (lingkup === 'semua') return true;
      if (lingkup === 'kelompok') return idDari(u) === saya || kelompokDari(u).toLowerCase() === kelompok.toLowerCase();
      return idDari(u) === saya;
    });
    const diminta = String(url.searchParams.get('id') ?? '').trim();
    if (diminta) {
      orang = orang.filter((u) => idDari(u) === diminta);
      if (!orang.length) return balas({ ok: false, pesan: 'Kamu tidak boleh melihat rekap orang ini' }, 403);
    }

    const anggota: OrangRekap[] = orang
      .map((u) => ({
        id: idDari(u),
        nama: String(u.Nama ?? '').trim(),
        kelompok: kelompokDari(u) || '-',
        gender: String(u.Gender ?? ''),
        jabatan: peranDari(u).filter((p) => p !== 'User').join(', '),
        aktif: (String(u.Status_Anggota ?? '').trim() || 'Aktif').toLowerCase() === 'aktif',
      }))
      .sort((a, b) => a.nama.localeCompare(b.nama, 'id'));
    const ids = new Set(anggota.map((o) => o.id));

    const h = await perintahBerkunci('rekap_absensi');
    if (!h.ok) return balas(h, 409);
    const semuaCatatan = h.catatan as Catatan[];
    const diabsen = new Set(semuaCatatan.map((c) => c[0]));
    const catatan = semuaCatatan.filter((c) => ids.has(c[1]));

    const mentah = new Map(((data.jadwalKegiatan?.data ?? []) as Record<string, unknown>[]).map((k) => [String(k.ID ?? '').trim(), k]));
    const teks = (k: Record<string, unknown> | undefined, n: string) => String(k?.[n] ?? '').trim();
    // Catatan lama bisa berisi daftar nama semua orang: tidak ikut dikirim
    const tanpaDaftar = (t: string) => t.replace(/=== DAFTAR HADIR ===[\s\S]*?=== AKHIR DAFTAR ===/g, '').trim();
    const agenda: AgendaRekap[] = daftarAgenda(data).map((a) => {
      const k = mentah.get(a.id);
      return {
        id: a.id,
        judul: a.judul,
        tanggal: a.tanggal,
        jam: a.jam,
        tempat: a.tempat,
        pengajar: teks(k, 'Pengajar'),
        diundang: a.diundang ? a.diundang.filter((id) => ids.has(id)) : null,
        diabsen: diabsen.has(a.id),
        batal: /batal|tunda/i.test(`${teks(k, 'Status')} ${teks(k, 'Status_Pelaksanaan')}`),
        pelaksanaan: teks(k, 'Status_Pelaksanaan'),
        materi: teks(k, 'Laporan_Materi'),
        catatan: lingkup === 'sendiri' ? '' : tanpaDaftar(teks(k, 'Catatan_Pelaksanaan')),
        saran: lingkup === 'sendiri' ? '' : teks(k, 'Saran'),
      };
    });

    return balas({ ok: true, lingkup, kelompok, hariIni: hariJakarta(), agenda, anggota, catatan });
  } catch (e) {
    console.error('[rekap]', (e as Error).message);
    return balas({ ok: false, pesan: 'Gagal menghubungi server, coba lagi' }, 502);
  }
};

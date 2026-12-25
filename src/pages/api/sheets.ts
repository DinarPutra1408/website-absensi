// Perantara ke Google Sheets untuk halaman dashboard. Wajib sudah login (cookie sesi):
//   GET  data sesuai peran, tanpa kolom password
//   POST perintah tulis (format sama seperti Apps Script), hanya yang ada di daftar AKSI
import type { APIRoute } from 'astro';
import { ambilData, kirimSheets, type Akun, type DataSheets } from '../../lib/sheets';
import { daftarAgenda } from '../../lib/agenda';
import { isianLog } from '../../lib/aktivitas';
import { aksesDari, bacaSesi, bisaPanel, idDari, INTI, kelompokDari, pasangSesi, PENEROBOS, PENGURUS, punya, type Panel } from '../../lib/sesi';

export const prerender = false;

// Kolom DataUser yang boleh sampai ke browser. Kolom lain (termasuk password) dibuang.
const KOLOM = [
  'ID_User', 'id_user', 'ID', 'Nama', 'nama', 'Gender', 'gender', 'Kelompok', 'NamaKelompok', 'Nama_Kelompok', 'kelompok',
  'Role', 'Status_Anggota', 'Status_Hari_Ini', 'status_hari_ini', 'Total_Hadir', 'total_hadir',
];

const JADWAL = [
  'tanggal', 'tanggal_selesai', 'jam_mulai', 'jam_selesai', 'judul_besar', 'sub_judul', 'pengajar', 'mc', 'tempat',
  'peserta', 'deskripsi', 'status', 'dibuat_oleh', 'sesi_json', 'assigned_users', 'prioritas',
];
const TRANSAKSI = ['tanggal', 'kegiatan', 'debet', 'kredit', 'catatan', 'input_oleh'];

// Panel mana yang boleh menjalankan apa ([] = siapa pun yang sudah login), dan isian yang diteruskan
const AKSI: Record<string, { panel: Panel[]; isian: string[] }> = {
  absen: { panel: ['absen'], isian: ['id_user'] },
  izin: { panel: ['absen'], isian: ['id_user'] },
  hapus_absen: { panel: ['absen'], isian: ['id_user'] },
  clear_all_hari_ini: { panel: ['absen'], isian: [] },
  update_settings: { panel: ['absen'], isian: ['target_harian'] },
  tambah_user: { panel: ['ketua', 'absen'], isian: ['id_user', 'nama', 'gender', 'kelompok', 'status_anggota'] },
  update_user_kelompok: { panel: ['ketua'], isian: ['user_id', 'nama', 'gender', 'kelompok', 'status_anggota', 'ketua_kelompok'] },
  hapus_user_kelompok: { panel: ['ketua'], isian: ['user_id', 'ketua_kelompok'] },
  tambah_jadwal_kegiatan: { panel: ['sekretaris'], isian: JADWAL },
  update_jadwal_kegiatan: { panel: ['sekretaris'], isian: [...JADWAL, 'row_number'] },
  hapus_jadwal_kegiatan: { panel: ['sekretaris'], isian: ['row_number'] },
  update_laporan_kegiatan: { panel: ['sekretaris'], isian: ['row_number', 'status_pelaksanaan', 'jumlah_hadir', 'laporan_materi', 'catatan_pelaksanaan', 'saran'] },
  tambah_rab: { panel: ['bendahara'], isian: ['tanggal', 'nama_kegiatan', 'no_item', 'jenis_pengeluaran', 'volume', 'satuan', 'harga_satuan', 'total', 'input_oleh'] },
  update_persetujuan_rab: { panel: ['bendahara'], isian: ['row_index', 'status', 'disetujui_oleh'] },
  tambah_transaksi: { panel: ['bendahara'], isian: TRANSAKSI },
  update_transaksi: { panel: ['bendahara'], isian: [...TRANSAKSI, 'row_number'] },
  hapus_transaksi: { panel: ['bendahara'], isian: ['row_number'] },
  ubah_password: { panel: [], isian: ['id_user', 'password_lama', 'password_baru'] },
};

/** Catatan riwayat untuk tiap perintah (tanpa isi rahasia seperti password atau nominal) */
function riwayat(aksi: string, isi: Record<string, string>, data: DataSheets, akun: Akun): Record<string, string> {
  const orang = () => String(data.users.find((u) => idDari(u) === String(isi.user_id ?? '').trim())?.Nama ?? isi.nama ?? isi.user_id ?? '');
  const agenda = () => daftarAgenda(data).find((a) => String(a.row) === String(isi.row_number))?.judul ?? 'agenda';
  const log = (jenis: string, pesan: string, gabung = '') => isianLog(akun, jenis, pesan, gabung);
  switch (aksi) {
    case 'absen':
    case 'izin':
    case 'hapus_absen':
      return log('absensi', 'mencatat absensi hari ini (tanpa agenda)', 'absensi:umum');
    case 'clear_all_hari_ini':
      return log('absensi', 'mengosongkan daftar hadir hari ini');
    case 'update_settings':
      return log('absensi', `mengubah target pengajian sebulan menjadi ${isi.target_harian}`);
    case 'tambah_user':
      return log('anggota', `menambah anggota ${isi.nama}`);
    case 'update_user_kelompok':
      return log('anggota', String(isi.status_anggota ?? '').trim()
        ? `mengubah data/status anggota ${orang()} (status: ${String(isi.status_anggota).trim().slice(0, 20)})`
        : `mengubah data anggota ${orang()}`);
    case 'hapus_user_kelompok':
      return log('anggota', `menghapus anggota ${orang()}`);
    case 'tambah_jadwal_kegiatan':
      return log('agenda', `membuat agenda "${isi.judul_besar}"`);
    case 'update_jadwal_kegiatan':
      return log('agenda', `mengubah agenda "${isi.judul_besar}"`);
    case 'hapus_jadwal_kegiatan':
      return log('agenda', `menghapus agenda "${agenda()}"`);
    case 'update_laporan_kegiatan':
      return log('laporan', `mengisi laporan "${agenda()}"`, `laporan:${isi.row_number}`);
    case 'tambah_transaksi':
      return log('keuangan', `mencatat transaksi "${isi.kegiatan}"`);
    case 'update_transaksi':
      return log('keuangan', `mengubah transaksi "${isi.kegiatan}"`);
    case 'hapus_transaksi':
      return log('keuangan', 'menghapus satu transaksi keuangan');
    default:
      return {};
  }
}

function teks(isi: string, status = 200): Response {
  return new Response(isi, { status, headers: { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' } });
}
const gagal = (pesan: string, status: number) => teks(`KATA_KUNCI_GAGAL: ${pesan}`, status);

function rapikan(u: Akun): Akun {
  return Object.fromEntries(KOLOM.filter((k) => k in u).map((k) => [k, u[k]]));
}

function saring(data: DataSheets, akun: Akun) {
  const semuaAnggota = (['absen', 'ketua', 'sekretaris'] as const).some((p) => bisaPanel(akun, p));
  return {
    users: (semuaAnggota ? data.users : [akun]).map(rapikan),
    settings: Object.fromEntries(Object.entries(data.settings ?? {}).filter(([k]) => /^target/i.test(k))),
    jadwalKegiatan: data.jadwalKegiatan,
    ...(bisaPanel(akun, 'bendahara') ? { keuangan: data.keuangan, rab: data.rab } : {}),
  };
}

export const GET: APIRoute = async ({ cookies }) => {
  try {
    const sesi = await bacaSesi(cookies);
    if (!sesi) return gagal('Sesi habis, silakan masuk lagi', 401);
    return new Response(JSON.stringify(saring(sesi.data, sesi.akun)), {
      headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' },
    });
  } catch (e) {
    console.error('[sheets] ambil', (e as Error).message);
    return gagal('Gagal mengambil data', 502);
  }
};

export const POST: APIRoute = async ({ request, cookies }) => {
  const form = new URLSearchParams(await request.text());
  const aksi = form.get('action') ?? '';
  const aturan = Object.hasOwn(AKSI, aksi) ? AKSI[aksi] : undefined;
  if (!aturan) return gagal('Perintah tidak dikenal', 400);

  try {
    const sesi = await bacaSesi(cookies, 60_000);
    if (!sesi) return gagal('Sesi habis, silakan masuk lagi', 401);
    const { akun, data } = sesi;
    if (aturan.panel.length && !aturan.panel.some((p) => bisaPanel(akun, p))) return gagal('Akunmu tidak boleh melakukan ini', 403);

    const isi: Record<string, string> = { action: aksi };
    for (const k of aturan.isian) {
      const v = form.get(k);
      if (v !== null) isi[k] = v;
    }

    if (aksi === 'tambah_user' && data.users.some((u) => idDari(u) === String(isi.id_user ?? '').trim())) {
      return gagal('ID kartu sudah dipakai', 409);
    }
    // Lewat Panel Ketua (bukan pengurus inti / petugas absen) dikunci ke kelompoknya sendiri
    const perluKelompok = ['tambah_user', 'update_user_kelompok', 'hapus_user_kelompok'].includes(aksi);
    if (perluKelompok && !punya(akun, INTI) && !(aksi === 'tambah_user' && bisaPanel(akun, 'absen'))) {
      const kelompok = kelompokDari(akun);
      if (!kelompok) return gagal('Kelompok akunmu belum diisi', 403);
      if (aksi === 'tambah_user') isi.kelompok = kelompok;
      else isi.ketua_kelompok = kelompok;
    }
    // Status anggota pengurus (Ketua, Sekretaris, dst.) hanya boleh diubah pengurus inti
    if (aksi === 'update_user_kelompok' && String(isi.status_anggota ?? '').trim() && !punya(akun, INTI)) {
      const sasaran = data.users.find((u) => idDari(u) === String(isi.user_id ?? '').trim());
      const lama = String(sasaran?.Status_Anggota ?? '').trim() || 'Aktif';
      const baru = String(isi.status_anggota).trim();
      if (sasaran && baru.toLowerCase() !== lama.toLowerCase() && (punya(sasaran, [...PENGURUS, PENEROBOS]) || aksesDari(sasaran).length)) {
        return gagal('Status pengurus hanya bisa diubah Ketua Umum atau Wakil Ketua', 403);
      }
    }
    // Pengurus tidak boleh dihapus dari panel Ketua
    if (aksi === 'hapus_user_kelompok') {
      const sasaran = data.users.find((u) => idDari(u) === String(isi.user_id ?? '').trim());
      if (sasaran && (punya(sasaran, [...PENGURUS, PENEROBOS]) || aksesDari(sasaran).length)) return gagal('Akun pengurus tidak bisa dihapus', 403);
    }
    if (aksi === 'ubah_password') {
      if (String(isi.id_user ?? '').trim() !== idDari(akun)) return gagal('Hanya bisa mengubah password akun sendiri', 403);
      if (String(isi.password_baru ?? '').trim().length < 4) return gagal('Password baru minimal 4 karakter', 400);
    }

    const hasil = await kirimSheets({ ...isi, ...riwayat(aksi, isi, data, akun) });
    // Halaman error Google bisa memuat URL Apps Script: jangan diteruskan
    if (hasil.trimStart().startsWith('<') || hasil.includes('script.google')) return gagal('Spreadsheet tidak merespons dengan benar', 502);
    // Sesi ikut password: pasang ulang supaya tidak keluar sendiri
    if (aksi === 'ubah_password' && hasil.includes('KATA_KUNCI_SUKSES')) {
      pasangSesi(cookies, idDari(akun), String(isi.password_baru).trim(), sesi.ingat);
    }
    return teks(hasil);
  } catch (e) {
    console.error('[sheets] kirim', aksi, (e as Error).message);
    return gagal('Gagal menghubungi spreadsheet', 502);
  }
};

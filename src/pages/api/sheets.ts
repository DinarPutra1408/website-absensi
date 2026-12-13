// Perantara ke Google Sheets untuk halaman dashboard. Wajib sudah login (cookie sesi):
//   GET  data sesuai peran, tanpa kolom password
//   POST perintah tulis (format sama seperti Apps Script), hanya yang ada di daftar AKSI
import type { APIRoute } from 'astro';
import { ambilData, kirimSheets, type Akun, type DataSheets } from '../../lib/sheets';
import { bacaSesi, idDari, INTI, kelompokDari, pasangSesi, PENEROBOS, PENGURUS, punya } from '../../lib/sesi';

export const prerender = false;

// Kolom DataUser yang boleh sampai ke browser. Kolom lain (termasuk password) dibuang.
const KOLOM = [
  'ID_User', 'id_user', 'ID', 'Nama', 'nama', 'Gender', 'gender', 'Kelompok', 'NamaKelompok', 'Nama_Kelompok', 'kelompok',
  'Role', 'Status_Anggota', 'Status_Hari_Ini', 'status_hari_ini', 'Total_Hadir', 'total_hadir',
];

const SEMUA = [...PENGURUS, PENEROBOS, 'User'];
const KETUA = [...INTI, 'Ketua'];
const SEKRETARIS = [...INTI, 'Sekretaris'];
const BENDAHARA = [...INTI, 'Bendahara'];
const JADWAL = [
  'tanggal', 'tanggal_selesai', 'jam_mulai', 'jam_selesai', 'judul_besar', 'sub_judul', 'pengajar', 'mc', 'tempat',
  'peserta', 'deskripsi', 'status', 'dibuat_oleh', 'sesi_json', 'assigned_users', 'prioritas',
];
const TRANSAKSI = ['tanggal', 'kegiatan', 'debet', 'kredit', 'catatan', 'input_oleh'];

// Siapa boleh apa, dan isian apa saja yang diteruskan
const AKSI: Record<string, { peran: string[]; isian: string[] }> = {
  absen: { peran: INTI, isian: ['id_user'] },
  izin: { peran: INTI, isian: ['id_user'] },
  hapus_absen: { peran: INTI, isian: ['id_user'] },
  clear_all_hari_ini: { peran: INTI, isian: [] },
  update_settings: { peran: INTI, isian: ['target_harian'] },
  tambah_user: { peran: KETUA, isian: ['id_user', 'nama', 'gender', 'kelompok', 'status_anggota'] },
  update_user_kelompok: { peran: KETUA, isian: ['user_id', 'nama', 'gender', 'kelompok', 'status_anggota', 'ketua_kelompok'] },
  hapus_user_kelompok: { peran: KETUA, isian: ['user_id', 'ketua_kelompok'] },
  tambah_jadwal_kegiatan: { peran: SEKRETARIS, isian: JADWAL },
  update_jadwal_kegiatan: { peran: SEKRETARIS, isian: [...JADWAL, 'row_number'] },
  hapus_jadwal_kegiatan: { peran: SEKRETARIS, isian: ['row_number'] },
  update_laporan_kegiatan: { peran: SEKRETARIS, isian: ['row_number', 'status_pelaksanaan', 'jumlah_hadir', 'laporan_materi', 'catatan_pelaksanaan', 'saran'] },
  tambah_rab: { peran: BENDAHARA, isian: ['tanggal', 'nama_kegiatan', 'no_item', 'jenis_pengeluaran', 'volume', 'satuan', 'harga_satuan', 'total', 'input_oleh'] },
  update_persetujuan_rab: { peran: BENDAHARA, isian: ['row_index', 'status', 'disetujui_oleh'] },
  tambah_transaksi: { peran: BENDAHARA, isian: TRANSAKSI },
  update_transaksi: { peran: BENDAHARA, isian: [...TRANSAKSI, 'row_number'] },
  hapus_transaksi: { peran: BENDAHARA, isian: ['row_number'] },
  ubah_password: { peran: SEMUA, isian: ['id_user', 'password_lama', 'password_baru'] },
};

function teks(isi: string, status = 200): Response {
  return new Response(isi, { status, headers: { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' } });
}
const gagal = (pesan: string, status: number) => teks(`KATA_KUNCI_GAGAL: ${pesan}`, status);

function rapikan(u: Akun): Akun {
  return Object.fromEntries(KOLOM.filter((k) => k in u).map((k) => [k, u[k]]));
}

function saring(data: DataSheets, akun: Akun) {
  const semuaAnggota = punya(akun, [...INTI, 'Ketua', 'Sekretaris']);
  return {
    users: (semuaAnggota ? data.users : [akun]).map(rapikan),
    settings: Object.fromEntries(Object.entries(data.settings ?? {}).filter(([k]) => /^target/i.test(k))),
    jadwalKegiatan: data.jadwalKegiatan,
    ...(punya(akun, BENDAHARA) ? { keuangan: data.keuangan, rab: data.rab } : {}),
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
    if (!punya(akun, aturan.peran)) return gagal('Akunmu tidak boleh melakukan ini', 403);

    const isi: Record<string, string> = { action: aksi };
    for (const k of aturan.isian) {
      const v = form.get(k);
      if (v !== null) isi[k] = v;
    }

    if (aksi === 'tambah_user' && data.users.some((u) => idDari(u) === String(isi.id_user ?? '').trim())) {
      return gagal('ID kartu sudah dipakai', 409);
    }
    // Ketua kelompok (bukan pengurus inti) dikunci ke kelompoknya sendiri
    if (aturan.peran === KETUA && !punya(akun, INTI)) {
      const kelompok = kelompokDari(akun);
      if (!kelompok) return gagal('Kelompok akunmu belum diisi', 403);
      if (aksi === 'tambah_user') isi.kelompok = kelompok;
      else isi.ketua_kelompok = kelompok;
    }
    // Pengurus tidak boleh dihapus dari panel Ketua
    if (aksi === 'hapus_user_kelompok') {
      const sasaran = data.users.find((u) => idDari(u) === String(isi.user_id ?? '').trim());
      if (sasaran && punya(sasaran, [...PENGURUS, PENEROBOS])) return gagal('Akun pengurus tidak bisa dihapus', 403);
    }
    if (aksi === 'ubah_password') {
      if (String(isi.id_user ?? '').trim() !== idDari(akun)) return gagal('Hanya bisa mengubah password akun sendiri', 403);
      if (String(isi.password_baru ?? '').trim().length < 4) return gagal('Password baru minimal 4 karakter', 400);
    }

    const hasil = await kirimSheets(isi);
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

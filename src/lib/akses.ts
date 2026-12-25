// Siapa boleh membuka panel apa. Dari jabatan (kolom Role), ditambah izin khusus (kolom Akses)
// yang diatur Ketua Umum di halaman Hak Akses. Tanpa import server, jadi aman dipakai di mana saja.

/** Admin & pengurus inti: akses semua panel */
export const INTI = ['Admin', 'Ketua Umum', 'Wakil Ketua'];
export const PENGURUS = [...INTI, 'Ketua', 'Sekretaris', 'Bendahara'];
/** Tugas mengingatkan anggota & menghubungi pengajar; tidak ikut mengurus proposal */
export const PENEROBOS = 'Penerobos';

export type Panel = 'absen' | 'ketua' | 'sekretaris' | 'bendahara' | 'penerobos' | 'notif' | 'proposal' | 'rekap';

export const PANEL: { kunci: Panel; label: string; jabatan: string[] }[] = [
  { kunci: 'absen', label: 'Panel Admin (absensi)', jabatan: INTI },
  { kunci: 'ketua', label: 'Panel Ketua kelompok', jabatan: [...INTI, 'Ketua'] },
  { kunci: 'sekretaris', label: 'Panel Sekretaris', jabatan: [...INTI, 'Sekretaris'] },
  { kunci: 'bendahara', label: 'Panel Bendahara', jabatan: [...INTI, 'Bendahara'] },
  { kunci: 'penerobos', label: 'Panel Penerobos', jabatan: [...INTI, PENEROBOS] },
  { kunci: 'notif', label: 'Kirim Notifikasi', jabatan: [...INTI, PENEROBOS] },
  { kunci: 'proposal', label: 'Proposal Kegiatan', jabatan: PENGURUS },
  { kunci: 'rekap', label: 'Rekap kehadiran semua orang', jabatan: [...INTI, 'Sekretaris', 'Bendahara'] },
];

/** Jabatan yang boleh dipasang/dicabut dari halaman Hak Akses */
export const JABATAN_DIATUR = ['Wakil Ketua', 'Ketua', 'Sekretaris', 'Bendahara', PENEROBOS];

type Akun = Record<string, unknown>;
const pecah = (v: unknown) => String(v ?? '').split(',').map((x) => x.trim()).filter(Boolean);

// Peran bisa rangkap, dipisah koma di kolom Role, mis. "Ketua, Sekretaris"
export const peranDari = (a: Akun) => pecah(a.Role || a.role || 'User');
export const aksesDari = (a: Akun) => pecah(a.Akses || a.akses);
export const punya = (a: Akun, boleh: string[]) => peranDari(a).some((r) => boleh.includes(r));
export const bisaPanel = (a: Akun, panel: Panel) =>
  punya(a, PANEL.find((p) => p.kunci === panel)!.jabatan) || aksesDari(a).includes(panel);
export const punyaPanel = (a: Akun) => PANEL.some((p) => bisaPanel(a, p.kunci));
/** Memeriksa RAB proposal: jabatan Bendahara atau diberi akses Panel Bendahara (pengurus inti lain tidak) */
export const cekRab = (a: Akun) => punya(a, ['Bendahara']) || aksesDari(a).includes('bendahara');
/** Meng-ACC, mengembalikan, menolak, dan mengubah RAB proposal: Ketua Umum atau Wakil Ketua */
export const cekAcc = (a: Akun) => punya(a, ['Ketua Umum', 'Wakil Ketua']);
/** Jabatan yang dicantumkan saat ACC (Ketua Umum didahulukan kalau rangkap) */
export const jabatanAcc = (a: Akun) => (punya(a, ['Ketua Umum']) ? 'Ketua Umum' : 'Wakil Ketua');
/** Rekap siapa saja yang boleh dilihat: semua orang, kelompoknya (Ketua), atau dirinya sendiri */
export const lingkupRekap = (a: Akun): 'semua' | 'kelompok' | 'sendiri' =>
  bisaPanel(a, 'rekap') ? 'semua' : punya(a, ['Ketua']) && String(a.Kelompok || a.kelompok || '').trim() ? 'kelompok' : 'sendiri';

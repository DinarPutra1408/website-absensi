// Hitungan rekap kehadiran (per orang & per agenda). Tanpa import server: dipakai di browser.

export interface AgendaRekap {
  id: string;
  judul: string;
  /** yyyy-mm-dd waktu Jakarta */
  tanggal: string;
  jam: string;
  tempat: string;
  pengajar: string;
  /** null = umum (semua anggota aktif); kalau tidak, hanya yang diundang */
  diundang: string[] | null;
  /** sudah ada absensi yang dicatat untuk agenda ini */
  diabsen: boolean;
  batal: boolean;
  pelaksanaan: string;
  materi: string;
  catatan: string;
  saran: string;
}

export interface OrangRekap {
  id: string;
  nama: string;
  kelompok: string;
  gender: string;
  /** jabatan pengurus, kosong untuk anggota biasa */
  jabatan: string;
  aktif: boolean;
}

/** [agendaId, idUser, 'Hadir' | 'Izin', waktu ISO] */
export type Catatan = [string, string, string, string];

export interface DataRekap {
  lingkup: 'semua' | 'kelompok' | 'sendiri';
  kelompok: string;
  hariIni: string;
  agenda: AgendaRekap[];
  anggota: OrangRekap[];
  catatan: Catatan[];
}

export type Status = 'Hadir' | 'Izin' | 'Tidak hadir' | 'Belum absen' | 'Belum diabsen';

export interface Baris {
  agenda: AgendaRekap;
  orang: OrangRekap;
  status: Status;
  waktu: string;
}

export interface Ringkasan {
  hadir: number;
  izin: number;
  tidak: number;
  /** hadir + izin + tidak; yang belum diabsen tidak dihitung */
  dihitung: number;
  persen: number;
}

export const jenisAgenda = (a: AgendaRekap) => (a.diundang ? 'Khusus' : 'Umum');

export const jamWib = (iso: string) =>
  iso ? new Date(iso).toLocaleTimeString('id-ID', { timeZone: 'Asia/Jakarta', hour: '2-digit', minute: '2-digit' }) : '';

export const tanggalId = (s: string) =>
  s ? new Date(s + 'T00:00:00').toLocaleDateString('id-ID', { day: 'numeric', month: 'short', year: 'numeric' }) : '-';

/**
 * Satu baris per (agenda, orang yang semestinya ikut). Agenda batal dan yang belum tiba tidak dihitung,
 * kecuali sudah ada absensinya.
 */
export function susunBaris(agenda: AgendaRekap[], orang: OrangRekap[], catatan: Catatan[], hariIni: string): Baris[] {
  const peta = new Map(catatan.map((c) => [`${c[0]}\n${c[1]}`, c]));
  const hasil: Baris[] = [];
  for (const a of agenda) {
    if (!a.diabsen && (a.batal || !a.tanggal || a.tanggal > hariIni)) continue;
    for (const o of orang) {
      const c = peta.get(`${a.id}\n${o.id}`);
      const diharapkan = a.diundang ? a.diundang.includes(o.id) : o.aktif;
      if (!c && !diharapkan) continue;
      const status: Status = c ? (c[2] === 'Izin' ? 'Izin' : 'Hadir') : !a.diabsen ? 'Belum diabsen' : a.tanggal === hariIni ? 'Belum absen' : 'Tidak hadir';
      hasil.push({ agenda: a, orang: o, status, waktu: c?.[3] ?? '' });
    }
  }
  return hasil;
}

export function ringkas(baris: Baris[]): Ringkasan {
  let hadir = 0;
  let izin = 0;
  let tidak = 0;
  for (const b of baris) {
    if (b.status === 'Hadir') hadir++;
    else if (b.status === 'Izin') izin++;
    else if (b.status === 'Tidak hadir') tidak++;
  }
  const dihitung = hadir + izin + tidak;
  return { hadir, izin, tidak, dihitung, persen: dihitung ? Math.round((hadir / dihitung) * 100) : 0 };
}

export function kelompokkan<K>(baris: Baris[], kunci: (b: Baris) => K): Map<K, Baris[]> {
  const m = new Map<K, Baris[]>();
  for (const b of baris) {
    const k = kunci(b);
    const ada = m.get(k);
    if (ada) ada.push(b);
    else m.set(k, [b]);
  }
  return m;
}

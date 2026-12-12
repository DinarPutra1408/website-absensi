// Menentukan pengingat kegiatan yang harus dikirim pada satu putaran penjadwal.
// Tanpa database: tiap putaran menangani jendela waktu (dari, sampai] dari jadwal GitHub Actions,
// jadi jendela antar putaran bersambung tanpa celah dan tanpa tumpang tindih (tidak dobel).

export interface Kegiatan {
  ID?: string;
  Tanggal?: string;
  Jam_Mulai?: string;
  Judul_Besar?: string;
  Tempat?: string;
  Status?: string;
  Status_Pelaksanaan?: string;
  Assigned_Users?: string;
  Prioritas?: string;
}

export interface Pengingat {
  id: string;
  jenis: JenisPengingat;
  mulai: number;
  topik: string[];
  judul: string;
  isi: string;
  tag: string;
  ttl: number;
  penting: boolean;
}

export type JenisPengingat = 'baru' | 'h1' | 'j3' | 'm30';

/** Nama topik FCM hanya boleh huruf, angka, dan -_.~% */
export const TOPIK_SEMUA = 'semua';
export function topikUser(idUser: string): string {
  return `u-${String(idUser).trim().replace(/[^A-Za-z0-9_.~-]/g, '')}`;
}

const MENIT = 60_000;
const WIB = 7 * 60 * MENIT;
/** Urut dari yang paling jauh ke paling dekat dengan waktu mulai */
export const JADWAL_PENGINGAT: { jenis: Exclude<JenisPengingat, 'baru'>; menit: number }[] = [
  { jenis: 'h1', menit: 24 * 60 },
  { jenis: 'j3', menit: 3 * 60 },
  { jenis: 'm30', menit: 30 },
];
/** Pengingat boleh dikirim sedikit lebih awal, karena penjadwal gratis sering telat beberapa menit */
export const LEBIH_AWAL = 10 * MENIT;

const HARI = ['Minggu', 'Senin', 'Selasa', 'Rabu', 'Kamis', 'Jumat', 'Sabtu'];
const BULAN = ['Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des'];
const dua = (n: number) => String(n).padStart(2, '0');

function wib(ms: number): Date {
  return new Date(ms + WIB);
}
function tanggalWib(ms: number): string {
  const d = wib(ms);
  return `${HARI[d.getUTCDay()]}, ${d.getUTCDate()} ${BULAN[d.getUTCMonth()]} ${d.getUTCFullYear()}`;
}
function jamWib(ms: number): string {
  const d = wib(ms);
  return `${dua(d.getUTCHours())}.${dua(d.getUTCMinutes())}`;
}
function hariKe(ms: number): number {
  return Math.floor((ms + WIB) / (24 * 60 * MENIT));
}
function sisaWaktu(ms: number): string {
  const m = Math.max(1, Math.round(ms / MENIT));
  if (m < 90) return `${m} menit`;
  return `${Math.round(m / 60)} jam`;
}

/** Waktu mulai kegiatan (epoch ms). Tanggal dari Sheets berupa ISO UTC tengah malam WIB, jam berupa "HH:MM". */
export function waktuMulai(k: Kegiatan): number | null {
  const tgl = String(k.Tanggal ?? '').trim();
  let ymd = '';
  if (/^\d{4}-\d{2}-\d{2}$/.test(tgl)) ymd = tgl;
  else {
    const t = Date.parse(tgl);
    if (!Number.isNaN(t)) ymd = wib(t).toISOString().slice(0, 10);
  }
  const jam = String(k.Jam_Mulai ?? '').trim().match(/^(\d{1,2})[:.](\d{2})/);
  if (!ymd || !jam) return null;
  const hasil = Date.parse(`${ymd}T${jam[1].padStart(2, '0')}:${jam[2]}:00+07:00`);
  return Number.isNaN(hasil) ? null : hasil;
}

/** Mis. "Sabtu, 12 Des 2026 · 19.30 WIB" */
export function labelWaktu(ms: number): string {
  return `${tanggalWib(ms)} · ${jamWib(ms)} WIB`;
}

/** Agenda umum -> topik "semua"; agenda khusus -> topik tiap user yang dipilih Sekretaris */
export function topikKegiatan(k: Kegiatan): string[] {
  let daftar: string[] = [];
  try {
    const v = JSON.parse(String(k.Assigned_Users || '[]'));
    if (Array.isArray(v)) daftar = v.map((x) => String(x).trim()).filter(Boolean);
  } catch {
    daftar = [];
  }
  if (daftar.length === 0 || daftar.includes('ALL')) return [TOPIK_SEMUA];
  return [...new Set(daftar.map(topikUser))];
}

export function aktif(k: Kegiatan): boolean {
  if (/selesai|batal/i.test(String(k.Status ?? ''))) return false;
  return !String(k.Status_Pelaksanaan ?? '').trim();
}

/**
 * Pengingat yang jatuh tempo pada jendela (dari, sampai].
 * - "baru": agenda yang dibuat di jendela ini (ID = "KEG" + waktu dibuat)
 * - h1 / j3 / m30: 1 hari, 3 jam, 30 menit sebelum mulai (dikirim maks. 10 menit lebih awal)
 * Tiap kegiatan paling banyak 1 pesan per putaran (yang paling dekat waktunya).
 */
export function pengingatJatuhTempo(daftar: Kegiatan[], dari: number, sampai: number, sekarang: number): Pengingat[] {
  const hasil: Pengingat[] = [];
  for (const k of daftar) {
    if (!aktif(k)) continue;
    const mulai = waktuMulai(k);
    if (mulai === null || mulai <= sekarang) continue;

    let jenis: JenisPengingat | null = null;
    const dibuat = Number((String(k.ID ?? '').match(/^KEG(\d{13})$/) || [])[1] || 0);
    if (dibuat > dari && dibuat <= sampai) jenis = 'baru';
    else {
      for (const j of JADWAL_PENGINGAT) {
        const kirimPada = mulai - j.menit * MENIT - LEBIH_AWAL;
        if (kirimPada > dari && kirimPada <= sampai) jenis = j.jenis;
      }
    }
    if (!jenis) continue;

    const nama = String(k.Judul_Besar ?? '').trim() || 'Kegiatan';
    const tempat = String(k.Tempat ?? '').trim();
    const sisa = sisaWaktu(mulai - sekarang);
    const selisihHari = hariKe(mulai) - hariKe(sekarang);
    const kapan = `${tanggalWib(mulai)} · ${jamWib(mulai)} WIB${tempat ? ` · ${tempat}` : ''}`;
    const diTempat = tempat ? ` di ${tempat}` : '';

    let judul: string;
    let isi: string;
    if (jenis === 'baru') {
      judul = `📢 Agenda baru: ${nama}`;
      isi = kapan;
    } else if (jenis === 'h1') {
      const label = selisihHari === 1 ? 'Besok' : selisihHari === 0 ? 'Hari ini' : `${sisa} lagi`;
      judul = `📅 ${label}: ${nama}`;
      isi = kapan;
    } else if (jenis === 'j3') {
      judul = `⏰ ${sisa} lagi: ${nama}`;
      isi = `Mulai ${jamWib(mulai)} WIB${diTempat}.`;
    } else {
      judul = `🔔 ${sisa} lagi: ${nama}`;
      isi = `Mulai ${jamWib(mulai)} WIB${diTempat}. Yuk siap-siap berangkat!`;
    }

    hasil.push({
      id: String(k.ID ?? ''),
      jenis,
      mulai,
      topik: topikKegiatan(k),
      judul,
      isi,
      tag: `keg-${k.ID ?? nama}`,
      ttl: Math.round((mulai - sekarang) / 1000),
      penting: String(k.Prioritas ?? '') === 'Urgent',
    });
  }
  return hasil;
}

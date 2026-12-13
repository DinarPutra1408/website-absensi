// Ringkasan agenda Sekretaris (sheet JadwalKegiatan) untuk absensi dan catatan riwayat
import { waktuMulai, type Kegiatan } from './pengingat';
import type { DataSheets } from './sheets';

export interface Agenda {
  id: string;
  row: number;
  judul: string;
  /** yyyy-mm-dd waktu Jakarta, kosong kalau agenda tidak bertanggal */
  tanggal: string;
  jam: string;
  tempat: string;
  /** null = semua anggota; kalau tidak, hanya yang diundang */
  diundang: string[] | null;
}

export const hariJakarta = (ms = Date.now()) => new Date(ms + 7 * 3600_000).toISOString().slice(0, 10);

/** Terbaru di atas */
export function daftarAgenda(data: DataSheets): Agenda[] {
  return ((data.jadwalKegiatan?.data ?? []) as (Kegiatan & Record<string, unknown>)[])
    .map((k) => {
      const mulai = waktuMulai(k);
      let diundang: string[] | null = null;
      try {
        const v = JSON.parse(String(k.Assigned_Users || '["ALL"]'));
        if (Array.isArray(v) && v.length && !v.includes('ALL')) diundang = v.map(String);
      } catch {
        diundang = null;
      }
      return {
        id: String(k.ID ?? '').trim(),
        row: Number(k.Row) || 0,
        judul: String(k.Judul_Besar ?? '').trim() || 'Kegiatan',
        tanggal: mulai === null ? '' : hariJakarta(mulai),
        jam: String(k.Jam_Mulai ?? ''),
        tempat: String(k.Tempat ?? '').trim(),
        diundang,
      };
    })
    .filter((a) => a.id)
    .sort((a, b) => b.tanggal.localeCompare(a.tanggal) || b.jam.localeCompare(a.jam));
}

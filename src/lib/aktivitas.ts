// Isian tambahan supaya Apps Script mencatat riwayat aktivitas. HANYA untuk kode server.
import { idDari } from './sesi';
import { bacaEnv } from './fcm';
import type { Akun } from './sheets';

/**
 * Ditempel ke perintah tulis; dicatat hanya kalau perintahnya berhasil.
 * `gabung`: aksi berulang dengan kunci sama (dalam 1 jam) cukup jadi satu baris.
 */
export function isianLog(akun: Akun, jenis: string, pesan: string, gabung = ''): Record<string, string> {
  const kunci = bacaEnv('PROPOSAL_SECRET');
  if (!kunci) return {};
  return {
    kunci,
    log_oleh_id: idDari(akun),
    log_oleh: String(akun.Nama ?? '').trim(),
    log_jenis: jenis,
    log_pesan: pesan.slice(0, 300),
    log_gabung: gabung,
  };
}

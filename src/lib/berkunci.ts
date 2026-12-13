// Perintah Apps Script yang butuh kunci rahasia (proposal, kontak, terobosan). HANYA untuk kode server.
import { bacaEnv } from './fcm';
import { kirimSheets } from './sheets';

export async function perintahBerkunci(aksi: string, isi: Record<string, string> = {}): Promise<any> {
  const kunci = bacaEnv('PROPOSAL_SECRET');
  if (!kunci) return { ok: false, pesan: 'Fitur ini belum diatur di server' };
  const t = await kirimSheets({ action: aksi, kunci, ...isi });
  if (/Perintah( proposal)? tidak dikenal/.test(t)) return { ok: false, pesan: 'Apps Script belum di-redeploy' };
  try {
    return JSON.parse(t);
  } catch {
    return { ok: false, pesan: 'Spreadsheet tidak merespons dengan benar' };
  }
}

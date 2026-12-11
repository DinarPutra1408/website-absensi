// Kirim notifikasi Firebase Cloud Messaging (FCM HTTP v1) dari server, tanpa firebase-admin.
// Kunci service account dibaca dari env FIREBASE_SERVICE_ACCOUNT (isi JSON mentah atau base64-nya).
// Hanya untuk kode server (API route), jangan diimpor dari halaman/klien.
import { createSign } from 'node:crypto';

interface AkunLayanan {
  project_id: string;
  client_email: string;
  private_key: string;
}

export interface PesanNotif {
  judul: string;
  isi: string;
  url?: string;
  /** Notifikasi dengan tag sama saling menggantikan di HP (mencegah dobel) */
  tag?: string;
  /** Detik sampai pesan dianggap basi dan tidak diantar lagi */
  ttl?: number;
  penting?: boolean;
}

const SCOPE = 'https://www.googleapis.com/auth/firebase.messaging https://www.googleapis.com/auth/cloud-platform';

export function bacaEnv(nama: string): string {
  const dariProses = typeof process !== 'undefined' ? process.env?.[nama] : undefined;
  return String(dariProses ?? ((import.meta.env ?? {}) as Record<string, string | undefined>)[nama] ?? '').trim();
}

let akunCache: AkunLayanan | null = null;
function akun(): AkunLayanan {
  if (akunCache) return akunCache;
  const mentah = bacaEnv('FIREBASE_SERVICE_ACCOUNT');
  if (!mentah) throw new Error('FIREBASE_SERVICE_ACCOUNT belum diatur');
  const teks = mentah.startsWith('{') ? mentah : Buffer.from(mentah, 'base64').toString('utf8');
  const data = JSON.parse(teks) as AkunLayanan;
  if (!data.project_id || !data.client_email || !data.private_key) throw new Error('FIREBASE_SERVICE_ACCOUNT tidak lengkap');
  akunCache = data;
  return data;
}

export function adaKunciFirebase(): boolean {
  try {
    akun();
    return true;
  } catch {
    return false;
  }
}

let tokenCache: { nilai: string; habis: number } | null = null;
async function aksesToken(): Promise<string> {
  if (tokenCache && tokenCache.habis > Date.now() + 60_000) return tokenCache.nilai;
  const a = akun();
  const sekarang = Math.floor(Date.now() / 1000);
  const b64 = (o: object) => Buffer.from(JSON.stringify(o)).toString('base64url');
  const isi = `${b64({ alg: 'RS256', typ: 'JWT' })}.${b64({
    iss: a.client_email,
    scope: SCOPE,
    aud: 'https://oauth2.googleapis.com/token',
    iat: sekarang,
    exp: sekarang + 3600,
  })}`;
  const tanda = createSign('RSA-SHA256').update(isi).sign(a.private_key).toString('base64url');
  const res = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion: `${isi}.${tanda}` }),
  });
  const json = (await res.json()) as { access_token?: string; expires_in?: number; error?: string };
  if (!res.ok || !json.access_token) throw new Error(`Gagal ambil token Google: ${json.error ?? res.status}`);
  tokenCache = { nilai: json.access_token, habis: Date.now() + (json.expires_in ?? 3600) * 1000 };
  return json.access_token;
}

type Tujuan = { topic: string } | { condition: string } | { token: string };

async function kirimKe(tujuan: Tujuan, p: PesanNotif): Promise<void> {
  const data: Record<string, string> = {
    judul: p.judul,
    isi: p.isi,
    url: p.url ?? '/',
    tag: p.tag ?? '',
    penting: p.penting ? '1' : '',
  };
  const res = await fetch(`https://fcm.googleapis.com/v1/projects/${akun().project_id}/messages:send`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${await aksesToken()}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      message: {
        ...tujuan,
        // Pesan data saja: service worker yang menampilkan (supaya tidak muncul dobel)
        data,
        webpush: { headers: { Urgency: 'high', TTL: String(Math.max(60, Math.round(p.ttl ?? 86_400))) } },
      },
    }),
  });
  if (!res.ok) {
    const teks = await res.text();
    throw new Error(`FCM ${res.status}: ${teks.slice(0, 200)}`);
  }
}

/** Kirim ke beberapa topik. Topik digabung per 5 (batas kondisi FCM) supaya orang yang sama tidak dapat dobel dalam 1 kelompok. */
export async function kirimKeTopik(topik: string[], p: PesanNotif): Promise<{ ok: number; gagal: number; galat: string[] }> {
  const unik = [...new Set(topik.filter(Boolean))];
  const hasil = { ok: 0, gagal: 0, galat: [] as string[] };
  for (let i = 0; i < unik.length; i += 5) {
    const grup = unik.slice(i, i + 5);
    const tujuan: Tujuan = grup.length === 1 ? { topic: grup[0] } : { condition: grup.map((t) => `'${t}' in topics`).join(' || ') };
    try {
      await kirimKe(tujuan, p);
      hasil.ok++;
    } catch (e) {
      hasil.gagal++;
      hasil.galat.push((e as Error).message);
    }
  }
  return hasil;
}

/** Daftarkan / lepaskan 1 token HP ke topik (Instance ID API, sama seperti firebase-admin). */
export async function aturTopik(token: string, topik: string[], aksi: 'tambah' | 'hapus'): Promise<string[]> {
  const galat: string[] = [];
  for (const t of topik) {
    const res = await fetch(`https://iid.googleapis.com/iid/v1:${aksi === 'tambah' ? 'batchAdd' : 'batchRemove'}`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${await aksesToken()}`,
        access_token_auth: 'true',
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ to: `/topics/${t}`, registration_tokens: [token] }),
    });
    const json = (await res.json().catch(() => ({}))) as { results?: { error?: string }[]; error?: unknown };
    const err = !res.ok ? `HTTP ${res.status}` : json.results?.[0]?.error;
    if (err) galat.push(`${t}: ${err}`);
  }
  return galat;
}

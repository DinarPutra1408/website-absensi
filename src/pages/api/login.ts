// Login dicek di server, password tidak pernah dikirim ke browser.
//   POST   {username, password, ingat} -> pasang cookie sesi
//   GET    cek sesi yang masih ada (sekaligus memperpanjang)
//   DELETE keluar
import type { APIRoute } from 'astro';
import { ambilData } from '../../lib/sheets';
import { bacaSesi, hapusSesi, idDari, pasangSesi, passwordDari, profil, rahasiaSesi } from '../../lib/sesi';

export const prerender = false;

function balas(data: object, status = 200): Response {
  return new Response(JSON.stringify(data), { status, headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' } });
}

export const POST: APIRoute = async ({ request, cookies }) => {
  let body: { username?: unknown; password?: unknown; ingat?: unknown };
  try {
    body = JSON.parse(await request.text());
  } catch {
    return balas({ ok: false, pesan: 'Format data salah' }, 400);
  }
  const username = String(body.username ?? '').trim();
  const password = String(body.password ?? '').trim();
  const salah = () => balas({ ok: false, pesan: 'Username atau password salah.' }, 401);
  if (!username || !password) return salah();
  if (!rahasiaSesi()) return balas({ ok: false, pesan: 'Login belum diatur di server (SESSION_SECRET)' }, 503);

  try {
    const { data } = await ambilData();
    const akun = data.users.find((u) => {
      const nama = String(u.Username || u.username || u.Username_User || '').trim();
      return nama === username && passwordDari(u) === password;
    });
    if (!akun || !idDari(akun)) return salah();
    pasangSesi(cookies, idDari(akun), password, body.ingat === true);
    return balas({ ok: true, akun: profil(akun) });
  } catch (e) {
    console.error('[login]', (e as Error).message);
    return balas({ ok: false, pesan: 'Gagal memeriksa akun, coba lagi' }, 502);
  }
};

export const GET: APIRoute = async ({ cookies }) => {
  try {
    const sesi = await bacaSesi(cookies);
    if (!sesi) return balas({ ok: false }, 401);
    if (sesi.ingat) pasangSesi(cookies, idDari(sesi.akun), passwordDari(sesi.akun), true);
    return balas({ ok: true, akun: profil(sesi.akun) });
  } catch (e) {
    console.error('[login] cek sesi', (e as Error).message);
    return balas({ ok: false, pesan: 'Gagal memeriksa akun' }, 502);
  }
};

export const DELETE: APIRoute = ({ cookies }) => {
  hapusSesi(cookies);
  return balas({ ok: true });
};

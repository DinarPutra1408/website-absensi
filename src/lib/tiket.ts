// "Tiket" tanda pengurus sudah login, supaya tidak perlu ketik password lagi saat kirim notifikasi.
// Ditandatangani server (HMAC) dan ikut password: password diganti -> tiket lama otomatis tidak berlaku.
import { createHmac, timingSafeEqual } from 'node:crypto';

const UMUR = 30 * 24 * 60 * 60 * 1000;

const tanda = (rahasia: string, id: string, password: string, habis: number) =>
  createHmac('sha256', rahasia).update(`tiket-notif\n${id}\n${habis}\n${password}`).digest('base64url');

export function buatTiket(rahasia: string, id: string, password: string): string {
  const habis = Date.now() + UMUR;
  return `${habis}.${tanda(rahasia, id, password, habis)}`;
}

export function tiketSah(rahasia: string, tiket: string, id: string, password: string): boolean {
  const [habisTeks, ttd = ''] = tiket.split('.');
  const habis = Number(habisTeks);
  if (!rahasia || !password || !habis || habis < Date.now()) return false;
  const a = Buffer.from(ttd);
  const b = Buffer.from(tanda(rahasia, id, password, habis));
  return a.length === b.length && timingSafeEqual(a, b);
}

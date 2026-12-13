// Unduhan rekap kehadiran: Excel (.xlsx) dan dokumen cetak / PDF. Dipakai di browser.
import { GAYA, tulisXlsx, type Sel, type SheetSpec } from './excel';
import { jamWib, jenisAgenda, kelompokkan, ringkas, tanggalId, type Baris } from './rekap';

const sel = (v: string | number, s?: number): Sel => ({ v, s: s ?? (typeof v === 'number' ? GAYA.angka : GAYA.teks) });

function lembar(name: string, judul: string, keterangan: string, kepala: string[], isi: (string | number)[][], widths: number[], beku = 0): SheetSpec {
  return {
    name,
    rows: [[sel(judul, GAYA.judul)], [sel(keterangan, GAYA.catatan)], null, kepala.map((k) => sel(k, GAYA.header)), ...isi.map((r) => r.map((v) => sel(v)))],
    widths,
    freeze: { x: beku, y: 4 },
  };
}

const urutOrang = (a: Baris[], b: Baris[]) => a[0].orang.kelompok.localeCompare(b[0].orang.kelompok, 'id') || a[0].orang.nama.localeCompare(b[0].orang.nama, 'id');
const urutAgenda = (a: Baris[], b: Baris[]) => a[0].agenda.tanggal.localeCompare(b[0].agenda.tanggal) || a[0].agenda.jam.localeCompare(b[0].agenda.jam);
const SINGKAT: Record<string, string> = { Hadir: 'H', Izin: 'I', 'Tidak hadir': 'A', 'Belum absen': '-', 'Belum diabsen': '-' };

export function excelRekap(baris: Baris[], keterangan: string): Uint8Array {
  const orang = [...kelompokkan(baris, (b) => b.orang.id).values()].sort(urutOrang);
  const agenda = [...kelompokkan(baris, (b) => b.agenda.id).values()].sort(urutAgenda);

  const ringkasan = orang.map((list, i) => {
    const o = list[0].orang;
    const r = ringkas(list);
    return [i + 1, o.id, o.nama, o.kelompok, o.jabatan || '-', r.hadir, r.izin, r.tidak, r.dihitung, r.dihitung ? r.persen : '-'];
  });

  const rincian = orang.flatMap((list) => [...list].sort((a, b) => a.agenda.tanggal.localeCompare(b.agenda.tanggal)))
    .map((b, i) => [i + 1, b.orang.nama, b.orang.kelompok, tanggalId(b.agenda.tanggal), b.agenda.judul, jenisAgenda(b.agenda), b.status, jamWib(b.waktu) || '-']);

  const perAgenda = agenda.map((list, i) => {
    const a = list[0].agenda;
    const r = ringkas(list);
    return [i + 1, tanggalId(a.tanggal), a.jam || '-', a.judul, jenisAgenda(a), a.tempat || '-', a.pengajar || '-', a.pelaksanaan || 'Belum dilaporkan',
      a.diabsen ? 'Ya' : 'Belum', list.length, r.hadir, r.izin, r.tidak, r.dihitung ? r.persen : '-', a.materi || '-', a.catatan || '-', a.saran || '-'];
  });

  // Matriks: satu baris per orang, satu kolom per agenda
  const matriks = orang.map((list, i) => {
    const punyaAgenda = new Map(list.map((b) => [b.agenda.id, b.status]));
    return [i + 1, list[0].orang.nama, list[0].orang.kelompok, ...agenda.map((g) => SINGKAT[punyaAgenda.get(g[0].agenda.id) ?? ''] ?? '')];
  });

  return tulisXlsx([
    lembar('Ringkasan', 'REKAP KEHADIRAN PER ORANG', keterangan,
      ['No', 'ID', 'Nama', 'Kelompok', 'Jabatan', 'Hadir', 'Izin', 'Tidak hadir', 'Dihitung', '% Hadir'], ringkasan, [5, 10, 28, 16, 18, 8, 8, 12, 10, 9]),
    lembar('Rincian', 'RINCIAN KEHADIRAN PER AGENDA', keterangan,
      ['No', 'Nama', 'Kelompok', 'Tanggal', 'Agenda', 'Jenis', 'Status', 'Jam'], rincian, [5, 28, 16, 13, 34, 9, 13, 8]),
    lembar('Agenda', 'LAPORAN PER AGENDA', keterangan,
      ['No', 'Tanggal', 'Jam', 'Agenda', 'Jenis', 'Tempat', 'Pengajar', 'Pelaksanaan', 'Diabsen', 'Orang', 'Hadir', 'Izin', 'Tidak hadir', '% Hadir', 'Materi', 'Catatan', 'Saran'],
      perAgenda, [5, 13, 8, 34, 9, 18, 22, 16, 9, 8, 8, 8, 12, 9, 50, 34, 26]),
    lembar('Matriks', 'H = hadir, I = izin, A = tidak hadir', keterangan,
      ['No', 'Nama', 'Kelompok', ...agenda.map((g) => `${tanggalId(g[0].agenda.tanggal)} ${g[0].agenda.judul}`)],
      matriks, [5, 28, 16, ...agenda.map(() => 14)], 3),
  ]);
}

const esc = (s: unknown) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);
const tabel = (kepala: string[], isi: (string | number)[][]) =>
  `<table><thead><tr>${kepala.map((k) => `<th>${esc(k)}</th>`).join('')}</tr></thead><tbody>${isi.map((r) => `<tr>${r.map((v) => `<td>${esc(v)}</td>`).join('')}</tr>`).join('')}</tbody></table>`;

/** Isi dokumen cetak: ringkasan per orang & per agenda; kalau orangnya sedikit, rinciannya juga */
export function htmlCetak(baris: Baris[], keterangan: string): string {
  const orang = [...kelompokkan(baris, (b) => b.orang.id).values()].sort(urutOrang);
  const agenda = [...kelompokkan(baris, (b) => b.agenda.id).values()].sort(urutAgenda);
  let html = `<h1>Rekap Kehadiran — MM Tandes Barat</h1><p>${esc(keterangan)}</p>`;
  html += '<h2>Per orang</h2>' + tabel(['No', 'Nama', 'Kelompok', 'Hadir', 'Izin', 'Tidak', '%'], orang.map((list, i) => {
    const r = ringkas(list);
    return [i + 1, list[0].orang.nama, list[0].orang.kelompok, r.hadir, r.izin, r.tidak, r.dihitung ? r.persen + '%' : '-'];
  }));
  html += '<h2>Per agenda</h2>' + tabel(['Tanggal', 'Agenda', 'Jenis', 'Hadir', 'Izin', 'Tidak', 'Pelaksanaan', 'Materi'], agenda.map((list) => {
    const a = list[0].agenda;
    const r = ringkas(list);
    return [tanggalId(a.tanggal), a.judul, jenisAgenda(a), r.hadir, r.izin, r.tidak, a.pelaksanaan || (a.diabsen ? '-' : 'Belum diabsen'), a.materi || '-'];
  }));
  if (orang.length <= 10) {
    for (const list of orang) {
      html += `<h2>Rincian: ${esc(list[0].orang.nama)}</h2>` + tabel(['Tanggal', 'Agenda', 'Jenis', 'Status', 'Jam'],
        [...list].sort((a, b) => a.agenda.tanggal.localeCompare(b.agenda.tanggal)).map((b) => [tanggalId(b.agenda.tanggal), b.agenda.judul, jenisAgenda(b.agenda), b.status, jamWib(b.waktu) || '-']));
    }
  }
  return html;
}

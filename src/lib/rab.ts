// RAB berkategori untuk proposal: editor, hitungan, dan tabel cetak.
// Dipakai halaman proposal (pembuat) dan panel Bendahara (pemeriksa). Berjalan di browser.

export type ItemRab = { item: string; jumlah: string; satuan: string; harga: string };
export type KategoriRab = { kategori: string; items: ItemRab[] };

export const rp = (n: number) => 'Rp ' + Math.round(n).toLocaleString('id-ID');
export const nilaiItem = (r: ItemRab) => (Number(r.harga) || 0) * (r.jumlah ? Number(r.jumlah) || 0 : 1);
export const subtotalRab = (k: KategoriRab) => k.items.reduce((n, r) => n + nilaiItem(r), 0);
export const totalRab = (rab: KategoriRab[]) => rab.reduce((n, k) => n + subtotalRab(k), 0);

const esc = (s: unknown) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);

const item = (r: any = {}): ItemRab => ({
  item: String(r?.item ?? ''),
  jumlah: String(r?.jumlah ?? ''),
  satuan: String(r?.satuan ?? ''),
  harga: String(r?.harga ?? ''),
});

/** Terima bentuk baru (per kategori) maupun draf lama (daftar item tanpa kategori) */
export function rapikanRab(v: unknown): KategoriRab[] {
  const hasil: KategoriRab[] = [];
  const lepas: ItemRab[] = [];
  for (const r of Array.isArray(v) ? (v as any[]) : []) {
    if (Array.isArray(r?.items)) hasil.push({ kategori: String(r.kategori ?? ''), items: r.items.map(item) });
    else lepas.push(item(r));
  }
  if (lepas.length) hasil.unshift({ kategori: '', items: lepas });
  return hasil.length ? hasil : [{ kategori: '', items: [item()] }];
}

/** Tabel anggaran untuk dokumen; '' kalau belum ada isinya */
export function tabelRab(rab: KategoriRab[], bagi: string, bulat: string): string {
  const isi = rab
    .map((k) => ({ kategori: k.kategori.trim(), items: k.items.filter((r) => r.item.trim() || r.harga.trim()) }))
    .filter((k) => k.items.length);
  if (!isi.length) return '';
  const berkategori = isi.length > 1 || !!isi[0].kategori;
  let no = 0;
  const badan = isi
    .map((k) => {
      const kepala = berkategori ? `<tr><th colspan="5" style="text-align:left">${esc(k.kategori || 'Lain-lain')}</th></tr>` : '';
      const baris = k.items
        .map((r) => `<tr><td>${++no}</td><td>${esc(r.item)}</td><td class="kanan">${rp(Number(r.harga) || 0)}</td><td>${r.jumlah ? esc(`${r.jumlah} ${r.satuan}`.trim()) : '-'}</td><td class="kanan">${rp(nilaiItem(r))}</td></tr>`)
        .join('');
      const bawah = berkategori ? `<tr><th colspan="4" style="text-align:right">Sub total ${esc(k.kategori || 'Lain-lain')}</th><td class="kanan"><b>${rp(subtotalRab(k))}</b></td></tr>` : '';
      return kepala + baris + bawah;
    })
    .join('');
  const jml = totalRab(isi);
  const pihak = String(bagi || '').split('\n').map((x) => x.trim()).filter(Boolean);
  const kelipatan = Number(bulat) || 1;
  const perPihak = pihak.length > 1 ? Math.ceil(jml / pihak.length / kelipatan) * kelipatan : 0;
  return (
    '<p>Anggaran dana yang diperlukan untuk kegiatan ini sebagai berikut:</p>' +
    `<table class="kotak"><thead><tr><th>No</th><th>Pengeluaran</th><th>Biaya</th><th>Jumlah</th><th>Total</th></tr></thead><tbody>${badan}` +
    `<tr><th colspan="4">${berkategori ? 'GRAND TOTAL' : 'TOTAL DANA'}</th><td class="kanan"><b>${rp(jml)}</b></td></tr>` +
    (perPihak ? `<tr><th colspan="4">Anggaran biaya keseluruhan dibagi ${pihak.length}</th><td class="kanan"><b>${rp(perPihak)}</b></td></tr>` : '') +
    '</tbody></table>' +
    (perPihak ? `<p style="margin-top:8pt"><b>Anggaran dibagi ${pihak.length} oleh:</b></p>${pihak.map((p) => `<p><b>- ${esc(p)}</b></p>`).join('')}` : '')
  );
}

function el<K extends keyof HTMLElementTagNameMap>(tag: K, kelas = '', teks = '') {
  const e = document.createElement(tag);
  if (kelas) e.className = kelas;
  if (teks) e.textContent = teks;
  return e;
}
function tombol(teks: string, kelas: string, klik: () => void) {
  const b = el('button', kelas, teks);
  b.type = 'button';
  b.addEventListener('click', klik);
  return b;
}
function input(nilai: string, label: string, angka: boolean, ubah: (v: string) => void) {
  const i = el('input', 'input min-w-0');
  i.type = angka ? 'number' : 'text';
  if (angka) i.min = '0';
  i.value = nilai;
  i.placeholder = label;
  i.setAttribute('aria-label', label);
  i.addEventListener('input', () => ubah(i.value));
  return i;
}

/** Editor per kategori. `rab` diubah langsung; `ubah` dipanggil setiap ada perubahan. */
export function editorRab(wadah: HTMLElement, rab: KategoriRab[], ubah: () => void): void {
  const ulang = () => {
    editorRab(wadah, rab, ubah);
    ubah();
  };
  const grand = el('b', 'text-lg text-emerald-600 dark:text-emerald-400');
  const hitungGrand = () => (grand.textContent = rp(totalRab(rab)));

  const kategori = rab.map((k, i) => {
    const kotak = el('div', 'surface-muted space-y-2 p-3');
    const kepala = el('div', 'flex items-center gap-2');
    const nama = input(k.kategori, 'Nama kategori, mis. Konsumsi', false, (v) => { k.kategori = v; ubah(); });
    nama.classList.add('font-semibold', 'flex-1');
    kepala.append(nama, tombol('Hapus kategori', 'btn btn-danger-soft btn-sm shrink-0', () => {
      if (k.items.some((r) => r.item || r.harga) && !confirm(`Hapus kategori "${k.kategori || 'tanpa nama'}" beserta isinya?`)) return;
      rab.splice(i, 1);
      ulang();
    }));

    const sub = el('b', 'text-slate-900 dark:text-white');
    const hitungSub = () => (sub.textContent = rp(subtotalRab(k)));
    const baris = k.items.map((r, j) => {
      const kartu = el('div', 'space-y-1.5 border-t border-slate-200 pt-2 dark:border-slate-700');
      const nilai = el('span', 'ml-auto shrink-0 text-xs font-semibold');
      const perbarui = () => {
        nilai.textContent = '= ' + rp(nilaiItem(r));
        hitungSub();
        hitungGrand();
        ubah();
      };
      const atas = el('div', 'flex items-center gap-1.5');
      const hapus = tombol('✕', 'icon-btn-sm shrink-0', () => { k.items.splice(j, 1); ulang(); });
      hapus.setAttribute('aria-label', 'Hapus item');
      const namaItem = input(r.item, 'Nama item', false, (v) => { r.item = v; ubah(); });
      namaItem.classList.add('flex-1');
      atas.append(namaItem, hapus);
      const bawah = el('div', 'grid grid-cols-[minmax(0,0.8fr)_minmax(0,1.2fr)_minmax(0,1.5fr)] gap-1.5');
      bawah.append(
        input(r.jumlah, 'Jml', true, (v) => { r.jumlah = v; perbarui(); }),
        input(r.satuan, 'Satuan', false, (v) => { r.satuan = v; ubah(); }),
        input(r.harga, 'Harga satuan', true, (v) => { r.harga = v; perbarui(); }),
      );
      nilai.textContent = '= ' + rp(nilaiItem(r));
      const akhir = el('div', 'flex');
      akhir.append(nilai);
      kartu.append(atas, bawah, akhir);
      return kartu;
    });
    hitungSub();

    const kaki = el('div', 'flex items-center justify-between gap-2 border-t border-slate-200 pt-2 text-sm dark:border-slate-700');
    const subTeks = el('span', '', 'Sub total: ');
    subTeks.append(sub);
    kaki.append(tombol('+ Item', 'btn btn-ghost btn-sm', () => { k.items.push(item()); ulang(); }), subTeks);
    kotak.append(kepala, ...baris, kaki);
    return kotak;
  });

  hitungGrand();
  const total = el('div', 'flex items-center justify-between gap-2 rounded-xl border border-emerald-200 bg-emerald-50 p-3 dark:border-emerald-500/30 dark:bg-emerald-500/10');
  total.append(el('span', 'text-xs font-bold tracking-wider uppercase', 'Grand total'), grand);

  wadah.className = 'space-y-3';
  wadah.replaceChildren(
    ...kategori,
    tombol('+ Kategori baru', 'btn btn-secondary btn-sm', () => { rab.push({ kategori: '', items: [item()] }); ulang(); }),
    total,
  );
}

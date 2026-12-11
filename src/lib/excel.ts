// Baca & tulis file Excel (.xlsx) langsung di browser, tanpa library berat.
// File .xlsx = arsip zip berisi XML; fflate dipakai untuk zip/unzip.
import { unzipSync, zipSync, strFromU8, strToU8 } from 'fflate';

export type SheetRows = { name: string; rows: string[][] };

const NS_REL = 'http://schemas.openxmlformats.org/officeDocument/2006/relationships';
const BULAN = ['Jan', 'Feb', 'Mar', 'Apr', 'Mei', 'Jun', 'Jul', 'Agu', 'Sep', 'Okt', 'Nov', 'Des'];
// numFmtId bawaan Excel yang berupa tanggal
const FORMAT_TANGGAL = new Set([14, 15, 16, 17, 18, 19, 20, 21, 22, 27, 30, 36, 45, 46, 47, 50, 57]);

function indeksKolom(ref: string): number {
  let n = 0;
  for (const ch of ref.replace(/[0-9$]/g, '')) n = n * 26 + (ch.charCodeAt(0) - 64);
  return n - 1;
}

export function namaKolom(i: number): string {
  let s = '';
  let n = i + 1;
  while (n > 0) {
    const m = (n - 1) % 26;
    s = String.fromCharCode(65 + m) + s;
    n = Math.floor((n - 1) / 26);
  }
  return s;
}

function xml(teks: string): Document {
  return new DOMParser().parseFromString(teks, 'application/xml');
}
function semua(node: Document | Element, tag: string): Element[] {
  return Array.from(node.getElementsByTagNameNS('*', tag));
}
function teksSel(el: Element): string {
  // gabungkan semua <t>, kecuali teks fonetik (<rPh>)
  return semua(el, 't')
    .filter((t) => t.parentElement?.localName !== 'rPh')
    .map((t) => t.textContent || '')
    .join('');
}
function serialKeTanggal(n: number): string {
  const d = new Date(Math.round((n - 25569) * 86400000));
  return `${d.getUTCDate()} ${BULAN[d.getUTCMonth()]} ${d.getUTCFullYear()}`;
}
function rapikanAngka(v: string): string {
  // 41.200000000000003 -> 41.2
  return /^-?\d+\.\d{7,}$/.test(v) ? String(Number(Number(v).toPrecision(12))) : v;
}

/** Baca semua sheet sebagai tabel teks (baris x kolom). */
export function bacaXlsx(buffer: ArrayBuffer): SheetRows[] {
  let files: Record<string, Uint8Array>;
  try {
    files = unzipSync(new Uint8Array(buffer));
  } catch {
    throw new Error('File tidak bisa dibuka. Pastikan formatnya .xlsx (bukan .xls lama atau .csv).');
  }
  const ambil = (p: string) => (files[p] ? strFromU8(files[p]) : null);

  const wbXml = ambil('xl/workbook.xml');
  if (!wbXml) throw new Error('Ini bukan file Excel .xlsx yang valid.');

  const rels = new Map<string, string>();
  semua(xml(ambil('xl/_rels/workbook.xml.rels') || '<x/>'), 'Relationship').forEach((r) =>
    rels.set(r.getAttribute('Id') || '', r.getAttribute('Target') || '')
  );

  const shared: string[] = [];
  const ssXml = ambil('xl/sharedStrings.xml');
  if (ssXml) semua(xml(ssXml), 'si').forEach((si) => shared.push(teksSel(si)));

  // Style mana yang berformat tanggal (supaya tanggal tidak muncul sebagai angka seri)
  const styleTanggal = new Set<number>();
  const stXml = ambil('xl/styles.xml');
  if (stXml) {
    const st = xml(stXml);
    const kustom = new Map<number, string>();
    semua(st, 'numFmt').forEach((f) => kustom.set(Number(f.getAttribute('numFmtId')), f.getAttribute('formatCode') || ''));
    const cellXfs = semua(st, 'cellXfs')[0];
    if (cellXfs) {
      Array.from(cellXfs.children).forEach((xf, i) => {
        const id = Number(xf.getAttribute('numFmtId') || 0);
        const kode = (kustom.get(id) || '').replace(/"[^"]*"|\[[^\]]*\]/g, '');
        if (FORMAT_TANGGAL.has(id) || (kode && /[dy]/i.test(kode) && !/0\.0/.test(kode))) styleTanggal.add(i);
      });
    }
  }

  return semua(xml(wbXml), 'sheet').map((sh) => {
    const nama = sh.getAttribute('name') || '';
    const rid = sh.getAttributeNS(NS_REL, 'id') || sh.getAttribute('r:id') || '';
    const target = (rels.get(rid) || '').replace(/^\/?xl\//, '').replace(/^\//, '');
    const sheetXml = ambil('xl/' + target);
    const rows: string[][] = [];
    if (sheetXml) {
      semua(xml(sheetXml), 'row').forEach((r) => {
        const ri = Number(r.getAttribute('r') || rows.length + 1) - 1;
        const baris: string[] = [];
        semua(r, 'c').forEach((c, ci) => {
          const ref = c.getAttribute('r');
          const idx = ref ? indeksKolom(ref) : ci;
          const t = c.getAttribute('t');
          const s = Number(c.getAttribute('s') || 0);
          const vEl = semua(c, 'v')[0];
          const v = vEl ? vEl.textContent || '' : '';
          let nilai = '';
          if (t === 's') nilai = shared[Number(v)] ?? '';
          else if (t === 'inlineStr') {
            const is = semua(c, 'is')[0];
            nilai = is ? teksSel(is) : '';
          } else if (t === 'b') nilai = v === '1' ? 'TRUE' : 'FALSE';
          else if (t === 'str' || t === 'e') nilai = v;
          else if (v !== '' && styleTanggal.has(s) && !isNaN(Number(v))) nilai = serialKeTanggal(Number(v));
          else nilai = rapikanAngka(v);
          baris[idx] = nilai;
        });
        for (let i = 0; i < baris.length; i++) if (baris[i] === undefined) baris[i] = '';
        rows[ri] = baris;
      });
    }
    for (let i = 0; i < rows.length; i++) if (!rows[i]) rows[i] = [];
    return { name: nama, rows };
  });
}

// ---------------------------------------------------------------------------
// Penulis .xlsx — gaya mengikuti file Buku Induk asli
// ---------------------------------------------------------------------------

/** Indeks gaya (lihat STYLES_XML): */
export const GAYA = {
  normal: 0,
  judul: 1, // tebal 14pt
  catatan: 2, // abu-abu miring
  header: 3, // hijau, teks putih tebal, rata tengah
  angka: 4, // bilangan bulat
  teks: 5,
  desimal: 6,
  total: 7, // latar hijau muda, tebal
  tebal: 8,
} as const;

export type Sel = { v?: string | number | null; s?: number; f?: string };
export type SheetSpec = {
  name: string;
  rows: (Sel[] | null)[];
  widths?: number[];
  freeze?: { x: number; y: number };
  filter?: string; // mis. "A5:Z50"
  heights?: Record<number, number>; // indeks baris (0-based) -> tinggi
};

const STYLES_XML =
  '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
  '<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">' +
  '<fonts count="6"><font><sz val="10"/><color rgb="FF000000"/><name val="Arial"/></font><font><b/><sz val="14"/></font>' +
  '<font><color rgb="FF555555"/><i/></font><font><color rgb="FFFFFFFF"/><b/></font><font/><font><b/></font></fonts>' +
  '<fills count="4"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill>' +
  '<fill><patternFill patternType="solid"><fgColor rgb="FF12946C"/><bgColor rgb="FF12946C"/></patternFill></fill>' +
  '<fill><patternFill patternType="solid"><fgColor rgb="FFE3F4EC"/><bgColor rgb="FFE3F4EC"/></patternFill></fill></fills>' +
  '<borders count="1"><border/></borders>' +
  '<cellStyleXfs count="1"><xf borderId="0" fillId="0" fontId="0" numFmtId="0"/></cellStyleXfs>' +
  '<cellXfs count="9">' +
  '<xf borderId="0" fillId="0" fontId="0" numFmtId="0" xfId="0"/>' +
  '<xf borderId="0" fillId="0" fontId="1" numFmtId="0" xfId="0" applyFont="1"/>' +
  '<xf borderId="0" fillId="0" fontId="2" numFmtId="0" xfId="0" applyFont="1"/>' +
  '<xf borderId="0" fillId="2" fontId="3" numFmtId="0" xfId="0" applyFont="1" applyFill="1" applyAlignment="1"><alignment wrapText="1" vertical="center" horizontal="center"/></xf>' +
  '<xf borderId="0" fillId="0" fontId="4" numFmtId="1" xfId="0" applyNumberFormat="1"/>' +
  '<xf borderId="0" fillId="0" fontId="4" numFmtId="49" xfId="0" applyNumberFormat="1"/>' +
  '<xf borderId="0" fillId="0" fontId="4" numFmtId="2" xfId="0" applyNumberFormat="1"/>' +
  '<xf borderId="0" fillId="3" fontId="5" numFmtId="0" xfId="0" applyFont="1" applyFill="1"/>' +
  '<xf borderId="0" fillId="0" fontId="5" numFmtId="0" xfId="0" applyFont="1"/>' +
  '</cellXfs><cellStyles count="1"><cellStyle xfId="0" name="Normal" builtinId="0"/></cellStyles></styleSheet>';

function esc(s: string): string {
  return s
    .replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function sheetXml(sp: SheetSpec): string {
  let out =
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
    `<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="${NS_REL}">`;
  out += '<sheetViews><sheetView workbookViewId="0">';
  if (sp.freeze && (sp.freeze.x || sp.freeze.y)) {
    const { x, y } = sp.freeze;
    const pane = x && y ? 'bottomRight' : y ? 'bottomLeft' : 'topRight';
    out +=
      `<pane${x ? ` xSplit="${x}"` : ''}${y ? ` ySplit="${y}"` : ''} topLeftCell="${namaKolom(x)}${y + 1}" activePane="${pane}" state="frozen"/>` +
      `<selection pane="${pane}"/>`;
  }
  out += '</sheetView></sheetViews><sheetFormatPr defaultRowHeight="15"/>';
  if (sp.widths?.length) {
    out += '<cols>' + sp.widths.map((w, i) => `<col min="${i + 1}" max="${i + 1}" width="${w}" customWidth="1"/>`).join('') + '</cols>';
  }
  out += '<sheetData>';
  sp.rows.forEach((row, ri) => {
    if (!row) return;
    const h = sp.heights?.[ri];
    out += `<row r="${ri + 1}"${h ? ` ht="${h}" customHeight="1"` : ''}>`;
    row.forEach((sel, ci) => {
      if (!sel) return;
      const ref = `${namaKolom(ci)}${ri + 1}`;
      const s = sel.s ?? 0;
      if (sel.f) {
        out += `<c r="${ref}" s="${s}" t="str"><f>${esc(sel.f)}</f></c>`;
      } else if (typeof sel.v === 'number' && isFinite(sel.v)) {
        out += `<c r="${ref}" s="${s}"><v>${sel.v}</v></c>`;
      } else if (sel.v !== undefined && sel.v !== null && sel.v !== '') {
        out += `<c r="${ref}" s="${s}" t="inlineStr"><is><t xml:space="preserve">${esc(String(sel.v))}</t></is></c>`;
      } else if (s) {
        out += `<c r="${ref}" s="${s}"/>`;
      }
    });
    out += '</row>';
  });
  out += '</sheetData>';
  if (sp.filter) out += `<autoFilter ref="${sp.filter}"/>`;
  out += '</worksheet>';
  return out;
}

/** Susun file .xlsx dari beberapa sheet. */
export function tulisXlsx(sheets: SheetSpec[]): Uint8Array {
  const ct =
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
    '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">' +
    '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>' +
    '<Default Extension="xml" ContentType="application/xml"/>' +
    '<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>' +
    '<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>' +
    sheets
      .map((_, i) => `<Override PartName="/xl/worksheets/sheet${i + 1}.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`)
      .join('') +
    '</Types>';

  const rootRels =
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
    '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
    '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/>' +
    '</Relationships>';

  const defined = sheets
    .map((sp, i) => {
      if (!sp.filter) return '';
      const [a, b] = sp.filter.split(':');
      const abs = (r: string) => r.replace(/^([A-Z]+)(\d+)$/, '$$$1$$$2');
      return `<definedName name="_xlnm._FilterDatabase" localSheetId="${i}" hidden="1">'${esc(sp.name.replace(/'/g, "''"))}'!${abs(a)}:${abs(b)}</definedName>`;
    })
    .join('');

  const workbook =
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
    `<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="${NS_REL}">` +
    '<workbookPr/><sheets>' +
    sheets.map((sp, i) => `<sheet name="${esc(sp.name.slice(0, 31))}" sheetId="${i + 1}" r:id="rId${i + 1}"/>`).join('') +
    '</sheets>' +
    (defined ? `<definedNames>${defined}</definedNames>` : '') +
    '<calcPr calcId="191029" fullCalcOnLoad="1"/></workbook>';

  const wbRels =
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>' +
    '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
    sheets
      .map((_, i) => `<Relationship Id="rId${i + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${i + 1}.xml"/>`)
      .join('') +
    `<Relationship Id="rId${sheets.length + 1}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>` +
    '</Relationships>';

  const files: Record<string, Uint8Array> = {
    '[Content_Types].xml': strToU8(ct),
    '_rels/.rels': strToU8(rootRels),
    'xl/workbook.xml': strToU8(workbook),
    'xl/_rels/workbook.xml.rels': strToU8(wbRels),
    'xl/styles.xml': strToU8(STYLES_XML),
  };
  sheets.forEach((sp, i) => (files[`xl/worksheets/sheet${i + 1}.xml`] = strToU8(sheetXml(sp))));
  return zipSync(files, { level: 6 });
}

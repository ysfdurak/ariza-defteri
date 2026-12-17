// Excel'de doğrudan açılan CSV. Kaynak: ysfdurak.com/sablonlar/kurum-paketi/node/csv.js (sürüm 1).
// Projelere kopyalanır; değiştirirsen önce şablonu değiştir, sonra kopyaları.
//
//   - UTF-8 BOM: Excel Türkçe harfleri doğru okur.
//   - Ayraç noktalı virgül, ondalık virgül: Türkçe bölge ayarlı Excel'in beklediği.
//   - Formül enjeksiyonu: = + - @ sekme ya da satır başıyla başlayan METİN hücresinin önüne ' konur (OWASP "CSV
//     injection"). Sayı ve yalnız sayı olan metin olduğu gibi kalır (-5, "1.250,75": formül değil; Emanet ile aynı kural).

const TEHLIKELI = /^[=+\-@\t\r]/;
const SAYI_METNI = /^[-+]?\d[\d.,]*$/;

export function hucre(v) {
  if (v == null) return '';
  let s;
  if (typeof v === 'number') s = Number.isFinite(v) ? String(v).replace('.', ',') : '';
  else if (typeof v === 'boolean') s = v ? 'evet' : 'hayır';
  else {
    s = String(v);
    if (TEHLIKELI.test(s) && !SAYI_METNI.test(s)) s = `'${s}`;
  }
  return /[";\r\n]/.test(s) ? `"${s.replaceAll('"', '""')}"` : s;
}

/** basliklar: string[], satirlar: any[][] → BOM'lu, CRLF'li CSV metni */
export function csv(basliklar, satirlar) {
  return '﻿' + [basliklar, ...satirlar].map((r) => r.map(hucre).join(';')).join('\r\n') + '\r\n';
}

/** Node http yanıtı: dosya adı yalnız harf, rakam, tire ve nokta. */
export function csvGonder(res, dosyaAdi, metin) {
  const ad = String(dosyaAdi).replace(/[^A-Za-z0-9._-]/g, '-');
  res.writeHead(200, { 'content-type': 'text/csv; charset=utf-8', 'content-disposition': `attachment; filename="${ad}"`, 'cache-control': 'no-store' });
  res.end(metin);
}

/**
 * Excel'den kaydedilen CSV'yi okur (Tanımlar içe aktarma). Türkçe Excel ";" ile, İngilizce "," ile ayırır; ayraç
 * başlık satırından seçilir. Tırnaklı alan, alan içinde satır sonu ve UTF-8 BOM desteklenir. hucre()'nin formül
 * önlemi için başa koyduğu ' kaldırılır. Döner: satır dizileri (başlık dahil). Nabız'daki csv-oku.js ile aynı.
 */
export function csvOku(metin) {
  const s = String(metin).replace(/^\uFEFF/, '');
  const ilkSatir = s.split(/\r?\n/, 1)[0] ?? '';
  const ayrac = (ilkSatir.match(/;/g) || []).length >= (ilkSatir.match(/,/g) || []).length ? ';' : ',';
  const satirlar = [];
  let satir = [], alan = '', tirnak = false;
  const bitir = () => { satir.push(alan.startsWith("'") && TEHLIKELI.test(alan.slice(1)) ? alan.slice(1) : alan); alan = ''; };
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (tirnak) {
      if (c === '"' && s[i + 1] === '"') { alan += '"'; i++; } else if (c === '"') tirnak = false; else alan += c;
    } else if (c === '"' && alan === '') tirnak = true;
    else if (c === ayrac) bitir();
    else if (c === '\n' || c === '\r') {
      if (c === '\r' && s[i + 1] === '\n') i++;
      bitir();
      if (satir.some((x) => x.trim() !== '')) satirlar.push(satir);
      satir = [];
    } else alan += c;
  }
  bitir();
  if (satir.some((x) => x.trim() !== '')) satirlar.push(satir);
  return satirlar;
}

// Excel'den kaydedilen CSV'yi okur (Tanımlar içe aktarma). Yazan taraf ortak şablonun kopyası csv.js'tedir (tara.py farkı
// bulur); okuyan taraf projeye özgü olduğu için ayrı dosyada.
const TEHLIKELI = /^[=+\-@\t\r]/;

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

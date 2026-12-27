// İçe aktarılan CSV'nin ortak kapısı (geçmiş arıza, vardiya üretimi, tanımlar). Okuma web/ice-aktarma.js'te (ortak şablon 2.1.0);
// burada yalnız "ne zaman yazılmaz" kararı verilir (K4, 27 Aralık 2026). Üç akış da ekler ve günceller; dosyada olmayan kayda
// dokunmaz, bu yüzden listede olmayanı kapatma onayı (K2) gerekmez.
//   - Alınamayan satır (fazla alan, çok uzun hücre) ya da kapanmayan tırnak: HİÇBİR ŞEY yazılmaz, onayla da.
//   - Kuşkulu satır (tırnak sonraki satırları yutmuş olabilir, sütun kaymış olabilir): denemede satır numarasıyla döner; yazmak
//     için onay gerekir. Hücre içinde satır sonu geçerlidir (Excel de, kendi dışa aktarmamız da öyle yazar) ve sorulmaz.
//   - Eksik alan (Excel boş son hücrelerin ayracını yazmayabilir): boş hücre sayılır; sağlam dosyada söylenmez (temiz 19 dosyada
//     gürültüydü, 27 Aralık 2026). Üç durumda söylenir (kisaDenetle): hücre sonraki satırları yutmuşsa ve öteki bütün satırlarda dolu
//     olan sütun tek tük satırda yoksa (ortadan alan düşmüş olabilir) onay ister; dosyanın son satırı yarıda kesilmiş olabilirse yazar. Paketin "ortadan eksik görünüyor"
//     (alan-eksik) dediği satır da böyle okunur: bu bir tahmindir ve sağlam kısa dosyaların dörtte birinde yanılıyordu (43'te 12);
//     gerçekten kaymış satırı akışın kendi denetimi yakalar (ekipman, tür, tarih, kişi, adet satır numarasıyla reddedilir).
import { IceAktarmaHatasi, baslikAnahtari, kodMetni, tabloOku, uyariMetni, yazmaEngeli } from '../web/ice-aktarma.js';

const KUSKULU = new Set(['satir-yutmus', 'kayma-supheli']);
const TEK_TUK = 0.05, EN_AZ_TAM = 9, EN_AZ_SOYLE = 4;

/**
 * Sonu eksik satırlardan hangisi söylenir? → { kuskulu: [{ satir, neden }] (onay ister), soylenen: [satir] (yalnız yazılır) }.
 * - Çok satırlı hücresinde bir satırlık ayraç varsa tırnak sonraki satırı yutmuştur (kayıt kaybolur).
 * - Tam satırların HEPSİNDE dolu olan bir sütun yalnız tek tük satırda (en çok %5 ya da 1) yoksa alan ortadan düşmüş olabilir:
 *   "Hatalı" düşünce planlı süre hatalı adet diye yazılıyordu. Boş bırakılabilen sütunda öteki satırlarda da boşluk bulunur.
 * - Program boş son hücrenin ayracını yazıyorsa (kısa satırdan sonra ya da Excel'in her zaman yazdığı ilk 16 satırın ötesinde, sonu
 *   boş ama ayraçlı satır var) kısa satır o programın çıktısı değildir: aynı kuşku.
 *   Az satırlı dosyada (tam satır 9'dan az) bu kanıt zayıftır: onay istemez, yalnız söyler; 4'ten azsa kanıt sayılmaz.
 * - Satırın son dolu hücresindeki sayı kendi sütununda hiç görülmeyen, bir sonraki sütunun aralığında bir sayıysa (hatalı 2-40 iken
 *   417; planlı süre 300-480) alan düşmüştür; öteki satırlarda boşluk olsa da onay ister.
 *   Bir sonraki sütun bununla karşılaştırılamayacak kadar boşsa kendi sütununun en büyüğünün beş katını aşması yeter.
 * - Son dolu hücredeki metin kendi sütununda hiç yok ama bir sonraki sütunda varsa ya da kendi sütunu hep yinelenen birkaç sözden
 *   oluşuyorsa (seçme listesi) alan düşmüştür: "İşlem" düşünce açıklama işlem diye yazılıyordu. Serbest yazılan sütunda anlaşılamaz.
 * - Dosya satır sonuyla bitmiyorsa son satır yarıda kesilmiş olabilir.
 */
function kisaDenetle(t, eksikler, satirSonuVar) {
  const kuskulu = [], soylenen = [], kisaNo = new Set(t.doldurulanlar), G = t.basliklar.length;
  const kisa = [...t.satirlar.filter((x) => kisaNo.has(x.satir)), ...eksikler], tam = t.satirlar.filter((x) => !kisaNo.has(x.satir));
  if (!kisa.length) return { kuskulu, soylenen };
  const hepDolu = Array.from({ length: G }, (_, i) => tam.length > 0 && tam.every((x) => x.hucreler[i] !== ''));
  const son = Math.max(...kisa.map((x) => x.satir), ...tam.map((x) => x.satir));
  // Sütunun değerleri bütün satırlardan okunur (kısa satırlar da çoğunlukla sağlamdır); bakılan satırın kendi değeri düşülür
  const hepsi = [...kisa, ...tam], sayilar = [], sozluk = [];
  const sade = (x) => x.toLocaleLowerCase('tr-TR').replace(/\s+/g, ' ').trim();
  const sutun = (i) => hepsi.map((x) => x.hucreler[i]).filter(Boolean);
  const sayiSutunu = (i) => (sayilar[i] ??= (() => { const l = sutun(i); return l.every((h) => /^\d{1,9}$/.test(h)) ? l.map(Number).sort((a, b) => a - b) : []; })());
  /** [en küçük, en büyük], v değeri bir kez düşülerek; 5'ten az değer kanıt sayılmaz. */
  const aralik = (i, v) => { const l = sayiSutunu(i), n = l.length; return n - (v == null ? 0 : 1) > EN_AZ_SOYLE ? [l[0] === v ? l[1] : l[0], l[n - 1] === v ? l[n - 2] : l[n - 1]] : null; };
  const sozler = (i) => (sozluk[i] ??= sutun(i).reduce((m, x) => m.set(sade(x), (m.get(sade(x)) || 0) + 1), new Map()));
  const kaymisMetin = (c, v) => {
    const kendi = sozler(c), adet = [...kendi.values()].reduce((n, x) => n + x, 0) - 1;
    if (adet <= EN_AZ_SOYLE || kendi.get(v) > 1 || /^[\p{L}\d]+-[\p{L}\d-]+$/u.test(v)) return false; // kod (kişi, tür): yeni kişi olabilir
    return sozler(c + 1).has(v) || (adet >= EN_AZ_TAM && [...kendi].every(([x, n]) => x === v || n > 1));
  };
  const kaymisHucre = (h) => {
    let c = G - 1; while (c >= 0 && !h[c]) c--;
    if (c < 0 || c === G - 1) return false;
    if (!/^\d{1,9}$/.test(h[c])) return kaymisMetin(c, sade(h[c]));
    const v = +h[c], kendi = aralik(c, v), sonraki = aralik(c + 1);
    return !!kendi && (v < kendi[0] || v > kendi[1]) && ((!!sonraki && v >= sonraki[0] && v <= sonraki[1]) || v > 5 * Math.max(kendi[1], 10));
  };
  const yuttu = (h) => /[\r\n]/.test(h) && h.split(t.ayrac).length - 1 >= Math.max(2, G / 2);
  // Excel ayracı ilk 16 satırda yazar, sonra keser ve bir daha başlamaz; sonrasında görülüyorsa yazan program Excel düzeninde değildir
  const ayracli = Math.max(0, ...tam.filter((x) => x.hucreler[G - 1] === '').map((x) => x.satir)), dusen = [];
  for (const { satir, hucreler } of kisa) {
    if (hucreler.some(yuttu)) { kuskulu.push({ satir, neden: 'satir-yutmus' }); continue; }
    if (kaymisHucre(hucreler)) { kuskulu.push({ satir, neden: 'dolduruldu' }); continue; }
    if (hepDolu.some((d, i) => d && !hucreler[i]) || ayracli > Math.max(0, Math.min(satir, t.baslikSatiri + 17))) dusen.push(satir);
    else if (satir === son && !satirSonuVar) soylenen.push(satir);
  }
  if (dusen.length <= Math.max(1, Math.floor(tam.length * TEK_TUK))) {
    if (tam.length >= EN_AZ_TAM) kuskulu.push(...dusen.map((satir) => ({ satir, neden: 'dolduruldu' }))); else if (tam.length >= EN_AZ_SOYLE) soylenen.push(...dusen);
  } else if (ayracli) soylenen.push(...dusen.filter((n) => ayracli > Math.min(n, t.baslikSatiri + 17)));
  return { kuskulu, soylenen: soylenen.sort((a, b) => a - b) };
}

/** Aynı alana giden iki sütun, en az bir satırda çelişiyorsa başlıkları; yoksa null. GENEL adlar ("Tarih", "Adet") başka bilgi olabilir, sayılmaz. */
function ciftSutun(t, alanlar) {
  const duz = t.basliklar.map((b) => b.replace(/ \(\d+\)$/, '')), GENEL = new Set(['tarih', 'date', 'day', 'adet', 'type', 'note']);
  for (const [alan, i] of Object.entries(t.eslesme)) {
    const anahtarlar = new Set([alan, ...alanlar[alan]].map(baslikAnahtari).filter((x) => !GENEL.has(x)));
    for (let j = 0; j < duz.length; j++) {
      if (j === i || Object.values(t.eslesme).includes(j) || !(duz[j] === duz[i] || anahtarlar.has(baslikAnahtari(duz[j])))) continue;
      if (t.satirlar.some((x) => x.hucreler[i] !== x.hucreler[j] && (duz[j] === duz[i] || (x.hucreler[i] && x.hucreler[j])))) return [duz[i], duz[j]];
    }
  }
  return null;
}

/**
 * @param {string} metin
 * @param {object} alanlar  alan → başlık eşleri
 * @param {new (m: string, o?: object) => Error} Hata
 * @param {{ dene?: boolean, onay?: boolean }} [o]
 * @returns {{ satirlar: { satir: number, kayit: object }[], eksik: string[], bilgi: { dosyaSatiri: number, kisaSatir: number, uyarilar: string[], uyariKodlari: object[], kuskulu: { satir: number, neden: string }[] } }}
 */
export function dosyaOku(metin, alanlar, Hata, { dene = false, onay = false } = {}) {
  if (typeof metin !== 'string' || !metin.trim()) throw new Hata(__('CSV metni gerekli.'));
  const dil = globalThis.I18N_DIL?.() ?? 'tr';
  let t;
  try { t = tabloOku(metin, { ornekDenetimi: false, alanlar }); } catch (err) {
    if (!(err instanceof IceAktarmaHatasi)) throw err;
    const satir = err.ayrinti?.dosyaSatiri ?? err.ayrinti?.satir, sorun = satir ? [{ satir, neden: err.kod }] : [];
    throw new Hata(satir ? __('{0}. satır: {1}', [satir, kodMetni(err.kod, dil)]) : kodMetni(err.kod, dil), { kod: 'dosya', ek: { satirSorunlari: sorun } });
  }
  // Aynı alan iki sütunda (başlık aynı ya da eş adıyla: "Çözen" ve "Fixed by") ve içerikleri çelişiyorsa ilki sessizce seçilmez
  const cift = ciftSutun(t, alanlar);
  if (cift) throw new Hata(__('"{0}" ve "{1}" sütunları aynı bilgiyi farklı veriyor; birini sil.', cift));
  const engel = yazmaEngeli(t)?.satirlar.filter((x) => !['dolduruldu', 'alan-eksik'].includes(x.neden)) ?? [];
  const eksikler = t.atlananlar.filter((a) => a.neden === 'alan-eksik'), genislik = t.basliklar.length;
  const k = kisaDenetle(t, eksikler, /[\r\n]$/.test(metin));
  const alinmayan = engel.filter((x) => !KUSKULU.has(x.neden)), kuskulu = [...engel.filter((x) => KUSKULU.has(x.neden)), ...k.kuskulu].sort((a, b) => a.satir - b.satir);
  const dur = (baslik, l, kod) => {
    const kalan = l.length - 20;
    throw new Hata([baslik, ...l.slice(0, 20).map((x) => __('{0}. satır: {1}', [x.satir, kodMetni(x.neden, dil)])), ...(kalan > 0 ? [__('… ve {0} satır daha.', [kalan])] : [])].join('\n'), { kod, ek: { satirSorunlari: l } });
  };
  if (alinmayan.length) dur(__('Okunamayan satır var, hiçbir şey yazılmadı:'), alinmayan, 'dosya');
  if (kuskulu.length && !dene && onay !== true) dur(__('Kuşkulu okunan satır var, hiçbir şey yazılmadı. Satırlar doğruysa onayla yeniden gönderilmeli (onay: true):'), kuskulu, 'onay');
  const satirlar = !eksikler.length ? t.satirlar : [...t.satirlar, ...eksikler.map(({ satir, hucreler }) => ({ satir, hucreler, kayit: Object.fromEntries(Object.entries(t.eslesme).map(([a, i]) => [a, hucreler[i] ?? ''])) }))].sort((a, b) => a.satir - b.satir);
  // Onay soruları (onay-gerekir) tam liste akışı içindir; burada kısa satır yalnız kuşkuluysa söylenir
  const uyariKodlari = t.uyarilar.filter((u) => !['cok-satirli-hucre', 'kayma-supheli', 'alan-sayisi', 'alan-dolduruldu', 'onay-gerekir'].includes(u.kod));
  if (k.soylenen.length) uyariKodlari.push({ kod: 'alan-dolduruldu', sayi: k.soylenen.length, beklenen: genislik, ilk: k.soylenen[0] });
  return { satirlar, basliklar: t.basliklar, eksik: t.eksik, bilgi: { dosyaSatiri: satirlar.length, kisaSatir: t.doldurulanlar.length + eksikler.length, uyarilar: uyariKodlari.map((u) => uyariMetni(u, dil)), uyariKodlari, kuskulu } };
}

// İçe aktarılan CSV'nin ortak kapısı (geçmiş arıza, vardiya üretimi, tanımlar). Okuma web/ice-aktarma.js'te (ortak şablon 2.1.0);
// burada yalnız "ne zaman yazılmaz" kararı verilir (K4, 27 Aralık 2026). Üç akış da ekler ve günceller; dosyada olmayan kayda
// dokunmaz, bu yüzden listede olmayanı kapatma onayı (K2) gerekmez.
//   - Alınamayan satır (fazla alan, çok uzun hücre) ya da kapanmayan tırnak: HİÇBİR ŞEY yazılmaz, onayla da.
//   - Kuşkulu satır (tırnak sonraki satırları yutmuş olabilir, sütun kaymış olabilir): denemede satır numarasıyla döner; yazmak
//     için onay gerekir. Hücre içinde satır sonu geçerlidir (Excel de, kendi dışa aktarmamız da öyle yazar) ve sorulmaz.
//   - Eksik alan (Excel boş son hücrelerin ayracını yazmayabilir): boş hücre sayılır, uyarı döner. Paketin "ortadan eksik görünüyor"
//     (alan-eksik) dediği satır da böyle okunur: bu bir tahmindir ve sağlam kısa dosyaların dörtte birinde yanılıyordu (43'te 12);
//     gerçekten kaymış satırı akışın kendi denetimi yakalar (ekipman, tür, tarih, kişi, adet satır numarasıyla reddedilir).
import { IceAktarmaHatasi, kodMetni, tabloOku, uyariMetni, yazmaEngeli } from '../web/ice-aktarma.js';

const KUSKULU = new Set(['satir-yutmus', 'kayma-supheli']);

/**
 * @param {string} metin
 * @param {object} alanlar  alan → başlık eşleri
 * @param {new (m: string, o?: object) => Error} Hata
 * @param {{ dene?: boolean, onay?: boolean }} [o]
 * @returns {{ satirlar: { satir: number, kayit: object }[], eksik: string[], bilgi: { dosyaSatiri: number, uyarilar: string[], uyariKodlari: object[], kuskulu: { satir: number, neden: string }[] } }}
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
  const engel = yazmaEngeli(t)?.satirlar.filter((x) => !['dolduruldu', 'alan-eksik'].includes(x.neden)) ?? [];
  const alinmayan = engel.filter((x) => !KUSKULU.has(x.neden)), kuskulu = engel.filter((x) => KUSKULU.has(x.neden));
  const dur = (baslik, l, kod) => {
    const kalan = l.length - 20;
    throw new Hata([baslik, ...l.slice(0, 20).map((x) => __('{0}. satır: {1}', [x.satir, kodMetni(x.neden, dil)])), ...(kalan > 0 ? [__('… ve {0} satır daha.', [kalan])] : [])].join('\n'), { kod, ek: { satirSorunlari: l } });
  };
  if (alinmayan.length) dur(__('Okunamayan satır var, hiçbir şey yazılmadı:'), alinmayan, 'dosya');
  if (kuskulu.length && !dene && onay !== true) dur(__('Kuşkulu okunan satır var, hiçbir şey yazılmadı. Satırlar doğruysa onayla yeniden gönderilmeli (onay: true):'), kuskulu, 'onay');
  const eksikler = t.atlananlar.filter((a) => a.neden === 'alan-eksik'), genislik = t.basliklar.length;
  const satirlar = !eksikler.length ? t.satirlar : [...t.satirlar, ...eksikler.map(({ satir, hucreler }) => ({ satir, kayit: Object.fromEntries(Object.entries(t.eslesme).map(([a, i]) => [a, hucreler[i] ?? ''])) }))].sort((a, b) => a.satir - b.satir);
  const kisa = [...t.doldurulanlar, ...eksikler.map((a) => a.satir)].sort((a, b) => a - b);
  // Onay soruları (onay-gerekir) tam liste akışı içindir; burada kısa satır yalnız söylenir
  const uyariKodlari = t.uyarilar.filter((u) => !['cok-satirli-hucre', 'kayma-supheli', 'alan-sayisi', 'alan-dolduruldu', 'onay-gerekir'].includes(u.kod));
  if (kisa.length) uyariKodlari.push({ kod: 'alan-dolduruldu', sayi: kisa.length, beklenen: genislik, ilk: kisa[0] });
  return { satirlar, eksik: t.eksik, bilgi: { dosyaSatiri: satirlar.length, uyarilar: uyariKodlari.map((u) => uyariMetni(u, dil)), uyariKodlari, kuskulu } };
}

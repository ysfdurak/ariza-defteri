// CSV'nin yapısını içe aktarmadan ÖNCE denetler (K4, 27 Aralık 2026): bozuk dosya sessizce okunmaz.
// Ayrıştırma kuralı web/ice-aktarma.js csvAyristir ile aynıdır (RFC 4180: tırnak yalnız hücre başında açılır, "" kaçıştır,
// tırnak içinde satır sonu olur); buradaki tarama yalnız SAYAR: her kaydın dosyadaki ilk ve son satırını ve alan sayısını.
//   - Dosya sonuna kadar kapanmayan tırnak: açıldığı satır numarasıyla hata.
//   - Birden çok satıra yayılan tırnaklı hücre: açıldığı ve kapandığı satırla hata. Kapanmayan (ya da yanlış yerde kapanan)
//     tırnak aradaki satırları tek hücreye yutar; 3.000 satırlık dosyanın 1.001 satırı böyle kayboluyor, "okunan 1.999,
//     atlanan 0" deniyordu. Hücre içinde gerçekten satır sonu olan dosya da reddedilir: ikisi dosyadan ayırt edilemez.
//   - Alan sayısı başlıktan FAZLA olan satır (tırnaksız ayraç): sütunlar kayar, hata (sayı ve ilk satır numarası).
//   - Alan sayısı başlıktan AZ olan satır: Excel sondaki boş hücrelerin ayracını yazmayabilir; okunur ama uyarı döner.
// Sonuçta okunan kayıt sayısı = dosyadaki dolu veri satırı sayısıdır (dosyaSatiri).

/** @returns {{ kayitlar: { satir: number, sonSatir: number, alan: number, dolu: number, bos: boolean }[], acikTirnak: number | null }} satir 1 tabanlı */
export function csvYapisi(metin, ayrac) {
  const kayitlar = [];
  const n = metin.length;
  let i = 0, basla = 0, satirNo = 1, kayitBasi = 1, alan = 0, dolu = 0, tirnak = false, tirnakSatiri = null, hucreDolu = false;
  const hucreBitir = () => { alan++; if (hucreDolu) dolu = alan; hucreDolu = false; };
  const kayitBitir = () => { hucreBitir(); kayitlar.push({ satir: kayitBasi, sonSatir: satirNo, alan, dolu, bos: dolu === 0 }); alan = 0; dolu = 0; };
  while (i < n) {
    const c = metin[i];
    if (tirnak) {
      if (c === '"') { if (metin[i + 1] === '"') { hucreDolu = true; i += 2; continue; } tirnak = false; i++; continue; }
      if (c === '\r' || c === '\n') { satirNo++; if (c === '\r' && metin[i + 1] === '\n') i++; } else hucreDolu = true;
      i++; continue;
    }
    if (c === '"' && i === basla) { tirnak = true; tirnakSatiri = satirNo; i++; continue; }
    if (c === ayrac) { hucreBitir(); i++; basla = i; continue; }
    if (c === '\r' || c === '\n') {
      kayitBitir();
      i += c === '\r' && metin[i + 1] === '\n' ? 2 : 1; basla = i; satirNo++; kayitBasi = satirNo; continue;
    }
    if (c !== ' ' && c !== '\t') hucreDolu = true;
    i++;
  }
  if (alan || basla < n) kayitBitir();
  return { kayitlar, acikTirnak: tirnak ? tirnakSatiri : null };
}

/**
 * tabloOku'nun sonucuyla birlikte dosyayı denetler. Hata varsa Hata fırlatır (hiçbir şey yazılmaz).
 * @param {string} metin @param {{ ayrac: string, baslikSatiri: number, basliklar: string[], atlananlar: { satir: number, neden: string, sutun?: string }[] }} tablo
 * @returns {{ dosyaSatiri: number, uyarilar: string[] }}
 */
export function csvDenetle(metin, tablo, Hata) {
  // Binlik ayraç elle: çağrı başına Intl nesnesi kurulmaz (tests/zaman.test.js)
  const sayi = (x) => String(x).replace(/\B(?=(\d{3})+$)/g, globalThis.I18N_DIL?.() === 'en' ? ',' : '.');
  const { kayitlar, acikTirnak } = csvYapisi(metin.replace(/^\uFEFF/, ''), tablo.ayrac);
  if (acikTirnak != null) throw new Hata(__('{0}. satırda açılan tırnak (") dosyanın sonuna kadar kapanmıyor; sonraki satırlar tek hücre olarak okunurdu. Tırnağı kapat ya da sil.', [acikTirnak]), { kod: 'tirnak' });
  const cok = kayitlar.find((k) => k.sonSatir > k.satir);
  if (cok) {
    throw new Hata(__('{0}. satırda açılan tırnak (") {1}. satırda kapanıyor: aradaki {2} satır tek hücre olarak okunurdu. Tırnak fazlaysa sil; hücrede satır sonu varsa kaldır.',
      [cok.satir, cok.sonSatir, sayi(cok.sonSatir - cok.satir)]), { kod: 'tirnak' });
  }
  const uzun = tablo.atlananlar.find((a) => a.neden === 'uzun-hucre');
  if (uzun) throw new Hata(__('{0}. satır: "{1}" sütunundaki hücre çok uzun (en çok 32.767 karakter); satır okunamadı.', [uzun.satir, uzun.sutun ?? '–']), { kod: 'uzun-hucre' });
  // Ters bölüyle kaçırılmış ayraç (veritabanı dökümü) ortak pakette ayrıca çözülür: alan sayısı burada sayılamaz
  const veri = kayitlar.filter((k) => k.satir > tablo.baslikSatiri && !k.bos);
  if (metin.includes('\\' + tablo.ayrac)) return { dosyaSatiri: veri.length, uyarilar: [] };
  const genislik = kayitlar.find((k) => k.satir === tablo.baslikSatiri)?.dolu ?? tablo.basliklar.length;
  const fazla = veri.filter((k) => k.dolu > genislik);
  if (fazla.length) {
    throw new Hata(__('{0} satırın alan sayısı başlıktan fazla (başlıkta {1} sütun var); ilk örnek: {2}. satır. Hücrede ayraç ({3}) varsa hücreyi tırnak içine al.',
      [sayi(fazla.length), genislik, fazla[0].satir, tablo.ayrac === '\t' ? 'sekme' : tablo.ayrac]), { kod: 'alan-sayisi' });
  }
  const az = veri.filter((k) => k.alan < genislik);
  return {
    dosyaSatiri: veri.length,
    uyarilar: az.length ? [__('{0} satırın alan sayısı başlıktan az; eksik hücreler boş sayıldı; ilk örnek: {1}. satır.', [sayi(az.length), az[0].satir])] : [],
  };
}

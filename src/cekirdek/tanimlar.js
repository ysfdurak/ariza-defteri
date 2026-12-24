// Tanımlar (17 Aralık 2026): ekipman tipi, ekipman, arıza türü ve kişi, kod yazmadan eklenir ya da düzeltilir.
//
// Kurallar (eski kayıtlar koda bağlıdır, geçmiş bozulmasın):
//   - Kod sonradan değişmez; kayıt silinmez, pasife alınır (eski kayıtlar adını göstermeye devam eder).
//   - Ekipmanın tipi ve arıza türünün tipi/kaybı değişmez: geçmiş OEE ve kayıp dağılımı yanlış hesaplanırdı.
//   - Örnek veri açıkken (demo) yerleşik kayıtta yalnız ad düzeltilir ve pasife alınır; üretici onu değişmemiş hâliyle
//     kullanmaya devam eder (katalog.js YERLESIK).
//
// Depoda her satır { tur, kod, veri } olarak durur: eklenen kayıt tam hâliyle, yerleşik kayıttaki düzeltme yalnız
// değişen alanlarla. uygula() kataloğu her seferinde yerleşikten baştan kurar; sıra ve sonuç hep aynıdır.
import { ARIZA_TURLERI, EKIPMANLAR, KAYIPLAR, KISILER, TIPLER, YERLESIK, planliKod } from './katalog.js';
import { VARDIYALAR, TAKVIM, aralikKur, saatOku, saatYaz, takvimKur } from './vardiya.js';
import { gecerliGun } from './zaman.js';

export const TANIM_TURLERI = ['tip', 'ekipman', 'tur', 'kisi'];
export const ROLLER = ['operator', 'teknisyen', 'sef'];
export const UZMANLIKLAR = ['mekanik', 'elektrik', 'hidrolik', 'aku', 'sorter'];
export const ONEMLER = ['dusuk', 'orta', 'yuksek'];
/** Tanımlanabilen kayıplar: planlı bakım tipin kendi kaydıdır, ayrıca tanımlanmaz. */
export const TANIM_KAYIPLARI = Object.keys(KAYIPLAR).filter((k) => k !== 'planli');
/**
 * Bir türde en çok kaç kayıt eklenebilir. 60 demo içindir (herkese açık ekran); kurumda da geçerliyken 61. operatör
 * eklenemiyordu (24 Aralık 2026). Kurumdaki 5.000 yalnız yanlış dosyaya karşı emniyettir.
 */
export const AZAMI_EKLENEN = 60;
export const AZAMI_EKLENEN_KURUM = 5000;

export class TanimHatasi extends Error {
  constructor(mesaj, alan = null) { super(mesaj); this.alan = alan; }
}

const KOD = {
  tip: /^[a-z][a-z0-9_]{1,24}$/,
  ekipman: /^[A-Z0-9]{2,4}-[A-Z0-9]{1,6}$/,
  tur: /^[A-Z0-9]{2,4}-[A-Z0-9]{2,6}$/,
  kisi: /^K-[A-Z0-9]{2,12}$/,
};
const KOD_ORNEK = { tip: 'transpalet', ekipman: 'TP-01', tur: 'TP-TKR', kisi: 'K-AYILMAZ' };
const ONEK = /^[A-Z]{2,3}$/;

/** Ad: 2–60 karakter; harf, rakam, boşluk ve - ( ) / . , ' & işaretleri. Başka işaret, bağlantı ya da biçim taşımaz. */
function ad(v, alan = 'ad') {
  if (typeof v !== 'string') throw new TanimHatasi(__('Ad gerekli.'), alan);
  const t = v.normalize('NFC').replace(/\s+/g, ' ').trim();
  if (t.length < 2 || t.length > 60) throw new TanimHatasi(__('Ad 2–60 karakter olmalı.'), alan);
  if (!/^[\p{L}\p{N} ()/.,'&-]+$/u.test(t)) throw new TanimHatasi(__('Ad yalnız harf, rakam, boşluk ve - ( ) / . , \' & içerebilir.'), alan);
  return t;
}
const secim = (v, liste, mesaj, alan) => { if (!liste.includes(v)) throw new TanimHatasi(mesaj, alan); return v; };
const tamsayi = (v, alt, ust, mesaj, alan) => {
  // Ayraçlı yazım iki anlamlıdır: Türkçe Excel "1.000"ı, İngilizce "1,000"ı binlik yazar; Number() ikisini de 1 okuyup
  // ideal hızı bin kat küçültüyordu (ön test, 18 Aralık 2026; ShiftFlow, İvme kayıtlarının tekrarı). Ayraçsız istenir.
  if (typeof v === 'string' && /[.,]/.test(v.trim())) throw new TanimHatasi(__('{0} Sayıyı ayraçsız yaz (ör. 1000); 1.000 ve 1,000 iki anlama gelir.', [mesaj]), alan);
  const n = typeof v === 'string' && v.trim() !== '' ? Number(v.trim()) : v;
  if (!Number.isInteger(n) || n < alt || n > ust) throw new TanimHatasi(mesaj, alan);
  return n;
};
const evetMi = (v) => v === true || v === 'true' || v === 1 || v === '1' || v === 'evet' || v === 'yes';

/** Yerleşik kayıt mı (örnek katalogda var mı)? */
export function yerlesikMi(tur, kod) {
  if (tur === 'tip') return Object.hasOwn(YERLESIK.TIPLER, kod);
  const l = { ekipman: YERLESIK.EKIPMANLAR, tur: YERLESIK.ARIZA_TURLERI, kisi: YERLESIK.KISILER }[tur];
  return !!l?.some((x) => x.kod === kod);
}

/** Güncel katalogdaki kayıt (yoksa undefined). */
export function bul(tur, kod) {
  if (tur === 'tip') return TIPLER[kod] ? { kod, ...TIPLER[kod] } : undefined;
  return { ekipman: EKIPMANLAR, tur: ARIZA_TURLERI, kisi: KISILER }[tur]?.find((x) => x.kod === kod);
}

/**
 * Gelen kaydı doğrular, saklanacak hâle getirir. Yeni kayıtta bütün alanlar; var olanda yalnız değişebilen alanlar.
 * @param {'tip'|'ekipman'|'tur'|'kisi'} tur
 * @param {object} g gelen kayıt (kod zorunlu)
 * @param {{ ornekVeri: boolean, bugun: string }} o
 * @returns {{ kod: string, yeni: boolean, veri: object }}
 */
export function dogrula(tur, g, { ornekVeri, bugun }) {
  if (!TANIM_TURLERI.includes(tur)) throw new TanimHatasi(__('Tanım türü tip, ekipman, tur ya da kisi olmalı.'), 'tur');
  if (!g || typeof g !== 'object') throw new TanimHatasi(__('Kayıt gerekli.'));
  const kod = typeof g.kod === 'string' ? g.kod.trim() : '';
  const mevcut = kod ? bul(tur, kod) : undefined;
  const yeni = !mevcut;
  if (yeni && !KOD[tur].test(kod)) throw new TanimHatasi(__('Kod biçimi geçersiz (örnek: {0}).', [KOD_ORNEK[tur]]), 'kod');
  const pasif = g.pasif == null ? (mevcut?.pasif ?? false) : evetMi(g.pasif);
  const yerlesik = !yeni && yerlesikMi(tur, kod);
  // Örnek veri açıkken yerleşik kaydın yalnız adı ve pasifliği değişir (üretici onu eski hâliyle kullanır)
  const kilitli = yerlesik && ornekVeri;
  // Hazır tipin öneki kayıtta durmaz, planliKod'dan gelir; dışa aktarma onu yazar. Karşılaştırma da oradan yapılır, yoksa
  // uygulamanın kendi dosyası "önek değişmez" diye reddediliyordu (22 Aralık 2026).
  const simdiki = (alan) => (tur === 'tip' && alan === 'onek' ? planliKod(kod).slice(0, -4) : mevcut[alan]);
  const degisti = (alan) => g[alan] != null && g[alan] !== '' && String(g[alan]) !== String(simdiki(alan) ?? '');
  const sabit = (alanlar, mesaj) => { for (const a of alanlar) if (!yeni && degisti(a)) throw new TanimHatasi(mesaj, a); };

  if (tur === 'tip') {
    if (tur === 'tip' && !yeni && kilitli) sabit(['bakimGun', 'idealHiz', 'birim', 'onek'], __('Örnek veri açıkken örnek tipin yalnız adı değişir.'));
    sabit(['onek'], __('Tipin öneki sonradan değişmez: planlı bakım kayıtları ona bağlı.'));
    const vardiyalar = g.vardiyalar == null ? mevcut?.vardiyalar : (Array.isArray(g.vardiyalar) ? g.vardiyalar : String(g.vardiyalar).split(/[\s,;]+/).filter(Boolean)).map(Number);
    if (!yeni && kilitli && g.vardiyalar != null && String(vardiyalar) !== String(mevcut.vardiyalar)) throw new TanimHatasi(__('Örnek veri açıkken örnek tipin yalnız adı değişir.'), 'vardiyalar');
    if (!vardiyalar?.length || vardiyalar.some((v) => ![1, 2, 3].includes(v)) || new Set(vardiyalar).size !== vardiyalar.length) throw new TanimHatasi(__('Vardiyalar 1, 2, 3 içinden seçilmeli.'), 'vardiyalar');
    const onek = yeni ? String(g.onek ?? '').trim().toUpperCase() : mevcut.onek;
    if (yeni) {
      if (!ONEK.test(onek)) throw new TanimHatasi(__('Önek 2–3 büyük harf olmalı (örnek: TP).'), 'onek');
      if (Object.keys(TIPLER).some((t) => planliKod(t) === `${onek}-PLN`)) throw new TanimHatasi(__('Bu önek başka bir tipte kullanılıyor.'), 'onek');
    }
    return {
      kod, yeni, veri: {
        ad: ad(g.ad ?? mevcut?.ad),
        bakimGun: tamsayi(g.bakimGun ?? mevcut?.bakimGun, 1, 365, __('Bakım aralığı 1–365 gün olmalı.'), 'bakimGun'),
        vardiyalar: [...vardiyalar].sort(),
        idealHiz: tamsayi(g.idealHiz ?? mevcut?.idealHiz, 1, 100_000, __('İdeal hız saatte 1–100.000 iş olmalı.'), 'idealHiz'),
        birim: ad(g.birim ?? mevcut?.birim, 'birim'),
        ...(onek ? { onek } : {}),
        kullanim: mevcut?.kullanim ?? 0.75,
      },
    };
  }

  if (tur === 'ekipman') {
    sabit(['tip'], __('Ekipmanın tipi sonradan değişmez: geçmiş OEE yanlış hesaplanırdı. Yeni kodla ekleyip eskisini pasife al.'));
    if (kilitli) sabit(['bolge', 'devreye'], __('Örnek veri açıkken örnek ekipmanın yalnız adı değişir.'));
    const tip = yeni ? String(g.tip ?? '') : mevcut.tip;
    if (yeni && (!TIPLER[tip] || TIPLER[tip].pasif)) throw new TanimHatasi(__('Ekipman tipi tanınmıyor.'), 'tip');
    const devreye = g.devreye || mevcut?.devreye || bugun;
    // gecerliGun: takvimde olmayan gün (2026-11-31) Date.parse'tan geçiyordu (18 Aralık 2026)
    if (!gecerliGun(devreye) || devreye > bugun) throw new TanimHatasi(__('Devreye alma tarihi YYYY-AA-GG olmalı ve bugünden sonra olamaz.'), 'devreye');
    return { kod, yeni, veri: { tip, ad: ad(g.ad ?? mevcut?.ad), bolge: ad(g.bolge ?? mevcut?.bolge ?? '', 'bolge'), devreye, pasif } };
  }

  if (tur === 'tur') {
    sabit(['tip', 'kayip'], __('Arıza türünün tipi ve kaybı sonradan değişmez: eski kayıtların kayıp dağılımı bozulurdu.'));
    if (kilitli) sabit(['onem', 'uzmanlik'], __('Örnek veri açıkken örnek türün yalnız adı değişir.'));
    const tip = yeni ? String(g.tip ?? '') : mevcut.tip;
    if (yeni && !TIPLER[tip]) throw new TanimHatasi(__('Ekipman tipi tanınmıyor.'), 'tip');
    if (yeni && kod.endsWith('-PLN')) throw new TanimHatasi(__('-PLN planlı bakıma ayrılmış; başka bir kod seç.'), 'kod');
    return {
      kod, yeni, veri: {
        tip,
        kayip: yeni ? secim(String(g.kayip ?? ''), TANIM_KAYIPLARI, __('Kayıp türü tanınmıyor.'), 'kayip') : mevcut.kayip,
        ad: ad(g.ad ?? mevcut?.ad),
        uzmanlik: secim(String(g.uzmanlik ?? mevcut?.uzmanlik ?? ''), UZMANLIKLAR, __('Uzmanlık alanı tanınmıyor.'), 'uzmanlik'),
        onem: secim(String(g.onem ?? mevcut?.onem ?? 'orta'), ONEMLER, __('Önem düşük, orta ya da yüksek olmalı.'), 'onem'),
        operator: g.operator == null ? !!mevcut?.operator : evetMi(g.operator),
        pasif,
      },
    };
  }

  // kisi
  if (kilitli) sabit(['rol', 'vardiya', 'ayrilis'], __('Örnek veri açıkken örnek kişinin yalnız adı değişir.'));
  // Ayrılış tarihi (18 Aralık 2026): bu tarihten sonra başlayan kayıtta kişi bildiren ya da çözen olamaz; önceki günler
  // girilebilir. Boş gönderilirse silinir (yanlış girilen tarih düzelir); hiç gönderilmezse eski değer kalır.
  let ayrilis = mevcut?.ayrilis ?? null;
  if (g.ayrilis !== undefined) {
    ayrilis = g.ayrilis === null || String(g.ayrilis).trim() === '' ? null : String(g.ayrilis).trim();
    if (ayrilis && !gecerliGun(ayrilis)) throw new TanimHatasi(__('Ayrılış tarihi YYYY-AA-GG olmalı (takvimde olan bir gün).'), 'ayrilis');
  }
  const rol = secim(String(g.rol ?? mevcut?.rol ?? ''), ROLLER, __('Rol operatör, teknisyen ya da mühendislik yöneticisi olmalı.'), 'rol');
  let uzmanlik = mevcut?.uzmanlik ?? {};
  if (g.uzmanlik != null && !kilitli) {
    // { mekanik: 0.8 } ya da "mekanik:0.8 elektrik:1" (Excel'den)
    const ham = typeof g.uzmanlik === 'string'
      ? uzmanlikMetni(g.uzmanlik)
      : g.uzmanlik;
    if (typeof ham !== 'object' || Array.isArray(ham)) throw new TanimHatasi(__('Uzmanlık alan:düzey biçiminde olmalı (örnek: mekanik:0.8).'), 'uzmanlik');
    uzmanlik = {};
    for (const [k, v] of Object.entries(ham)) {
      if (!UZMANLIKLAR.includes(k)) throw new TanimHatasi(__('Uzmanlık alanı tanınmıyor.'), 'uzmanlik');
      if (!(typeof v === 'number' && v > 0 && v <= 1)) throw new TanimHatasi(__('Uzmanlık düzeyi 0 ile 1 arasında olmalı.'), 'uzmanlik');
      uzmanlik[k] = Math.round(v * 10) / 10;
    }
  }
  if (rol !== 'teknisyen') uzmanlik = {};
  return { kod, yeni, veri: { ad: ad(g.ad ?? mevcut?.ad), rol, vardiya: tamsayi(g.vardiya ?? mevcut?.vardiya, 1, 3, __('Vardiya 1, 2 ya da 3 olmalı.'), 'vardiya'), uzmanlik, pasif, ...(ayrilis ? { ayrilis } : {}) } };
}

/** "mekanik:0,8 hidrolik:1" (Türkçe Excel ondalık virgülle yazar) → { mekanik: 0.8, hidrolik: 1 }; tanınmayan parça hata. */
function uzmanlikMetni(m) {
  const t = m.trim();
  if (!t) return {};
  const sonuc = {};
  const kalan = t.replace(/([a-z]+)\s*:\s*(\d+(?:[.,]\d+)?)/gi, (_, k, v) => { sonuc[k.toLowerCase()] = Number(v.replace(',', '.')); return ' '; });
  if (kalan.replace(/[\s,;]+/g, '') !== '') throw new TanimHatasi(__('Uzmanlık alan:düzey biçiminde olmalı (örnek: mekanik:0.8).'), 'uzmanlik');
  return sonuc;
}

/**
 * Kataloğu yerleşikten baştan kurar ve kayıtları uygular (diziler ve TIPLER yerinde değişir: bütün modüller aynı
 * nesneleri okur). ornek=false: örnek ekipman, tür ve kişi yüklenmez (kurum kurulumu); örnek tipler kalır.
 * @param {{ tur: string, kod: string, veri: object, eklendi?: boolean }[]} kayitlar eklendi: ilk yazılışı "ekle" (store.js)
 */
export function uygula(kayitlar, { ornek = true } = {}) {
  for (const k of Object.keys(TIPLER)) if (!Object.hasOwn(YERLESIK.TIPLER, k)) delete TIPLER[k];
  Object.assign(TIPLER, YERLESIK.TIPLER);
  const kur = (dizi, yerlesik) => { dizi.length = 0; if (ornek) dizi.push(...yerlesik); };
  kur(EKIPMANLAR, YERLESIK.EKIPMANLAR);
  kur(ARIZA_TURLERI, YERLESIK.ARIZA_TURLERI);
  kur(KISILER, YERLESIK.KISILER);
  const dizi = { ekipman: EKIPMANLAR, tur: ARIZA_TURLERI, kisi: KISILER };
  // Önce tipler: ekipman ve tür tipine bakar
  const sirali = [...kayitlar].sort((a, b) => TANIM_TURLERI.indexOf(a.tur) - TANIM_TURLERI.indexOf(b.tur));
  takvimKur(kayitlar.find((k) => k.tur === 'takvim')?.veri);
  for (const { tur, kod, veri, eklendi } of sirali) {
    if (tur === 'tip') { TIPLER[kod] = { ...(TIPLER[kod] ?? {}), ...veri, ...(Object.hasOwn(YERLESIK.TIPLER, kod) ? {} : { eklenen: true }) }; continue; }
    const d = dizi[tur];
    if (!d) continue;
    const i = d.findIndex((x) => x.kod === kod);
    // Örnek kayıtlar yüklenmediyse yerleşik koda yapılmış DÜZELTME yüklenmez (eklenmiş gibi görünmesin). Kurumun kendi
    // eklediği FL-01 ise yüklenir: yalnız koda bakılınca "eklendi" denip listede görünmüyordu (24 Aralık 2026).
    if (i < 0 && yerlesikMi(tur, kod) && !eklendi) continue;
    if (i >= 0) d[i] = { ...d[i], ...veri, kod };
    else d.push({ ...veri, kod, eklenen: true });
  }
}

/** Ekran ve API için düz liste: her kaydın yerleşik/eklenen ve pasif bilgisiyle. */
export function liste({ ornekVeri }) {
  // Kurumun eklediği kayıt örnek katalogdaki bir kodu taşısa da (FL-01) eklenen kayıttır
  const isaret = (tur, { eklenen, ...x }) => { const y = !eklenen && yerlesikMi(tur, x.kod); return { ...x, yerlesik: y, kilitli: ornekVeri && y, pasif: !!x.pasif }; };
  return {
    tipler: Object.entries(TIPLER).map(([kod, t]) => isaret('tip', { kod, ad: t.ad, bakimGun: t.bakimGun, vardiyalar: t.vardiyalar, idealHiz: t.idealHiz, birim: t.birim, onek: planliKod(kod).slice(0, -4) })),
    ekipmanlar: EKIPMANLAR.map((e) => isaret('ekipman', { kod: e.kod, ad: e.ad, tip: e.tip, bolge: e.bolge, devreye: e.devreye, pasif: e.pasif, eklenen: e.eklenen })),
    turler: ARIZA_TURLERI.map((t) => isaret('tur', { kod: t.kod, ad: t.ad, tip: t.tip, kayip: t.kayip, uzmanlik: t.uzmanlik, onem: t.onem, operator: !!t.operator, pasif: t.pasif, eklenen: t.eklenen })),
    kisiler: KISILER.map((k) => isaret('kisi', { kod: k.kod, ad: k.ad, rol: k.rol, vardiya: k.vardiya, uzmanlik: k.uzmanlik, pasif: k.pasif, ayrilis: k.ayrilis ?? null, eklenen: k.eklenen })),
    takvim: takvimGorunumu(),
  };
}

/** Vardiya takvimi, ekrandaki biçimiyle: saatler "07:00", hafta günleri 0 pazar … 6 cumartesi. */
export const takvimGorunumu = () => ({
  vardiyalar: [...VARDIYALAR].sort((a, b) => a.no - b.no).map((v) => ({ no: v.no, bas: saatYaz(v.basSaat), bit: saatYaz(v.bitSaat) })),
  calismaGunleri: [...TAKVIM.calismaGunleri], tatiller: [...TAKVIM.tatiller],
});

/**
 * Vardiya takvimini doğrular (AD-08, 24 Aralık 2026: saatler 08-16-24 kodda yazılıydı; 07-15-23 ya da 12 saat çalışan
 * depoda her kayıt yanlış vardiyaya düşüyordu). vardiyalar: [{ bas: '07:00', bit: '15:00' }, …] sırayla 1, 2, 3.
 */
export function takvimDogrula(g) {
  if (!g || typeof g !== 'object') throw new TanimHatasi(__('Kayıt gerekli.'));
  const l = g.vardiyalar;
  if (!Array.isArray(l) || l.length < 1 || l.length > 3) throw new TanimHatasi(__('En az 1, en çok 3 vardiya tanımlanır.'), 'vardiyalar');
  const dolu = new Array(1440).fill(0);
  const vardiyalar = l.map((v, i) => {
    const bas = saatOku(v?.bas), bit = saatOku(v?.bit);
    if (bas == null || bit == null) throw new TanimHatasi(__('{0}. vardiya: saat SS:DD biçiminde olmalı (ör. 07:00).', [i + 1]), 'vardiyalar');
    const a = aralikKur(bas, bit), dk = Math.round((a.bitSaat - a.basSaat) * 60);
    if (dk < 60 || dk > 1440) throw new TanimHatasi(__('{0}. vardiya: başlangıç ile bitiş arasında en az 1 saat olmalı.', [i + 1]), 'vardiyalar');
    for (let d = 0, b = Math.round(bas * 60); d < dk; d++) if (dolu[(b + d) % 1440]++) throw new TanimHatasi(__('{0}. vardiya başka bir vardiyayla çakışıyor.', [i + 1]), 'vardiyalar');
    return { no: i + 1, ...a };
  });
  const gunler = Array.isArray(g.calismaGunleri) ? [...new Set(g.calismaGunleri.map(Number))] : [];
  if (!gunler.length || gunler.some((x) => !Number.isInteger(x) || x < 0 || x > 6)) throw new TanimHatasi(__('En az bir çalışma günü seçilmeli.'), 'calismaGunleri');
  const tatiller = [...new Set(Array.isArray(g.tatiller) ? g.tatiller.map(String) : [])].sort();
  const bozuk = tatiller.find((x) => !gecerliGun(x));
  if (bozuk) throw new TanimHatasi(__('Tatil günü YYYY-AA-GG olmalı: {0}', [bozuk.slice(0, 20)]), 'tatiller');
  if (tatiller.length > 400) throw new TanimHatasi(__('En çok 400 tatil günü yazılabilir.'), 'tatiller');
  return { vardiyalar, calismaGunleri: gunler, tatiller };
}

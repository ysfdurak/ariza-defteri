// Servis katmanı: web kapısı (/v1) ve MCP kapısı (/mcp) aynı fonksiyonları çağırır. Kural burada, kapılarda değil.
import { dilde } from './i18n.js';
import { EKIPMANLAR, KAYIPLAR, KISILER, TIPLER, VARDIYALAR, ekipmanBul, kisiBul, planliKod, turBul } from '../src/cekirdek/katalog.js';
import { anaVeriler, bulguToplayici, cakisanlariBirlestir, rolUyusmuyorMu, cozenToplayici, donemeDeger, gostergeToplayici, paretoKes, surenVardiyada, kayitGorunumu, oranYuvarla } from '../src/cekirdek/analiz.js';
import { bakimGorunumu, kullanimDk, tamVardiyaDk, varsayilanSenaryo } from '../src/cekirdek/uretici.js';
import { GUN_MS, anMs, gecerliGun, gunEkle, isoTr, istanbulGunu } from '../src/cekirdek/zaman.js';
import { AZAMI_EKLENEN, AZAMI_EKLENEN_KURUM, ONEMLER, ROLLER, TANIM_KAYIPLARI, TANIM_TURLERI, TanimHatasi, UZMANLIKLAR, bul as tanimBul, dogrula, liste as tanimListesi, takvimDogrula, takvimGorunumu, uygula, yerlesikMi } from '../src/cekirdek/tanimlar.js';
import { vardiyaBul, vardiyaSonu } from '../src/cekirdek/vardiya.js';
import { csv } from './csv.js';
import { ADIM, bitir, sirali } from './sira.js';
import { topluIslemler } from './toplu.js';
import { baslikAnahtari } from '../web/ice-aktarma.js';
import { dosyaOku } from './dosya-oku.js';

export class KuralHatasi extends Error {
  /** ek: yanıta eklenen alanlar (ör. satirSorunlari: ekran cümleyi kendi dilinde kurar). */
  constructor(mesaj, { durum = 400, kod = 'kural', ek = null } = {}) {
    super(mesaj);
    this.ek = ek;
    this.durum = durum;
    this.kod = kod;
  }
}

export const API_SURUMU = 'v1';
const METIN_SINIRI = 300;

/** Dönem (gün sayısı): 1-1100 (3 yıllık geçmiş), varsayılan verilen değer. */
const donem = (v, varsayilan) => {
  if (v == null || v === '') return varsayilan;
  const n = Number(v);
  if (!Number.isInteger(n) || n < 1 || n > 1100) throw new KuralHatasi(__('Dönem 1 ile 1100 gün arasında bir tam sayı olmalı.'));
  return n;
};

/** Tanınmayan süzgeç sessizce yok sayılmaz: "?ekipmn=RT-03" bütün ekipmanları döndürüp süzülmüş sanılıyordu. */
function parametreler(q, ...izinli) {
  for (const [ad, deger] of Object.entries(q)) {
    if (deger === undefined || ad === 'lang' || izinli.includes(ad)) continue; // lang: yanıtın dili
    throw new KuralHatasi(__('Tanınmayan parametre: {0}. Geçerli olanlar: {1}.', [ad.slice(0, 40), izinli.join(', ') || '–']));
  }
}

/** Yazma gövdesinde tanınmayan alan sessizce atılmaz: "aciklma" yazan istemcinin açıklaması söylenmeden kayboluyordu. */
function govdeAlanlari(g, ...izinli) {
  for (const ad of Object.keys(g)) {
    if (!izinli.includes(ad)) throw new KuralHatasi(__('Tanınmayan alan: {0}. Geçerli olanlar: {1}.', [ad.slice(0, 40), izinli.join(', ')]));
  }
}

/** Kullanıcı metni: tür, uzunluk, kontrol karakteri denetimi. */
function metin(v, ad, { zorunlu = false } = {}) {
  if (v == null || v === '') {
    if (zorunlu) throw new KuralHatasi(__('{0} gerekli.', [ad]));
    return null;
  }
  if (typeof v !== 'string') throw new KuralHatasi(__('{0} metin olmalı.', [ad]));
  const t = v.trim();
  // Yalnız boşluktan oluşan zorunlu alan boş sayılır: "   " çözeni ve işlemi boş kapanmış kayıt bırakıyordu (ön test, 18 Aralık 2026)
  // Yapıştırılan sıfır genişlikli boşluk (U+200B) da boştur (1 Ocak 2027; Nabız'daki bulgunun türdeşi).
  if (zorunlu && !t.replace(/[\p{DI}\s]/gu, '')) throw new KuralHatasi(__('{0} gerekli.', [ad]));
  if (t.length > METIN_SINIRI) throw new KuralHatasi(__('{0} en fazla {1} karakter olabilir.', [ad, METIN_SINIRI]));
  if (/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/.test(t)) throw new KuralHatasi(__('{0} geçersiz karakter içeriyor.', [ad]));
  return t || null;
}

function zamanOku(v, ad, simdi, { sinirsiz = false } = {}) {
  if (v == null || v === '') return simdi;
  const m = typeof v === 'string' ? /^(\d{4})-(\d{2})-(\d{2})T\d{2}:\d{2}(:\d{2})?(\.\d+)?(Z|[+-]\d{2}:\d{2})$/.exec(v) : null;
  // Takvimde olmayan gün (31 Kasım) sessizce ertesi aya kaymasın: Date.parse onu 1 Aralık okuyordu (ön test, 18 Aralık 2026)
  const ms = m && new Date(Date.UTC(+m[1], +m[2] - 1, +m[3])).getUTCDate() === +m[3] ? Date.parse(v) : NaN;
  if (!Number.isFinite(ms)) throw new KuralHatasi(__('{0} ISO 8601 biçiminde ve saat dilimiyle olmalı (ör. 2026-11-24T14:05:00+03:00).', [ad]));
  if (ms > simdi + 5 * 60_000) throw new KuralHatasi(__('{0} gelecekte olamaz.', [ad]));
  if (!sinirsiz && ms < simdi - 7 * GUN_MS) throw new KuralHatasi(__('{0} en fazla 7 gün geriye girilebilir.', [ad]));
  // Saati birkaç dakika ileri olan istemci: an "şimdi"ye çekilir. Gelecekteki başlangıç kaydedilince görünmüyor, yazan istemci 404
  // alıp yeniden deniyor, ikinci kayıt açılıyordu (1 Ocak 2027).
  return Math.min(ms, simdi);
}

/**
 * Kişi kodu. gun: kaydın o kişiye düştüğü gün (bildiren için başlangıç, çözen için bitiş). Ayrılış tarihinden sonraki
 * günde kişi bildiren ya da çözen olamaz (18 Aralık 2026); ayrılış günü ve önceki günler girilebilir.
 */
const kisiKodu = (v, ad, zorunlu, gun = null) => {
  const k = metin(v, ad, { zorunlu });
  const kisi = k ? kisiBul(k) : null;
  if (k && !kisi) throw new KuralHatasi(__('{0} tanınmıyor: kişi kodu olmalı (ör. K-MKAYA). Liste: /v1/ana-veriler', [ad]));
  if (kisi?.ayrilis && gun && gun > kisi.ayrilis) throw new KuralHatasi(__('{0}: {1} {2} tarihinde ayrıldı; bu tarihten sonraki kayıtta bildiren ya da çözen olamaz.', [ad, kisi.ad, kisi.ayrilis]), { kod: 'ayrildi' });
  return k;
};

/** Kaydın dışarıya verilen biçimi + kimin yazdığı (uygulama) ve iptal bilgisi. */
const izDis = (x) => ({ ...x, zaman: isoTr(x.zaman) });

/** Kişiyi değerlendiren bulgu ("tek kişiye bağımlılık": kişinin adı ve payı) yetkisiz okuyandan çıkarılır. */
const kisisiz = (liste, gorur) => (gorur ? liste : liste.filter((b) => b.tur !== 'tek_kisi'));

const kayitDis = (k) => ({ ...kayitGorunumu(k), rolUyusmuyor: rolUyusmuyorMu(k), yazan: k.yazan ?? null, kapatan: k.kapatan ?? null, yenidenAcildi: k.yeniden ?? 0, ...(k.iptal ? { iptal: true, durum: 'iptal' } : {}) });

/**
 * Kişi alanları (bildiren, çözen) yalnız yetkiliye (19 Aralık 2026 kararı): kurumda anahtarsız okuyan kayıtları kişisiz
 * görür; "kim çözüyor" kapatılınca o ölçünün hesaplandığı ham alanlar da kapanır (defter #529). Nabız ve Nabız Analiz kişi
 * alanını kullanmaz. Düzeltme izindeki eski/yeni kişi kodları da süzülür.
 */
const KISI_ALANLARI = ['bildiren', 'cozen'];
const kisiGizle = (k, gorur) => (gorur ? k : { ...k, bildiren: null, cozen: null });
const izKisiGizle = (x, gorur) => {
  if (gorur) return x;
  const sil = (o) => (o && typeof o === 'object' ? Object.fromEntries(Object.entries(o).map(([a, v]) => [a, KISI_ALANLARI.includes(a) ? null : v])) : o);
  return { ...x, onceki: sil(x.onceki), sonraki: sil(x.sonraki) };
};

/**
 * @param {object} o
 * @param {ReturnType<import('./store.js').openStore>} o.store
 * @param {() => number} [o.simdi]
 */
export function servisOlustur({ store, simdi = Date.now, senaryo = varsayilanSenaryo, ornekTanimlar = true, tanimDuzenleme = 'kapali', varsayilanDonem = '24s', nabizUrl = null, kimCozuyor = 'acik' }) {
  // Tanımlar (ekran ya da Excel'den) kataloğa açılışta uygulanır; her yazmadan sonra yeniden.
  const tanimlariYukle = () => uygula(store.tanimlar(), { ornek: ornekTanimlar });
  tanimlariYukle();
  /**
   * fn'i yalnız yerleşik (hazır) tanımlarla çalıştırır, sonra ziyaretçi tanımlarını geri yükler. Demoda (tanımlar herkese
   * açık) MCP'ye ziyaretçinin yazdığı ad gitmesin: "FL-01" adına yazılan talimat Claude'a veri diye ulaşıyordu (istem
   * enjeksiyonu, 18 Aralık 2026). Eşzamanlı (await yok): arada başka istek kataloğu göremez.
   */
  const yerlesikIle = (fn) => {
    uygula([], { ornek: ornekTanimlar });
    try { return fn(); } finally { tanimlariYukle(); }
  };
  /** Kayıtlardaki kişi alanları varsayılan olarak kimlere açık: demoda herkese ("kim çözüyor" açık), kurumda yetkiliye. */
  const kisiAcik = kimCozuyor === 'acik';
  const bugun = () => istanbulGunu(simdi());
  /** Kayıtları tek tek okuyup toplayıcıya verir (bellekte kayıt listesi tutulmaz). f: store.kayitAkisi süzgeci. */
  function* topla(toplayici, f) {
    let n = 0;
    for (const k of store.kayitAkisi({ simdi: simdi(), ...f })) { toplayici.ekle(k); if (!(++n % ADIM)) yield; }
    yield;
    return toplayici.sonuc();
  }
  /** Son n günün (bugün dahil) başlangıcı (ms). */
  const gunBasi = (n) => anMs(gunEkle(bugun(), -(n - 1)));
  /** Örnek veri üreticisi çalışıyor mu (bugünü yazmış mı)? Kurumda (SENTETIK=false) yazmaz: demonun kullanımı, bakım
   *  takvimi ve "sentetik" notu gerçek veriye karışmaz. */
  const ornekVeri = () => store.uretilenGunler().has(bugun());
  /** Gerçek verinin başladığı gün: kurum kurulumu ya da en eski gerçek kayıt, hangisi önceyse (store.veriBaslangici). */
  store.veriBaslangici(bugun()); // ilk açılışta kurulum günü yazılır
  /** Planlı sürenin kaynağı: üretim verisi olan gün /v1/uretim'deki kullanım, olmayan gün 0; üretici kapalıysa varsayım. */
  const planliBul = () => {
    const gunler = store.uretilenGunler();
    const ornek = gunler.has(bugun());
    const veriBas = ornek ? null : store.veriBaslangici(bugun());
    return {
      planliKaynak: ornek ? 'uretim' : 'varsayim',
      // Tanımlar'dan eklenen ekipmanın örnek üretimi yoktur: demoda planlı süresi 0 ("veri yok"), kurumda varsayım.
      // Varsayım, kurulumdan (veri başlangıcı) ve ekipmanın devreye alınmasından önceki günleri saymaz: kurulumun ilk
      // gününde 30 günlük kullanılabilirlik 29 kayıtsız günle %99,6 görünüyordu (ön test, 18 Aralık 2026; Nabız'daki tekrar).
      planli: (e, gun, v) => (gunler.has(gun) ? (yerlesikMi('ekipman', e.kod) ? kullanimDk(e, gun, v, senaryo) : 0)
        : ornek || gun < veriBas || (e.devreye && gun < e.devreye) ? 0 : tamVardiyaDk(e, gun, v)),
    };
  };
  /** Ekipmanın şu anki bakım durumu: bakım kaydının bitiş saatine göre (bitmeyen bakım yapılmış sayılmaz). */
  const bakimBul = () => {
    const an = simdi(), g = bugun();
    const bitisler = store.bakimBitisleri(anMs(gunEkle(g, -120)), an);
    const gercek = store.gercekBakimlar(an);
    const bakimda = new Set(store.kayitlar({ acik: true, simdi: an }).filter((k) => k.kayip === 'planli').map((k) => k.ekipman));
    const ornek = ornekVeri();
    const bitis = (kod, gun) => bitisler.get(`${kod}|${gun}`) ?? (gun === g ? null : anMs(gun, 12));
    // Eklenen ekipmanın örnek bakım takvimi yoktur: uydurma "son bakım" göstermesin
    return (e) => bakimGorunumu(e, an, { bitis, gercekBitis: gercek.get(e.kod) ?? null, suruyor: bakimda.has(e.kod), ornekVeri: ornek && yerlesikMi('ekipman', e.kod) }, senaryo);
  };
  /** Son n günün göstergeleri (ekipman özetleri, Pareto, kayıp dağılımı). */
  const gunGostergesi = (n, bakim = bakimBul()) => gostergeToplayici({ ozet: { gunSayisi: n, bugun: bugun(), simdi: simdi(), bakim, ...planliBul() } });

  /**
   * Pano süzgeci (17 Aralık 2026): dönem, ekipman tipi, ekipman, vardiya. Dönem: 24s (kayan son 24 saat), 7g/30g/90g
   * (bugün dahil gün), ozel (bas–bit, en çok 365 gün). Bütün kartlar ve bölümler aynı dönemi kullanır.
   * @returns {{ donem, bas, simdi, bugun, gunSayisi, basMs, tip, ekipman, vardiya, etiket }}
   */
  const DONEMLER = { '24s': null, '7g': 7, '30g': 30, '90g': 90 };
  function secimCoz(q) {
    const an = simdi(), g = bugun();
    const donem = q.donem || (q.bas || q.bit ? 'ozel' : varsayilanDonem);
    let d;
    if (donem === '24s') d = { bas: an - GUN_MS, simdi: an, bugun: g, gunSayisi: 2, basMs: an - GUN_MS };
    else if (DONEMLER[donem]) { const n = DONEMLER[donem]; d = { bas: anMs(gunEkle(g, -(n - 1))), simdi: an, bugun: g, gunSayisi: n, basMs: null }; }
    else if (donem === 'ozel') {
      const bas = q.bas, bit = q.bit || g;
      if (!gecerliGun(bas ?? '') || !gecerliGun(bit)) throw new KuralHatasi(__('Tarih aralığı için bas ve bit YYYY-AA-GG olmalı.'));
      if (bas > bit) throw new KuralHatasi(__('bas, bit tarihinden sonra olamaz.'));
      if (bit > g) throw new KuralHatasi(__('Bitiş tarihi bugünden sonra olamaz.'));
      const n = Math.round((anMs(bit) - anMs(bas)) / GUN_MS) + 1;
      if (Math.round((anMs(g) - anMs(bas)) / GUN_MS) + 1 > 365) throw new KuralHatasi(__('En çok son 365 gün seçilebilir.'));
      d = { bas: anMs(bas), simdi: Math.min(an, anMs(gunEkle(bit, 1))), bugun: bit, gunSayisi: n, basMs: null, basGun: bas, bitGun: bit };
    } else throw new KuralHatasi(__('Dönem 24s, 7g, 30g, 90g ya da ozel olmalı.'));
    if (q.tip && !Object.hasOwn(TIPLER, q.tip)) throw new KuralHatasi(__('Ekipman tipi tanınmıyor. Geçerli olanlar: {0}.', [Object.keys(TIPLER).join(', ')]));
    if (q.ekipman && !ekipmanBul(q.ekipman)) throw new KuralHatasi(__('Ekipman kodu tanınmıyor.'));
    const vardiya = q.vardiya == null || q.vardiya === '' ? null : Number(q.vardiya);
    if (vardiya != null && ![1, 2, 3].includes(vardiya)) throw new KuralHatasi(__('Vardiya 1, 2 ya da 3 olmalı.'));
    return { donem, ...d, tip: q.tip || null, ekipman: q.ekipman || null, vardiya };
  }
  /** Kayıt süzgeçte mi (tip, ekipman)? */
  const ekipmaniUyar = (sec) => (k) => (!sec.ekipman || k.ekipman === sec.ekipman) && (!sec.tip || ekipmanBul(k.ekipman)?.tip === sec.tip);
  /** Kayıt süzgeçte mi (tip, ekipman, kaydın başladığı vardiya)? */
  const suzgecte = (sec) => { const e = ekipmaniUyar(sec); return (k) => (!sec.vardiya || k.vardiya === sec.vardiya) && e(k); };
  /** Aynı süzgeç, veritabanı koşulu olarak. */
  const suzgecSql = (sec) => ({ ...(sec.ekipman ? { ekipman: sec.ekipman } : {}), ...(sec.tip ? { ekipmanlar: EKIPMANLAR.filter((e) => e.tip === sec.tip).map((e) => e.kod) } : {}), ...(sec.vardiya ? { vardiya: sec.vardiya } : {}) });
  const ekipmanSuzgecte = (sec) => (e) => (!sec.tip || e.tip === sec.tip) && (!sec.ekipman || e.kod === sec.ekipman);
  /**
   * Dönemdeki ekipman tablosu, Pareto, kayıplar ve kart sayıları (24 saat, gün dönemi ya da tarih aralığı). Toplayıcıdır: aynı
   * kayıt akışı birden çok döneme birlikte verilir. Kayıt vardiya süzgecinde elenmez, toplayıcı böler: 1. vardiyada başlayan
   * bakım 2. vardiyanın planlı süresinden, 2. vardiyaya taşan arıza da 2. vardiyanın çalışma süresinden düşülür.
   */
  function donemToplayici(sec, bakim = bakimBul()) {
    const ekipmani = ekipmaniUyar(sec);
    const t = gostergeToplayici({ ozet: { gunSayisi: sec.gunSayisi, bugun: sec.bugun, simdi: sec.simdi, bakim, ...planliBul(), basMs: sec.basMs ?? sec.bas, vardiya: sec.vardiya, an: simdi() } });
    return {
      // Dönemden sonra başlayıp süren kayıt da verilir: "açık" sayısı şu ana bakar (kart 1, tablo 0 diyordu)
      ekle(k) { if ((k.baslangic < sec.simdi || k.bitis == null) && donemeDeger(k, sec.bas) && ekipmani(k)) t.ekle(k); },
      sonuc() {
        const g = t.sonuc(), ozetler = g.ozetler.filter(ekipmanSuzgecte(sec));
        // Kullanılabilirlik planlı süreyle ağırlıklı: oranların ortalaması değil (kısa çalışan ekipman ağır basmasın)
        const planli = ozetler.reduce((n, e) => n + (e.planliDk || 0), 0);
        const planliDurus = ozetler.reduce((n, e) => n + (e.planliSuredeDurusDk || 0), 0);
        return {
          ...g, ozetler,
          kart: { ariza: g.kart.ariza, digerKayip: g.kart.digerKayip, durusDk: g.kart.durusDk, baskaVardiyadanDk: g.kart.baskaVardiyadanDk, kullanilabilirlik: planli > 0 ? oranYuvarla(1 - planliDurus / planli, planliDurus > 0) : null, planliDk: Math.round(planli) },
        };
      },
    };
  }

  // Pano, dakikada bir kez hesaplanır (aynı dakikadaki ziyaretçiler aynı sonucu alır). Dil anahtardadır: bulgu
  // cümleleri istek dilinde kurulur; tek anahtar varken İngilizce ziyaretçinin cümleleri Türkçe ekrana da gidiyordu.
  const panoOnbellek = new Map(); // dil → { dakika, veri }
  const suren = new Map(); // aynı anda süren aynı hesap paylaşılır (hesap | dil | sorgu → söz)
  let veriSurumu = 0;
  /** Kayıt ya da tanım değişti: önbellek ve süren hesap yeni isteğe verilmez. */
  const degisti = () => { veriSurumu++; panoOnbellek.clear(); suren.clear(); };
  const toplu = topluIslemler({ store, simdi, Hata: KuralHatasi, ornekVeri, degisti });
  /** Bir listeye en çok kaç kayıt eklenebilir: 60 herkese açık demo içindir, kurumda geçmez. */
  const azamiEklenen = tanimDuzenleme === 'acik' ? AZAMI_EKLENEN : AZAMI_EKLENEN_KURUM;

  return {
    ...toplu,
    // Uzun hesaplar üreteçtir (…Uret). Eşzamanlı adları sonuna kadar koşar; HTTP isteği `sirali` ile koşar ve sıra verir.
    ozet(...a) { return bitir(this.ozetUret(...a)); },
    disaOzet(...a) { return bitir(this.disaOzetUret(...a)); },
    ekipmanDetayi(...a) { return bitir(this.ekipmanDetayiUret(...a)); },
    cozenler(...a) { return bitir(this.cozenlerUret(...a)); },
    bulgular(...a) { return bitir(this.bulgularUret(...a)); },
    uretim(...a) { return bitir(this.uretimUret(...a)); },
    pano(...a) { return bitir(this.panoUret(...a)); },
    /** ad: yukarıdaki hesaplardan biri. Sonuç aynıdır, ama hesap sürerken öteki istekler yanıt alır. */
    async sirali(ad, ...a) {
      const anahtar = `${ad}|${globalThis.I18N_DIL()}|${Math.floor(simdi() / 60_000)}|${JSON.stringify(a)}`;
      let s = suren.get(anahtar);
      if (!s) {
        s = sirali({ ozet: this.ozetUret, disaOzet: this.disaOzetUret, ekipmanDetayi: this.ekipmanDetayiUret, cozenler: this.cozenlerUret, bulgular: this.bulgularUret, uretim: this.uretimUret, pano: this.panoUret }[ad].apply(this, a));
        suren.set(anahtar, s);
        const sil = () => { if (suren.get(anahtar) === s) suren.delete(anahtar); };
        s.then(sil, sil);
      }
      return s;
    },
    /**
     * Kayıt listesi CSV'si: /v1/arizalar ile aynı süzgeç, kişi sütunları aynı yetkiyle. ÜST SINIR YOK (K2): eskiden
     * 100.000 satırda sessizce kesiliyor, en yeni kayıtlar dosyada olmuyordu. Süzgeç burada (ilk parçadan önce) denetlenir;
     * dönen üreteç dosyayı 2.000 kayıtlık parçalarla, eskiden yeniye verir (app.js akışla yazar). Görünürlük anı (simdi)
     * baştan sabittir: aktarma sürerken eklenen kayıt dosyayı kaydırmaz.
     */
    disaArizalar(q = {}, { kisiler = kisiAcik, parca } = {}) {
      parametreler(q, 'gun', 'bas', 'bit', 'ekipman', 'tur', 'kaynak');
      const f = this.arizaSuzgeci(q, 1100);
      return toplu.kayitCsvParcalari((sonra, limit) => store.kayitlar({ ...f, yeniEnUstte: false, limit, sonra }), { kisiler, parca });
    },
    durum(q = {}) {
      parametreler(q);
      const ornek = ornekVeri();
      const s = store.sayilar(simdi());
      return {
        api: API_SURUMU,
        ureticiSurumu: senaryo.surum,
        simdi: isoTr(simdi()),
        bugun: bugun(),
        sonUretim: (() => { const u = store.sonUretim(); return u && { ...u, zaman: isoTr(u.zaman) }; })(),
        kayitlar: { gorunur: s.gorunur ?? 0, gercek: s.gercek ?? 0, ilkGun: s.ilkGun },
        ornekVeri: ornek,
        not: !ornek ? __('Örnek veri üreticisi kapalı; kayıtlar yazma anahtarı olan uygulamalardan gelir.') : __('Veri sentetiktir (kaynak=sentetik). Üretici ertesi günü önceden yazar; API yalnız saati gelmiş kayıtları gösterir, bitişi gelmemiş arıza açık görünür.'),
      };
    },

    anaVeriler(q = {}) {
      parametreler(q);
      return anaVeriler();
    },

    ekipmanlar(q = {}) {
      parametreler(q);
      const bakim = bakimBul();
      return EKIPMANLAR.map((e) => ({ ...e, tipAd: TIPLER[e.tip].ad, bakim: bakim(e) }));
    },

    /** Kayıt listesi. gun: son n gün; ya da bas/bit (YYYY-AA-GG, bit dahil). acik=1 dönemsiz istenirse bütün açıklar. */
    arizalar(q = {}, { kisiler = kisiAcik } = {}) {
      parametreler(q, 'gun', 'bas', 'bit', 'ekipman', 'tur', 'kaynak', 'acik', 'limit', 'iptal');
      // iptal=1: iptal edilen kayıtlar da listelenir (durum: iptal); varsayılan listede ve göstergelerde yoktur
      if (![undefined, null, '', '1'].includes(q.iptal)) throw new KuralHatasi(__('iptal yalnız 1 olabilir (iptal edilenler de listelensin).'));
      const acik = q.acik === true || q.acik === '1' || q.acik === 'true';
      if (!acik && ![undefined, null, '', false].includes(q.acik)) throw new KuralHatasi(__('acik yalnız 1 olabilir (yalnız açık kayıtlar); hepsi için parametreyi yazmayın.'));
      const f = this.arizaSuzgeci(q, 7, acik);
      const limit = q.limit == null || q.limit === '' ? 200 : Number(q.limit);
      if (!Number.isInteger(limit) || limit < 1 || limit > 2000) throw new KuralHatasi(__('limit 1 ile 2000 arasında olmalı.'));
      // Kesilen liste belli olur: toplamı bilmeden bu yanıttan hesap yapan eksik sayıyordu.
      const toplam = store.kayitSayisi(f);
      const kayitlar = store.kayitlar({ ...f, limit }).map((k) => kisiGizle(kayitDis(k), kisiler));
      return { toplam, limit, devamiVar: toplam > kayitlar.length, kayitlar };
    },

    /** Kayıt listesinin süzgeci (liste ve CSV aynı kuralı kullanır). */
    arizaSuzgeci(q, varsayilanGun, acik = false) {
      const f = { simdi: simdi() };
      const gun = donem(q.gun, varsayilanGun); // bas/bit varken kullanılmaz ama hatalı değer yine söylenir
      if (q.bas || q.bit) {
        if (q.bas && !gecerliGun(q.bas)) throw new KuralHatasi(__('bas YYYY-AA-GG biçiminde olmalı.'));
        if (q.bit && !gecerliGun(q.bit)) throw new KuralHatasi(__('bit YYYY-AA-GG biçiminde olmalı.'));
        if (q.bas && q.bit && q.bas > q.bit) throw new KuralHatasi(__('bas, bit tarihinden sonra olamaz.'));
        if (q.bas) f.bas = anMs(q.bas);
        if (q.bit) f.bit = anMs(gunEkle(q.bit, 1));
      } else if (!acik || (q.gun != null && q.gun !== '')) {
        f.bas = anMs(gunEkle(bugun(), -(gun - 1)));
      }
      if (q.ekipman) { if (!ekipmanBul(q.ekipman)) throw new KuralHatasi(__('Ekipman kodu tanınmıyor.')); f.ekipman = q.ekipman; }
      if (q.tur) { if (!turBul(q.tur)) throw new KuralHatasi(__('Arıza türü kodu tanınmıyor.')); f.tur = q.tur; }
      if (q.kaynak) { if (!['sentetik', 'gercek'].includes(q.kaynak)) throw new KuralHatasi(__('kaynak sentetik ya da gercek olmalı.')); f.kaynak = q.kaynak; }
      if (acik) f.acik = true;
      if (q.iptal === '1') f.iptalDahil = true;
      return f;
    },

    ariza(id, q = {}, { kisiler = kisiAcik } = {}) {
      parametreler(q);
      if (typeof id !== 'string' || !/^[SG]-\d{8}-[0-9a-f]{3,8}$/.test(id)) throw new KuralHatasi(__('Kayıt kimliği geçersiz.'));
      const k = store.kayitBul(id, simdi());
      if (!k) throw new KuralHatasi(__('Kayıt bulunamadı.'), { durum: 404, kod: 'yok' });
      return kisiGizle(kayitDis(k), kisiler);
    },

    *ozetUret(q = {}) {
      parametreler(q, 'gun', 'tip', 'ekipman', 'donem', 'bas', 'bit', 'vardiya');
      // Pano süzgeciyle (donem, tarih aralığı, vardiya): Excel'e aktarma ekrandaki dönemi verir
      if (q.donem || q.bas || q.bit || q.vardiya) {
        if (q.gun) throw new KuralHatasi(__('gun ile donem birlikte kullanılmaz.'));
        const sec = secimCoz(q);
        const { vardiya: _, ...ekipmani } = suzgecSql(sec);
        const g = yield* topla(donemToplayici(sec), { bas: sec.bas, ...ekipmani });
        return { donemGun: sec.gunSayisi, donem: sec.donem, ekipmanlar: g.ozetler, pareto: g.pareto, kayiplar: g.kayiplar };
      }
      const n = donem(q.gun, 30);
      if (q.tip && !Object.hasOwn(TIPLER, q.tip)) throw new KuralHatasi(__('Ekipman tipi tanınmıyor. Geçerli olanlar: {0}.', [Object.keys(TIPLER).join(', ')]));
      if (q.ekipman && !ekipmanBul(q.ekipman)) throw new KuralHatasi(__('Ekipman kodu tanınmıyor.'));
      const uyar = (e) => (!q.tip || e?.tip === q.tip) && (!q.ekipman || e?.kod === q.ekipman);
      const g = yield* topla(gunGostergesi(n), { bas: gunBasi(n), ...suzgecSql(q) });
      return { donemGun: n, ekipmanlar: g.ozetler.filter(uyar), pareto: g.pareto, kayiplar: g.kayiplar };
    },

    /** Dışa aktarma (Excel'de açılan CSV): dönem özeti, ekipman başına. */
    *disaOzetUret(q = {}) {
      const o = yield* this.ozetUret(q);
      const evetHayir = (x) => (x ? __('evet') : __('hayır'));
      const yuzde = (x) => (x == null ? null : Math.round(x * 1000) / 10);
      return {
        donemGun: o.donemGun,
        basliklar: [__('Kod'), __('Ekipman'), __('Tip'), __('Bölge'), __('Dönem (gün)'), __('Arıza sayısı'), __('Diğer kayıp'), __('Açık kayıt'), __('Duruş (dk)'), __('MTTR (dk)'), __('MTBF (saat)'), __('Kullanılabilirlik (%)'), __('En sık kayıt'), __('En sık adet'), __('Son bakım'), __('Sonraki plan'), __('Bakım gecikmede'), __('Gecikme (gün)'), __('Planlı süre (dk)'), __('Planlı süre varsayım'), __('Şu an bakımda')],
        satirlar: o.ekipmanlar.map((e) => [e.kod, __d(e.ad), __d(e.tipAd), __d(e.bolge), o.donemGun, e.arizaSayisi, e.digerKayipSayisi, e.acik, e.durusDk, e.mttrDk, e.mtbfSaat, yuzde(e.kullanilabilirlik),
          e.enSikTur && !e.enSikTur.esit ? __d(e.enSikTur.ad) : '', e.enSikTur && !e.enSikTur.esit ? e.enSikTur.adet : '', e.bakim.sonBakim ?? '', e.bakim.sonrakiPlan ?? '', evetHayir(e.bakim.gecikmede), e.bakim.gecikmeGun ?? '', e.planliDk, evetHayir(e.planliKaynak === 'varsayim'), evetHayir(e.bakimda)]),
      };
    },

    *ekipmanDetayiUret(kod, q = {}, { kisiler = kisiAcik } = {}) {
      const e = ekipmanBul(kod);
      if (!e) throw new KuralHatasi(__('Ekipman kodu tanınmıyor.'), { durum: 404, kod: 'yok' });
      parametreler(q, 'gun');
      const n = donem(q.gun, 30);
      const an = simdi(), bas = gunBasi(n), f = { ekipman: kod, simdi: an }, tasan = { ...f, bit: bas, bitisSonra: bas };
      const g = yield* topla(gunGostergesi(n), { bas, ...f });
      // En yeni 20: dönemde başlayanlar, yetmezse önceden başlayıp döneme taşanlar
      const son = store.kayitlar({ ...f, bas, limit: 20 });
      if (son.length < 20) son.push(...store.kayitlar({ ...tasan, limit: 20 - son.length }));
      return {
        donemGun: n,
        ozet: g.ozetler.find((x) => x.kod === kod),
        pareto: g.pareto,
        sonKayitlar: son.map((x) => kisiGizle(kayitDis(x), kisiler)),
        kayitSayisi: store.kayitSayisi({ ...f, bas }) + store.kayitSayisi(tasan), // sonKayitlar en yeni 20 kayıttır; toplam burada (K2: kesilen liste toplamını söyler)
      };
    },

    *cozenlerUret(q = {}) {
      parametreler(q, 'gun');
      const n = donem(q.gun, 180);
      return { donemGun: n, tipler: yield* topla(cozenToplayici(), { bas: gunBasi(n), tasan: false }) };
    },

    *bulgularUret(q = {}, { kimCozuyor: kimGorur = kimCozuyor === 'acik' } = {}) {
      parametreler(q, 'gun');
      const n = donem(q.gun, 180); // gerçek sıklıkta desen görmek için 6 ay gerekir (surum 6)
      return { donemGun: n, bulgular: kisisiz(yield* topla(bulguToplayici(bugun(), { bakim: bakimBul() }), { bas: gunBasi(n), tasan: false }), kimGorur) };
    },

    /**
     * Vardiya üretimi (OEE girdisi): yalnız bitmiş vardiyalar. Nabız OEE'yi bundan hesaplar.
     * Satır: planli_dk (planlı bakım düşülmüş vardiya süresi), durus_dk, uretilen, hatali; tipin ideal hızı ve birimi eklenir.
     */
    *uretimUret(q = {}) {
      parametreler(q, 'gun', 'ekipman');
      const n = donem(q.gun, 30);
      if (q.ekipman && !ekipmanBul(q.ekipman)) throw new KuralHatasi(__('Ekipman kodu tanınmıyor.'));
      const an = simdi();
      const bitti = (gun, v) => vardiyaSonu(gun, v) <= an;
      const satirlar = yield* toplu.gercekUretimTamamla(store.vardiyaUretimi({ bas: gunEkle(bugun(), -(n - 1)), bit: gunEkle(bugun(), 1), ekipman: q.ekipman || undefined }, bitti));
      return {
        donemGun: n,
        // Kurumda iş adedi girilmemişse boş döner; Nabız OEE yerine kullanılabilirlik gösterir (NB-05)
        kaynak: ornekVeri() ? 'ornek' : satirlar.length ? 'gercek' : 'yok',
        tipler: Object.fromEntries(Object.entries(TIPLER).map(([k, t]) => [k, { idealHiz: t.idealHiz, birim: t.birim }])),
        satirlar: satirlar.map((r) => { r.tip = ekipmanBul(r.ekipman)?.tip; return r; }),
      };
    },

    /** Web arayüzünün tek isteği. */
    *panoUret(q = {}, { kimCozuyor: kimGorur = kimCozuyor === 'acik' } = {}) {
      parametreler(q, 'donem', 'bas', 'bit', 'tip', 'ekipman', 'vardiya');
      const sec = secimCoz(q);
      const an = simdi();
      const dakika = Math.floor(an / 60_000);
      const dil = globalThis.I18N_DIL();
      const anahtar = `${dil}|${kimGorur ? 'k' : '-'}|${sec.donem}|${sec.basGun ?? ''}|${sec.bitGun ?? ''}|${sec.tip ?? ''}|${sec.ekipman ?? ''}|${sec.vardiya ?? ''}`;
      const onbellek = panoOnbellek.get(anahtar);
      if (onbellek?.dakika === dakika) return onbellek.veri;
      if (panoOnbellek.size > 200) panoOnbellek.clear();
      const surum = veriSurumu;
      // Bulgular ve çözen dağılımı 6 ayda anlamlı (gerçek sıklık, surum 6); seçilen dönem daha uzunsa o kadar okunur
      const geriBas = gunBasi(Math.max(180, Math.round((anMs(bugun()) - sec.bas) / GUN_MS) + 2));
      const bas180 = gunBasi(180), bas30 = gunBasi(30);
      const uyar = suzgecte(sec), bakim = bakimBul();
      // Bütün bölümler TEK okumadan beslenir; kayıt listesi bellekte tutulmaz (256 MB'lık kap, 27 Aralık 2026).
      // Süzgeçli dönem: kartlar, açık işler, kayıtlar, Pareto, kayıplar, ekipman tablosu aynı dönemi ve süzgeci kullanır
      const donemT = donemToplayici(sec, bakim);
      const otuzT = sec.donem === '30g' && !sec.vardiya ? null : donemToplayici({ ...sec, donem: '30g', bas: bas30, simdi: an, bugun: bugun(), gunSayisi: 30, basMs: null }, bakim);
      const ozet30T = gunGostergesi(30, bakim);
      // 24 saat sakin geçince kartlar "0 / 0 / 0 dk" gösterir; yanında 7 günlük sayı bağlam verir (Aralık 2026 taraması).
      // ariza yalnız arızayı sayar (ekipman tablosuyla aynı tanım); duruş o süreye düşen dakikadır, süren arıza dahil.
      const son24T = gostergeToplayici({ bas: an - GUN_MS, simdi: an }), son7T = gostergeToplayici({ bas: an - 7 * GUN_MS, simdi: an });
      const cozenT = cozenToplayici(), cozen180T = cozenToplayici(), bulguT = bulguToplayici(bugun(), { bakim });
      let okunan = 0;
      for (const k of store.kayitAkisi({ bas: geriBas, simdi: an })) {
        if (!(++okunan % ADIM)) yield;
        donemT.ekle(k);
        otuzT?.ekle(k);
        if (donemeDeger(k, bas30)) ozet30T.ekle(k);
        if (donemeDeger(k, an - 7 * GUN_MS)) { son7T.ekle(k); if (donemeDeger(k, an - GUN_MS)) son24T.ekle(k); }
        if (k.baslangic >= bas180) { cozen180T.ekle(k); bulguT.ekle(k); if (uyar(k)) cozenT.ekle(k); }
      }
      yield;
      const son = (t) => { const { kart: x } = t.sonuc(); return { adet: x.ariza + x.digerKayip, ariza: x.ariza, digerKayip: x.digerKayip, acik: x.acik, durusDk: x.durusDk }; };
      const { acik: _, ...son7 } = son(son7T);
      const g = donemT.sonuc(); yield;
      const otuz = (otuzT?.sonuc() ?? g).kart.kullanilabilirlik; yield;
      const g30 = ozet30T.sonuc(), ozet30 = g30.ozetler; yield;
      const bulgu180 = bulguT.sonuc(); yield;
      const olculen = ozet30.filter((e) => e.kullanilabilirlik != null);
      // Listeler veritabanından, gösterilecek kadar okunur; sayılar COUNT ile
      const suz = { ...suzgecSql(sec), simdi: an }, donemSuz = { ...suz, bas: sec.bas, bit: sec.simdi };
      const aciklar = store.kayitlar({ acik: true, simdi: an }); yield; // başlangıcı ne kadar eski olursa olsun
      // Süren kayıt, vardiya süzgecinde başladığı değil sürdüğü vardiyalarda görünür
      const surer = ((e) => (k) => e(k) && surenVardiyada(k, sec.vardiya, an))(ekipmaniUyar(sec));
      const acikAriza = cakisanlariBirlestir(aciklar).filter((k) => k.kayip !== 'planli' && surer(k));
      const kayitSayisi = store.kayitSayisi(donemSuz); yield;
      const sonKayit = kayitSayisi ? null : store.kayitlar({ ...suz, bas: geriBas, limit: 1 })[0] ?? store.kayitlar({ ...suz, bit: geriBas, bitisSonra: geriBas, limit: 1 })[0];
      const durum = this.durum(); yield;
      // Kayıtların kişi alanları "kim çözüyor" ile aynı yetkiye bağlı: pano anahtarsız okunur (19 Aralık 2026)
      const dis = (x) => kisiGizle(kayitDis(x), kimGorur);
      const veri = {
        simdi: isoTr(an),
        baglantilar: { nabiz: nabizUrl },
        secim: { donem: sec.donem, varsayilan: varsayilanDonem, bas: isoTr(sec.bas), bit: isoTr(sec.simdi), basGun: sec.basGun ?? null, bitGun: sec.bitGun ?? null, gunSayisi: sec.gunSayisi, tip: sec.tip, ekipman: sec.ekipman, vardiya: sec.vardiya },
        kartlar: { ...g.kart, acik: acikAriza.length, acikBaskaVardiyadan: sec.vardiya ? acikAriza.filter((k) => k.vardiya !== sec.vardiya).length : 0, bakimda: aciklar.filter((k) => k.kayip === 'planli' && surer(k)).length, kullanilabilirlik30: otuz },
        acikIsler: aciklar.filter(surer).sort((a, b) => a.baslangic - b.baslangic).map(dis),
        kayitlar: kayitSayisi ? store.kayitlar({ ...donemSuz, limit: 50 }).map(dis) : [],
        kayitSayisi,
        sonKayit: sonKayit ? kisiGizle(kayitGorunumu(sonKayit), kimGorur) : null,
        ekipmanlar: g.ozetler,
        pareto: g.pareto.slice(0, 15), paretoSayisi: g.pareto.length, // eski alanlar: süreye göre ilk 15 tür (K2)
        paretoOlcu: paretoKes(g.pareto, 15), // ekran bunu çizer: süre ve adet ayrı kesilir, toplam bütün türlerin
        kayiplar: g.kayiplar,
        // Kişi bazlı onarım payı (kişiyi değerlendirir): demoda açık; kurumda pano yalnız kipini söyler, veri anahtarla /v1/cozenler'den
        kimCozuyor: kimCozuyor,
        cozenler: kimGorur ? cozenT.sonuc().filter((c) => !sec.tip || c.tip === sec.tip) : null,
        bulgular: kisisiz(bulgu180, kimGorur).filter((b) => (!sec.tip || (b.tip ?? ekipmanBul(b.ekipman)?.tip) === sec.tip) && (!sec.ekipman || !b.ekipman || b.ekipman === sec.ekipman)),
        // Eski alanlar (API'yi okuyanlar için; arayüz yukarıdakileri kullanır)
        durum,
        acik: cakisanlariBirlestir(aciklar).filter((k) => k.kayip !== 'planli').length,
        bakimda: aciklar.filter((k) => k.kayip === 'planli').length,
        son24: son(son24T),
        son7,
        kullanilabilirlik30: olculen.length ? oranYuvarla(olculen.reduce((t, e) => t + e.kullanilabilirlik, 0) / olculen.length, olculen.some((e) => e.kullanilabilirlik < 1)) : null,
        akis: store.kayitlar({ bas: bas180, simdi: an, limit: 25 }).map(dis),
        ekipmanlar30: ozet30,
        pareto30: g30.pareto.slice(0, 10),
        kayiplar30: g30.kayiplar,
        cozenler180: kimGorur ? cozen180T.sonuc() : null,
        bulgular180: kisisiz(bulgu180, kimGorur),
      };
      if (surum === veriSurumu) panoOnbellek.set(anahtar, { dakika, veri }); // hesap sürerken yazılan kayıt varsa saklanmaz
      return veri;
    },

    /**
     * Gerçek arıza bildirimi (yazma anahtarı gerekir; kapı denetler). uygulama: anahtarın adı, kayda "yazan" olarak girer.
     * Aynı ekipmanda aynı türden açık kayıt varsa reddedilmez (Nabız 4xx'i kalıcı hata sayar), uyarıyla kabul edilir;
     * göstergeler onu çift saymaz (analiz.js cakisanlariBirlestir).
     */
    arizaBildir(g = {}, { uygulama = null } = {}) {
      govdeAlanlari(g, 'ekipman', 'tur', 'baslangic', 'bildiren', 'aciklama');
      const an = simdi();
      const ekipman = metin(g.ekipman, 'ekipman', { zorunlu: true });
      const e = ekipmanBul(ekipman);
      if (!e) throw new KuralHatasi(__('Ekipman kodu tanınmıyor. Liste: /v1/ana-veriler'));
      if (e.pasif) throw new KuralHatasi(__('Bu ekipman pasif: yeni kayıt açılmaz.'), { kod: 'pasif' });
      const turKod = metin(g.tur, 'tur', { zorunlu: true });
      const t = turBul(turKod);
      if (!t || (t.tip && t.tip !== e.tip) || (!t.tip && turKod !== planliKod(e.tip))) throw new KuralHatasi(__('Arıza türü bu ekipman tipine ait değil.'));
      if (t.pasif) throw new KuralHatasi(__('Bu arıza türü pasif: yeni kayıtta kullanılmaz.'), { kod: 'pasif' });
      const baslangic = zamanOku(g.baslangic, 'baslangic', an);
      const gun = istanbulGunu(baslangic);
      // Ekipman devreye alınmadan bozulamaz (yeni ekipmana 7 gün geriye kayıt açılabiliyordu; ön test, 18 Aralık 2026)
      if (e.devreye && gun < e.devreye) throw new KuralHatasi(__('Arıza, ekipmanın devreye alma tarihinden ({0}) önce olamaz.', [e.devreye]));
      const acikAyni = t.kayip === 'planli' ? [] : store.kayitlar({ ekipman, tur: turKod, acik: true, simdi: an }).map((x) => x.id);
      const id = store.gercekEkle({
        gun, ekipman, tur: turKod, kayip: t.kayip, vardiya: vardiyaBul(baslangic).no, baslangic,
        bildiren: kisiKodu(g.bildiren, 'bildiren', false, gun), aciklama: metin(g.aciklama, 'aciklama'), onem: t.onem, yazan: uygulama,
      }, an);
      degisti();
      const kayit = this.ariza(id, {}, { kisiler: true });
      if (!acikAyni.length) return kayit;
      return { ...kayit, uyari: { kod: 'acik_ariza_var', kayitlar: acikAyni, mesaj: __('Bu ekipmanda aynı türden açık arıza var: #{0}. Kayıt alındı; göstergeler ikisini tek arıza sayar.', [acikAyni.join(', #')]) } };
    },

    arizaKapat(id, g = {}, { uygulama = null, yonetici = false } = {}) {
      if (typeof id !== 'string' || !/^G-\d{8}-[0-9a-f]{8}$/.test(id)) throw new KuralHatasi(__('Yalnız gerçek (G-) kayıtlar kapatılabilir.'));
      govdeAlanlari(g, 'bitis', 'cozen', 'islem');
      const an = simdi();
      const bitis = zamanOku(g.bitis, 'bitis', an);
      const cozen = kisiKodu(g.cozen, 'cozen', true, istanbulGunu(bitis));
      const islem = metin(g.islem, 'islem', { zorunlu: true });
      const mevcut = store.kayitBul(id, an);
      if (!mevcut) throw new KuralHatasi(__('Kayıt bulunamadı.'), { durum: 404, kod: 'yok' });
      // Kaydı yalnız açan istemci ya da yönetici kapatır (19 Aralık 2026 kararı): Nabız'ın açtığı kaydı "elle" kapatınca
      // iki uygulamada farklı çözen kalıyordu. Yazanı bilinmeyen eski kayıt (0.5.0 öncesi) her yazma anahtarıyla kapanır.
      if (!yonetici && mevcut.yazan && mevcut.yazan !== uygulama) {
        throw new KuralHatasi(__('Bu kaydı "{0}" uygulaması açtı; yalnız o uygulama ya da yönetici anahtarı kapatabilir.', [mevcut.yazan]), { durum: 403, kod: 'acan_degil' });
      }
      if (mevcut.bitis != null) throw new KuralHatasi(__('Kayıt zaten kapalı.'), { durum: 409, kod: 'kapali' });
      if (bitis < mevcut.baslangic) throw new KuralHatasi(__('Bitiş, başlangıçtan önce olamaz.'));
      // İptal edilmiş kayıt da kapatılabilir (iptal kalır): Nabız kapatmayı gönderince 409 alıp kuyruğunu hataya düşürmesin
      store.gercekKapat(id, { bitis, cozen, islem, kapatan: uygulama }, an);
      degisti();
      const kayit = this.ariza(id, {}, { kisiler: true });
      if (!kayit.rolUyusmuyor) return kayit;
      // Rol uyuşmuyor (19 Aralık 2026 kararı): reddedilmez (Nabız 4xx'i kalıcı hata sayar), uyarıyla kabul edilir
      return { ...kayit, uyari: { kod: 'rol_uyusmuyor', mesaj: __('{0} operatör; "{1}" operatörün giderdiği arıza değil. Kayıt alındı, "rol uyuşmuyor" diye işaretlendi; teknisyen payına girmez.', [kayit.cozen.ad, kayit.tur.ad]) } };
    },

    /**
     * Çözümü tutmayan arızayı yeniden açar (NB-07, 24 Aralık 2026): Nabız'da onarım reddedilince yeni kayıt açılıyor, aynı
     * arıza iki sayılıyor ve kapanış ile ret arasındaki duruş kayboluyordu. Kayıt ilk başlangıcından beri sürüyor sayılır.
     * Kapatma ile aynı yetki: kaydı açan istemci ya da yönetici. 7 günden önce kapanan kayıt açılmaz (geri giriş sınırıyla
     * aynı): haftalar sonra dönen arıza yeni arızadır, aradaki çalışma duruş sayılmaz.
     */
    arizaYenidenAc(id, g = {}, { uygulama = null, yonetici = false } = {}) {
      if (typeof id !== 'string' || !/^G-\d{8}-[0-9a-f]{8}$/.test(id)) throw new KuralHatasi(__('Yalnız gerçek (G-) kayıtlar yeniden açılabilir.'));
      govdeAlanlari(g, 'gerekce');
      const gerekce = metin(g.gerekce, 'gerekce', { zorunlu: true });
      const an = simdi();
      const m = store.kayitBul(id, an);
      if (!m) throw new KuralHatasi(__('Kayıt bulunamadı.'), { durum: 404, kod: 'yok' });
      if (!yonetici && m.yazan && m.yazan !== uygulama) {
        throw new KuralHatasi(__('Bu kaydı "{0}" uygulaması açtı; yalnız o uygulama ya da yönetici anahtarı yeniden açabilir.', [m.yazan]), { durum: 403, kod: 'acan_degil' });
      }
      if (m.iptal) throw new KuralHatasi(__('İptal edilmiş kayıt yeniden açılmaz.'), { durum: 409, kod: 'iptal' });
      if (m.bitis == null) throw new KuralHatasi(__('Kayıt zaten açık.'), { durum: 409, kod: 'acik' });
      if (m.bitis < an - 7 * GUN_MS) throw new KuralHatasi(__('Kayıt 7 günden önce kapanmış: yeni arıza olarak bildir.'), { durum: 409, kod: 'eski' });
      if (ekipmanBul(m.ekipman)?.pasif) throw new KuralHatasi(__('Bu ekipman pasif: kayıt yeniden açılmaz.'), { kod: 'pasif' });
      store.gercekYenidenAc(id, { uygulama, gerekce }, an);
      degisti();
      return this.ariza(id, {}, { kisiler: true });
    },

    /**
     * Yönetici düzeltmesi (kapı yönetici anahtarını denetler): yanlış ekipman, tür, saat, kişi ya da metin düzeltilir;
     * eski değer kaydın izinde kalır. gerekce zorunlu. Saat düzeltmesinde 7 gün sınırı yoktur (eski kayıt da düzelir).
     */
    arizaDuzelt(id, g = {}, { uygulama = 'yonetici' } = {}) {
      if (typeof id !== 'string' || !/^G-\d{8}-[0-9a-f]{8}$/.test(id)) throw new KuralHatasi(__('Yalnız gerçek (G-) kayıtlar düzeltilebilir.'));
      govdeAlanlari(g, 'ekipman', 'tur', 'baslangic', 'bitis', 'bildiren', 'cozen', 'islem', 'aciklama', 'gerekce');
      const gerekce = metin(g.gerekce, 'gerekce', { zorunlu: true });
      const an = simdi();
      const m = store.kayitBul(id, an);
      if (!m) throw new KuralHatasi(__('Kayıt bulunamadı.'), { durum: 404, kod: 'yok' });
      const zaman = (v, ad) => {
        if (v == null || v === '') return undefined;
        const ms = zamanOku(v, ad, an, { sinirsiz: true });
        return ms;
      };
      const ekipmanKod = g.ekipman != null ? metin(g.ekipman, 'ekipman', { zorunlu: true }) : m.ekipman;
      const e = ekipmanBul(ekipmanKod);
      if (!e) throw new KuralHatasi(__('Ekipman kodu tanınmıyor. Liste: /v1/ana-veriler'));
      const turKod = g.tur != null ? metin(g.tur, 'tur', { zorunlu: true }) : m.tur;
      const t = turBul(turKod);
      if (!t || (t.tip && t.tip !== e.tip) || (!t.tip && turKod !== planliKod(e.tip))) throw new KuralHatasi(__('Arıza türü bu ekipman tipine ait değil.'));
      const baslangic = zaman(g.baslangic, 'baslangic') ?? m.baslangic;
      const bitis = g.bitis != null && g.bitis !== '' ? zaman(g.bitis, 'bitis') : m.bitis;
      if (bitis != null && bitis < baslangic) throw new KuralHatasi(__('Bitiş, başlangıçtan önce olamaz.'));
      if (m.bitis == null && g.bitis != null) throw new KuralHatasi(__('Açık kaydın bitişi düzeltmeyle yazılmaz; kaydı kapat.'));
      const gun = istanbulGunu(baslangic);
      if (e.devreye && gun < e.devreye) throw new KuralHatasi(__('Arıza, ekipmanın devreye alma tarihinden ({0}) önce olamaz.', [e.devreye]));
      const degisen = {
        gun, ekipman: ekipmanKod, tur: turKod, kayip: t.kayip, onem: t.onem, vardiya: vardiyaBul(baslangic).no, baslangic,
        ...(bitis != null ? { bitis, sure_dk: Math.max(1, Math.round((bitis - baslangic) / 60_000)) } : {}),
        bildiren: g.bildiren !== undefined ? kisiKodu(g.bildiren, 'bildiren', false, gun) : m.bildiren,
        ...(g.cozen !== undefined ? { cozen: kisiKodu(g.cozen, 'cozen', m.bitis != null, bitis != null ? istanbulGunu(bitis) : null) } : {}),
        ...(g.islem !== undefined ? { islem: metin(g.islem, 'islem', { zorunlu: m.bitis != null }) } : {}),
        ...(g.aciklama !== undefined ? { aciklama: metin(g.aciklama, 'aciklama') } : {}),
      };
      if (!store.gercekDuzelt(id, degisen, { uygulama, gerekce }, an)) throw new KuralHatasi(__('Değişen alan yok.'), { kod: 'degisiklik_yok' });
      degisti();
      return { ...this.ariza(id, {}, { kisiler: true }), iz: store.arizaIzi(id).map(izDis) };
    },

    /** Silme yerine iptal (yönetici anahtarı): göstergelerden ve listelerden düşer, izde ve kimliğiyle okunabilir kalır. */
    arizaIptal(id, g = {}, { uygulama = 'yonetici' } = {}) {
      if (typeof id !== 'string' || !/^G-\d{8}-[0-9a-f]{8}$/.test(id)) throw new KuralHatasi(__('Yalnız gerçek (G-) kayıtlar iptal edilebilir.'));
      govdeAlanlari(g, 'gerekce');
      const gerekce = metin(g.gerekce, 'gerekce', { zorunlu: true });
      const an = simdi();
      const m = store.kayitBul(id, an);
      if (!m) throw new KuralHatasi(__('Kayıt bulunamadı.'), { durum: 404, kod: 'yok' });
      if (m.iptal) throw new KuralHatasi(__('Kayıt zaten iptal edilmiş.'), { durum: 409, kod: 'iptal' });
      store.gercekIptal(id, { uygulama, gerekce }, an);
      degisti();
      return { ...this.ariza(id, {}, { kisiler: true }), iz: store.arizaIzi(id).map(izDis) };
    },

    /** Kaydın geçmişi: ekle, kapat, yeniden_ac, düzelt (eski/yeni), iptal; hangi uygulama, ne zaman, gerekçe. */
    arizaIzi(id, q = {}, { kisiler = kisiAcik } = {}) {
      parametreler(q);
      const k = this.ariza(id);
      return { id: k.id, iz: store.arizaIzi(id).map((x) => izKisiGizle(izDis(x), kisiler)) };
    },

    kisiler: () => KISILER,
    yerlesikIle,

    // --- Tanımlar (17 Aralık 2026) ---------------------------------------------------------------------------------
    /** Tanımlar ekranı: bütün listeler, düzenleme kipi, son değişiklikler. */
    tanimlar(q = {}) {
      parametreler(q);
      return {
        duzenleme: tanimDuzenleme,
        ornekVeri: ornekVeri(),
        geceSilinir: tanimDuzenleme === 'acik' && ornekVeri(),
        secenekler: { roller: ROLLER, uzmanliklar: UZMANLIKLAR, onemler: ONEMLER, kayiplar: TANIM_KAYIPLARI.map((k) => ({ kod: k, ad: KAYIPLAR[k] })) },
        ...tanimListesi({ ornekVeri: ornekVeri() }),
        sonDegisiklikler: store.tanimIzi(15).map((x) => ({ zaman: isoTr(x.zaman), tur: x.tur, kod: x.kod, islem: x.islem })),
      };
    },

    /**
     * Bir ya da birkaç tanımı yazar (kapı yetkiyi denetler). Hepsi önce doğrulanır, sonra tek işlemde yazılır: biri
     * hatalıysa hiçbiri yazılmaz. kim: demoda ziyaretçinin tuzlu özeti (günlük sınır), kurumda "anahtar".
     */
    tanimKaydet(tur, kayitlar, { kim = null, gunlukSinir = null, yalnizEkle = false } = {}) {
      if (!TANIM_TURLERI.includes(tur)) throw new KuralHatasi(__('Tanım türü tip, ekipman, tur ya da kisi olmalı.'));
      if (!Array.isArray(kayitlar) || !kayitlar.length) throw new KuralHatasi(__('En az bir kayıt gerekli.'));
      const birSeferde = tanimDuzenleme === 'acik' ? 200 : AZAMI_EKLENEN_KURUM;
      if (kayitlar.length > birSeferde) throw new KuralHatasi(__('Bir seferde en çok {0} kayıt yazılır.', [birSeferde]));
      const an = simdi();
      if (gunlukSinir != null && kim && store.tanimSayisi(kim, anMs(bugun())) + kayitlar.length > gunlukSinir) {
        throw new KuralHatasi(__('Demoda bir ziyaretçi günde en çok {0} tanım değiştirebilir. Yarın yeniden dene.', [gunlukSinir]), { durum: 429, kod: 'sinir' });
      }
      const ortam = { ornekVeri: ornekVeri(), bugun: bugun() };
      const satirlar = [];
      const kodlar = new Set();
      for (const [i, g] of kayitlar.entries()) {
        try {
          // "Yeni ekle" formu var olan kodu sessizce düzeltiyordu: başkasının adı üzerine yazıldı (ön test, 18 Aralık 2026;
          // Pusula'daki "Üye ekle" kaydının tekrarı). Ekleme çakışmayı söyler; düzeltme listedeki Düzenle'den yapılır.
          const varOlan = yalnizEkle && typeof g?.kod === 'string' ? tanimListesi({ ornekVeri: ortam.ornekVeri })[{ tip: 'tipler', ekipman: 'ekipmanlar', tur: 'turler', kisi: 'kisiler' }[tur]].find((x) => x.kod === g.kod.trim()) : null;
          if (varOlan) throw new KuralHatasi(__('{0} kodu zaten var ({1}). Değiştirmek için listede Düzenle\'yi kullan.', [varOlan.kod, varOlan.ad]), { durum: 409, kod: 'alan:kod' });
          const d = dogrula(tur, g, ortam);
          if (kodlar.has(d.kod)) throw new TanimHatasi(__('Aynı kod dosyada iki kez var.'), 'kod');
          kodlar.add(d.kod);
          satirlar.push({ tur, kod: d.kod, veri: d.veri, islem: d.yeni ? 'ekle' : 'duzelt' });
        } catch (err) {
          if (!(err instanceof TanimHatasi)) throw err;
          throw new KuralHatasi(kayitlar.length > 1 ? __('{0}. kayıt ({1}): {2}', [i + 1, String(g?.kod ?? '').slice(0, 20), err.message]) : err.message, { kod: err.alan ? `alan:${err.alan}` : 'kural' });
        }
      }
      const eklenen = tanimListesi({ ornekVeri: ortam.ornekVeri })[{ tip: 'tipler', ekipman: 'ekipmanlar', tur: 'turler', kisi: 'kisiler' }[tur]].filter((x) => !x.yerlesik).length;
      if (eklenen + satirlar.filter((x) => x.islem === 'ekle').length > azamiEklenen) throw new KuralHatasi(__('Bu listeye en çok {0} kayıt eklenebilir.', [azamiEklenen]));
      store.tanimYaz(satirlar, { kim, zaman: an });
      tanimlariYukle();
      degisti();
      // "Eklendi" demeden önce listede olduğuna bak: kurumun FL-01'i yazılıp hiç görünmüyordu (AD-02)
      const eksik = satirlar.filter((x) => !tanimBul(tur, x.kod)).map((x) => x.kod);
      if (eksik.length) throw new KuralHatasi(__('Kayıt yazıldı ama listede görünmüyor: {0}. Bu bir hatadır, bildir.', [eksik.slice(0, 10).join(', ')]), { durum: 500, kod: 'gorunmuyor' });
      return { yazilan: satirlar.length, eklenen: satirlar.filter((x) => x.islem === 'ekle').length, kayitlar: satirlar.map((x) => ({ kod: x.kod, islem: x.islem })) };
    },

    /** Vardiya saatleri, çalışma günleri ve tatiller; gönderilmeyen bölüm olduğu gibi kalır. Örnek veri açıkken değişmez: üretici 08-16-24 ile üretir. */
    takvimKaydet(g, { kim = 'anahtar' } = {}) {
      if (ornekVeri() || ornekTanimlar && tanimDuzenleme === 'acik') throw new KuralHatasi(__('Demoda vardiya saatleri değişmez: örnek kayıtlar 08-16-24 düzeniyle üretilir. Kurum kurulumunda buradan ayarlanır.'), { durum: 409, kod: 'ornek' });
      let veri;
      try { veri = takvimDogrula(g && typeof g === 'object' ? { ...takvimGorunumu(), ...g } : g); } catch (err) { if (!(err instanceof TanimHatasi)) throw err; throw new KuralHatasi(err.message, { kod: err.alan ? `alan:${err.alan}` : 'kural' }); }
      store.tanimYaz([{ tur: 'takvim', kod: 'TAKVIM', veri, islem: 'duzelt' }], { kim, zaman: simdi() });
      tanimlariYukle();
      degisti();
      return tanimListesi({ ornekVeri: false }).takvim;
    },

    /** Excel (CSV) için sütunlar: dışa aktarılan dosya içe aktarmanın şablonudur. */
    tanimSutunlari(tur) {
      const S = {
        tip: [['kod', __('Kod')], ['ad', __('Ad')], ['onek', __('Önek')], ['bakimGun', __('Bakım aralığı (gün)')], ['vardiyalar', __('Vardiyalar')], ['idealHiz', __('İdeal hız (saatte)')], ['birim', __('Birim')]],
        ekipman: [['kod', __('Kod')], ['ad', __('Ad')], ['tip', __('Tip')], ['bolge', __('Bölge')], ['devreye', __('Devreye alma')], ['pasif', __('Pasif')]],
        tur: [['kod', __('Kod')], ['ad', __('Ad')], ['tip', __('Tip')], ['kayip', __('Kayıp')], ['uzmanlik', __('Uzmanlık')], ['onem', __('Önem')], ['operator', __('Operatör giderir')], ['pasif', __('Pasif')]],
        kisi: [['kod', __('Kod')], ['ad', __('Ad')], ['rol', __('Rol')], ['vardiya', __('Vardiya')], ['uzmanlik', __('Uzmanlık')], ['pasif', __('Pasif')], ['ayrilis', __('Ayrılış tarihi')]],
      };
      if (!S[tur]) throw new KuralHatasi(__('Tanım türü tip, ekipman, tur ya da kisi olmalı.'));
      return S[tur];
    },
    tanimCsv(tur) {
      const sutunlar = this.tanimSutunlari(tur);
      const l = tanimListesi({ ornekVeri: ornekVeri() })[{ tip: 'tipler', ekipman: 'ekipmanlar', tur: 'turler', kisi: 'kisiler' }[tur]];
      const deger = (x, a) => (a === 'pasif' || a === 'operator' ? (x[a] ? __('evet') : __('hayır'))
        : a === 'vardiyalar' ? x[a].join(' ') : a === 'uzmanlik' && typeof x[a] === 'object' ? Object.entries(x[a] ?? {}).map(([k, v]) => `${k}:${v}`).join(' ')
          : a === 'ad' || a === 'bolge' || a === 'birim' ? __d(x[a] ?? '') : x[a] ?? '');
      return csv(sutunlar.map(([, b]) => b), l.map((x) => sutunlar.map(([a]) => deger(x, a))));
    },
    /** CSV içe aktarma: başlıklar Türkçe ya da İngilizce olabilir; dene=true yalnız denetler, yazmaz. */
    tanimCsvIce(tur, metin, { dene = false, onay = false, kim = null, gunlukSinir = null } = {}) {
      const sutunlar = this.tanimSutunlari(tur);
      // Ortak paket (web/ice-aktarma.js): kodlama, ayraç, tırnak, başlık anahtarı ve Excel satır numarası orada. Örnek satır
      // denetimi kapalı: şablon dışa aktarılan gerçek listedir.
      const [trS, enS] = ['tr', 'en'].map((d) => new Map(dilde(d, () => this.tanimSutunlari(tur))));
      const t = dosyaOku(metin, Object.fromEntries(sutunlar.map(([alan]) => [alan, [trS.get(alan), enS.get(alan)]])), KuralHatasi, { dene, onay });
      if (t.eksik.includes('kod') || t.eksik.includes('ad')) throw new KuralHatasi(__('Başlıkta en az "Kod" ve "Ad" sütunları olmalı (Excel\'e aktar (CSV) ile şablon alınabilir).'));
      if (!t.satirlar.length) throw new KuralHatasi(__('Dosyada başlık satırından sonra en az bir kayıt olmalı.'));
      const sade = baslikAnahtari;
      // Tanınmayan söz "hayır" sayılmaz (K5): "Pasif" hücresine yazılan "ayrıldı" kişiyi sessizce yeniden aktif yapıyordu
      const evetHayir = (v, satir, ad) => {
        const n = sade(v);
        if (/^[✓✔☑+]$/.test(v) || ['evet', 'e', 'yes', 'y', 'x', '1', 'true', 'dogru', ...(ad === 'pasif' ? ['pasif', 'inactive'] : ['var'])].includes(n)) return true;
        if (['hayir', 'h', 'no', 'n', '0', 'false', 'yanlis', 'yok', ...(ad === 'pasif' ? ['aktif', 'active'] : [])].includes(n)) return false;
        throw new KuralHatasi(__('{0}. satır: {1}', [satir, __('{0} sütununda "{1}" okunamadı; evet ya da hayır yazılmalı.', [new Map(sutunlar).get(ad), v.slice(0, 20)])]));
      };
      const kayitlar = t.satirlar.map(({ satir, kayit }) => {
        const g = Object.fromEntries(Object.entries(kayit).filter(([a, v]) => v !== '' && !(['pasif', 'operator'].includes(a) && /^[-–—]$/.test(v))));
        for (const a of ['pasif', 'operator']) if (g[a] != null) g[a] = evetHayir(g[a], satir, a);
        return g;
      });
      if (dene) {
        // Yazmadan doğrula: hatayı satır numarasıyla söyle, özet dön
        const ortam = { ornekVeri: ornekVeri(), bugun: bugun() };
        const kodlar = new Set();
        let ekle = 0, duzelt = 0;
        for (const [i, g] of kayitlar.entries()) {
          try {
            const d = dogrula(tur, g, ortam);
            if (kodlar.has(d.kod)) throw new TanimHatasi(__('Aynı kod dosyada iki kez var.'));
            kodlar.add(d.kod);
            if (d.yeni) ekle++; else duzelt++;
          } catch (err) {
            if (!(err instanceof TanimHatasi)) throw err;
            throw new KuralHatasi(__('{0}. satır: {1}', [t.satirlar[i].satir, err.message]));
          }
        }
        return { dene: true, kayit: kayitlar.length, ekle, duzelt, ...(t.bilgi.uyarilar.length || t.bilgi.kuskulu.length ? t.bilgi : {}) };
      }
      try {
        return this.tanimKaydet(tur, kayitlar, { kim, gunlukSinir });
      } catch (err) {
        // "3. kayıt" yerine Excel'deki satır numarası (boş satırlar da sayılır)
        if (err instanceof KuralHatasi) err.message = err.message.replace(/^(\d+)\. kayıt/, (_, n) => __('{0}. satır', [t.satirlar[Number(n) - 1].satir]));
        throw err;
      }
    },
    /** Demonun gece temizliği: bugünden önce yazılmış tanımlar silinir, katalog yerleşik hâline döner. */
    tanimGeceTemizligi() {
      const silinen = store.tanimTemizle(anMs(bugun()));
      if (silinen) { tanimlariYukle(); degisti(); }
      return silinen;
    },
  };
}

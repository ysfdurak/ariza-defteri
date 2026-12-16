// Servis katmanı: web kapısı (/v1) ve MCP kapısı (/mcp) aynı fonksiyonları çağırır. Kural burada, kapılarda değil.
import './i18n.js';
import { EKIPMANLAR, KISILER, TIPLER, VARDIYALAR, ekipmanBul, kisiBul, planliKod, turBul } from '../src/cekirdek/katalog.js';
import { anaVeriler, bulgular, cozenDagilimi, donemeDeger, ekipmanOzeti, kayipDagilimi, kayipDakikalari, kayitGorunumu, oranYuvarla, pareto } from '../src/cekirdek/analiz.js';
import { bakimGorunumu, kullanimDk, tamVardiyaDk, varsayilanSenaryo } from '../src/cekirdek/uretici.js';
import { GUN_MS, anMs, gecerliGun, gunEkle, isoTr, istanbulGunu, istanbulSaati } from '../src/cekirdek/zaman.js';

export class KuralHatasi extends Error {
  constructor(mesaj, { durum = 400, kod = 'kural' } = {}) {
    super(mesaj);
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

/** Kullanıcı metni: tür, uzunluk, kontrol karakteri denetimi. */
function metin(v, ad, { zorunlu = false } = {}) {
  if (v == null || v === '') {
    if (zorunlu) throw new KuralHatasi(__('{0} gerekli.', [ad]));
    return null;
  }
  if (typeof v !== 'string') throw new KuralHatasi(__('{0} metin olmalı.', [ad]));
  const t = v.trim();
  if (t.length > METIN_SINIRI) throw new KuralHatasi(__('{0} en fazla {1} karakter olabilir.', [ad, METIN_SINIRI]));
  if (/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/.test(t)) throw new KuralHatasi(__('{0} geçersiz karakter içeriyor.', [ad]));
  return t || null;
}

function zamanOku(v, ad, simdi) {
  if (v == null || v === '') return simdi;
  const ms = typeof v === 'string' && /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2})?(\.\d+)?(Z|[+-]\d{2}:\d{2})$/.test(v) ? Date.parse(v) : NaN;
  if (!Number.isFinite(ms)) throw new KuralHatasi(__('{0} ISO 8601 biçiminde ve saat dilimiyle olmalı (ör. 2026-11-24T14:05:00+03:00).', [ad]));
  if (ms > simdi + 5 * 60_000) throw new KuralHatasi(__('{0} gelecekte olamaz.', [ad]));
  if (ms < simdi - 7 * GUN_MS) throw new KuralHatasi(__('{0} en fazla 7 gün geriye girilebilir.', [ad]));
  return ms;
}

const kisiKodu = (v, ad, zorunlu) => {
  const k = metin(v, ad, { zorunlu });
  if (k && !kisiBul(k)) throw new KuralHatasi(__('{0} tanınmıyor: kişi kodu olmalı (ör. K-MKAYA). Liste: /v1/ana-veriler', [ad]));
  return k;
};

/**
 * @param {object} o
 * @param {ReturnType<import('./store.js').openStore>} o.store
 * @param {() => number} [o.simdi]
 */
export function servisOlustur({ store, simdi = Date.now, senaryo = varsayilanSenaryo }) {
  const bugun = () => istanbulGunu(simdi());
  /** Son n günün (bugün dahil) görünür kayıtları. */
  const donemKayitlari = (gunSayisi, f = {}) => store.kayitlar({ ...f, bas: anMs(gunEkle(bugun(), -(gunSayisi - 1))), simdi: simdi() });

  /** Son n güne değen kayıtlar: dönemde başlayanlar + önceden başlayıp dönemde süren ya da biten (duruş hesabı için). */
  const donemeDegenler = (gunSayisi) => {
    const bas = anMs(gunEkle(bugun(), -(gunSayisi - 1)));
    return [...donemKayitlari(gunSayisi), ...store.kayitlar({ bit: bas, bitisSonra: bas, simdi: simdi() })];
  };
  /** Örnek veri üreticisi çalışıyor mu (bugünü yazmış mı)? Kurumda (SENTETIK=false) yazmaz: demonun kullanımı, bakım
   *  takvimi ve "sentetik" notu gerçek veriye karışmaz. */
  const ornekVeri = () => store.uretilenGunler().has(bugun());
  /** Planlı sürenin kaynağı: üretim verisi olan gün /v1/uretim'deki kullanım, olmayan gün 0; üretici kapalıysa varsayım. */
  const planliBul = () => {
    const gunler = store.uretilenGunler();
    const ornek = gunler.has(bugun());
    return {
      planliKaynak: ornek ? 'uretim' : 'varsayim',
      planli: (e, gun, v) => (gunler.has(gun) ? kullanimDk(e, gun, v, senaryo) : ornek ? 0 : tamVardiyaDk(e, gun, v)),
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
    return (e) => bakimGorunumu(e, an, { bitis, gercekBitis: gercek.get(e.kod) ?? null, suruyor: bakimda.has(e.kod), ornekVeri: ornek }, senaryo);
  };
  const ozetHesapla = (kayitlar, gunSayisi) => ekipmanOzeti(kayitlar, gunSayisi, bugun(), { simdi: simdi(), bakim: bakimBul(), ...planliBul() });
  const donemi = (gunSayisi) => ({ bas: anMs(gunEkle(bugun(), -(gunSayisi - 1))), simdi: simdi() });

  // Pano, dakikada bir kez hesaplanır (aynı dakikadaki ziyaretçiler aynı sonucu alır). Dil anahtardadır: bulgu
  // cümleleri istek dilinde kurulur; tek anahtar varken İngilizce ziyaretçinin cümleleri Türkçe ekrana da gidiyordu.
  const panoOnbellek = new Map(); // dil → { dakika, veri }

  return {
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
    arizalar(q = {}) {
      parametreler(q, 'gun', 'bas', 'bit', 'ekipman', 'tur', 'kaynak', 'acik', 'limit');
      const acik = q.acik === true || q.acik === '1' || q.acik === 'true';
      if (!acik && ![undefined, null, '', false].includes(q.acik)) throw new KuralHatasi(__('acik yalnız 1 olabilir (yalnız açık kayıtlar); hepsi için parametreyi yazmayın.'));
      const f = { simdi: simdi() };
      const gun = donem(q.gun, 7); // bas/bit varken kullanılmaz ama hatalı değer yine söylenir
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
      const limit = q.limit == null || q.limit === '' ? 200 : Number(q.limit);
      if (!Number.isInteger(limit) || limit < 1 || limit > 2000) throw new KuralHatasi(__('limit 1 ile 2000 arasında olmalı.'));
      // Kesilen liste belli olur: toplamı bilmeden bu yanıttan hesap yapan eksik sayıyordu.
      const toplam = store.kayitSayisi(f);
      const kayitlar = store.kayitlar({ ...f, limit }).map(kayitGorunumu);
      return { toplam, limit, devamiVar: toplam > kayitlar.length, kayitlar };
    },

    ariza(id, q = {}) {
      parametreler(q);
      if (typeof id !== 'string' || !/^[SG]-\d{8}-[0-9a-f]{3,8}$/.test(id)) throw new KuralHatasi(__('Kayıt kimliği geçersiz.'));
      const k = store.kayitBul(id, simdi());
      if (!k) throw new KuralHatasi(__('Kayıt bulunamadı.'), { durum: 404, kod: 'yok' });
      return kayitGorunumu(k);
    },

    ozet(q = {}) {
      parametreler(q, 'gun', 'tip', 'ekipman');
      const n = donem(q.gun, 30);
      if (q.tip && !Object.hasOwn(TIPLER, q.tip)) throw new KuralHatasi(__('Ekipman tipi tanınmıyor. Geçerli olanlar: {0}.', [Object.keys(TIPLER).join(', ')]));
      if (q.ekipman && !ekipmanBul(q.ekipman)) throw new KuralHatasi(__('Ekipman kodu tanınmıyor.'));
      const uyar = (e) => (!q.tip || e?.tip === q.tip) && (!q.ekipman || e?.kod === q.ekipman);
      const k = donemeDegenler(n).filter((x) => uyar(ekipmanBul(x.ekipman)));
      return { donemGun: n, ekipmanlar: ozetHesapla(k, n).filter(uyar), pareto: pareto(k, donemi(n)), kayiplar: kayipDagilimi(k, donemi(n)) };
    },

    /** Dışa aktarma (Excel'de açılan CSV): dönem özeti, ekipman başına. */
    disaOzet(q = {}) {
      const o = this.ozet(q);
      const evetHayir = (x) => (x ? __('evet') : __('hayır'));
      const yuzde = (x) => (x == null ? null : Math.round(x * 1000) / 10);
      return {
        donemGun: o.donemGun,
        basliklar: [__('Kod'), __('Ekipman'), __('Tip'), __('Bölge'), __('Dönem (gün)'), __('Arıza sayısı'), __('Diğer kayıp'), __('Açık kayıt'), __('Duruş (dk)'), __('MTTR (dk)'), __('MTBF (saat)'), __('Kullanılabilirlik (%)'), __('En sık kayıt'), __('En sık adet'), __('Son bakım'), __('Sonraki plan'), __('Bakım gecikmede'), __('Gecikme (gün)'), __('Planlı süre (dk)'), __('Planlı süre varsayım'), __('Şu an bakımda')],
        satirlar: o.ekipmanlar.map((e) => [e.kod, __d(e.ad), __d(e.tipAd), __d(e.bolge), o.donemGun, e.arizaSayisi, e.digerKayipSayisi, e.acik, e.durusDk, e.mttrDk, e.mtbfSaat, yuzde(e.kullanilabilirlik),
          e.enSikTur && !e.enSikTur.esit ? __d(e.enSikTur.ad) : '', e.enSikTur && !e.enSikTur.esit ? e.enSikTur.adet : '', e.bakim.sonBakim ?? '', e.bakim.sonrakiPlan ?? '', evetHayir(e.bakim.gecikmede), e.bakim.gecikmeGun ?? '', e.planliDk, evetHayir(e.planliKaynak === 'varsayim'), evetHayir(e.bakimda)]),
      };
    },

    ekipmanDetayi(kod, q = {}) {
      const e = ekipmanBul(kod);
      if (!e) throw new KuralHatasi(__('Ekipman kodu tanınmıyor.'), { durum: 404, kod: 'yok' });
      parametreler(q, 'gun');
      const n = donem(q.gun, 30);
      const k = donemeDegenler(n).filter((x) => x.ekipman === kod);
      return {
        donemGun: n,
        ozet: ozetHesapla(k, n).find((x) => x.kod === kod),
        pareto: pareto(k, donemi(n)),
        sonKayitlar: k.slice(0, 20).map(kayitGorunumu),
      };
    },

    cozenler(q = {}) {
      parametreler(q, 'gun');
      const n = donem(q.gun, 180);
      return { donemGun: n, tipler: cozenDagilimi(donemKayitlari(n)) };
    },

    bulgular(q = {}) {
      parametreler(q, 'gun');
      const n = donem(q.gun, 180); // gerçek sıklıkta desen görmek için 6 ay gerekir (surum 6)
      return { donemGun: n, bulgular: bulgular(donemKayitlari(n), bugun(), { bakim: bakimBul() }) };
    },

    /**
     * Vardiya üretimi (OEE girdisi): yalnız bitmiş vardiyalar. Nabız OEE'yi bundan hesaplar.
     * Satır: planli_dk (planlı bakım düşülmüş vardiya süresi), durus_dk, uretilen, hatali; tipin ideal hızı ve birimi eklenir.
     */
    uretim(q = {}) {
      parametreler(q, 'gun', 'ekipman');
      const n = donem(q.gun, 30);
      if (q.ekipman && !ekipmanBul(q.ekipman)) throw new KuralHatasi(__('Ekipman kodu tanınmıyor.'));
      const an = simdi();
      const bitti = (gun, v) => anMs(gun, VARDIYALAR.find((x) => x.no === v).bitSaat) <= an;
      const satirlar = store.vardiyaUretimi({ bas: gunEkle(bugun(), -(n - 1)), bit: bugun(), ekipman: q.ekipman || undefined }, bitti);
      return {
        donemGun: n,
        tipler: Object.fromEntries(Object.entries(TIPLER).map(([k, t]) => [k, { idealHiz: t.idealHiz, birim: t.birim }])),
        satirlar: satirlar.map((r) => ({ ...r, tip: ekipmanBul(r.ekipman)?.tip })),
      };
    },

    /** Web arayüzünün tek isteği. */
    pano(q = {}) {
      parametreler(q);
      const an = simdi();
      const dakika = Math.floor(an / 60_000);
      const dil = globalThis.I18N_DIL();
      const onbellek = panoOnbellek.get(dil);
      if (onbellek?.dakika === dakika) return onbellek.veri;
      const hepsi = donemeDegenler(180); // bulgular ve çözen dağılımı 6 ayda anlamlı (gerçek sıklık, surum 6)
      const k180 = hepsi.filter((k) => k.baslangic >= donemi(180).bas);
      const d30 = donemi(30);
      const k30 = hepsi.filter((k) => donemeDeger(k, d30.bas));
      // 24 saat sakin geçince kartlar "0 / 0 / 0 dk" gösterir; yanında 7 günlük sayı bağlam verir (Aralık 2026 taraması).
      // ariza yalnız arızayı sayar (ekipman tablosuyla aynı tanım); duruş o süreye düşen dakikadır, süren arıza dahil.
      const son = (ms) => {
        const bas = an - ms;
        const k = hepsi.filter((x) => x.baslangic >= bas && x.kayip !== 'planli');
        const dk = [...kayipDakikalari(hepsi.filter((x) => donemeDeger(x, bas)), { bas, simdi: an }).values()];
        const ariza = k.filter((x) => x.kayip === 'ariza').length;
        return { adet: k.length, ariza, digerKayip: k.length - ariza, acik: k.filter((x) => x.bitis == null).length, durusDk: dk.reduce((t, d) => t + (d.durus ? d.dk : 0), 0) };
      };
      const { acik: _, ...son7 } = son(7 * GUN_MS);
      const aciklar = hepsi.filter((k) => k.bitis == null); // başlangıcı ne kadar eski olursa olsun
      const ozet30 = ozetHesapla(k30, 30);
      const olculen = ozet30.filter((e) => e.kullanilabilirlik != null);
      const bakim = bakimBul();
      const veri = {
        simdi: isoTr(an),
        durum: this.durum(),
        acik: aciklar.filter((k) => k.kayip !== 'planli').length,
        bakimda: aciklar.filter((k) => k.kayip === 'planli').length,
        son24: son(GUN_MS),
        son7,
        kullanilabilirlik30: olculen.length ? oranYuvarla(olculen.reduce((t, e) => t + e.kullanilabilirlik, 0) / olculen.length, olculen.some((e) => e.kullanilabilirlik < 1)) : null,
        akis: k180.slice(0, 25).map(kayitGorunumu),
        ekipmanlar30: ozet30,
        pareto30: pareto(k30, d30).slice(0, 10),
        kayiplar30: kayipDagilimi(k30, d30),
        cozenler180: cozenDagilimi(k180),
        bulgular180: bulgular(k180, bugun(), { bakim }),
      };
      panoOnbellek.set(dil, { dakika, veri });
      return veri;
    },

    /** Gerçek arıza bildirimi (yazma anahtarı gerekir; kapı denetler). */
    arizaBildir(g = {}) {
      const an = simdi();
      const ekipman = metin(g.ekipman, 'ekipman', { zorunlu: true });
      const e = ekipmanBul(ekipman);
      if (!e) throw new KuralHatasi(__('Ekipman kodu tanınmıyor. Liste: /v1/ana-veriler'));
      const turKod = metin(g.tur, 'tur', { zorunlu: true });
      const t = turBul(turKod);
      if (!t || (t.tip && t.tip !== e.tip) || (!t.tip && turKod !== planliKod(e.tip))) throw new KuralHatasi(__('Arıza türü bu ekipman tipine ait değil.'));
      const baslangic = zamanOku(g.baslangic, 'baslangic', an);
      const gun = istanbulGunu(baslangic);
      const saat = istanbulSaati(baslangic);
      const id = store.gercekEkle({
        gun, ekipman, tur: turKod, kayip: t.kayip, vardiya: saat < 8 ? 3 : saat < 16 ? 1 : 2, baslangic,
        bildiren: kisiKodu(g.bildiren, 'bildiren', false), aciklama: metin(g.aciklama, 'aciklama'), onem: t.onem,
      }, an);
      panoOnbellek.clear();
      return this.ariza(id);
    },

    arizaKapat(id, g = {}) {
      if (typeof id !== 'string' || !/^G-\d{8}-[0-9a-f]{8}$/.test(id)) throw new KuralHatasi(__('Yalnız gerçek (G-) kayıtlar kapatılabilir.'));
      const an = simdi();
      const bitis = zamanOku(g.bitis, 'bitis', an);
      const cozen = kisiKodu(g.cozen, 'cozen', true);
      const islem = metin(g.islem, 'islem', { zorunlu: true });
      const mevcut = store.kayitBul(id, an);
      if (!mevcut) throw new KuralHatasi(__('Kayıt bulunamadı.'), { durum: 404, kod: 'yok' });
      if (mevcut.bitis != null) throw new KuralHatasi(__('Kayıt zaten kapalı.'), { durum: 409, kod: 'kapali' });
      if (bitis < mevcut.baslangic) throw new KuralHatasi(__('Bitiş, başlangıçtan önce olamaz.'));
      store.gercekKapat(id, { bitis, cozen, islem });
      panoOnbellek.clear();
      return this.ariza(id);
    },

    kisiler: () => KISILER,
  };
}

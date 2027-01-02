// Toplu giriş (24 Aralık 2026): geçmiş arıza kayıtları (AD-05) ve vardiya üretimi (NB-05). İkisi de Excel'in CSV'sinden
// gelir, önce denetlenir (dene), bir satır hatalıysa hiçbiri yazılmaz. Kapı yetkiyi denetler (app.js).
import { EKIPMANLAR, ARIZA_TURLERI, KISILER, TIPLER, planliKod, turBul } from '../src/cekirdek/katalog.js';
import { bakimAraliklari, bakimDakikasi, dakikaSayaci, ortakAraliklar } from '../src/cekirdek/analiz.js';
import { tamVardiyaDk } from '../src/cekirdek/uretici.js';
import { VARDIYALAR, vardiyaBasi, vardiyaBul, vardiyaSonu } from '../src/cekirdek/vardiya.js';
import { GUN_MS, anMs, gecerliGun, gunEkle, isoTr, istanbulGunu } from '../src/cekirdek/zaman.js';
import { adEsle } from '../src/cekirdek/ad-esle.js';
import { baslikAnahtari } from '../web/ice-aktarma.js';
import { csv, hucre } from './csv.js';
import { dosyaOku } from './dosya-oku.js';
import { ADIM } from './sira.js';

/** "2026-11-24 14:05", "24.11.2026 14:05(:00)", "24/11/2026 14:05", ISO (…T14:05+03:00) → ms (kurulumun saati); olmazsa null. */
export function zamanMetni(m) {
  const t = String(m ?? '').trim();
  const iso = /^(\d{4})-(\d{2})-(\d{2})[T ](\d{1,2}):(\d{2})(?::\d{2}(?:\.\d+)?)?(Z|[+-]\d{2}:\d{2})?$/.exec(t);
  const tr = iso ? null : /^(\d{1,2})[./](\d{1,2})[./](\d{4})[ T]+(\d{1,2}):(\d{2})(?::\d{2})?$/.exec(t);
  if (!iso && !tr) return null;
  const [y, a, g, s, d] = iso ? iso.slice(1, 6) : [tr[3], tr[2], tr[1], tr[4], tr[5]];
  const gun = `${y}-${a.padStart(2, '0')}-${g.padStart(2, '0')}`;
  if (!gecerliGun(gun) || +s > 23 || +d > 59) return null;
  if (iso?.[6]) { const ms = Date.parse(t.replace(' ', 'T')); return Number.isFinite(ms) ? ms : null; }
  return anMs(gun, +s, +d);
}
const gunMetni = (m) => {
  const t = String(m ?? '').trim(), tr = /^(\d{1,2})[./](\d{1,2})[./](\d{4})$/.exec(t);
  const g = tr ? `${tr[3]}-${tr[2].padStart(2, '0')}-${tr[1].padStart(2, '0')}` : t;
  return gecerliGun(g) ? g : null;
};
/** Adet: 1200 ya da "1200"; "1.200" ve "1,200" iki anlama gelir, kabul edilmez. Boşsa null, hatalıysa NaN. */
const adet = (v) => (v == null || v === '' ? null : /^\d{1,9}$/.test(String(v).trim()) ? Number(v) : NaN);

const HATA_SINIRI = 20;
const yakinMetni = (x) => (x.sayi > 1 ? __('{0}. satır ve {5} satır daha: {1} "{2}", kayıtlı "{3}" ({4}) sayıldı; değilse kodunu yaz.', [x.satir, x.alan, x.yazilan, x.eslesen, x.kod, x.sayi - 1])
  : __('{0}. satır: {1} "{2}", kayıtlı "{3}" ({4}) sayıldı; değilse kodunu yaz.', [x.satir, x.alan, x.yazilan, x.eslesen, x.kod]));
const esadliMetni = (x) => (x.tarihsiz ? __('{0} kayıt {1} ({2}) adına yazılacak: aynı adlı pasif kişinin ayrılış tarihi yazılı değil; çalışan kişi seçildi.', [x.sayi, x.ad, x.kod])
  : __('{0} kayıt {1} ({2}) adına yazılacak: aynı adlı öteki kişi o tarihte ayrılmıştı.', [x.sayi, x.ad, x.kod]));

/** @param {{ store: object, simdi: () => number, Hata: new (m: string, o?: object) => Error, ornekVeri: () => boolean, degisti: () => void }} o */
export function topluIslemler({ store, simdi, Hata, ornekVeri, degisti }) {
  const oku = (metin, alanlar, zorunlu, o) => {
    const { satirlar, basliklar, eksik, bilgi } = dosyaOku(metin, alanlar, Hata, o);
    const yok = zorunlu.filter(([a]) => eksik.includes(a)).map(([, ad]) => ad);
    if (yok.length) throw new Hata(__('Başlıkta şu sütunlar eksik: {0}.', [yok.join(', ')]));
    if (!satirlar.length) throw new Hata(__('Dosyada başlık satırından sonra en az bir kayıt olmalı.'));
    return { satirlar, basliklar, bilgi };
  };
  /** Satırları tek tek çözer; hatalılar satır numarasıyla toplanır, varsa hiçbir şey yazılmaz. */
  const coz = (satirlar, fn) => {
    const sonuc = [], hatalar = [];
    for (const { satir, kayit } of satirlar) {
      try { sonuc.push(fn(kayit, satir)); } catch (err) { if (!(err instanceof Hata)) throw err; hatalar.push(__('{0}. satır: {1}', [satir, err.message])); }
    }
    if (hatalar.length) {
      const fazla = hatalar.length - HATA_SINIRI;
      const e = new Hata(hatalar.slice(0, HATA_SINIRI).join('\n') + (fazla > 0 ? '\n' + __('… ve {0} satır daha.', [fazla]) : ''), { kod: 'satirlar' });
      throw e;
    }
    return sonuc;
  };
  const ekipmanlar = () => new Map(EKIPMANLAR.map((e) => [e.kod, e]));

  // Dışa aktarılan dosyanın başlıkları içe aktarmanın şablonudur (iki dilde de tanınır)
  const GECMIS = { ekipman: ['equipment', 'ekipman_kodu', 'equipment_code'], tur: ['ariza_turu', 'failure_type', 'type'], baslangic: ['start'], bitis: ['end', 'finish'],
    bildiren: ['reported_by'], cozen: ['fixed_by', 'resolved_by'], islem: ['yapilan_islem', 'action_taken'], aciklama: ['description', 'note'] };
  const URETIM = { gun: ['day', 'tarih', 'date'], vardiya: ['shift'], ekipman: ['equipment', 'ekipman_kodu'], uretilen: ['is_adedi', 'units_done', 'adet'], hatali: ['defective'],
    planli_dk: ['planli_sure_dk', 'planned_time_min'] };

  const uretimSatiri = (liste, bugun, an) => (g) => {
    const e = liste.get(String(g.ekipman ?? '').trim());
    if (!e) throw new Hata(__('Ekipman kodu tanınmıyor: {0}', [String(g.ekipman ?? '').slice(0, 20) || '–']));
    const gun = gunMetni(g.gun);
    if (!gun || gun > gunEkle(bugun, 1)) throw new Hata(__('Gün YYYY-AA-GG ya da GG.AA.YYYY olmalı ve gelecekte olamaz.'));
    const vardiya = Number(String(g.vardiya ?? '').trim());
    if (!VARDIYALAR.some((v) => v.no === vardiya)) throw new Hata(__('Vardiya tanımlı değil: {0}', [String(g.vardiya ?? '').slice(0, 10) || '–']));
    if (vardiyaSonu(gun, vardiya) > an) throw new Hata(__('Bitmemiş vardiyanın üretimi yazılmaz.'));
    // null: dosya söylemiyor (sütun yok ya da hücre boş); kayıtlı değer varsa korunur, yoksa 0 (uretimYaz)
    const uretilen = adet(g.uretilen), hatali = adet(g.hatali), planli = adet(g.planli_dk);
    if (uretilen == null || Number.isNaN(uretilen) || Number.isNaN(hatali)) throw new Hata(__('İş adedi ve hatalı, ayraçsız tam sayı olmalı (ör. 1200).'));
    if (hatali > uretilen) throw new Hata(__('Hatalı adet, iş adedinden çok olamaz.'));
    if (planli != null && !(planli >= 0 && planli <= 1440)) throw new Hata(__('Planlı süre 0–1440 dakika olmalı.'));
    return { gun, vardiya, ekipman: e.kod, uretilen, hatali, planli_dk: planli, planliYok: g.planli_dk === undefined || g.planli_dk === '' };
  };

  return {
    /**
     * Geçmiş arıza ve planlı bakım kayıtları (kapanmış). 7 gün sınırı yoktur: kurum yıllardır Excel'de tuttuğu arızayla
     * başlar. Aynı ekipman, tür ve başlangıçtan kayıt varsa atlanır ve sayısı söylenir (dosya ikinci kez alınabilir).
     */
    gecmisCsvIce(metin, { dene = false, onay = false, uygulama = 'yonetici' } = {}) {
      if (ornekVeri()) throw new Hata(__('Örnek veri açıkken geçmiş kayıt alınmaz: gerçek kayıtlar örnek kayıtlarla karışırdı.'), { kod: 'ornek' });
      const { satirlar, basliklar, bilgi } = oku(metin, GECMIS, [['ekipman', __('Ekipman')], ['tur', __('Arıza türü')], ['baslangic', __('Başlangıç')], ['bitis', __('Bitiş')]], { dene, onay });
      const an = simdi(), liste = ekipmanlar();
      const sade = baslikAnahtari;
      const kisiKodu = new Map(KISILER.map((k) => [k.kod, k])), turKodu = new Map(ARIZA_TURLERI.map((t) => [`${t.tip}|${t.kod}`, t]));
      // Kod birebir; ad K3 kuralıyla (ad-esle.js). Yalnız I/İ, Türkçe harf ya da noktalama farkıyla bulunan ad önizlemede söylenir
      // Aynı adlı kayıtlardan yalnız o gün kullanımda olan adaydır: ayrılış tarihi kayıttan önceyse ya da kayıt pasifse (ayrılış tarihi
      // yazılmamış) öteki seçilir ve önizlemede söylenir. İkisi de olabiliyorsa yalnız o satır yazılmaz, dosyanın kalanı alınır.
      const bellek = new Map(), yakinAdlar = [], esadlar = new Map(), belirsizAdlar = [];
      const BELIRSIZ = Symbol('belirsiz');
      const adla = (tip, yazilan, liste2, alan, satir, gun) => {
        const a = `${tip}|${yazilan}`;
        let r = bellek.get(a);
        if (!r) {
          bellek.set(a, r = adEsle(liste2(), yazilan, (x) => [x.ad]));
          if (r.kayit && r.yakin) yakinAdlar.push(r.not = { satir, alan, yazilan: yazilan.slice(0, 60), eslesen: r.kayit.ad, kod: r.kayit.kod, sayi: 0 });
        }
        if (r.not) r.not.sayi++;
        if (!r.belirsiz) return r.kayit;
        const uygun = r.adaylar.filter((x) => (x.ayrilis ? gun <= x.ayrilis : !x.pasif));
        if (uygun.length !== 1) { belirsizAdlar.push({ satir, alan, yazilan: yazilan.slice(0, 60), kodlar: r.adaylar.map((x) => x.kod) }); return BELIRSIZ; }
        // Gerekçe bilinenle sınırlıdır: ayrılış tarihi yazılmamış pasif kişi o gün çalışıyor olabilir, seçim varsayımdır
        const k = uygun[0], tarihsiz = r.adaylar.some((x) => x !== k && !x.ayrilis), a2 = `${k.kod}|${tarihsiz}`, e = esadlar.get(a2);
        if (e) e.satirlar.add(satir); else esadlar.set(a2, { ad: k.ad, kod: k.kod, tarihsiz, satirlar: new Set([satir]) });
        return k;
      };
      const kisiCoz = (v, ad, satir, gun) => {
        const t = String(v ?? '').trim();
        if (!t) return null;
        const kisi = kisiKodu.get(t) ?? adla('kisi', t, () => KISILER, ad, satir, gun);
        if (kisi === BELIRSIZ) return BELIRSIZ;
        const k = kisi?.kod;
        if (!k) throw new Hata(__('{0} tanınmıyor: {1} (kişiyi Tanımlar\'a ekle ya da hücreyi boş bırak).', [ad, t.slice(0, 40)]));
        return k;
      };
      // Satır sonu ve sekme korunur (API de kabul eder): dışa aktarılan çok satırlı not aynen geri gelir
      const kisa = (v, ad) => { const t = String(v ?? '').replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]+/g, ' ').trim(); if (t.length > 300) throw new Hata(__('{0} en fazla {1} karakter olabilir.', [ad, 300])); return t || null; };
      const kayitlar = coz(satirlar, (g, satir) => {
        const e = liste.get(String(g.ekipman ?? '').trim());
        if (!e) throw new Hata(__('Ekipman kodu tanınmıyor: {0}', [String(g.ekipman ?? '').slice(0, 20) || '–']));
        const tm = String(g.tur ?? '').trim();
        const planli = tm === planliKod(e.tip) || ['planli_bakim', 'planned_maintenance'].includes(sade(tm));
        const t = planli ? turBul(planliKod(e.tip)) : turKodu.get(`${e.tip}|${tm}`) ?? adla(e.tip, tm, () => ARIZA_TURLERI.filter((x) => x.tip === e.tip), __('Arıza türü'), satir, '');
        if (!t) throw new Hata(__('Arıza türü bu ekipman tipinde yok: {0}', [tm.slice(0, 40) || '–']));
        const bas = zamanMetni(g.baslangic), bit = zamanMetni(g.bitis);
        if (bas == null) throw new Hata(__('Başlangıç "24.11.2026 14:05" ya da "2026-11-24 14:05" biçiminde olmalı.'));
        if (bit == null) throw new Hata(__('Bitiş "24.11.2026 14:05" ya da "2026-11-24 14:05" biçiminde olmalı; süren arıza buradan alınmaz.'));
        if (bit < bas) throw new Hata(__('Bitiş, başlangıçtan önce olamaz.'));
        if (bit > an) throw new Hata(__('{0} gelecekte olamaz.', [__('Bitiş')]));
        if (bit - bas > 60 * GUN_MS) throw new Hata(__('Duruş 60 günden uzun görünüyor; tarihleri denetle.'));
        const gun = istanbulGunu(bas);
        if (e.devreye && gun < e.devreye) throw new Hata(__('Kayıt, {0} devreye alınmadan ({1}) önce; tarihi Tanımlar\'da düzelt.', [e.kod, e.devreye]));
        // Kişinin kayda düştüğü gün: bildiren için başlangıç, çözen için bitiş (servis.js kisiKodu ile aynı)
        const bildiren = kisiCoz(g.bildiren, __('Bildiren'), satir, gun), cozen = kisiCoz(g.cozen, __('Çözen'), satir, istanbulGunu(bit));
        if ([t, bildiren, cozen].includes(BELIRSIZ)) return null;
        return { gun, ekipman: e.kod, tur: planli ? planliKod(e.tip) : t.kod, kayip: t.kayip, onem: t.onem, vardiya: vardiyaBul(bas).no, baslangic: bas, bitis: bit, sure_dk: Math.max(1, Math.round((bit - bas) / 60_000)),
          bildiren, cozen, islem: kisa(g.islem, __('Yapılan işlem')) ?? __('Geçmiş kayıt'), aciklama: kisa(g.aciklama, __('Açıklama')), yazan: uygulama, kapatan: uygulama };
      }).filter(Boolean);
      const adsiz = satirlar.length - kayitlar.length, esadli = [...esadlar.values()].map(({ satirlar: x, ...k }) => ({ ...k, sayi: x.size }));
      const adUyarilari = [...yakinAdlar.map(yakinMetni), ...esadli.map(esadliMetni),
        ...belirsizAdlar.map((x) => __('{0}. satır yazılmadı: {1} "{2}" birden çok kayda uyuyor ({3}); kodunu yaz.', [x.satir, x.alan, x.yazilan, x.kodlar.join(', ')]))];
      // Yazılmayan satırlar dosyadaki hâliyle döner: düzeltilip yeniden alınabilir (ekrandaki "indir")
      const no = new Map(belirsizAdlar.map((x) => [x.satir, x])), yazilmayan = { basliklar, satirlar: satirlar.filter((x) => no.has(x.satir)).map((x) => ({ satir: x.satir, hucreler: x.hucreler })) };
      const var1 = store.gercekAnahtarlari();
      // Dışa aktarılan dosya dakikaya kadar yazar; kayıt saniyeliyse (Nabız'dan gelenler) dosyadaki "08:00" o dakikadaki kayıttır.
      const dakikalar = new Set([...var1].map((a) => { const i = a.lastIndexOf('|') + 1, ms = Number(a.slice(i)); return a.slice(0, i) + (ms - ms % 60_000); }));
      const yeni = kayitlar.filter((k) => { const a = `${k.ekipman}|${k.tur}|${k.baslangic}`; if (var1.has(a) || dakikalar.has(a)) return false; var1.add(a); return true; });
      // okunan + adsiz (adı belirsiz, yazılmayan) = dosyadaki veri satırı (dosyaSatiri); atlanan: daha önce alınmış (aynı ekipman, tür, başlangıç) kayıtlar
      const ozet = { ...bilgi, ...(yakinAdlar.length ? { yakinAdlar } : {}), ...(esadli.length ? { esadli } : {}), ...(adsiz ? { adsiz, belirsizAdlar, yazilmayan } : {}), uyarilar: [...bilgi.uyarilar, ...adUyarilari], okunan: kayitlar.length, yeni: yeni.length, atlanan: kayitlar.length - yeni.length, planliBakim: yeni.filter((k) => k.kayip === 'planli').length,
        ilkGun: yeni.reduce((m, k) => (!m || k.gun < m ? k.gun : m), null), sonGun: yeni.reduce((m, k) => (!m || k.gun > m ? k.gun : m), null) };
      if (dene) return { dene: true, ...ozet };
      if (yeni.length) store.gecmisEkle(yeni, an);
      degisti();
      return { ...ozet, yazilan: yeni.length };
    },

    /** Kayıt listesi CSV'si (geçmiş dosyasının şablonu da budur). kisiler: kişi sütunları doldurulsun mu. */
    kayitCsv(kayitlar, { kisiler }) {
      return csv(this.kayitCsvBasliklari(), kayitlar.map((k) => this.kayitCsvSatiri(k, { kisiler })));
    },
    kayitCsvBasliklari: () => [__('Ekipman'), __('Arıza türü'), __('Başlangıç'), __('Bitiş'), __('Bildiren'), __('Çözen'), __('Yapılan işlem'), __('Açıklama'), __('Süre (dk)'), __('Vardiya'), __('Kaynak'), __('Kayıt no'), __('Arıza türü adı'), __('Çözen adı')],
    kayitCsvSatiri(k, { kisiler }) {
      const s = (ms) => (ms == null ? '' : isoTr(ms).slice(0, 16).replace('T', ' '));
      return [k.ekipman, k.tur, s(k.baslangic), s(k.bitis), kisiler ? k.bildiren : '', kisiler ? k.cozen : '', k.islem && __d(k.islem), k.aciklama && __d(k.aciklama), k.sure_dk, k.vardiya, k.kaynak === 'gercek' ? __('gerçek') : __('örnek'), k.id, __d(turBul(k.tur)?.ad ?? ''), kisiler && k.cozen ? KISILER.find((x) => x.kod === k.cozen)?.ad ?? '' : ''];
    },
    /**
     * Kayıt listesi CSV'si parça parça (K2, 27 Aralık 2026): üst sınır yok, dosya bellekte bütün olarak kurulmaz.
     * parcaOku(sonra) eskiden yeniye bir sonraki parçayı verir. İlk parça BOM ve başlıkla başlar; biçim csv() ile aynıdır.
     * Okunan parça `yazim` satırlık dilimlerle verilir: sorgu sayısı artmadan aradaki isteklere daha sık sıra gelir.
     */
    *kayitCsvParcalari(parcaOku, { kisiler, parca = 2000, yazim = 500 }) {
      const en = globalThis.I18N_DIL?.() === 'en', ayrac = en ? ',' : ';';
      const yaz = (satirlar) => satirlar.map((r) => r.map((v) => hucre(v, en)).join(ayrac) + '\r\n').join('');
      let sonra = null, bas = '\uFEFF' + yaz([this.kayitCsvBasliklari()]); // başlık ilk parçayla birlikte gider
      for (;;) {
        const l = parcaOku(sonra, parca);
        for (let i = 0; i < l.length || bas; i += yazim) {
          yield bas + yaz(l.slice(i, i + yazim).map((k) => this.kayitCsvSatiri(k, { kisiler })));
          bas = '';
        }
        if (l.length < parca) return;
        sonra = { baslangic: l[l.length - 1].baslangic, id: l[l.length - 1].id };
      }
    },

    // --- Vardiya üretimi (NB-05): OEE'nin iş adedi. Kurumda üretici kapalıdır; sayı WMS'ten CSV ya da API ile gelir. ---
    uretimCsvIce(metin, { dene = false, onay = false } = {}) {
      const { satirlar, bilgi } = oku(metin, URETIM, [['gun', __('Gün')], ['vardiya', __('Vardiya')], ['ekipman', __('Ekipman')], ['uretilen', __('İş adedi')]], { dene, onay });
      const { korunan, ...s } = this.uretimYaz(satirlar, { dene });
      return { ...s, ...bilgi, uyarilar: [...bilgi.uyarilar, ...(korunan ? [__('{0} satırda hatalı adet ya da planlı süre dosyada yok: kayıtlı değer korunur.', [korunan])] : [])], ...(korunan ? { korunan } : {}) };
    },
    /** satirlar: [{ satir, kayit }] (CSV) ya da düz nesneler (API). */
    uretimYaz(satirlar, { dene = false } = {}) {
      if (ornekVeri()) throw new Hata(__('Örnek veri açıkken üretim yazılmaz: örnek üretimle karışırdı.'), { kod: 'ornek' });
      if (!Array.isArray(satirlar) || !satirlar.length) throw new Hata(__('En az bir kayıt gerekli.'));
      if (satirlar.length > 20_000) throw new Hata(__('Bir seferde en çok {0} satır yazılır; dosyayı böl.', [20_000]));
      const l = coz(satirlar.map((x, i) => (x && typeof x === 'object' && 'kayit' in x ? x : { satir: i + 1, kayit: x ?? {} })), uretimSatiri(ekipmanlar(), istanbulGunu(simdi()), simdi()));
      // Dosyanın söylemediği hatalı adet ve planlı süre kayıtlı değeri silmez: yalnız iş adedini düzelten dosya hatalıyı 0'a çekiyordu
      let korunan = 0;
      coz(l.map((kayit, i) => ({ satir: satirlar[i]?.satir ?? i + 1, kayit })), (x) => {
        const { planliYok } = x, e = x.hatali == null || planliYok ? store.gercekUretimBul(x) : null;
        delete x.planliYok;
        if (e && ((x.hatali == null && e.hatali > 0) || (planliYok && e.planli_dk >= 0))) korunan++;
        x.hatali ??= e?.hatali ?? 0;
        if (planliYok && e?.planli_dk >= 0) x.planli_dk = e.planli_dk;
        if (x.hatali > x.uretilen) throw new Hata(__('Kayıtlı hatalı adet ({0}) yeni iş adedinden çok; hatalı adedi de yaz.', [x.hatali]));
      });
      const kume = new Set(l.map((x) => `${x.gun}|${x.vardiya}|${x.ekipman}`));
      if (kume.size !== l.length) throw new Hata(__('Aynı gün, vardiya ve ekipman dosyada iki kez var.'));
      const ozet = { okunan: l.length, ekipman: new Set(l.map((x) => x.ekipman)).size, ...(korunan ? { korunan } : {}) };
      if (dene) return { dene: true, ...ozet };
      store.gercekUretimYaz(l);
      degisti();
      return { ...ozet, yazilan: l.length };
    },
    uretimSablonu: () => csv([__('Gün'), __('Vardiya'), __('Ekipman'), __('İş adedi'), __('Hatalı'), __('Planlı süre (dk)')], []),
    /**
     * Kurumun üretim satırlarına planlı süre ve duruşu ekler: planlı süre verilmediyse vardiya takviminden (planlı bakım
     * düşülür); duruş o vardiyaya düşen kayıtlardan her okumada yeniden hesaplanır (kayıt sonradan düzeltilebilir).
     */
    *gercekUretimTamamla(satirlar) {
      const g = satirlar.filter((s) => s.kaynak === 'gercek');
      if (!g.length) return satirlar;
      const bas = Math.min(...g.map((s) => vardiyaBasi(s.gun, s.vardiya)).filter(Number.isFinite));
      if (!Number.isFinite(bas)) return satirlar.filter((s) => s.kaynak !== 'gercek');
      const an = simdi();
      const liste = ekipmanlar();
      // Ekipman → satırların vardiyaları, başlangıç sırasıyla. Kayıtlar akışla okunur; bellekte yalnız vardiya toplamları durur.
      const pencereler = new Map(), bakimlar = new Map();
      for (const s of g) {
        const vb = vardiyaBasi(s.gun, s.vardiya);
        if (!Number.isFinite(vb)) continue;
        if (!pencereler.has(s.ekipman)) pencereler.set(s.ekipman, []);
        pencereler.get(s.ekipman).push({ s, vb, vs: vardiyaSonu(s.gun, s.vardiya), ms: 0 });
      }
      for (const l of pencereler.values()) l.sort((a, b) => a.vb - b.vb);
      const say = dakikaSayaci({ bas, simdi: an });
      let ekipman = null, l = [], ilk = 0, okunan = 0;
      for (const k of store.kayitAkisi({ bas, simdi: an, ekipmanlar: [...pencereler.keys()] })) {
        if (!(++okunan % ADIM)) yield;
        if (k.ekipman !== ekipman) { ekipman = k.ekipman; l = pencereler.get(ekipman) ?? []; ilk = 0; }
        if (k.kayip === 'planli') { if (!bakimlar.has(ekipman)) bakimlar.set(ekipman, []); bakimlar.get(ekipman).push(k); continue; }
        const d = say(k);
        if (!d.durus || d.bit <= d.bas) continue;
        while (ilk < l.length && l[ilk].vs <= d.bas) ilk++; // sayılan duruşlar başlangıç sırasıyla gelir
        for (let i = ilk; i < l.length && l[i].vb < d.bit; i++) {
          const o = Math.min(l[i].vs, d.bit) - Math.max(l[i].vb, d.bas);
          if (o > 0) { l[i].ms += o; (l[i].duruslar ??= []).push(Math.max(l[i].vb, d.bas), Math.min(l[i].vs, d.bit)); }
        }
      }
      // Planlı bakım: özetle aynı işlevler (analiz.js); iki ayrı hesap birbirinden ayrılmıştı
      // Satırlar yerinde tamamlanır (veritabanından bu istek için okundu): 300 ekipmanın 90 günü 26.000 satırdır
      const tamam = new Set();
      for (const [kod, l2] of pencereler) {
        const e = liste.get(kod), araliklar = bakimAraliklari(bakimlar.get(kod) ?? [], an);
        yield;
        if (!e || !TIPLER[e.tip]) continue;
        for (const { s, vb, vs, ms: hepsi, duruslar } of l2) {
          let ms = hepsi;
          if (duruslar && araliklar.length) for (const [b, t] of ortakAraliklar(duruslar, araliklar)) ms -= t - b; // bakım sırasındaki duruş sayılmaz
          if (!(s.planli_dk >= 0)) s.planli_dk = Math.max(0, Math.round((tamVardiyaDk(e, s.gun, s.vardiya) || Math.round((vs - vb) / 60_000)) - bakimDakikasi(araliklar, vb, vs)));
          s.durus_dk = Math.min(s.planli_dk, Math.round(ms / 60_000));
          tamam.add(s);
        }
      }
      return satirlar.filter((s) => s.kaynak !== 'gercek' || tamam.has(s));
    },
  };
}

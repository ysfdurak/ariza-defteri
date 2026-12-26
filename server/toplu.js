// Toplu giriş (24 Aralık 2026): geçmiş arıza kayıtları (AD-05) ve vardiya üretimi (NB-05). İkisi de Excel'in CSV'sinden
// gelir, önce denetlenir (dene), bir satır hatalıysa hiçbiri yazılmaz. Kapı yetkiyi denetler (app.js).
import { EKIPMANLAR, ARIZA_TURLERI, DURUS_KAYIPLARI, KISILER, TIPLER, planliKod, turBul } from '../src/cekirdek/katalog.js';
import { bakimDakikasi, kayipDakikalari } from '../src/cekirdek/analiz.js';
import { tamVardiyaDk } from '../src/cekirdek/uretici.js';
import { VARDIYALAR, vardiyaBasi, vardiyaBul, vardiyaSonu } from '../src/cekirdek/vardiya.js';
import { GUN_MS, anMs, gecerliGun, gunEkle, isoTr, istanbulGunu } from '../src/cekirdek/zaman.js';
import { IceAktarmaHatasi, baslikAnahtari, tabloOku } from '../web/ice-aktarma.js';
import { csv, hucre } from './csv.js';
import { csvDenetle } from './csv-denetim.js';

/** "2026-11-24 14:05", "24.11.2026 14:05(:00)", "24/11/2026 14:05", ISO (…T14:05+03:00) → ms (Türkiye saati); olmazsa null. */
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

/** @param {{ store: object, simdi: () => number, Hata: new (m: string, o?: object) => Error, ornekVeri: () => boolean, degisti: () => void }} o */
export function topluIslemler({ store, simdi, Hata, ornekVeri, degisti }) {
  const oku = (metin, alanlar, zorunlu) => {
    if (typeof metin !== 'string' || !metin.trim()) throw new Hata(__('CSV metni gerekli.'));
    let t;
    try { t = tabloOku(metin, { ornekDenetimi: false, alanlar }); } catch (err) { if (err instanceof IceAktarmaHatasi) throw new Hata(err.message); throw err; }
    const eksik = zorunlu.filter(([a]) => t.eksik.includes(a)).map(([, ad]) => ad);
    if (eksik.length) throw new Hata(__('Başlıkta şu sütunlar eksik: {0}.', [eksik.join(', ')]));
    // Bozuk dosya sessizce okunmaz (K4): kapanmayan tırnak, kayan sütun ve atlanan satır yazmadan önce söylenir
    const denetim = csvDenetle(metin, t, Hata);
    if (!t.satirlar.length) throw new Hata(__('Dosyada başlık satırından sonra en az bir kayıt olmalı.'));
    if (t.satirlar.length !== denetim.dosyaSatiri) throw new Hata(__('Dosyada {0} veri satırı var ama {1} satır okunabildi; dosyayı denetle.', [denetim.dosyaSatiri, t.satirlar.length]), { kod: 'satir-sayisi' });
    return Object.assign(t.satirlar, { denetim });
  };
  /** Satırları tek tek çözer; hatalılar satır numarasıyla toplanır, varsa hiçbir şey yazılmaz. */
  const coz = (satirlar, fn) => {
    const sonuc = [], hatalar = [];
    for (const { satir, kayit } of satirlar) {
      try { sonuc.push(fn(kayit)); } catch (err) { if (!(err instanceof Hata)) throw err; hatalar.push(__('{0}. satır: {1}', [satir, err.message])); }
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
    const uretilen = adet(g.uretilen), hatali = adet(g.hatali) ?? 0, planli = adet(g.planli_dk);
    if (uretilen == null || Number.isNaN(uretilen) || Number.isNaN(hatali)) throw new Hata(__('İş adedi ve hatalı, ayraçsız tam sayı olmalı (ör. 1200).'));
    if (hatali > uretilen) throw new Hata(__('Hatalı adet, iş adedinden çok olamaz.'));
    if (planli != null && !(planli >= 0 && planli <= 1440)) throw new Hata(__('Planlı süre 0–1440 dakika olmalı.'));
    return { gun, vardiya, ekipman: e.kod, uretilen, hatali, planli_dk: planli };
  };

  return {
    /**
     * Geçmiş arıza ve planlı bakım kayıtları (kapanmış). 7 gün sınırı yoktur: kurum yıllardır Excel'de tuttuğu arızayla
     * başlar. Aynı ekipman, tür ve başlangıçtan kayıt varsa atlanır ve sayısı söylenir (dosya ikinci kez alınabilir).
     */
    gecmisCsvIce(metin, { dene = false, uygulama = 'yonetici' } = {}) {
      if (ornekVeri()) throw new Hata(__('Örnek veri açıkken geçmiş kayıt alınmaz: gerçek kayıtlar örnek kayıtlarla karışırdı.'), { kod: 'ornek' });
      const satirlar = oku(metin, GECMIS, [['ekipman', __('Ekipman')], ['tur', __('Arıza türü')], ['baslangic', __('Başlangıç')], ['bitis', __('Bitiş')]]);
      const an = simdi(), liste = ekipmanlar();
      const sade = baslikAnahtari;
      const kisi = new Map(KISILER.flatMap((k) => [[k.kod, k.kod], [sade(k.ad), k.kod]]));
      const turler = new Map(ARIZA_TURLERI.flatMap((t) => [[`${t.tip}|${t.kod}`, t], [`${t.tip}|${sade(t.ad)}`, t]]));
      const kisiCoz = (v, ad) => {
        const t = String(v ?? '').trim();
        if (!t) return null;
        const k = kisi.get(t) ?? kisi.get(sade(t));
        if (!k) throw new Hata(__('{0} tanınmıyor: {1} (kişiyi Tanımlar\'a ekle ya da hücreyi boş bırak).', [ad, t.slice(0, 40)]));
        return k;
      };
      const kisa = (v, ad) => { const t = String(v ?? '').replace(/[\u0000-\u001f\u007f]+/g, ' ').trim(); if (t.length > 300) throw new Hata(__('{0} en fazla {1} karakter olabilir.', [ad, 300])); return t || null; };
      const kayitlar = coz(satirlar, (g) => {
        const e = liste.get(String(g.ekipman ?? '').trim());
        if (!e) throw new Hata(__('Ekipman kodu tanınmıyor: {0}', [String(g.ekipman ?? '').slice(0, 20) || '–']));
        const tm = String(g.tur ?? '').trim();
        const planli = tm === planliKod(e.tip) || ['planli_bakim', 'planned_maintenance'].includes(sade(tm));
        const t = planli ? turBul(planliKod(e.tip)) : turler.get(`${e.tip}|${tm}`) ?? turler.get(`${e.tip}|${sade(tm)}`);
        if (!t) throw new Hata(__('Arıza türü bu ekipman tipinde yok: {0}', [tm.slice(0, 40) || '–']));
        const bas = zamanMetni(g.baslangic), bit = zamanMetni(g.bitis);
        if (bas == null) throw new Hata(__('Başlangıç "24.11.2026 14:05" ya da "2026-11-24 14:05" biçiminde olmalı.'));
        if (bit == null) throw new Hata(__('Bitiş "24.11.2026 14:05" ya da "2026-11-24 14:05" biçiminde olmalı; süren arıza buradan alınmaz.'));
        if (bit < bas) throw new Hata(__('Bitiş, başlangıçtan önce olamaz.'));
        if (bit > an) throw new Hata(__('{0} gelecekte olamaz.', [__('Bitiş')]));
        if (bit - bas > 60 * GUN_MS) throw new Hata(__('Duruş 60 günden uzun görünüyor; tarihleri denetle.'));
        const gun = istanbulGunu(bas);
        if (e.devreye && gun < e.devreye) throw new Hata(__('Kayıt, {0} devreye alınmadan ({1}) önce; tarihi Tanımlar\'da düzelt.', [e.kod, e.devreye]));
        return { gun, ekipman: e.kod, tur: planli ? planliKod(e.tip) : t.kod, kayip: t.kayip, onem: t.onem, vardiya: vardiyaBul(bas).no, baslangic: bas, bitis: bit, sure_dk: Math.max(1, Math.round((bit - bas) / 60_000)),
          bildiren: kisiCoz(g.bildiren, __('Bildiren')), cozen: kisiCoz(g.cozen, __('Çözen')), islem: kisa(g.islem, __('Yapılan işlem')) ?? __('Geçmiş kayıt'), aciklama: kisa(g.aciklama, __('Açıklama')), yazan: uygulama, kapatan: uygulama };
      });
      const var1 = store.gercekAnahtarlari();
      const yeni = kayitlar.filter((k) => { const a = `${k.ekipman}|${k.tur}|${k.baslangic}`; if (var1.has(a)) return false; var1.add(a); return true; });
      // okunan = dosyadaki veri satırı (dosyaSatiri); atlanan: daha önce alınmış (aynı ekipman, tür, başlangıç) kayıtlar
      const ozet = { dosyaSatiri: satirlar.denetim.dosyaSatiri, uyarilar: satirlar.denetim.uyarilar, okunan: kayitlar.length, yeni: yeni.length, atlanan: kayitlar.length - yeni.length, planliBakim: yeni.filter((k) => k.kayip === 'planli').length,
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
     */
    *kayitCsvParcalari(parcaOku, { kisiler, parca = 5000 }) {
      const en = globalThis.I18N_DIL?.() === 'en', ayrac = en ? ',' : ';';
      const yaz = (satirlar) => satirlar.map((r) => r.map((v) => hucre(v, en)).join(ayrac) + '\r\n').join('');
      yield '\uFEFF' + yaz([this.kayitCsvBasliklari()]);
      let sonra = null;
      for (;;) {
        const l = parcaOku(sonra, parca);
        if (l.length) yield yaz(l.map((k) => this.kayitCsvSatiri(k, { kisiler })));
        if (l.length < parca) return;
        sonra = { baslangic: l[l.length - 1].baslangic, id: l[l.length - 1].id };
      }
    },

    // --- Vardiya üretimi (NB-05): OEE'nin iş adedi. Kurumda üretici kapalıdır; sayı WMS'ten CSV ya da API ile gelir. ---
    uretimCsvIce(metin, { dene = false } = {}) {
      const satirlar = oku(metin, URETIM, [['gun', __('Gün')], ['vardiya', __('Vardiya')], ['ekipman', __('Ekipman')], ['uretilen', __('İş adedi')]]);
      return { ...this.uretimYaz(satirlar, { dene }), dosyaSatiri: satirlar.denetim.dosyaSatiri, uyarilar: satirlar.denetim.uyarilar };
    },
    /** satirlar: [{ satir, kayit }] (CSV) ya da düz nesneler (API). */
    uretimYaz(satirlar, { dene = false } = {}) {
      if (ornekVeri()) throw new Hata(__('Örnek veri açıkken üretim yazılmaz: örnek üretimle karışırdı.'), { kod: 'ornek' });
      if (!Array.isArray(satirlar) || !satirlar.length) throw new Hata(__('En az bir kayıt gerekli.'));
      if (satirlar.length > 20_000) throw new Hata(__('Bir seferde en çok {0} satır yazılır; dosyayı böl.', [20_000]));
      const l = coz(satirlar.map((x, i) => (x && typeof x === 'object' && 'kayit' in x ? x : { satir: i + 1, kayit: x ?? {} })), uretimSatiri(ekipmanlar(), istanbulGunu(simdi()), simdi()));
      const kume = new Set(l.map((x) => `${x.gun}|${x.vardiya}|${x.ekipman}`));
      if (kume.size !== l.length) throw new Hata(__('Aynı gün, vardiya ve ekipman dosyada iki kez var.'));
      const ozet = { okunan: l.length, ekipman: new Set(l.map((x) => x.ekipman)).size };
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
    gercekUretimTamamla(satirlar) {
      const g = satirlar.filter((s) => s.kaynak === 'gercek');
      if (!g.length) return satirlar;
      const bas = Math.min(...g.map((s) => vardiyaBasi(s.gun, s.vardiya)).filter(Number.isFinite));
      if (!Number.isFinite(bas)) return satirlar.filter((s) => s.kaynak !== 'gercek');
      const an = simdi();
      const kayit = [...store.kayitlar({ bas, simdi: an }), ...store.kayitlar({ bit: bas, bitisSonra: bas, simdi: an })];
      const liste = ekipmanlar(), parca = new Map();
      const ekle = (kod, b, s, alan) => { if (s > b) { if (!parca.has(kod)) parca.set(kod, []); parca.get(kod).push({ b, s, alan }); } };
      for (const [k, d] of kayipDakikalari(kayit, { bas, simdi: an })) if (DURUS_KAYIPLARI.has(k.kayip)) ekle(k.ekipman, d.bas, d.bit, 'durus');
      // Planlı bakım: özetle aynı işlev (analiz.js bakimDakikasi); iki ayrı hesap birbirinden ayrılmıştı
      const bakimlar = new Map();
      for (const k of kayit) if (k.kayip === 'planli') { if (!bakimlar.has(k.ekipman)) bakimlar.set(k.ekipman, []); bakimlar.get(k.ekipman).push(k); }
      return satirlar.map((s) => {
        if (s.kaynak !== 'gercek') return s;
        const vb = vardiyaBasi(s.gun, s.vardiya), vs = vardiyaSonu(s.gun, s.vardiya), e = liste.get(s.ekipman);
        if (!e || !TIPLER[e.tip] || !Number.isFinite(vb)) return null;
        const top = { durus: 0, bakim: bakimDakikasi(bakimlar.get(s.ekipman) ?? [], vb, vs, an) };
        for (const p of parca.get(s.ekipman) ?? []) { const o = Math.min(vs, p.s) - Math.max(vb, p.b); if (o > 0) top[p.alan] += o / 60_000; }
        const planli = s.planli_dk >= 0 ? s.planli_dk : Math.max(0, Math.round((tamVardiyaDk(e, s.gun, s.vardiya) || Math.round((vs - vb) / 60_000)) - top.bakim));
        return { ...s, planli_dk: planli, durus_dk: Math.min(planli, Math.round(top.durus)) };
      }).filter(Boolean);
    },
  };
}

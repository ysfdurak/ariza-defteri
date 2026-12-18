// Göstergeler servis katmanından, sabit saatte ve elle girilmiş kayıtla denetlenir (çok gözlü tarama, 17 Aralık 2026).
// Saat her testte verilir; testler günün her saatinde aynı sonucu verir.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { dilde } from '../server/i18n.js';
import { openStore } from '../server/store.js';
import { servisOlustur } from '../server/servis.js';
import { uretimiTamamla } from '../server/zamanlayici.js';
import { EKIPMANLAR, TIPLER } from '../src/cekirdek/katalog.js';
import { gunuUret } from '../src/cekirdek/uretici.js';
import { anMs, gunEkle } from '../src/cekirdek/zaman.js';

const bosDepo = () => openStore(join(mkdtempSync(join(tmpdir(), 'ariza-gosterge-')), 'test.db'));
const DK = 60_000;

/** Saati ayarlanabilen servis. uret: kaç günlük sentetik geçmiş (null: yalnız elle eklenen kayıtlar). */
function kur(an, uret = null, { kurulum = gunEkle(new Date(an + 3 * 3600e3).toISOString().slice(0, 10), -400) } = {}) {
  const store = bosDepo();
  // Kurum kurulumu bu testlerde eskidir (verinin başladığı gün); yeni kurulumun ilk günleri ayrı sınanır
  if (kurulum) store.veriBaslangici(kurulum);
  let simdi = an;
  if (uret != null) uretimiTamamla({ store, simdi, gecmisGun: uret });
  const servis = servisOlustur({ store, simdi: () => simdi });
  /** Kayıt ekler; bitis verilirse kapatır. */
  const ekle = (ekipman, tur, kayip, bas, bitis = null) => {
    const gun = new Date(bas + 3 * 3600e3).toISOString().slice(0, 10);
    const saat = new Date(bas + 3 * 3600e3).getUTCHours();
    const id = store.gercekEkle({ gun, ekipman, tur, kayip, vardiya: saat < 8 ? 3 : saat < 16 ? 1 : 2, baslangic: bas, onem: 'orta' }, bas);
    if (bitis) store.gercekKapat(id, { bitis, cozen: 'K-SAYDIN', islem: 'x' });
    return id;
  };
  const satir = (kod, gun) => servis.ozet({ gun }).ekipmanlar.find((e) => e.kod === kod);
  return { store, servis, ekle, satir, saat: (ms) => { simdi = ms; } };
}

test('süren arıza şu ana kadar duruş sayılır; MTTR\'ye girmez', () => {
  const { ekle, satir, servis, saat } = kur(anMs('2026-12-11', 14));
  ekle('RT-03', 'RT-HID', 'ariza', anMs('2026-12-11', 12, 8));
  const e = satir('RT-03', 1);
  assert.deepEqual([e.arizaSayisi, e.acik, e.durusDk, e.mttrDk], [1, 1, 112, null]);
  assert.ok(e.kullanilabilirlik < 0.95, `makine dururken %${e.kullanilabilirlik * 100}`);
  assert.equal(servis.pano().son24.durusDk, 112);
  saat(anMs('2026-12-11', 15));
  assert.equal(satir('RT-03', 1).durusDk, 172, 'açık kaldıkça artar');
});

test('planlı süre /v1/uretim ile aynı; MTBF ve kullanılabilirlik ona göre', () => {
  // Vardiya bitişinde (16:00) süren vardiya yoktur: iki uç birebir tutmalı
  const { servis } = kur(anMs('2026-12-10', 16), 40);
  const planli = {};
  for (const r of servis.uretim({ gun: 30 }).satirlar) planli[r.ekipman] = (planli[r.ekipman] || 0) + r.planli_dk;
  for (const e of servis.ozet({ gun: 30 }).ekipmanlar) {
    assert.equal(e.planliDk, planli[e.kod], e.kod);
    if (e.arizaSayisi) assert.equal(e.mtbfSaat, Math.round((planli[e.kod] - e.planliSuredeDurusDk) / 60 / e.arizaSayisi * 10) / 10, e.kod);
  }
});

test('henüz yaşanmamış saat çalışma süresi sayılmaz', () => {
  const { satir, saat } = kur(anMs('2026-12-11', 0, 30));
  const gece = satir('RT-03', 1).planliDk;
  assert.ok(gece > 0 && gece <= 30, `00:30'da planlı süre ${gece} dk`);
  let onceki = gece;
  for (const s of [4, 9, 14, 21]) {
    saat(anMs('2026-12-11', s));
    const p = satir('RT-03', 1).planliDk;
    assert.ok(p > onceki && p <= s * 60, `${s}:00 → ${p}`);
    onceki = p;
  }
});

test('gece yarısını aşan arıza yeni günde de açık; duruşu döneme düşen dakika kadar', () => {
  const { ekle, satir, servis } = kur(anMs('2026-12-12', 0, 30));
  ekle('RT-03', 'RT-HID', 'ariza', anMs('2026-12-11', 22, 53));
  ekle('FL-01', 'FL-HID', 'ariza', anMs('2026-12-11', 23, 30), anMs('2026-12-12', 0, 10)); // önceki gün başladı, bugün bitti
  const e = satir('RT-03', 1);
  assert.deepEqual([e.arizaSayisi, e.acik, e.durusDk], [0, 1, 30]);
  assert.equal(e.kullanilabilirlik, 0, 'bugün hiç çalışmadı');
  assert.equal(satir('RT-03', 2).durusDk, 97);
  assert.equal(satir('FL-01', 1).durusDk, 10);
  assert.equal(servis.pano().acik, 1);
});

test('çok eski açık kayıt ne özetten ne açık listesinden düşer', () => {
  const { ekle, satir, servis } = kur(anMs('2026-12-12', 10));
  ekle('SR-01', 'SR-PLC', 'ariza', anMs('2025-11-01', 10));
  assert.equal(satir('SR-01', 30).acik, 1);
  assert.equal(satir('SR-01', 30).kullanilabilirlik, 0);
  assert.equal(servis.pano().acik, 1);
  assert.equal(servis.arizalar({ acik: '1' }).kayitlar.length, 1, 'dönem verilmezse bütün açıklar');
  assert.equal(servis.arizalar({ acik: '1', gun: '7' }).kayitlar.length, 0, 'dönem verilirse ona uyar');
});

test('kesilen liste belli olur: toplam, limit, devamiVar', () => {
  const { servis } = kur(anMs('2026-12-11', 14), 200);
  const a = servis.arizalar({ gun: '180' });
  const hepsi = servis.arizalar({ gun: '180', limit: '2000' });
  assert.equal(a.kayitlar.length, 200);
  assert.ok(hepsi.kayitlar.length > 200, 'deneme verisi sınırı aşmalı');
  assert.deepEqual([a.toplam, a.limit, a.devamiVar], [hepsi.kayitlar.length, 200, true]);
  assert.deepEqual([hepsi.toplam, hepsi.devamiVar], [hepsi.kayitlar.length, false]);
});

test('24 saat kartı arızayı küçük duruştan ayırır', () => {
  const { ekle, servis } = kur(anMs('2026-12-12', 11, 30));
  ekle('RT-03', 'RT-HID', 'ariza', anMs('2026-12-12', 8), anMs('2026-12-12', 9));
  ekle('KV-01', 'KV-SIK', 'kucuk_durus', anMs('2026-12-12', 8), anMs('2026-12-12', 8, 6));
  ekle('ST-01', 'ST-FLM', 'kucuk_durus', anMs('2026-12-10', 8), anMs('2026-12-10', 8, 4));
  const p = servis.pano();
  assert.deepEqual([p.son24.adet, p.son24.ariza, p.son24.digerKayip, p.son24.durusDk], [2, 1, 1, 66]);
  assert.deepEqual([p.son7.ariza, p.son7.digerKayip, p.son7.durusDk], [1, 2, 70]);
});

test('Pareto\'nun duruş satırları ekipman tablosunun duruş toplamını verir', () => {
  const { servis } = kur(anMs('2026-12-12', 11, 30), 200);
  for (const gun of [1, 7, 30, 180]) {
    const o = servis.ozet({ gun });
    const tablo = o.ekipmanlar.reduce((t, e) => t + e.durusDk, 0);
    assert.equal(o.pareto.filter((s) => s.durus).reduce((t, s) => t + s.durusDk, 0), tablo, `${gun} gün`);
    assert.equal(o.pareto.reduce((t, s) => t + s.durusDk, 0), o.kayiplar.reduce((t, s) => t + s.durusDk, 0), `${gun} gün, 6 büyük kayıp`);
  }
  assert.ok(servis.ozet({ gun: 180 }).pareto.some((s) => !s.durus), 'duruş olmayan kayıp da listede, işaretli');
});

test('çakışan iki arıza makineyi iki kez durdurmaz', () => {
  const { ekle, satir } = kur(anMs('2026-11-13', 22));
  ekle('RT-03', 'RT-HID', 'ariza', anMs('2026-11-13', 14, 11), anMs('2026-11-13', 19, 44));
  ekle('RT-03', 'RT-HID', 'ariza', anMs('2026-11-13', 19, 27), anMs('2026-11-13', 20, 34));
  ekle('RT-03', 'RT-SNS', 'kucuk_durus', anMs('2026-11-13', 15), anMs('2026-11-13', 15, 20)); // ilkinin içinde
  const e = satir('RT-03', 1);
  assert.equal(e.durusDk, 383);
  // 18 Aralık 2026 kararı: aynı türden çakışan ikinci kayıt aynı arızadır (çift bildirim); bir arıza, 14:11–20:34 onarım.
  // Önceden iki arıza sayılıyor, MTTR (333 + 67) / 2 = 200 çıkıyordu.
  assert.equal(e.arizaSayisi, 1);
  assert.equal(e.mttrDk, 383, 'çakışan aynı tür kayıt tek arıza: ilk başlangıçtan son bitişe');
});

test('süren planlı bakım açık arıza sayılmaz, "bakımda" görünür', () => {
  const { ekle, satir, servis } = kur(anMs('2026-12-16', 12));
  ekle('FL-04', 'FL-PLN', 'planli', anMs('2026-12-16', 9, 59));
  const e = satir('FL-04', 1);
  assert.deepEqual([e.acik, e.bakimda, e.durusDk], [0, true, 0]);
  const p = servis.pano();
  assert.deepEqual([p.acik, p.bakimda], [0, 1]);
});

test('bakım bitmeden yapılmış sayılmaz; sayaç bakımın bitişinden başlar ve geçen süreyi aşmaz', () => {
  // Üreticinin verisinden bir bakım günü bul (gün sabit değil, desen sabit)
  let bakim;
  for (let i = 0; !bakim; i++) bakim = gunuUret(gunEkle('2026-12-10', i)).find((k) => k.kayip === 'planli');
  const { satir, saat, servis } = kur(bakim.baslangic - 60 * DK, 70);
  const b = () => satir(bakim.ekipman, 30).bakim;
  for (const an of [bakim.baslangic - 60 * DK, bakim.baslangic + DK, bakim.bitis - DK]) {
    saat(an);
    assert.ok(b().sonBakim < bakim.gun, `bitmeden sonBakim ${b().sonBakim}`);
    assert.ok(b().sonrakiPlan <= bakim.gun);
  }
  for (const saatSonra of [0, 2, 10, 30]) {
    saat(bakim.bitis + saatSonra * 60 * DK);
    assert.equal(b().sonBakim, bakim.gun);
    assert.ok(b().bakimdanBeriSaat <= saatSonra, `${saatSonra} saat sonra sayaç ${b().bakimdanBeriSaat}`);
    assert.equal(servis.ekipmanlar().find((e) => e.kod === bakim.ekipman).bakim.bakimdanBeriSaat, b().bakimdanBeriSaat);
  }
  assert.ok(b().bakimdanBeriSaat > 5, 'sayaç ilerler');
});

test('bakım gecikmesi en az bir gündür ("0 gün gecikmede" yazılmaz)', () => {
  const { servis, saat } = kur(anMs('2026-11-30', 8), 60);
  for (let i = 0; i < 60; i++) {
    saat(anMs(gunEkle('2026-10-01', i), 8));
    for (const e of servis.ekipmanlar()) assert.equal(e.bakim.gecikmede, e.bakim.gecikmeGun > 0, `${e.kod} +${i}`);
  }
});

test('ozet tip ve ekipman süzgecini uygular; tanınmayan parametre ve değer 400', () => {
  const { servis } = kur(anMs('2026-12-11', 14), 30);
  const s = servis.ozet({ gun: '30', tip: 'sorter' });
  assert.deepEqual(s.ekipmanlar.map((e) => e.kod), ['SR-01']);
  assert.ok(s.pareto.every((p) => p.kod.startsWith('SR-')));
  assert.equal(s.kayiplar.reduce((t, x) => t + x.durusDk, 0), s.pareto.reduce((t, x) => t + x.durusDk, 0));
  assert.deepEqual(servis.ozet({ ekipman: 'RT-03' }).ekipmanlar.map((e) => e.kod), ['RT-03']);
  assert.equal(servis.ozet({ tip: 'forklift' }).ekipmanlar.length, EKIPMANLAR.filter((e) => e.tip === 'forklift').length);
  const hata = (fn) => assert.throws(fn, (e) => e.durum === 400);
  for (const tip of ['YOK', 'toString']) hata(() => servis.ozet({ tip }));
  hata(() => servis.ozet({ ekipman: 'YOK' }));
  hata(() => servis.ozet({ ekipmn: 'RT-03' }));
  hata(() => servis.disaOzet({ tip: 'YOK' }));
  for (const acik of ['0', '2', 'abc']) hata(() => servis.arizalar({ acik }));
  hata(() => servis.arizalar({ kayip: 'ariza' }));
  for (const uc of ['cozenler', 'bulgular', 'uretim']) hata(() => servis[uc]({ tip: 'sorter' }));
  // Nabız ve Nabız Analiz'in gönderdiği parametreler ile dil seçimi geçer
  servis.arizalar({ gun: '90', limit: '2000', tur: 'RT-HID' });
  servis.arizalar({ gun: '30', limit: '5', ekipman: 'RT-03', lang: 'en' });
  servis.uretim({ gun: '30', ekipman: 'RT-03' });
});

test('az onarımda risk etiketi yerine veriAz', () => {
  const { ekle, servis } = kur(anMs('2026-12-11', 14));
  const son = () => servis.cozenler({ gun: '30' }).tipler[0];
  for (let i = 0; i < 4; i++) ekle('FL-01', 'FL-HID', 'ariza', anMs('2026-12-10', 8 + i), anMs('2026-12-10', 8 + i, 30));
  assert.deepEqual([son().toplam, son().veriAz], [4, true]);
  ekle('FL-01', 'FL-HID', 'ariza', anMs('2026-12-10', 15), anMs('2026-12-10', 15, 30));
  assert.deepEqual([son().toplam, son().veriAz], [5, false]);
});

test('duruş varken %100 yazılmaz; duruşu olmayan ekipman %100 kalır', () => {
  const { ekle, satir } = kur(anMs('2026-12-11', 14));
  ekle('KV-02', 'KV-BNT', 'kucuk_durus', anMs('2026-12-09', 9), anMs('2026-12-09', 9, 3));
  assert.equal(satir('KV-02', 30).kullanilabilirlik, 0.999);
  assert.equal(satir('KV-03', 30).kullanilabilirlik, 1);
});

test('çalışmadığı vardiyada duran ekipmanın planlı süresi kaybolmaz', () => {
  const { ekle, satir } = kur(anMs('2026-12-11', 8));
  assert.ok(!TIPLER.sorter.vardiyalar.includes(3));
  ekle('SR-01', 'SR-PLC', 'ariza', anMs('2026-12-11', 2), anMs('2026-12-11', 5));
  const e = satir('SR-01', 2);
  assert.deepEqual([e.durusDk, e.planliSuredeDurusDk, e.kullanilabilirlik], [180, 0, 1]);
});

test('eşit adette "en sık" seçilmez', () => {
  const { ekle, satir, servis } = kur(anMs('2026-12-11', 14));
  ekle('FL-06', 'FL-SNS', 'kucuk_durus', anMs('2026-12-09', 9), anMs('2026-12-09', 10));
  assert.equal(satir('FL-06', 30).enSikTur.esit, false);
  ekle('FL-06', 'FL-CAT', 'kalite', anMs('2026-12-10', 9), anMs('2026-12-10', 10));
  assert.equal(satir('FL-06', 30).enSikTur.esit, true);
  const o = servis.disaOzet({ gun: '30' });
  assert.equal(o.satirlar.find((s) => s[0] === 'FL-06')[o.basliklar.indexOf('En sık kayıt')], '');
});

test('bulgu cümlesi: tarih GG.AA.YYYY; pano önbelleği dilleri karıştırmaz', () => {
  // ST-02'nin bakımı 15 Aralık'ta planlıydı, 17'sinde hâlâ yapılmamıştı
  const { servis } = kur(anMs('2026-12-17', 1, 30), 180);
  const metinler = (dil) => dilde(dil, () => servis.pano()).bulgular180.map((b) => b.metin).join('\n');
  const en = metinler('en');
  const tr = metinler('tr'); // aynı dakikada, İngilizceden sonra
  assert.match(en, /days overdue/);
  assert.match(tr, /gündür gecikmede \(plan: 15\.12\.2026\)/);
  assert.doesNotMatch(tr, /\d{4}-\d{2}-\d{2}/);
});

// --- Yeniden denetim (17 Aralık 2026) ------------------------------------------------------------
test('üretim verisi olmayan kurulumda (SENTETIK=false) planlı süre demo üreticisinden gelmez, varsayım olduğu yazılır', () => {
  const { ekle, satir, servis } = kur(anMs('2026-12-16', 12));
  ekle('FL-02', 'FL-HID', 'ariza', anMs('2026-12-16', 9), anMs('2026-12-16', 10));
  const e = satir('FL-02', 30);
  assert.equal(e.planliDk, (29 * 24 + 12) * 60, '3 vardiya × 8 saat; kullanımın rastgele oynaması karışmaz');
  assert.equal(e.planliKaynak, 'varsayim');
  assert.equal(e.mtbfSaat, 29 * 24 + 12 - 1);
  assert.equal(satir('SR-01', 30).planliDk, (29 * 16 + 4) * 60, 'sorter 2 vardiya');
  assert.equal(e.bakim.periyotSaat, 30 * 24);
  // Bakım takvimi de demonun: kayıt yokken uydurma son bakım, plan ve gecikme uyarısı olmaz
  for (const x of servis.ozet({ gun: 30 }).ekipmanlar) assert.deepEqual([x.bakim.sonBakim, x.bakim.sonrakiPlan, x.bakim.gecikmede, x.bakim.bakimdanBeriSaat], [null, null, false, null], x.kod);
  const p = servis.pano();
  assert.equal(p.bulgular180.filter((b) => b.tur === 'geciken_bakim').length, 0);
  assert.equal(p.durum.ornekVeri, false);
});

test('veriden uzun dönemde planlı süre yine /v1/uretim ile aynı', () => {
  const { servis } = kur(anMs('2026-12-10', 16), 40);
  const toplam = servis.uretim({ gun: 365 }).satirlar.filter((r) => r.ekipman === 'FL-02').reduce((t, r) => t + r.planli_dk, 0);
  const e = servis.ozet({ gun: 365 }).ekipmanlar.find((x) => x.kod === 'FL-02');
  assert.deepEqual([e.planliDk, e.planliKaynak], [toplam, 'uretim']);
});

test('bakım sürerken "gecikmede" denmez: tablo, bulgu, CSV', () => {
  const { satir, servis, saat } = kur(anMs('2026-12-13', 9), 200);
  const uyari = () => servis.bulgular().bulgular.filter((b) => b.tur === 'geciken_bakim' && b.ekipman === 'FL-05').length;
  assert.deepEqual([satir('FL-05', 30).bakim.gecikmede, uyari()], [true, 1], 'bakımdan önce gecikmede');
  saat(anMs('2026-12-13', 10, 40));
  const e = satir('FL-05', 30);
  assert.deepEqual([e.bakimda, e.bakim.gecikmede, e.bakim.gecikmeGun, uyari()], [true, false, 0, 0]);
  const o = servis.disaOzet({ gun: '30' });
  const hucre = (ad) => o.satirlar.find((s) => s[0] === 'FL-05')[o.basliklar.indexOf(ad)];
  assert.deepEqual([hucre('Bakım gecikmede'), hucre('Şu an bakımda')], ['hayır', 'evet']);
});

test('gerçek planlı bakım kapatılınca son bakım, plan ve gecikme güncellenir', () => {
  const { ekle, satir, servis, store, saat } = kur(anMs('2026-12-10', 7), 200);
  assert.equal(satir('FL-05', 30).bakim.gecikmeGun, 11);
  const id = ekle('FL-05', 'FL-PLN', 'planli', anMs('2026-12-10', 8));
  saat(anMs('2026-12-10', 9));
  assert.deepEqual([satir('FL-05', 30).bakim.sonBakim, satir('FL-05', 30).bakim.gecikmede], ['2026-10-30', false], 'sürüyor');
  store.gercekKapat(id, { bitis: anMs('2026-12-10', 9, 30), cozen: 'K-SAYDIN', islem: 'Periyodik bakım yapıldı' });
  saat(anMs('2026-12-10', 12));
  const b = satir('FL-05', 30).bakim;
  assert.deepEqual([b.sonBakim, b.sonrakiPlan, b.gecikmede, b.gecikmeGun], ['2026-12-10', '2027-01-09', false, 0]);
  assert.ok(b.bakimdanBeriSaat <= 3);
  assert.ok(!servis.bulgular().bulgular.some((x) => x.tur === 'geciken_bakim' && x.ekipman === 'FL-05'));
  uretimiTamamla({ store, simdi: anMs('2026-12-14', 12), gecmisGun: 5 }); // sunucu bunu saat başı yapar
  saat(anMs('2026-12-14', 12)); // üreticinin 13 Aralık bakımı daha yeni: son bakım o olur
  assert.equal(satir('FL-05', 30).bakim.sonBakim, '2026-12-13');
});

test('kurumda bakım takvimi gerçek bakım kaydından yürür', () => {
  const { ekle, satir, saat } = kur(anMs('2026-12-16', 12));
  ekle('FL-01', 'FL-PLN', 'planli', anMs('2026-08-01', 8), anMs('2026-08-01', 10)); // 120 günden eski
  ekle('FL-02', 'FL-PLN', 'planli', anMs('2026-12-01', 8), anMs('2026-12-01', 10));
  const b = (kod) => { const x = satir(kod, 7).bakim; return [x.sonBakim, x.sonrakiPlan, x.gecikmeGun]; };
  assert.deepEqual(b('FL-01'), ['2026-08-01', '2026-08-31', 107]);
  assert.deepEqual(b('FL-02'), ['2026-12-01', '2026-12-31', 0]);
  saat(anMs('2027-01-02', 12));
  assert.deepEqual(b('FL-02'), ['2026-12-01', '2026-12-31', 2]);
});

test('parametresi olmayan uçlar da tanımadığını reddeder; ters ve geçersiz dönem 400', () => {
  const { servis } = kur(anMs('2026-12-11', 14), 5);
  const hata = (fn) => assert.throws(fn, (e) => e.durum === 400);
  for (const uc of ['ekipmanlar', 'pano', 'durum', 'anaVeriler']) { hata(() => servis[uc]({ tipp: 'sorter' })); servis[uc]({ lang: 'en' }); servis[uc](); }
  hata(() => servis.ariza('S-20261211-001', { x: '1' }));
  hata(() => servis.arizalar({ gun: 'abc', bas: '2026-12-01' }));
  hata(() => servis.arizalar({ bas: '2026-12-05', bit: '2026-12-01' }));
});

test('o dakika başlayan tek kayıt: Pareto payı null değil', () => {
  const { ekle, servis } = kur(anMs('2026-12-11', 14));
  ekle('FL-01', 'FL-HID', 'ariza', anMs('2026-12-11', 14));
  const [p] = servis.ozet({ gun: 1 }).pareto;
  assert.deepEqual([p.adet, p.durusDk, p.pay, p.kumulatif], [1, 0, 0, 0]);
});

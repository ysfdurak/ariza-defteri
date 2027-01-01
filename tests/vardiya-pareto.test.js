// 1 Ocak 2027: (1) vardiya süzgecinde önceki vardiyada başlayıp süren arıza öteki vardiyalarda hiç görünmüyordu (duruş 0, %100);
// (2) pano Pareto'su adet görünümünde süreye göre ilk 15 türü gösterip yüzdeyi yalnız onlara bölüyordu.
import test from 'node:test';
import assert from 'node:assert/strict';
import { openStore } from '../server/store.js';
import { servisOlustur } from '../server/servis.js';
import * as analiz from '../src/cekirdek/analiz.js';
import { takvimKur, vardiyaBul } from '../src/cekirdek/vardiya.js';
import { anMs, istanbulGunu } from '../src/cekirdek/zaman.js';

const DK = 60_000;
function kur(t, simdi) {
  const store = openStore(':memory:');
  t.after(() => { store.close(); takvimKur(); });
  const servis = servisOlustur({ store, simdi: () => simdi });
  const ekle = (ekipman, tur, baslangic, bitis = null, kayip = 'ariza') => store.gecmisEkle([{ gun: istanbulGunu(baslangic), ekipman, tur, kayip, onem: 'orta', vardiya: vardiyaBul(baslangic).no, baslangic, bitis, sure_dk: bitis == null ? null : Math.max(1, Math.round((bitis - baslangic) / DK)), islem: 'x' }], simdi);
  return { store, servis, ekle };
}
const satir = (o, kod) => o.ekipmanlar.find((e) => e.kod === kod);

test('bütün gün duran ekipman her vardiyada durmuş görünür; arıza yalnız başladığı vardiyada sayılır', (t) => {
  const { servis } = kur(t, anMs('2026-01-02', 10));
  const g = { bas: '2026-01-01', bit: '2026-01-01' };
  servis.arizaBildir({ ekipman: 'RT-01', tur: 'RT-HID', baslangic: '2025-12-31T23:30:00+03:00' });
  for (const vardiya of ['1', '2', '3']) {
    const e = satir(servis.ozet({ ...g, vardiya }), 'RT-01');
    assert.deepEqual([e.durusDk, e.planliDk, e.planliSuredeDurusDk, e.kullanilabilirlik, e.arizaSayisi], [480, 480, 480, 0, 0], `${vardiya}. vardiya`);
  }
  const gun31 = { bas: '2025-12-31', bit: '2026-01-01' };
  const say = (q) => servis.pano({ ...gun31, ...q }).kartlar;
  assert.deepEqual(['1', '2', '3'].map((vardiya) => say({ vardiya }).ariza), [0, 1, 0]);
  assert.deepEqual(['1', '2', '3'].map((vardiya) => say({ vardiya }).durusDk), [480, 30 + 480, 480]);
  assert.deepEqual(['1', '2', '3'].map((vardiya) => say({ vardiya }).baskaVardiyadanDk), [480, 0, 480]);
  assert.deepEqual([say({}).ariza, say({}).durusDk, say({}).baskaVardiyadanDk], [1, 30 + 1440, 0]);
});

test('süren arıza ve bakım, sürdüğü her vardiyanın kartında, listesinde, tablosunda ve CSV\'sinde; henüz gelmediği vardiyada değil', (t) => {
  const { servis } = kur(t, anMs('2026-01-02', 10));
  servis.arizaBildir({ ekipman: 'RT-01', tur: 'RT-HID', baslangic: '2025-12-31T23:30:00+03:00' });
  servis.arizaBildir({ ekipman: 'FL-01', tur: 'FL-HID', baslangic: '2026-01-02T08:30:00+03:00' });
  servis.arizaBildir({ ekipman: 'FL-02', tur: 'FL-PLN', baslangic: '2026-01-02T07:00:00+03:00' });
  const oku = (q) => {
    const p = servis.pano({ donem: '24s', ...q }), csv = servis.disaOzet({ donem: '24s', ...q });
    const c = csv.basliklar.indexOf('Açık kayıt'), acikli = (l, f) => l.filter(f).map((e) => e.kod ?? e[0]);
    assert.deepEqual(acikli(csv.satirlar, (s) => s[c]), acikli(p.ekipmanlar, (e) => e.acik), 'CSV = tablo');
    assert.equal(p.ekipmanlar.reduce((n, e) => n + e.acik, 0), p.kartlar.acik, 'tablo = kart');
    assert.equal(p.ekipmanlar.filter((e) => e.bakimda).length, p.kartlar.bakimda, 'bakımda: tablo = kart');
    return [p.kartlar.acik, p.kartlar.acikBaskaVardiyadan, p.kartlar.bakimda, p.acikIsler.map((k) => k.ekipman.kod).join()];
  };
  assert.deepEqual(oku({}), [2, 0, 1, 'RT-01,FL-02,FL-01']);
  assert.deepEqual(oku({ vardiya: '1' }), [2, 1, 1, 'RT-01,FL-02,FL-01']);
  assert.deepEqual(oku({ vardiya: '2' }), [1, 0, 0, 'RT-01']);
  assert.deepEqual(oku({ vardiya: '3' }), [1, 1, 1, 'RT-01,FL-02']);
  assert.deepEqual(oku({ vardiya: '3', tip: 'forklift' }), [0, 0, 1, 'FL-02']);
  // Geçmiş dönem seçiliyken de şu anki açık işler: kart ve tablo aynı
  assert.deepEqual(oku({ donem: 'ozel', bas: '2026-01-01', bit: '2026-01-02', vardiya: '2' }), [1, 0, 0, 'RT-01']);
});

test('iki vardiyada bildirilen aynı arıza vardiya süzgecinde de iki kez sayılmaz', (t) => {
  const { servis, ekle } = kur(t, anMs('2026-01-02', 10));
  const g = { bas: '2026-01-01', bit: '2026-01-01' };
  ekle('FL-01', 'FL-HID', anMs('2026-01-01', 14), anMs('2026-01-01', 18));
  ekle('FL-01', 'FL-HID', anMs('2026-01-01', 17), anMs('2026-01-01', 19));
  const v = (vardiya) => { const e = satir(servis.ozet({ ...g, vardiya }), 'FL-01'); return [e.arizaSayisi, e.durusDk]; };
  assert.deepEqual([v('1'), v('2'), v('3')], [[1, 120], [0, 180], [0, 0]]);
});

test('rastgele kayıtlarda vardiya payı dakika dakika sayımla aynı; üç vardiyanın toplamı süzgeçsiz sayı', (t) => {
  const { servis, ekle } = kur(t, anMs('2026-01-09', 10));
  let x = 20270101;
  const r = (n) => { x = (Math.imul(x, 1103515245) + 12345) & 0x7fffffff; return Math.floor((x / 0x80000000) * n); };
  const TUR = { 'FL-01': ['FL-HID', 'FL-LAS'], 'FL-02': ['FL-HID', 'FL-LAS'], 'RT-01': ['RT-HID', 'RT-MAS'] };
  const bas = anMs('2025-12-31'), son = anMs('2026-01-09', 10), kayitlar = [];
  for (let i = 0; i < 120; i++) {
    const ekipman = Object.keys(TUR)[r(3)], tur = TUR[ekipman][r(2)];
    const b = bas + r(9 * 1440) * DK, s = Math.min(son, b + (1 + r(i % 9 ? 90 : 1500)) * DK);
    if (s <= b) continue;
    kayitlar.push([ekipman, b, s]);
    ekle(ekipman, tur, b, s);
  }
  // Bağımsız sayım: 2-8 Ocak'ın her dakikası, o dakikada duran ekipman (kaç kayıt olursa olsun bir kez), saate göre vardiya
  const elle = {};
  for (let an = anMs('2026-01-02'); an < anMs('2026-01-09'); an += DK) {
    const saat = Math.floor(((an - anMs('2026-01-02')) / 3600e3) % 24), v = saat < 8 ? 3 : saat < 16 ? 1 : 2;
    for (const e of new Set(kayitlar.filter(([, b, s]) => b <= an && an < s).map(([e]) => e))) elle[`${e}|${v}`] = (elle[`${e}|${v}`] ?? 0) + 1;
  }
  const g = { bas: '2026-01-02', bit: '2026-01-08' }, tum = servis.ozet(g), vard = ['1', '2', '3'].map((vardiya) => servis.ozet({ ...g, vardiya }));
  const topla = (f) => vard.reduce((n, o) => n + f(o), 0);
  for (const e of Object.keys(TUR)) {
    vard.forEach((o, i) => assert.equal(satir(o, e).durusDk, elle[`${e}|${i + 1}`] ?? 0, `${e}, ${i + 1}. vardiya`));
    for (const alan of ['durusDk', 'planliSuredeDurusDk', 'planliDk', 'arizaSayisi']) assert.equal(topla((o) => satir(o, e)[alan]), satir(tum, e)[alan], `${e} ${alan}`);
  }
  for (const p of tum.pareto) for (const alan of ['adet', 'durusDk']) assert.equal(topla((o) => o.pareto.find((y) => y.kod === p.kod)?.[alan] ?? 0), p[alan], `${p.kod} ${alan}`);
  for (const k of tum.kayiplar) assert.equal(topla((o) => o.kayiplar.find((y) => y.kod === k.kod).durusDk), k.durusDk, k.kod);
});

test('saniyeli kayıtta yuvarlama vardiyalara dağıtılırken dakika üretmez ya da kaybetmez', (t) => {
  const { servis, ekle } = kur(t, anMs('2026-01-02', 10));
  const g = { bas: '2026-01-01', bit: '2026-01-01' };
  ekle('FL-01', 'FL-HID', anMs('2026-01-01', 7, 50) + 31_000, anMs('2026-01-01', 16, 9) + 29_000);
  const d = (q) => satir(servis.ozet({ ...g, ...q }), 'FL-01').durusDk;
  assert.equal(d({ vardiya: '1' }) + d({ vardiya: '2' }) + d({ vardiya: '3' }), d({}));
});

test('kurumun vardiyası (23-07) ve vardiya dışı saat: dakika kesiştiği vardiyaya, vardiya dışı kalan hiçbirine', (t) => {
  const { servis, ekle } = kur(t, anMs('2026-01-05', 10));
  const g = { bas: '2026-01-02', bit: '2026-01-03' };
  takvimKur({ vardiyalar: [{ no: 1, basSaat: 7, bitSaat: 15 }, { no: 2, basSaat: 15, bitSaat: 23 }, { no: 3, basSaat: -1, bitSaat: 7 }] });
  ekle('FL-01', 'FL-HID', anMs('2026-01-02', 22), anMs('2026-01-03', 8));
  const d = (vardiya) => satir(servis.ozet({ ...g, vardiya }), 'FL-01').durusDk;
  assert.deepEqual([d('1'), d('2'), d('3')], [60, 60, 480]);
  takvimKur({ vardiyalar: [{ no: 1, basSaat: 8, bitSaat: 16 }, { no: 2, basSaat: 16, bitSaat: 23 }] });
  assert.deepEqual([d('1'), d('2')], [0, 60]);
});

test('Pareto kesimi: adet kendi sırasına göre, pay bütün türlere göre; kalan tür sayısı ve toplam verilir', () => {
  // 20 tür: süreye göre son sıradaki tür en sık görülen
  const l = Array.from({ length: 20 }, (_, i) => ({ kod: `T${i}`, durusDk: 1000 - i * 10, adet: i === 19 ? 50 : 1 }));
  const p = analiz.paretoKes([...l, { kod: 'BOS', durusDk: 0, adet: 0 }], 15);
  assert.deepEqual([p.adet.satirlar[0].kod, p.adet.satirlar.length, p.adet.tur, p.adet.toplam], ['T19', 15, 20, 69]);
  assert.deepEqual([p.sure.satirlar[0].kod, p.sure.satirlar.length, p.sure.tur, p.sure.toplam], ['T0', 15, 20, 20_000 - 1900]);
  assert.equal(analiz.paretoKes(l.slice(0, 15), 15).adet.tur, 15);
});

test('pano: 15\'ten çok türde sık görülen kısa arıza adet görünümünde kalır, toplam bütün kayıtlardır', (t) => {
  const { servis, ekle } = kur(t, anMs('2026-01-09', 10));
  const ana = servis.anaVeriler();
  const cift = ana.arizaTurleri.filter((x) => x.kayip !== 'planli' && x.tip).slice(0, 18).map((x) => [ana.ekipmanlar.find((e) => e.tip === x.tip).kod, x.kod, x.kayip]);
  assert.equal(cift.length, 18);
  cift.forEach(([e, tur, kayip], i) => ekle(e, tur, anMs('2026-01-03', 0, i * 70), anMs('2026-01-03', 0, i * 70 + 60), kayip));
  const [e, sik, kayip] = cift[17];
  for (let i = 0; i < 9; i++) ekle(e, sik, anMs('2026-01-05', i), anMs('2026-01-05', i, 1), kayip);
  const p = servis.pano({ bas: '2026-01-03', bit: '2026-01-05' });
  assert.deepEqual([p.paretoOlcu.adet.satirlar[0].kod, p.paretoOlcu.adet.satirlar[0].adet, p.paretoOlcu.adet.toplam, p.paretoOlcu.adet.tur], [sik, 10, 27, 18]);
  assert.equal(p.paretoOlcu.sure.toplam, 18 * 60 + 9);
});

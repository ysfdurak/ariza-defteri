// Kuralların tam sınırı (31 Aralık 2026, bozma testi: tests/bozma.json). Bu kurallar kodda bozulunca bütün takım yeşil
// kalıyordu. Süreler sabitten okunmaz, elle yazılır: sabit değişirse test de fark etsin.
import test from 'node:test';
import assert from 'node:assert/strict';
import { openStore } from '../server/store.js';
import { servisOlustur } from '../server/servis.js';
import { uretimiTamamla } from '../server/zamanlayici.js';
import { besle, cakisanlariBirlestir, cozenDagilimi, ekipmanOzeti, gostergeToplayici } from '../src/cekirdek/analiz.js';
import { dogrula } from '../src/cekirdek/tanimlar.js';
import { ekipmanBul, turBul } from '../src/cekirdek/katalog.js';
import { anMs } from '../src/cekirdek/zaman.js';

const AN = anMs('2026-12-22', 20);
const iso = (gun, s, d = 0) => new Date(anMs(gun, s, d)).toISOString();
function kur(t, { sentetik = false } = {}) {
  let an = AN;
  const store = openStore(':memory:');
  if (sentetik) uretimiTamamla({ store, simdi: AN, gecmisGun: 200 });
  const servis = servisOlustur({ store, simdi: () => an });
  t.after(() => store.close());
  return { store, servis, ilerle: (ms) => { an += ms; } };
}
/** Kapalı kayıt: 2 Kasım 2026, saat ve dakikayla. */
const k = (id, bas, bit, ek = {}) => {
  const baslangic = anMs('2026-11-02', 0, bas), bitis = bit == null ? null : anMs('2026-11-02', 0, bit);
  return { id, gun: '2026-11-02', kaynak: 'gercek', kayip: 'ariza', vardiya: 1, onem: 'orta', ekipman: 'FL-01', tur: 'FL-HID', bildiren: 'K-O01', cozen: 'K-SAYDIN', baslangic, bitis, sure_dk: bit == null ? null : bit - bas, ...ek };
};
const TAM = { planli: () => 480 };
const ozet = (kayitlar, ek = {}) => ekipmanOzeti(kayitlar, 10, '2026-11-10', { ...TAM, ...ek }).find((e) => e.kod === 'FL-01');

test('çakışan arıza birdir; öncekinin bittiği dakikada başlayan yeni arızadır', () => {
  assert.equal(ozet([k('a', 60, 120), k('b', 119, 180)]).arizaSayisi, 1);
  assert.equal(ozet([k('a', 60, 120), k('b', 120, 180)]).arizaSayisi, 2);
});

test('açık iş listesinde kapanmış ama çakışan kayıtlar da birleşir', () => {
  const l = cakisanlariBirlestir([k('a', 60, 120), k('b', 100, 180, { cozen: 'K-B' })]);
  assert.deepEqual(l.map((x) => [x.id, x.sure_dk, x.cozen, x.birlesen]), [['a', 120, 'K-B', ['b']]]);
});

test('birleşen arızanın çözeni en son bitirendir', () => {
  const dagilim = JSON.stringify(cozenDagilimi([k('a', 60, 120, { cozen: 'K-SAYDIN' }), k('b', 100, 180, { cozen: 'K-MKAYA' })]));
  assert.ok(dagilim.includes('K-MKAYA') && !dagilim.includes('K-SAYDIN'), dagilim);
});

test('duruş, vardiyanın planlı süresini aşamaz', () => {
  // Vardiyada 100 dk kullanılan forklift 08.00-16.00 boyunca durdu: kayıp 480 değil 100 dakikadır (3 vardiya × 10 gün × 100 dk)
  const o = ozet([k('a', 480, 960)], { planli: () => 100 });
  assert.equal(o.kullanilabilirlik, Math.round((1 - 100 / 3000) * 1000) / 1000);
});

test('dönemden önce başlayıp dönemde süren arıza duruştur ama dönemin adedine girmez', () => {
  const t = gostergeToplayici({ bas: anMs('2026-11-02', 2), simdi: anMs('2026-11-02', 10) });
  const { kart } = besle(t, [k('a', 60, 180), k('b', 300, 360, { tur: 'FL-LAS' })]);
  assert.deepEqual([kart.ariza, kart.durusDk], [1, 60 + 60]);
});

test('pasif ekipman: geçmişi varsa listede kalır; yeni kayıt açılmaz, eski kaydı yeniden açılmaz', (t) => {
  const { servis } = kur(t);
  const a = servis.arizaBildir({ ekipman: 'FL-01', tur: 'FL-HID' });
  servis.arizaKapat(a.id, { cozen: 'K-SAYDIN', islem: 'Hortum değişti' });
  const e = ekipmanBul('FL-01');
  e.pasif = true;
  try {
    assert.ok(servis.ozet({ gun: 7 }).ekipmanlar.some((x) => x.kod === 'FL-01'));
    assert.throws(() => servis.arizaYenidenAc(a.id, { gerekce: 'Yine damlatıyor' }), (x) => x.kod === 'pasif');
  } finally { delete e.pasif; }
  assert.equal(servis.arizaYenidenAc(a.id, { gerekce: 'Yine damlatıyor' }).durum, 'acik');
});

test('pasif arıza türüyle yeni kayıt açılmaz', (t) => {
  const { servis } = kur(t);
  const tur = turBul('FL-HID');
  tur.pasif = true;
  try { assert.throws(() => servis.arizaBildir({ ekipman: 'FL-01', tur: 'FL-HID' }), (x) => x.kod === 'pasif'); } finally { delete tur.pasif; }
});

test('arıza en çok 7 gün geriye girilir', (t) => {
  const { servis } = kur(t);
  assert.throws(() => servis.arizaBildir({ ekipman: 'FL-01', tur: 'FL-HID', baslangic: iso('2026-12-15', 19, 59) }), /7 gün/);
  assert.ok(servis.arizaBildir({ ekipman: 'FL-01', tur: 'FL-HID', baslangic: iso('2026-12-15', 20) }).id);
});

test('aynı türden açık arıza uyarılır, planlı bakım uyarılmaz', (t) => {
  const { servis } = kur(t);
  servis.arizaBildir({ ekipman: 'FL-01', tur: 'FL-HID' });
  assert.equal(servis.arizaBildir({ ekipman: 'FL-01', tur: 'FL-HID' }).uyari?.kod, 'acik_ariza_var');
  servis.arizaBildir({ ekipman: 'FL-01', tur: 'FL-PLN' });
  assert.equal(servis.arizaBildir({ ekipman: 'FL-01', tur: 'FL-PLN' }).uyari, undefined);
});

test('bitiş başlangıçtan önce olamaz: kapatırken de düzeltirken de', (t) => {
  const { servis } = kur(t);
  const a = servis.arizaBildir({ ekipman: 'FL-01', tur: 'FL-HID', baslangic: iso('2026-12-22', 10) });
  assert.throws(() => servis.arizaKapat(a.id, { bitis: iso('2026-12-22', 9), cozen: 'K-SAYDIN', islem: 'x' }), /başlangıçtan önce/);
  assert.throws(() => servis.arizaDuzelt(a.id, { bitis: iso('2026-12-22', 11), gerekce: 'Saat yanlış' }), /kaydı kapat/, 'açık kayıt düzeltmeyle kapanmaz');
  assert.equal(servis.ariza(a.id).durum, 'acik');
  servis.arizaKapat(a.id, { bitis: iso('2026-12-22', 11), cozen: 'K-SAYDIN', islem: 'Hortum' });
  assert.throws(() => servis.arizaDuzelt(a.id, { bitis: iso('2026-12-22', 9), gerekce: 'Saat yanlış' }), /başlangıçtan önce/);
});

test('kişiye bağımlılık bulgusu ve kişi adı yalnız yetkiliye gider; önbellek ikisini karıştırmaz', (t) => {
  const { servis } = kur(t, { sentetik: true });
  const tek = (l) => l.some((b) => b.tur === 'tek_kisi');
  const yetkili = servis.pano({}, { kimCozuyor: true }), yetkisiz = servis.pano({}, { kimCozuyor: false });
  assert.equal(tek(yetkili.bulgular180), true, 'örnek veride tek kişiye bağlı tip var');
  assert.ok(yetkili.cozenler.length > 0);
  assert.equal(tek(yetkisiz.bulgular180), false);
  assert.equal(yetkisiz.cozenler, null);
  assert.equal(tek(servis.bulgular({}, { kimCozuyor: false }).bulgular), false);
});

test('uzmanlık yalnız teknisyende tutulur', () => {
  const kisi = (rol) => dogrula('kisi', { kod: 'K-YENI', ad: 'Yeni Kişi', rol, vardiya: 1, uzmanlik: { mekanik: 0.8 } }, { ornekVeri: false, bugun: '2026-12-22' }).veri.uzmanlik;
  assert.deepEqual(kisi('teknisyen'), { mekanik: 0.8 });
  assert.deepEqual(kisi('operator') ?? {}, {});
});

// 1 Ocak 2027 denetimi: iptal edilen yanlış yıl, bakım sırasındaki arıza, planlı süresi olmayan ekipman, geçmiş dönemde açık arıza,
// dosyanın geri alınması, örnek üretimde vardiya sınırını aşan duruş, tanımlarda yalnız değişen alan.
import test from 'node:test';
import assert from 'node:assert/strict';
import { openStore } from '../server/store.js';
import { servisOlustur } from '../server/servis.js';
import { uretimiTamamla } from '../server/zamanlayici.js';
import { ekipmanOzeti } from '../src/cekirdek/analiz.js';
import { gunuUret, kullanimDk, vardiyaUretimi } from '../src/cekirdek/uretici.js';
import { takvimKur, vardiyaBul } from '../src/cekirdek/vardiya.js';
import { anMs, gunEkle, istanbulGunu } from '../src/cekirdek/zaman.js';

const DK = 60_000;
function kur(t, simdi) {
  const store = openStore(':memory:');
  t.after(() => { store.close(); takvimKur(); });
  const servis = servisOlustur({ store, simdi: () => simdi, tanimDuzenleme: 'anahtar' });
  const ekle = (ekipman, tur, baslangic, bitis = null, kayip = 'ariza') => store.gecmisEkle([{ gun: istanbulGunu(baslangic), ekipman, tur, kayip, onem: 'orta', vardiya: vardiyaBul(baslangic).no, baslangic, bitis, sure_dk: bitis == null ? null : Math.max(1, Math.round((bitis - baslangic) / DK)), islem: 'x' }], simdi);
  return { store, servis, ekle };
}
const satir = (o, kod) => o.ekipmanlar.find((e) => e.kod === kod);

test('iptal edilen yanlış yıllı kayıt planlı süreyi, MTBF\'yi ve ilk günü değiştirmez', (t) => {
  const { servis, ekle } = kur(t, anMs('2026-01-02', 10));
  ekle('FL-01', 'FL-HID', anMs('2025-12-30', 9), anMs('2025-12-30', 10));
  const once = satir(servis.ozet({ gun: 365 }), 'FL-01');
  assert.deepEqual([once.planliDk, once.mtbfSaat], [4920, 81]);
  ekle('FL-02', 'FL-HID', anMs('2024-12-30', 9), anMs('2024-12-30', 10));
  const yanlis = servis.arizalar({ gun: 1000 }).kayitlar.find((k) => k.ekipman.kod === 'FL-02').id;
  servis.arizaIptal(yanlis, { gerekce: 'yanlış yıl' });
  assert.deepEqual(satir(servis.ozet({ gun: 365 }), 'FL-01'), once);
  assert.deepEqual([servis.durum().kayitlar.ilkGun, servis.durum().kayitlar.gercek], ['2025-12-30', 1]);
});

test('planlı bakım sürerken geçen arıza, bakım dışında kalan süreyi azaltmaz; özet ve /v1/uretim aynı', (t) => {
  const { servis, ekle } = kur(t, anMs('2026-01-02', 10));
  const g = { bas: '2026-01-01', bit: '2026-01-01', vardiya: '1' }, oku = () => { const e = satir(servis.ozet(g), 'FL-01'); return [e.planliDk, e.planliSuredeDurusDk, e.kullanilabilirlik, e.durusDk]; };
  ekle('FL-01', 'FL-PLN', anMs('2026-01-01', 8), anMs('2026-01-01', 12), 'planli');
  ekle('FL-01', 'FL-HID', anMs('2026-01-01', 9), anMs('2026-01-01', 11));
  servis.uretimYaz([{ gun: '2026-01-01', vardiya: 1, ekipman: 'FL-01', uretilen: 100 }]);
  const uretim = () => { const [s] = servis.uretim({ gun: 2 }).satirlar; return [s.planli_dk, s.durus_dk]; };
  assert.deepEqual([oku(), uretim()], [[240, 0, 1, 120], [240, 0]]);
  // Bakımdan taşan arıza: yalnız taşan dakika (12:00-13:00); bakımdan önce başlayan da (07:30-08:00 3. vardiyaya)
  ekle('FL-01', 'FL-FRN', anMs('2026-01-01', 11, 30), anMs('2026-01-01', 13));
  assert.deepEqual([oku().slice(0, 3), uretim()], [[240, 60, 0.75], [240, 60]]);
});

test('rastgele arıza ve bakımlarda planlı süredeki duruş dakika dakika sayımla aynı', (t) => {
  const { servis, ekle } = kur(t, anMs('2026-01-09', 10));
  let x = 7; const r = (n) => (x = (x * 48271) % 2147483647) % n;
  const bas = anMs('2026-01-01'), durus = new Set(), bakim = new Set();
  for (let i = 0; i < 90; i++) {
    const b = bas + r(7 * 1440) * DK, s = b + (1 + r(400)) * DK, planli = i % 5 === 0;
    ekle('FL-01', planli ? 'FL-PLN' : ['FL-HID', 'FL-FRN', 'FL-LST'][r(3)], b, s, planli ? 'planli' : 'ariza');
    for (let d = b; d < s; d += DK) (planli ? bakim : durus).add(d);
  }
  const son = bas + 7 * 1440 * DK;
  const say = (k) => [...k].filter((d) => d < son).length;
  const e = satir(servis.ozet({ bas: '2026-01-01', bit: '2026-01-07' }), 'FL-01');
  assert.deepEqual([e.planliDk, e.planliSuredeDurusDk], [7 * 1440 - say(bakim), say([...durus].filter((d) => !bakim.has(d)))]);
});

test('planlı süresi olmayan ekipmanda MTBF "0 sa" değil, boş', (t) => {
  const { servis } = kur(t, anMs('2026-01-02', 7));
  servis.arizaBildir({ ekipman: 'SR-01', tur: 'SR-PLC', baslangic: '2026-01-02T03:00:00+03:00' });
  const e = satir(servis.ozet({ gun: 1 }), 'SR-01');
  assert.deepEqual([e.arizaSayisi, e.planliDk, e.mtbfSaat, e.kullanilabilirlik], [1, 0, null, null]);
});

test('geçmiş dönem seçiliyken sonradan başlayan açık arıza ve bakım tabloda da açık görünür, döneme sayılmaz', (t) => {
  const { servis } = kur(t, anMs('2026-01-09', 10));
  servis.arizaBildir({ ekipman: 'RT-01', tur: 'RT-HID', baslangic: '2026-01-08T09:00:00+03:00' });
  servis.arizaBildir({ ekipman: 'FL-02', tur: 'FL-PLN', baslangic: '2026-01-09T09:00:00+03:00' });
  for (const vardiya of [undefined, '1']) {
    const p = servis.pano({ bas: '2026-01-03', bit: '2026-01-05', vardiya });
    const e = p.ekipmanlar.find((x) => x.kod === 'RT-01');
    assert.deepEqual([p.kartlar.acik, e.acik, p.kartlar.bakimda, p.ekipmanlar.filter((x) => x.bakimda).length], [1, 1, 1, 1]);
    assert.deepEqual([p.kartlar.ariza, e.arizaSayisi, e.durusDk, p.kartlar.durusDk, p.paretoSayisi, e.enSikTur], [0, 0, 0, 0, 0, null]);
  }
});

test('dışa aktarılan dosya aynı kuruluma geri alınınca saniyeli kayıt ikinci kez yazılmaz; başka dakika yazılır', (t) => {
  const { servis, ekle } = kur(t, anMs('2026-01-02', 10));
  ekle('RT-01', 'RT-HID', anMs('2026-01-02', 8) + 20_000, anMs('2026-01-02', 9) + 20_000);
  const csv = [...servis.disaArizalar({})].join('');
  const r = servis.gecmisCsvIce(csv, { onay: true });
  assert.deepEqual([r.okunan, r.yeni, r.atlanan, servis.arizalar().toplam], [1, 0, 1, 1]);
  const y = servis.gecmisCsvIce(csv.replace('2026-01-02 08:00', '2026-01-02 08:01'), { onay: true });
  assert.deepEqual([y.yeni, servis.arizalar().toplam], [1, 2]);
});

test('örnek üretim: vardiyanın duruşu, o vardiyaya düşen dakikadır ve özetle aynıdır', (t) => {
  const gunler = Array.from({ length: 45 }, (_, i) => gunEkle('2025-11-14', i));
  let asan = 0;
  for (const gun of gunler) {
    const kayitlar = gunuUret(gun), onceki = gunuUret(gunEkle(gun, -1)), hepsi = [...onceki, ...kayitlar];
    asan += onceki.filter((k) => k.kayip !== 'planli' && k.bitis > anMs(gun)).length;
    const satirlar = vardiyaUretimi(gun, kayitlar);
    for (const v of [1, 2, 3]) {
      for (const o of ekipmanOzeti(hepsi, 1, gun, { simdi: anMs(gun, 24), vardiya: v, planli: kullanimDk })) {
        const s = satirlar.find((x) => x.ekipman === o.kod && x.vardiya === v);
        if (s) assert.deepEqual([s.planli_dk, s.durus_dk], [o.planliDk, o.planliSuredeDurusDk], `${gun} ${o.kod} ${v}. vardiya`);
      }
    }
  }
  assert.ok(asan > 0, 'örnekte gece yarısını aşan kayıt olmalı');
  // Sunucunun yazdığı satırlar da aynı (önceki gün yazılmış ya da yazılmamış olsun)
  const store = openStore(':memory:');
  t.after(() => store.close());
  uretimiTamamla({ store, simdi: anMs('2026-12-10', 12), gecmisGun: 5 });
  const yaz = (l) => l.map((s) => [s.gun, s.vardiya, s.ekipman, s.planli_dk, s.durus_dk, s.uretilen].join()).sort();
  for (const gun of ['2026-12-05', '2026-12-08']) assert.deepEqual(yaz(store.vardiyaUretimi({ bas: gun, bit: gun }, () => true)), yaz(vardiyaUretimi(gun, gunuUret(gun))));
});

test('tanımlar: yalnız değişen alanı gönderen iki sekmenin değişikliği de durur; takvimde gönderilmeyen bölüm kalır', (t) => {
  const { servis } = kur(t, anMs('2026-01-02', 10));
  servis.tanimKaydet('ekipman', [{ kod: 'FL-02', ad: 'Forklift İki' }]);
  servis.tanimKaydet('ekipman', [{ kod: 'FL-02', bolge: 'Sevkiyat rampası' }]);
  const e = servis.tanimlar().ekipmanlar.find((x) => x.kod === 'FL-02');
  assert.deepEqual([e.ad, e.bolge], ['Forklift İki', 'Sevkiyat rampası']);
});

test('zorunlu metin yalnız görünmez karakterse boş sayılır', (t) => {
  const { servis } = kur(t, anMs('2026-01-02', 10));
  const k = servis.arizaBildir({ ekipman: 'RT-01', tur: 'RT-HID' });
  assert.throws(() => servis.arizaKapat(k.id, { cozen: 'K-MKAYA', islem: '\u200b' }), /gerekli/);
  assert.equal(servis.arizaKapat(k.id, { cozen: 'K-MKAYA', islem: 'Hortum\u200b değişti' }).durum, 'kapali');
});

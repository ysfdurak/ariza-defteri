// Süzgeçli pano (17 Aralık 2026): dönem (24 saat, 7/30/90 gün, tarih aralığı), tip, ekipman, vardiya. Bütün kartlar ve
// bölümler aynı dönemi kullanır; tekrarlayan arıza bulgusu; "kim çözüyor" yedek kişi sayısı.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { openStore } from '../server/store.js';
import { servisOlustur } from '../server/servis.js';
import { uretimiTamamla } from '../server/zamanlayici.js';
import { anMs } from '../src/cekirdek/zaman.js';
import { tekrarlayanArizalar, cozenDagilimi } from '../src/cekirdek/analiz.js';

const SIMDI = anMs('2026-12-17', 14, 30);
const store = openStore(join(mkdtempSync(join(tmpdir(), 'ariza-pano-')), 'a.db'));
uretimiTamamla({ store, simdi: SIMDI, gecmisGun: 200 });
const servis = servisOlustur({ store, simdi: () => SIMDI });

test('varsayılan dönem 24 saat; kartlar, kayıtlar ve ekipman tablosu aynı dönemi kullanır', () => {
  const p = servis.pano();
  assert.equal(p.secim.donem, '24s');
  assert.equal(p.secim.varsayilan, '24s');
  // Kart arıza sayısı = dönemde başlayan arıza kayıtları = ekipman tablosunun arıza toplamı
  const arizaKayit = p.kayitlar.filter((k) => k.kayip.kod === 'ariza').length;
  assert.equal(p.kartlar.ariza, arizaKayit);
  assert.equal(p.ekipmanlar.reduce((t, e) => t + e.arizaSayisi, 0), arizaKayit);
  // Duruş kartı = ekipman tablosunun duruş toplamı
  assert.equal(p.kartlar.durusDk, p.ekipmanlar.reduce((t, e) => t + e.durusDk, 0));
  assert.ok(p.kartlar.kullanilabilirlik30 > 0.9 && p.kartlar.kullanilabilirlik30 <= 1);
  // 24 saatlik planlı süre, 30 günlüğün kabaca otuzda biri (kayan pencere iki güne yayılır, iki gün sayılmaz)
  const p30 = servis.pano({ donem: '30g' });
  const oran = p30.kartlar.planliDk / p.kartlar.planliDk;
  assert.ok(oran > 20 && oran < 45, `30 gün / 24 saat planlı süre oranı ${oran}`);
});

test('süzgeç: tip, ekipman ve vardiya her bölüme uygulanır; 30 günlük özet ile /v1/ozet aynı', () => {
  const p = servis.pano({ donem: '30g', tip: 'reach_truck' });
  assert.ok(p.ekipmanlar.length && p.ekipmanlar.every((e) => e.tip === 'reach_truck'));
  assert.ok(p.kayitlar.every((k) => k.ekipman.tip === 'reach_truck'));
  assert.ok(p.pareto.every((x) => x.kod.startsWith('RT-')));
  assert.ok(p.cozenler.every((c) => c.tip === 'reach_truck'));
  assert.ok(p.bulgular.every((b) => !b.ekipman || b.ekipman.startsWith('RT-')));
  const tek = servis.pano({ donem: '30g', ekipman: 'RT-03' });
  assert.deepEqual(tek.ekipmanlar.map((e) => e.kod), ['RT-03']);
  const v1 = servis.pano({ donem: '30g', vardiya: '1' });
  assert.ok(v1.kayitlar.every((k) => k.vardiya === 1));
  assert.ok(v1.kartlar.planliDk < servis.pano({ donem: '30g' }).kartlar.planliDk);
  // Excel'e aktarma ekrandaki süzgeci verir
  const o = servis.ozet({ donem: '30g', tip: 'reach_truck' });
  assert.deepEqual(o.ekipmanlar.map((e) => [e.kod, e.durusDk]), p.ekipmanlar.map((e) => [e.kod, e.durusDk]));
});

test('tarih aralığı: bas–bit dahil; hatalı dönem, ters aralık, gelecek ve 365 günü aşan aralık 400', () => {
  const p = servis.pano({ donem: 'ozel', bas: '2026-11-01', bit: '2026-11-30' });
  assert.equal(p.secim.gunSayisi, 30);
  assert.ok(p.kayitlar.every((k) => k.baslangic >= '2026-11-01' && k.baslangic < '2026-12-01'));
  for (const q of [{ donem: '2g' }, { donem: 'ozel' }, { donem: 'ozel', bas: '2026-12-10', bit: '2026-12-01' }, { donem: 'ozel', bas: '2026-12-01', bit: '2026-12-31' },
    { donem: 'ozel', bas: '2025-01-01' }, { vardiya: '4' }, { tip: 'yok' }, { ekipman: 'YOK-1' }]) {
    assert.throws(() => servis.pano(q), (e) => e.durum === 400, JSON.stringify(q));
  }
  assert.throws(() => servis.ozet({ gun: '30', donem: '7g' }), (e) => e.durum === 400);
});

test('boş dönem: kayıt yoksa son kayıt söylenir', () => {
  const p = servis.pano({ donem: '24s', ekipman: 'ST-01' });
  if (!p.kayitSayisi) assert.ok(p.sonKayit, 'son kayıt bilgisi');
});

test('tekrarlayan arıza: onarımdan saatler sonra aynı arıza bulgu olur; tür zaten sıksa olmaz', () => {
  const k = (id, ekipman, tur, bas, sureSa) => ({ id, ekipman, tur, kayip: 'ariza', baslangic: anMs(bas, 8), bitis: anMs(bas, 8) + sureSa * 3600e3, sure_dk: sureSa * 60, gun: bas, vardiya: 1 });
  const temel = [k('a', 'RT-01', 'RT-HID', '2026-08-01', 2), k('b', 'RT-02', 'RT-HID', '2026-09-01', 2)];
  const hizli = tekrarlayanArizalar([...temel, k('c', 'RT-03', 'RT-HID', '2026-12-10', 2), { ...k('d', 'RT-03', 'RT-HID', '2026-12-10', 1), baslangic: anMs('2026-12-10', 16), bitis: anMs('2026-12-10', 17) }], '2026-12-17');
  assert.equal(hizli.length, 1);
  assert.match(hizli[0].metin, /onarımdan 6 saat sonra yeniden geldi/);
  // Bir haftada bir tekrar, ayda bir görülen tür için beklenmez değil: 4 kez 10 gün arayla → bulgu yok
  const seyrek = tekrarlayanArizalar([...temel, ...['2026-11-20', '2026-11-30', '2026-12-10'].map((g, i) => k(`s${i}`, 'RT-03', 'RT-HID', g, 2))], '2026-12-17');
  assert.equal(seyrek.length, 0);
  // Operatörün kendi giderdiği tür girmez
  assert.equal(tekrarlayanArizalar([k('x', 'KV-01', 'KV-SIK', '2026-12-10', 0.1), { ...k('y', 'KV-01', 'KV-SIK', '2026-12-10', 0.1), baslangic: anMs('2026-12-10', 9) }], '2026-12-17').length, 0);
});

test('kim çözüyor: düzenli çözen kişi sayısı; %89/%11 dağılım tek kişiye bağlıdır', () => {
  // Kayıtlar ayrı zamanlarda (çakışan aynı tür kayıt tek arıza sayılır, 18 Aralık 2026)
  let t = 0;
  const k = (cozen, n) => Array.from({ length: n }, (_, i) => ({ id: `${cozen}${i}`, ekipman: 'SR-01', tur: 'SR-TRY', kayip: 'ariza', baslangic: (t += 100), bitis: t + 30, sure_dk: 30, cozen }));
  const [sr] = cozenDagilimi([...k('K-MKAYA', 16), ...k('K-HYILDIZ', 2)]);
  assert.equal(sr.cozebilen, 1);
  const [sr2] = cozenDagilimi([...k('K-MKAYA', 10), ...k('K-HYILDIZ', 5), ...k('K-ECELIK', 5)]);
  assert.equal(sr2.cozebilen, 3);
});

// Analiz: göstergeler doğru hesaplanır; bulgular tasarlanan desenleri bulur, rastgele dalgalanmayı bulmaz.
import test from 'node:test';
import assert from 'node:assert/strict';
import { binomKuyruk, bulgular, cozenDagilimi, ekipmanOzeti, pareto } from '../src/cekirdek/analiz.js';
import { gunuUret } from '../src/cekirdek/uretici.js';
import { anMs, gunEkle } from '../src/cekirdek/zaman.js';

/** 2 Kasım 2026'da saat sa'da başlayıp dk süren kapalı kayıt; sure_dk ile bitiş tutarlıdır. */
const z = (sa, dk) => ({ baslangic: anMs('2026-11-02', sa), bitis: anMs('2026-11-02', sa, dk), sure_dk: dk });
// Elle hesap için yuvarlak planlı süre: her vardiya 480 dk (gerçekte vardiyadaki kullanım, kullanimDk)
const TAM = { planli: () => 480 };
const k = (o) => ({ gun: '2026-11-02', kaynak: 'sentetik', kayip: 'ariza', vardiya: 1, baslangic: 0, onem: 'orta', bildiren: 'K-O01', cozen: 'K-SAYDIN', ...o });

test('MTTR, MTBF, kullanılabilirlik elle hesaplananla aynı', () => {
  const kayitlar = [
    k({ id: 'a', ekipman: 'FL-01', tur: 'FL-HID', ...z(1, 60) }),
    k({ id: 'b', ekipman: 'FL-01', tur: 'FL-LAS', ...z(3, 120) }),
    k({ id: 'c', ekipman: 'FL-01', tur: 'FL-PLN', kayip: 'planli', ...z(9, 240) }),
  ];
  const fl1 = ekipmanOzeti(kayitlar, 10, '2026-11-10', TAM).find((e) => e.kod === 'FL-01');
  // Planlı çalışma: 3 vardiya × 8 sa × 10 gün = 240 sa; planlı bakım 4 sa düşülür → 236 sa; duruş 3 sa.
  assert.equal(fl1.arizaSayisi, 2);
  assert.equal(fl1.durusDk, 180);
  assert.equal(fl1.mttrDk, 90);
  assert.equal(fl1.mtbfSaat, (236 - 3) / 2);
  assert.equal(fl1.kullanilabilirlik, Math.round((1 - 3 / 236) * 1000) / 1000);
});

test('MTBF ve MTTR yalnız arızadan hesaplanır; küçük duruş duruştur ama arıza değildir; hız ve kalite duruş değildir', () => {
  // Referans tanımlar: EN 13306 (arıza = işlevin yitirilmesi), IEC 60050-192 (MTBF = çalışma süresi / arıza sayısı,
  // MTTR = arıza onarım süresi / arıza sayısı). Elle: planlı süre 236 sa (önceki testle aynı).
  const kayitlar = [
    k({ id: 'a', ekipman: 'FL-01', tur: 'FL-HID', ...z(1, 60) }),
    k({ id: 'b', ekipman: 'FL-01', tur: 'FL-LAS', ...z(3, 120) }),
    k({ id: 'c', ekipman: 'FL-01', tur: 'FL-PLN', kayip: 'planli', ...z(9, 240) }),
    ...Array.from({ length: 6 }, (_, i) => k({ id: `d${i}`, ekipman: 'FL-01', tur: 'FL-AKU', kayip: 'kucuk_durus', ...z(14 + i, 10) })),
    k({ id: 'e', ekipman: 'FL-01', tur: 'FL-HIZ', kayip: 'hiz', ...z(20, 90) }),
    k({ id: 'f', ekipman: 'FL-01', tur: 'FL-HAS', kayip: 'kalite', ...z(22, 30) }),
  ];
  const fl1 = ekipmanOzeti(kayitlar, 10, '2026-11-10', TAM).find((e) => e.kod === 'FL-01');
  assert.equal(fl1.arizaSayisi, 2);                       // önceden 10 sayılıyordu (6 küçük duruş + hız + kalite)
  assert.equal(fl1.digerKayipSayisi, 8);
  assert.equal(fl1.durusDk, 180 + 60);                    // arıza + küçük duruş; hız ve kalite girmez
  assert.equal(fl1.mttrDk, 90);                           // küçük duruşlar ortalamayı 10 dakikaya doğru çekmez
  assert.equal(fl1.mtbfSaat, Math.round(((236 - 4) / 2) * 10) / 10);
  assert.equal(fl1.kullanilabilirlik, Math.round((1 - 4 / 236) * 1000) / 1000);
});

test('kullanılabilirlik = MTBF / (MTBF + MTTR): yalnız arıza varken iki ayrı yol aynı sayıyı verir', () => {
  // Güvenilirlik kitaplarındaki kararlı durum bağıntısı. MTBF ve MTTR ayrı sayaçlardan gelir; biri bozulursa eşitlik bozulur.
  for (const sureler of [[60, 120], [30, 45, 75, 200], [5, 5, 5, 5, 5, 240]]) {
    const kayitlar = sureler.map((dk, i) => k({ id: `m${i}`, ekipman: 'FL-01', tur: i % 2 ? 'FL-LAS' : 'FL-HID', ...z(1 + 4 * i, dk) }));   // üst üste binmesin: çakışan duruş bir kez sayılır
    const f = ekipmanOzeti(kayitlar, 10, '2026-11-10', TAM).find((e) => e.kod === 'FL-01');
    assert.equal(f.arizaSayisi, sureler.length);
    const mttrSaat = f.mttrDk / 60;
    assert.ok(Math.abs(f.mtbfSaat / (f.mtbfSaat + mttrSaat) - f.kullanilabilirlik) < 0.001, `${f.mtbfSaat} ${f.mttrDk} ${f.kullanilabilirlik}`);
  }
});

test('Pareto büyükten küçüğe, kümülatif 1\'de biter; planlı bakım girmez, süren arıza şimdiye kadar sayılır', () => {
  const p = pareto([
    k({ ekipman: 'FL-01', tur: 'FL-HID', ...z(8, 30) }),
    k({ ekipman: 'FL-02', tur: 'FL-LAS', ...z(8, 70) }),
    k({ ekipman: 'FL-03', tur: 'FL-LAS', baslangic: anMs('2026-11-02', 11, 40), bitis: null, sure_dk: null }),
    k({ ekipman: 'FL-02', tur: 'FL-PLN', kayip: 'planli', ...z(1, 400) }),
  ], { simdi: anMs('2026-11-02', 12) });
  assert.deepEqual(p.map((s) => [s.kod, s.durusDk, s.kumulatif]), [['FL-LAS', 90, 0.75], ['FL-HID', 30, 1]]);
});

test('binom kuyruğu', () => {
  assert.ok(Math.abs(binomKuyruk(0, 10, 0.3) - 1) < 1e-12);
  assert.ok(Math.abs(binomKuyruk(10, 10, 0.5) - 1 / 1024) < 1e-12);
  assert.ok(Math.abs(binomKuyruk(2, 3, 0.5) - 0.5) < 1e-12);
});

test('180 günlük veride bulgular yalnız tasarlanan desenleri bulur', () => {
  for (const bitis of ['2026-11-24', '2026-06-30', '2026-03-15']) {
    const kayitlar = Array.from({ length: 180 }, (_, i) => gunEkle(bitis, -i)).flatMap((g) => gunuUret(g));
    const b = bulgular(kayitlar, bitis);
    const tekrar = b.filter((x) => x.tur === 'tekrarlayan_gun');
    assert.deepEqual(tekrar.map((x) => `${x.ekipman}|${x.arizaTuru}|${x.haftaGunu}`), ['RT-03|RT-HID|5'], `${bitis}: ${tekrar.map((x) => x.metin).join(' / ')}`);
    const tek = b.filter((x) => x.tur === 'tek_kisi');
    assert.deepEqual(tek.map((x) => `${x.tip}|${x.kisi}`), ['sorter|K-MKAYA'], bitis);
    assert.equal(cozenDagilimi(kayitlar)[0].tip, 'sorter');
  }
});

// Kuruma hazırlık (F paketi, 24 Aralık 2026). Her test eski kodda kırmızıydı.
//   AD-02 kurumun FL-01'i "eklendi" denip kayboluyordu · AD-03 60 kayıt sınırı kurumda da geçerliydi
//   AD-05 geçmiş kayıt alınamıyordu · AD-08 vardiya saatleri kodda sabitti · NB-05 iş adedi girilecek kapı yoktu
import { oranOlc } from './olcum.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { loadConfig } from '../server/config.js';
import { openStore } from '../server/store.js';
import { createApp } from '../server/app.js';
import { anMs, isoTr, gunEkle } from '../src/cekirdek/zaman.js';
import { aralikKur, sonrakiVardiya, takvimKur, vardiyaBul } from '../src/cekirdek/vardiya.js';

const NABIZ = 'n'.repeat(40), YONETICI = 'v'.repeat(40), TANIM = 't'.repeat(40);
const SIMDI = anMs('2026-12-24', 14, 30);

async function kur(ek = {}, dizin = mkdtempSync(join(tmpdir(), 'ariza-kurum-'))) {
  const config = loadConfig({ DATA_DIR: dizin, APP_URL: 'https://ariza.ornek.test/', SENTETIK: 'false', ORNEK_TANIMLAR: 'false', TANIM_ANAHTARLARI: TANIM, YONETICI_ANAHTARLARI: YONETICI, ISTEMCI_ANAHTARLARI: `nabiz:${NABIZ}`, DAKIKALIK_ISTEK: '1000', ...ek });
  assert.deepEqual(config.errors, []);
  const store = openStore(config.dbFile);
  const app = createApp({ config, store, simdi: () => SIMDI });
  const server = createServer(app.handle);
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const kok = `http://127.0.0.1:${server.address().port}`;
  const iste = (yol, govde, anahtar = TANIM) => fetch(kok + yol, govde === undefined ? {} : { method: 'POST', headers: { 'content-type': 'application/json', authorization: `Bearer ${anahtar}` }, body: JSON.stringify(govde) })
    .then(async (r) => ({ durum: r.status, govde: r.headers.get('content-type').includes('json') ? await r.json() : await r.text() }));
  return { iste, store, dizin, kapat: async () => { await new Promise((r) => server.close(r)); store.close(); takvimKur(); } };
}
const tamam = (r) => { assert.equal(r.durum, 200, JSON.stringify(r.govde)); return r.govde; };
async function temel(iste) {
  tamam(await iste('/v1/tanimlar/ekipman', { kayitlar: ['FL-01', 'FL-02', 'FL-003'].map((kod) => ({ kod, ad: `Forklift ${kod}`, tip: 'forklift', bolge: 'Sevkiyat', devreye: '2020-01-01' })) }));
  tamam(await iste('/v1/tanimlar/tur', { kayit: { kod: 'FL-HID', ad: 'Hidrolik kaçak', tip: 'forklift', kayip: 'ariza', uzmanlik: 'hidrolik', onem: 'yuksek' } }));
  tamam(await iste('/v1/tanimlar/kisi', { kayit: { kod: 'K-MKAYA', ad: 'Mehmet Kaya', rol: 'teknisyen', vardiya: 1, uzmanlik: 'hidrolik:1' } }));
}

test('AD-02: örnek katalogla aynı kod taşıyan kurum kaydı listede görünür ve arızası kaydedilir', async () => {
  const { iste, kapat } = await kur();
  try {
    await temel(iste);
    const t = tamam(await iste('/v1/tanimlar'));
    assert.deepEqual(t.ekipmanlar.map((e) => e.kod), ['FL-003', 'FL-01', 'FL-02']);
    assert.equal(t.ekipmanlar[1].ad, 'Forklift FL-01');
    assert.equal(t.ekipmanlar[1].yerlesik, false);
    assert.deepEqual(t.turler.map((x) => x.kod), ['FL-HID']);
    assert.deepEqual(t.kisiler.map((x) => x.ad), ['Mehmet Kaya']);
    assert.equal((await iste('/v1/arizalar', { ekipman: 'FL-01', tur: 'FL-HID', bildiren: 'K-MKAYA' }, NABIZ)).durum, 201);
  } finally { await kapat(); }
});

test('AD-02: eski sürümde kaybolan kayıt güncellemeden sonra kendiliğinden geri gelir', async () => {
  const { iste, store, dizin, kapat } = await kur();
  store.tanimYaz([{ tur: 'ekipman', kod: 'RT-01', islem: 'ekle', veri: { tip: 'reach_truck', ad: 'Bizim RT', bolge: 'Ana depo', devreye: '2024-01-01', pasif: false } }]);
  // Demo döneminden kalan ad düzeltmesi ise örnek kaydı geri getirmez
  store.tanimYaz([{ tur: 'ekipman', kod: 'RT-02', islem: 'duzelt', veri: { tip: 'reach_truck', ad: 'Örnek adı', bolge: 'Ana depo', devreye: '2024-01-01', pasif: false } }]);
  await kapat();
  const y = await kur({}, dizin);
  try { assert.deepEqual(tamam(await y.iste('/v1/tanimlar')).ekipmanlar.map((e) => e.kod), ['RT-01']); } finally { await y.kapat(); }
  assert.ok(iste);
});

test('AD-03: kurumda 300 operatör tek dosyada alınır; demoda 60 sınırı durur', async () => {
  const { iste, kapat } = await kur();
  try {
    const kayitlar = Array.from({ length: 300 }, (_, i) => ({ kod: `K-OP${i}`, ad: `Operatör ${i}`, rol: 'operator', vardiya: (i % 3) + 1 }));
    assert.equal(tamam(await iste('/v1/tanimlar/kisi', { kayitlar })).eklenen, 300);
    assert.equal(tamam(await iste('/v1/tanimlar')).kisiler.length, 300);
  } finally { await kapat(); }
  const d = await kur({ SENTETIK: 'true', ORNEK_TANIMLAR: 'true', TANIM_ANAHTARLARI: '' , ISTEMCI_ANAHTARLARI: `nabiz:${NABIZ}` });
  try {
    const kayitlar = Array.from({ length: 61 }, (_, i) => ({ kod: `K-OP${i}`, ad: `Operatör ${i}`, rol: 'operator', vardiya: 1 }));
    assert.equal((await d.iste('/v1/tanimlar/kisi', { kayitlar }, NABIZ)).durum, 400);
  } finally { await d.kapat(); }
});

const GECMIS = ['Ekipman;Arıza türü;Başlangıç;Bitiş;Çözen;Yapılan işlem',
  'FL-01;FL-HID;12.03.2025 09:10;12.03.2025 10:40;Mehmet Kaya;Hortum değişti',
  'FL-02;Hidrolik kaçak;2025-06-01 14:00;2025-06-01 15:00;;',
  'FL-01;Planlı bakım;10.12.2026 08:00;10.12.2026 10:00;K-MKAYA;Periyodik bakım'].join('\r\n');

test('AD-05: Excel\'deki geçmiş alınır; bakım takvimi kurulur; aynı dosya ikinci kez çift kayıt açmaz', async () => {
  const { iste, kapat } = await kur();
  try {
    await temel(iste);
    assert.equal((await iste('/v1/arizalar/ice', { csv: GECMIS }, NABIZ)).durum, 403, 'uygulama anahtarı geçmiş yazamaz');
    const d = tamam(await iste('/v1/arizalar/ice', { csv: GECMIS, dene: true }, YONETICI));
    assert.deepEqual([d.yeni, d.planliBakim, d.ilkGun], [3, 1, '2025-03-12']);
    assert.equal(tamam(await iste('/v1/arizalar?gun=1000')).toplam, 0, 'dene hiçbir şey yazmaz');
    assert.equal(tamam(await iste('/v1/arizalar/ice', { csv: GECMIS }, YONETICI)).yazilan, 3);
    const l = tamam(await iste('/v1/arizalar?gun=1000'));
    assert.equal(l.toplam, 3);
    assert.equal(l.kayitlar.find((k) => k.baslangic.startsWith('2025-03-12')).sure_dk, 90);
    const b = tamam(await iste('/v1/ekipman')).ekipmanlar.find((e) => e.kod === 'FL-01').bakim;
    assert.equal(b.sonBakim, '2026-12-10');
    assert.equal(b.sonrakiPlan, '2027-01-09');
    const y = tamam(await iste('/v1/arizalar/ice', { csv: GECMIS }, YONETICI));
    assert.deepEqual([y.yeni, y.atlanan], [0, 3]);
    // İndirilen liste aynı kapıdan geri alınır (şablon budur)
    const csv = (await iste('/v1/disa/arizalar.csv')).govde;
    assert.match(csv, /FL-01;FL-HID;2025-03-12 09:10;2025-03-12 10:40/);
    assert.equal(tamam(await iste('/v1/arizalar/ice', { csv, dene: true }, YONETICI)).atlanan, 3);
  } finally { await kapat(); }
});

test('AD-05: hatalı satır numarasıyla söylenir ve hiçbiri yazılmaz', async () => {
  const { iste, kapat } = await kur();
  try {
    await temel(iste);
    const r = await iste('/v1/arizalar/ice', { csv: GECMIS + '\r\nFL-99;FL-HID;12.03.2025 09:10;12.03.2025 10:40;;\r\nFL-01;FL-HID;31.02.2025 09:10;12.03.2025 10:40;;' }, YONETICI);
    assert.equal(r.durum, 400);
    assert.match(r.govde.hata, /5\. satır: Ekipman kodu tanınmıyor: FL-99/);
    assert.match(r.govde.hata, /6\. satır: Başlangıç/);
    assert.equal(tamam(await iste('/v1/arizalar?gun=1000')).toplam, 0);
  } finally { await kapat(); }
});

test('AD-08: vardiya aralıkları: gece yarısını aşan vardiya saatlerinin çoğunun düştüğü güne yazılır', () => {
  assert.deepEqual(aralikKur(23, 7), { basSaat: -1, bitSaat: 7 });
  assert.deepEqual(aralikKur(16, 0), { basSaat: 16, bitSaat: 24 });
  assert.deepEqual(aralikKur(16, 2), { basSaat: 16, bitSaat: 26 });
  assert.deepEqual(aralikKur(20, 8), { basSaat: -4, bitSaat: 8 });
  try {
    for (const [s, no] of [[0, 3], [7.99, 3], [8, 1], [16, 2], [23.99, 2]]) assert.deepEqual(vardiyaBul(anMs('2026-12-24', 0, Math.round(s * 60))), { gun: '2026-12-24', no }, 'varsayılan düzen değişmedi');
    takvimKur({ vardiyalar: [{ no: 1, basSaat: 7, bitSaat: 15 }, { no: 2, basSaat: 15, bitSaat: 23 }, { no: 3, basSaat: -1, bitSaat: 7 }] });
    assert.deepEqual(vardiyaBul(anMs('2026-12-24', 23, 30)), { gun: '2026-12-25', no: 3 });
    assert.deepEqual(vardiyaBul(anMs('2026-12-24', 7, 30)), { gun: '2026-12-24', no: 1 });
    assert.equal(sonrakiVardiya(anMs('2026-12-24', 22, 50)).no, 3);
    takvimKur({ vardiyalar: [{ no: 1, basSaat: 8, bitSaat: 18 }] });
    assert.deepEqual(vardiyaBul(anMs('2026-12-24', 20)), { gun: '2026-12-24', no: null }, 'vardiya dışı');
  } finally { takvimKur(); }
});

test('AD-08: 07-15-23 düzeni ve kapalı pazar: arıza doğru vardiyaya, planlı süre yalnız çalışılan güne', async () => {
  const { iste, kapat, dizin } = await kur();
  try {
    await temel(iste);
    for (const [g, alan] of [[{ vardiyalar: [{ bas: '07:00', bit: '15:00' }, { bas: '14:00', bit: '23:00' }], calismaGunleri: [1] }, 'vardiyalar'], [{ vardiyalar: [{ bas: '7', bit: '15:00' }], calismaGunleri: [1] }, 'vardiyalar'], [{ vardiyalar: [{ bas: '07:00', bit: '15:00' }], calismaGunleri: [] }, 'calismaGunleri'], [{ vardiyalar: [{ bas: '07:00', bit: '15:00' }], calismaGunleri: [1], tatiller: ['2027-02-30'] }, 'tatiller']]) {
      const r = await iste('/v1/tanimlar/takvim', g);
      assert.equal(r.durum, 400); assert.equal(r.govde.kod, `alan:${alan}`);
    }
    tamam(await iste('/v1/tanimlar/takvim', { vardiyalar: [{ bas: '07:00', bit: '15:00' }, { bas: '15:00', bit: '23:00' }, { bas: '23:00', bit: '07:00' }], calismaGunleri: [1, 2, 3, 4, 5, 6], tatiller: ['2026-12-22'] }));
    const ana = tamam(await iste('/v1/ana-veriler'));
    assert.deepEqual(ana.vardiyalar.map((v) => [v.no, v.basSaat, v.bitSaat]), [[1, 7, 15], [2, 15, 23], [3, -1, 7]]);
    assert.deepEqual(ana.takvim.tatiller, ['2026-12-22']);
    const a = await iste('/v1/arizalar', { ekipman: 'FL-01', tur: 'FL-HID', baslangic: isoTr(anMs('2026-12-23', 15, 30)) }, NABIZ);
    assert.equal(a.govde.vardiya, 2);
    assert.equal((await iste('/v1/arizalar', { ekipman: 'FL-02', tur: 'FL-HID', baslangic: isoTr(anMs('2026-12-23', 23, 30)) }, NABIZ)).govde.vardiya, 3);
    // 18-24 Aralık: 20'si pazar, 22'si tatil. Tam günler 18, 19, 21, 23 (4×1440 dk) + bugün 23:00'ten 14:30'a 930 dk. Kurulum geçmişi için eski kayıt gerekir.
    tamam(await iste('/v1/arizalar/ice', { csv: GECMIS }, YONETICI));
    const oz = tamam(await iste('/v1/ozet?gun=7')).ekipmanlar.find((e) => e.kod === 'FL-003');
    assert.ok(Math.abs(oz.planliDk - (4 * 1440 + 930)) <= 2, `planlı ${oz.planliDk}`);
  } finally { await kapat(); }
  const y = await kur({}, dizin);
  try { assert.equal(tamam(await y.iste('/v1/tanimlar')).takvim.vardiyalar[0].bas, '07:00', 'yeniden başlatınca kalır'); } finally { await y.kapat(); }
});

test('NB-05: WMS iş adedi CSV ya da API ile girer; planlı süre takvimden, duruş kayıtlardan gelir', async () => {
  const { iste, kapat } = await kur();
  try {
    await temel(iste);
    assert.equal(tamam(await iste('/v1/uretim?gun=7')).kaynak, 'yok');
    const a = await iste('/v1/arizalar', { ekipman: 'FL-01', tur: 'FL-HID', baslangic: isoTr(anMs('2026-12-23', 9)) }, NABIZ);
    tamam(await iste(`/v1/arizalar/${a.govde.id}/kapat`, { cozen: 'K-MKAYA', islem: 'Hortum', bitis: isoTr(anMs('2026-12-23', 10)) }, NABIZ));
    const csv = 'Gün;Vardiya;Ekipman;İş adedi;Hatalı\r\n23.12.2026;1;FL-01;150;3';
    assert.equal(tamam(await iste('/v1/uretim/ice', { csv, dene: true }, NABIZ)).okunan, 1);
    assert.equal(tamam(await iste('/v1/uretim?gun=7')).satirlar.length, 0);
    tamam(await iste('/v1/uretim/ice', { csv }, NABIZ));
    tamam(await iste('/v1/uretim', { satirlar: [{ gun: '2026-12-23', vardiya: 1, ekipman: 'FL-01', uretilen: 160, hatali: 3 }] }, NABIZ));
    const u = tamam(await iste('/v1/uretim?gun=7'));
    assert.equal(u.kaynak, 'gercek');
    assert.deepEqual(u.satirlar.map(({ planli_dk, durus_dk, uretilen, hatali, tip }) => ({ planli_dk, durus_dk, uretilen, hatali, tip })), [{ planli_dk: 480, durus_dk: 60, uretilen: 160, hatali: 3, tip: 'forklift' }]);
    for (const s of [{ gun: '2026-12-24', vardiya: 2, ekipman: 'FL-01', uretilen: 1 }, { gun: '2026-12-23', vardiya: 1, ekipman: 'FL-01', uretilen: '1.200' }, { gun: '2026-12-23', vardiya: 1, ekipman: 'FL-01', uretilen: 5, hatali: 6 }]) assert.equal((await iste('/v1/uretim', { satirlar: [s] }, NABIZ)).durum, 400, JSON.stringify(s));
  } finally { await kapat(); }
});

// Sınırlar iki ortamda da tutmalı (27 Aralık 2026): bugünkü oranlar Node.js 26 CI'da 101 / 6,8 / 96 / 0,6, Node.js 22 yüklü makinede en çok
// 185 / 10,3 / 153 / 1,3; üç katı ikisinde de sınırı aşar (tests/olcum.mjs): duvar süresi, aynı makinede koşan sabit işe bölünür
const BUYUK = 250, KUCUK = 17, PANO = 230, KUCUK_PANO = 1.7;
test('büyük kurum: 1.000 ekipman, 1.000 kişi, 20.000 geçmiş kayıt: alma ve pano kabul edilir sürede', async () => {
  const { iste, kapat } = await kur();
  try {
    await temel(iste);
    const zor = (f) => async (i) => { for (let k = 0; k < (Number(process.env.YAVASLAT) || 1); k++) await f(i, k); if (process.env.BEKLET) await new Promise((r) => setTimeout(r, Number(process.env.BEKLET))); }; // testin kendini sınaması için
    // Pano dakikada bir önbellekten gelir: her tekrar başka dönem ister. Küçük kurumda da ölçülür: 200 ms'lik bekleme büyükte kaybolur
    const panoAc = async (i, k) => tamam(await iste(`/v1/pano?donem=ozel&bas=${gunEkle('2026-11-24', -(i * 10 + k))}&bit=2026-12-24`));
    const kucukPano = await oranOlc(zor(panoAc), { tekrar: 9 });
    tamam(await iste('/v1/tanimlar/ekipman', { kayitlar: Array.from({ length: 1000 }, (_, i) => ({ kod: `FK-${i}`, ad: `Forklift ${i}`, tip: 'forklift', bolge: 'Depo', devreye: '2020-01-01' })) }));
    tamam(await iste('/v1/tanimlar/kisi', { kayitlar: Array.from({ length: 1000 }, (_, i) => ({ kod: `K-P${i}`, ad: `Kişi ${i}`, rol: 'operator', vardiya: 1 })) }));
    const satir = Array.from({ length: 20000 }, (_, i) => { const g = isoTr(anMs('2026-12-23', 0) - i * 3600e3 * 0.8).slice(0, 16).replace('T', ' '); return `FK-${i % 1000};FL-HID;${g};${g};K-P${i % 1000};Onarıldı`; });
    const BAS = 'Ekipman;Arıza türü;Başlangıç;Bitiş;Bildiren;Yapılan işlem';
    const buyukSatir = (k) => (k ? satir.map((x) => x.replace(/:\d\d;/g, `:${30 + k};`)) : satir);
    let yazildi = 0;
    const buyuk = await oranOlc(zor(async (i, k) => { yazildi = tamam(await iste('/v1/arizalar/ice', { csv: [BAS, ...buyukSatir(k)].join('\r\n') }, YONETICI)).yazilan; }), { tekrar: 1, isinma: 0 });
    assert.equal(yazildi, 20000);
    // Küçük dosya: 200 ms'lik bir bekleme 20.000 satırlık almada kaybolur, burada görünür. Her tekrar başka saatler yazar.
    const kucukSatir = (i, k) => Array.from({ length: 300 }, (_, n) => { const g = isoTr(anMs('2024-06-01', 0) + ((i * 10 + k) * 300 + n) * 60e3).slice(0, 16).replace('T', ' '); return `FK-${n};FL-HID;${g};${g};K-P${n};Onarıldı`; });
    const kucuk = await oranOlc(zor(async (i, k) => assert.equal(tamam(await iste('/v1/arizalar/ice', { csv: [BAS, ...kucukSatir(i, k)].join('\r\n') }, YONETICI)).yazilan, 300)), { tekrar: 9 });
    const pano = await oranOlc(zor(panoAc), { tekrar: 7, isinma: 1 });
    for (const [ad, o, sinir] of [['20.000 satır alma', buyuk, BUYUK], ['300 satır alma', kucuk, KUCUK], ['pano', pano, PANO], ['küçük kurumda pano', kucukPano, KUCUK_PANO]]) {
      console.log(`# ${ad}: ${o.oran.toFixed(1)} referans iş (${o.ms.toFixed(0)} ms, referans ${o.referansMs.toFixed(2)} ms), sınır ${sinir}`);
      assert.ok(o.oran < sinir, `${ad}: referans işin ${o.oran.toFixed(1)} katı, sınır ${sinir}`);
    }
  } finally { await kapat(); }
});

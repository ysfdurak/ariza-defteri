// Zor veri turu (27 Aralık 2026). Her test düzeltmeden önce kırmızıydı.
//   01 dönemde 100.000'den çok kayıt olunca özet, Pareto ve kayıp dağılımı yalnız en yeni 100.000 kaydı sayıyordu
//   02 arizalar.csv 100.000 satırda sessizce kesiliyordu (en yeni kayıtlar dosyada yoktu)
//   03 geçmiş kayıt dosyasında kapanmayan tırnak aradaki satırları yutuyor, "okunan" eksik çıkıyor, uyarı verilmiyordu
//   04 vardiya sınırını aşan planlı bakımda özetin planlı süresi /v1/uretim ile tutmuyordu
// Ortak kurallar: K2 (sessiz üst sınır yok), K4 (bozuk dosya sessizce okunmaz).
import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { loadConfig } from '../server/config.js';
import { openStore } from '../server/store.js';
import { createApp } from '../server/app.js';
import { anMs } from '../src/cekirdek/zaman.js';
import { takvimKur } from '../src/cekirdek/vardiya.js';

const NABIZ = 'n'.repeat(40), YONETICI = 'v'.repeat(40), TANIM = 't'.repeat(40);
const SIMDI = anMs('2026-12-24', 14, 30);

async function kur() {
  const config = loadConfig({ DATA_DIR: mkdtempSync(join(tmpdir(), 'ariza-zor-')), APP_URL: 'https://ariza.ornek.test/', SENTETIK: 'false', ORNEK_TANIMLAR: 'false', TANIM_ANAHTARLARI: TANIM, YONETICI_ANAHTARLARI: YONETICI, ISTEMCI_ANAHTARLARI: `nabiz:${NABIZ}`, DAKIKALIK_ISTEK: '1000' });
  assert.deepEqual(config.errors, []);
  const store = openStore(config.dbFile);
  const app = createApp({ config, store, simdi: () => SIMDI });
  const server = createServer(app.handle);
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const kok = `http://127.0.0.1:${server.address().port}`;
  const iste = (yol, govde, anahtar = TANIM) => fetch(kok + yol, govde === undefined ? {} : { method: 'POST', headers: { 'content-type': 'application/json', authorization: `Bearer ${anahtar}` }, body: JSON.stringify(govde) })
    .then(async (r) => ({ durum: r.status, govde: r.headers.get('content-type').includes('json') ? await r.json() : await r.text() }));
  return { iste, store, kapat: async () => { await new Promise((r) => server.close(r)); store.close(); takvimKur(); } };
}
const tamam = (r) => { assert.equal(r.durum, 200, JSON.stringify(r.govde)); return r.govde; };
async function temel(iste) {
  tamam(await iste('/v1/tanimlar/ekipman', { kayitlar: ['FL-01', 'FL-02', 'FL-03', 'FL-04'].map((kod) => ({ kod, ad: `Forklift ${kod}`, tip: 'forklift', bolge: 'Sevkiyat', devreye: '2020-01-01' })) }));
  tamam(await iste('/v1/tanimlar/tur', { kayit: { kod: 'FL-HID', ad: 'Hidrolik kaçak', tip: 'forklift', kayip: 'ariza', uzmanlik: 'hidrolik', onem: 'yuksek' } }));
}

// --- 01 ve 02 (K2): sınır + 1 kayıt ------------------------------------------------------------------------------
test('01, 02 (K2): 100.001 kayıtta özet, Pareto, kayıp dağılımı ve pano gerçek sayıyı verir; arizalar.csv tamdır', async () => {
  const { iste, store, kapat } = await kur();
  try {
    await temel(iste);
    // FL-01'de 2 dakikada bir, 1 dakikalık, çakışmayan 100.001 arıza: en eskisi 139 gün önce, en yenisi 2 dakika önce bitti
    const N = 100_001;
    const kayitlar = Array.from({ length: N }, (_, i) => {
      const bas = SIMDI - (N - i) * 120_000;
      return { gun: new Date(bas + 3 * 3600e3).toISOString().slice(0, 10), ekipman: 'FL-01', tur: 'FL-HID', kayip: 'ariza', onem: 'yuksek', vardiya: 1, baslangic: bas, bitis: bas + 60_000, sure_dk: 1, islem: 'Geçmiş kayıt', yazan: 'test', kapatan: 'test' };
    });
    store.gecmisEkle(kayitlar, SIMDI);
    assert.equal(tamam(await iste('/v1/arizalar?gun=365&limit=1')).toplam, N, 'veritabanındaki sayı');

    const o = tamam(await iste('/v1/ozet?gun=365'));
    const fl = o.ekipmanlar.find((e) => e.kod === 'FL-01');
    assert.equal(fl.arizaSayisi, N, 'ekipman özetinde arıza sayısı kesilmez');
    assert.equal(fl.durusDk, N, 'duruş dakikası kesilmez');
    assert.deepEqual([o.pareto[0].adet, o.pareto[0].durusDk], [N, N], 'Pareto bütün kayıttan');
    const ariza = o.kayiplar.find((k) => k.kod === 'ariza') ?? o.kayiplar[0];
    assert.equal(ariza.adet, N, 'kayıp dağılımı bütün kayıttan');

    const p = tamam(await iste('/v1/pano?donem=ozel&bas=2026-01-01'));
    assert.equal(p.kartlar.ariza, N, 'pano kartı');
    assert.equal(p.kayitSayisi, N, 'panodaki kayıt sayısı');

    const csv = (await iste('/v1/disa/arizalar.csv?gun=365')).govde;
    const satirlar = csv.trimEnd().split('\r\n');
    assert.equal(satirlar.length - 1, N, 'CSV veri satırı sayısı = kayıt sayısı');
    assert.match(satirlar[1], /^FL-01;FL-HID;2026-08-07 /, 'ilk satır en eski kayıt');
    assert.match(satirlar.at(-1), /^FL-01;FL-HID;2026-12-24 14:28;2026-12-24 14:29;/, 'son satır en yeni kayıt (eskiden dosyada yoktu)');
    assert.equal(new Set(satirlar.slice(1).map((s) => s.split(';')[11])).size, N, 'parça sınırında yinelenen ya da atlanan kayıt yok');
  } finally { await kapat(); }
});

test('02 (K2): parça sınırında aynı dakikada başlayan kayıtlar ne yinelenir ne atlanır', async () => {
  const { iste, store, kapat } = await kur();
  try {
    await temel(iste);
    // Aynı başlangıçlı 25 kayıt, 10'luk parçalarla okununca hepsi bir kez gelmeli (anahtar: başlangıç + kayıt no)
    const bas = SIMDI - 3600e3;
    store.gecmisEkle(Array.from({ length: 25 }, (_, i) => ({ gun: '2026-12-24', ekipman: `FL-0${(i % 4) + 1}`, tur: 'FL-HID', kayip: 'ariza', onem: 'yuksek', vardiya: 1, baslangic: bas, bitis: bas + 60_000, sure_dk: 1, islem: 'x', yazan: 't', kapatan: 't' })), SIMDI);
    const hepsi = [];
    let sonra = null;
    for (;;) {
      const p = store.kayitlar({ simdi: SIMDI, yeniEnUstte: false, limit: 10, sonra });
      hepsi.push(...p.map((k) => k.id));
      assert.ok(hepsi.length <= 25, 'kalınan yer (sonra) dikkate alınmıyor: aynı parça yeniden geldi');
      if (p.length < 10) break;
      sonra = { baslangic: p.at(-1).baslangic, id: p.at(-1).id };
    }
    assert.equal(hepsi.length, 25);
    assert.equal(new Set(hepsi).size, 25);
    assert.equal(store.kayitlar({ simdi: SIMDI }).length, 25, 'limit verilmeyince üst sınır yok');
  } finally { await kapat(); }
});

// --- 03 (K4): bozuk dosya sessizce okunmaz -----------------------------------------------------------------------
const BASLIK = 'Ekipman;Arıza türü;Başlangıç;Bitiş;Çözen;Yapılan işlem;Açıklama';
const satir = (i, aciklama = 'not') => `FL-0${(i % 4) + 1};FL-HID;${String((i % 28) + 1).padStart(2, '0')}.03.2025 ${String(i % 24).padStart(2, '0')}:${String(i % 60).padStart(2, '0')};${String((i % 28) + 1).padStart(2, '0')}.03.2025 ${String(i % 24).padStart(2, '0')}:59;;onarıldı;${aciklama}`;
const dosya = (n, degisen = {}) => [BASLIK, ...Array.from({ length: n }, (_, i) => degisen[i + 1] ?? satir(i))].join('\r\n');

test('03 (K4): sağlam dosyada okunan = dosyadaki veri satırı', async () => {
  const { iste, kapat } = await kur();
  try {
    await temel(iste);
    const d = tamam(await iste('/v1/arizalar/ice', { csv: dosya(40) + '\r\n\r\n', dene: true }, YONETICI));
    assert.deepEqual([d.dosyaSatiri, d.okunan, d.uyarilar], [40, 40, []]);
  } finally { await kapat(); }
});

test('03 (K4): kapanmayan tırnak satır numarasıyla reddedilir (3.000 satırın 1.001\'i yutuluyordu), hiçbiri yazılmaz', async () => {
  const { iste, kapat } = await kur();
  try {
    await temel(iste);
    // Bulgudaki dosya: 1001. veri satırının açıklaması tırnakla başlayıp kapanmıyor, 2001. satırda tek bir tırnak daha var
    const csv = dosya(3000, { 1001: satir(1000, '"hortum 12 degisti'), 2001: satir(2000, 'vana 3" degisti') });
    for (const dene of [true, false]) {
      const r = await iste('/v1/arizalar/ice', { csv, ...(dene ? { dene } : {}) }, YONETICI);
      assert.equal(r.durum, 400, JSON.stringify(r.govde));
      assert.match(r.govde.hata, /1002\. satır/, 'tırnağın açıldığı satır (başlık 1. satır)');
      assert.match(r.govde.hata, /2002\. satır/, 'kapandığı satır');
      assert.match(r.govde.hata, /1\.?000 satır/, 'kaç satırın yutulduğu');
    }
    assert.equal(tamam(await iste('/v1/arizalar?gun=1000')).toplam, 0);

    // Dosya sonuna kadar kapanmayan tırnak: yutulan metin kısa olduğu için eskiden hiç hata çıkmıyordu (okunan 2)
    const kisa = await iste('/v1/arizalar/ice', { csv: dosya(4, { 2: satir(1, '"hortum') }), dene: true }, YONETICI);
    assert.equal(kisa.durum, 400, JSON.stringify(kisa.govde));
    assert.match(kisa.govde.hata, /3\. satır.*kapanm/);

    // Tek hücresi 33.000 karakter olan satır eskiden hatasız atlanıyordu (3 satırdan 2'si okunuyordu)
    const uzun = await iste('/v1/arizalar/ice', { csv: dosya(3, { 2: satir(1, 'x'.repeat(33_000)) }), dene: true }, YONETICI);
    assert.equal(uzun.durum, 400, JSON.stringify(uzun.govde));
    assert.match(uzun.govde.hata, /3\. satır/);
  } finally { await kapat(); }
});

test('03 (K4): alan sayısı başlıktan fazla olan satır sütun kaydırmaz, sayısı ve ilk satır numarasıyla reddedilir', async () => {
  const { iste, kapat } = await kur();
  try {
    await temel(iste);
    // Açıklamada tırnaksız noktalı virgül: 8 alan (başlık 7)
    const r = await iste('/v1/arizalar/ice', { csv: dosya(10, { 4: satir(3, 'hortum; vana'), 7: satir(6, 'a;b;c') }), dene: true }, YONETICI);
    assert.equal(r.durum, 400, JSON.stringify(r.govde));
    assert.match(r.govde.hata, /2 satırın alan sayısı başlıktan fazla/);
    assert.match(r.govde.hata, /ilk örnek: 5\. satır/);
  } finally { await kapat(); }
});

test('03 (K4): alan sayısı başlıktan az olan satır uyarıyla okunur; sayılar tutar', async () => {
  const { iste, kapat } = await kur();
  try {
    await temel(iste);
    // Excel, sondaki boş hücrelerin ayraçlarını yazmayabilir: satır geçerlidir ama kullanıcı bilmeli
    const d = tamam(await iste('/v1/arizalar/ice', { csv: dosya(10, { 3: 'FL-01;FL-HID;05.03.2025 02:02;05.03.2025 02:59', 9: 'FL-02;FL-HID;06.03.2025 02:02;06.03.2025 02:59;;' }), dene: true }, YONETICI));
    assert.deepEqual([d.dosyaSatiri, d.okunan], [10, 10]);
    assert.equal(d.uyarilar.length, 1);
    assert.match(d.uyarilar[0], /2 satırın alan sayısı başlıktan az/);
    assert.match(d.uyarilar[0], /ilk örnek: 4\. satır/);
  } finally { await kapat(); }
});

test('03 (K4): tanım ve üretim dosyalarında da kapanmayan tırnak reddedilir', async () => {
  const { iste, kapat } = await kur();
  try {
    await temel(iste);
    const u = await iste('/v1/uretim/ice', { csv: 'Gün;Vardiya;Ekipman;İş adedi\r\n2026-12-23;1;FL-01;100\r\n2026-12-23;2;"FL-01;100\r\n2026-12-22;1;FL-01;90', dene: true }, YONETICI);
    assert.equal(u.durum, 400, JSON.stringify(u.govde));
    assert.match(u.govde.hata, /3\. satır.*kapanm/);
    const t = await iste('/v1/tanimlar/kisi/ice', { csv: 'Kod;Ad;Rol;Vardiya\r\nK-A;Ali;operator;1\r\nK-B;"Veli;operator;1\r\nK-C;Can;operator;1', dene: true });
    assert.equal(t.durum, 400, JSON.stringify(t.govde));
    assert.match(t.govde.hata, /3\. satır.*kapanm/);
  } finally { await kapat(); }
});

// --- 04: vardiya sınırını aşan planlı bakım ----------------------------------------------------------------------
test('04: vardiya sınırını aşan planlı bakım her vardiyadan o vardiyaya düşen kadar düşülür; özet /v1/uretim ile tutar', async () => {
  const { iste, kapat } = await kur();
  try {
    await temel(iste);
    // Varsayılan takvim 08-16 / 16-24 / 00-08. Veri 10.12.2026'da başlar; şimdi 24.12.2026 14:30.
    // Bakımsız ekipman: 14 gün x 1.440 + 24 Aralık 00-08 (480) + 08:00-14:30 (390) = 21.030 dk
    const csv = ['Ekipman;Arıza türü;Başlangıç;Bitiş',
      'FL-01;Planlı bakım;10.12.2026 12:00;10.12.2026 22:00',   // 1. vardiyada 240, 2. vardiyada 360 = 600 dk
      'FL-02;Planlı bakım;10.12.2026 08:00;10.12.2026 18:00',   // 480 + 120 = 600 dk
      'FL-03;Planlı bakım;10.12.2026 15:00;10.12.2026 17:00',   // 60 + 60 = 120 dk
    ].join('\r\n');
    assert.equal(tamam(await iste('/v1/arizalar/ice', { csv }, YONETICI)).yazilan, 3);
    const o = tamam(await iste('/v1/ozet?gun=30'));
    const planli = Object.fromEntries(o.ekipmanlar.map((e) => [e.kod, e.planliDk]));
    assert.deepEqual(planli, { 'FL-01': 20_430, 'FL-02': 20_430, 'FL-03': 20_910, 'FL-04': 21_030 });

    // Aynı gün için /v1/uretim: vardiya vardiya aynı sayı
    tamam(await iste('/v1/uretim', { satirlar: ['FL-01', 'FL-02', 'FL-03'].flatMap((ekipman) => [1, 2, 3].map((vardiya) => ({ gun: '2026-12-10', vardiya, ekipman, uretilen: 100, hatali: 0 }))) }, NABIZ));
    const u = tamam(await iste('/v1/uretim?gun=30')).satirlar;
    const vardiyalar = (kod) => [3, 1, 2].map((v) => u.find((s) => s.ekipman === kod && s.vardiya === v).planli_dk);
    assert.deepEqual(vardiyalar('FL-01'), [480, 240, 120]);
    assert.deepEqual(vardiyalar('FL-02'), [480, 0, 360]);
    assert.deepEqual(vardiyalar('FL-03'), [480, 420, 420]);
    const gun = tamam(await iste('/v1/ozet?bas=2026-12-10&bit=2026-12-10'));
    for (const kod of ['FL-01', 'FL-02', 'FL-03']) {
      assert.equal(gun.ekipmanlar.find((e) => e.kod === kod).planliDk, vardiyalar(kod).reduce((a, b) => a + b, 0), `${kod}: özet = /v1/uretim toplamı`);
    }
  } finally { await kapat(); }
});

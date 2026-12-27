// Zor veri turu (27 Aralık 2026). Her test düzeltmeden önce kırmızıydı.
//   01 dönemde 100.000'den çok kayıt olunca özet, Pareto ve kayıp dağılımı yalnız en yeni 100.000 kaydı sayıyordu
//   02 arizalar.csv 100.000 satırda sessizce kesiliyordu (en yeni kayıtlar dosyada yoktu)
//   03 geçmiş kayıt dosyasında kapanmayan tırnak aradaki satırları yutuyor, "okunan" eksik çıkıyor, uyarı verilmiyordu
//   04 vardiya sınırını aşan planlı bakımda özetin planlı süresi /v1/uretim ile tutmuyordu
//   İkinci tur: dosyanın sonundaki bölüm
// Ortak kurallar: K2 (sessiz üst sınır yok), K4 (bozuk dosya sessizce okunmaz).
import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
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

async function kur(simdi = SIMDI) {
  const config = loadConfig({ DATA_DIR: mkdtempSync(join(tmpdir(), 'ariza-zor-')), APP_URL: 'https://ariza.ornek.test/', SENTETIK: 'false', ORNEK_TANIMLAR: 'false', TANIM_ANAHTARLARI: TANIM, YONETICI_ANAHTARLARI: YONETICI, ISTEMCI_ANAHTARLARI: `nabiz:${NABIZ}`, DAKIKALIK_ISTEK: '1000' });
  assert.deepEqual(config.errors, []);
  const store = openStore(config.dbFile);
  const app = createApp({ config, store, simdi: () => simdi });
  const server = createServer(app.handle);
  server.keepAliveTimeout = 120_000; // 100.000 kayıt eşzamanlı yazılırken 5 sn'yi geçen yavaş makinede havuzdaki bağlantı düşüp "fetch failed" veriyordu
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const kok = `http://127.0.0.1:${server.address().port}`;
  const iste = (yol, govde, anahtar = TANIM) => fetch(kok + yol, govde === undefined ? {} : { method: 'POST', headers: { 'content-type': 'application/json', authorization: `Bearer ${anahtar}` }, body: JSON.stringify(govde) })
    .then(async (r) => ({ durum: r.status, govde: r.headers.get('content-type').includes('json') ? await r.json() : await r.text() }));
  return { iste, store, dbFile: config.dbFile, kapat: async () => { await new Promise((r) => server.close(r)); store.close(); takvimKur(); } };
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
      assert.deepEqual(r.govde.satirSorunlari.map((x) => x.satir), [1002], 'satır, ekranın kendi dilinde yazması için ayrıca döner');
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
    assert.deepEqual(r.govde.satirSorunlari, [{ satir: 5, neden: 'alan-fazla' }, { satir: 8, neden: 'alan-fazla' }], 'iki satır, dosyadaki numarasıyla');
    assert.match(r.govde.hata, /5\. satır: Satırda başlıktakinden fazla alan var/);
  } finally { await kapat(); }
});

test('03 (K4): boş son hücrelerinin ayracı yazılmamış satır okunur, sayılar tutar; öteki satırlarda da boşluk varsa söylenmez', async () => {
  const { iste, kapat } = await kur();
  try {
    await temel(iste);
    // Excel, sondaki boş hücrelerin ayraçlarını yazmayabilir: satır geçerlidir. Açıklama başka satırda da boş: eksik alan şüphesi yok
    const d = tamam(await iste('/v1/arizalar/ice', { csv: dosya(10, { 1: 'FL-01;FL-HID;01.03.2025 02:02;01.03.2025 02:59;;;', 3: 'FL-01;FL-HID;05.03.2025 02:02;05.03.2025 02:59', 9: 'FL-02;FL-HID;06.03.2025 02:02;06.03.2025 02:59;;' }), dene: true }, YONETICI));
    assert.deepEqual([d.dosyaSatiri, d.okunan], [10, 10]);
    assert.deepEqual([d.uyarilar, d.kisaSatir], [[], 2]);
    assert.deepEqual(d.kuskulu, [], 'Excel\'in yazmadığı son hücreler onay istemez');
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

// ================================================================================================================
// İkinci tur (27 Aralık 2026): düzeltmenin getirdiği ya da yarım bıraktığı hatalar. Beklenenler elle hesaplandı.
// ================================================================================================================
test('gidiş dönüş: dışa aktarılan dosya (çok satırlı not, tırnak, ayraç, formül başlangıcı) boş kuruma aynen geri alınır', async () => {
  const METINLER = ['iki satır:\nhortum değişti\nvana sıkıldı', 'inç: 12" boru; "yedek" yok', 'a;b,c\td', '=2+2', '-kaçak sürüyor', '+90 arandı', '@bakım', 'Windows\r\nsatır sonu', 'ĞÜŞİÖÇ ığüşöç 🙂', '"', 'son satır;\n"tırnaklı"\n;'];
  const oku = (x) => tamam(x).kayitlar.map((k) => [k.ekipman.kod, k.baslangic, k.sure_dk, k.aciklama, k.islem]).sort((x1, y1) => (x1.join('|') < y1.join('|') ? -1 : 1));
  const dosyalar = [];
  let once;
  const a = await kur();   // iki kurulum sırayla açılır: katalog süreçte ortaktır
  try {
    await temel(a.iste);
    for (const [i, m] of METINLER.entries()) {
      const bas = `2026-12-2${i % 3}T0${i % 8}:1${i % 6}:00+03:00`, ekipman = `FL-0${(i % 4) + 1}`;
      const k = await a.iste('/v1/arizalar', { ekipman, tur: 'FL-HID', baslangic: bas, aciklama: m }, NABIZ);
      assert.equal(k.durum, 201, JSON.stringify(k.govde));
      a.store.gercekKapat(k.govde.id, { bitis: Date.parse(bas) + 30 * 60_000, cozen: null, islem: m }, SIMDI);
    }
    once = oku(await a.iste('/v1/arizalar?gun=30'));
    assert.deepEqual(once.map((x) => x[3]).sort(), [...METINLER].sort());
    for (const dil of ['&lang=en', '']) dosyalar.push((await a.iste(`/v1/disa/arizalar.csv?gun=30${dil}`)).govde);
  } finally { await a.kapat(); }
  const b = await kur();
  try {
    await temel(b.iste);
    for (const csv of dosyalar) {
      const d = tamam(await b.iste('/v1/arizalar/ice', { csv, dene: true }, YONETICI));
      assert.deepEqual([d.okunan, d.uyarilar, d.kuskulu], [METINLER.length, [], []], 'kendi dosyamız uyarısız okunur');
    }
    tamam(await b.iste('/v1/arizalar/ice', { csv: dosyalar[1] }, YONETICI));
    assert.deepEqual(oku(await b.iste('/v1/arizalar?gun=30')), once, 'metinler satır sonuna kadar aynı');
  } finally { await b.kapat(); }
});

test('sağlam ama kısa satırlı dosya (Excel boş son hücreleri yazmamış) reddedilmez; gerçekten kaymış satırı akışın denetimi söyler', async () => {
  const { iste, kapat } = await kur();
  try {
    await temel(iste);
    // 60 satır; altı sondan dördü başlıktaki 7 alandan kısa: 40 kısa satır
    const son = [';;', ';;Kayış gerildi', '', ';;Hortum değişti;3 kez denendi', ';;-', ';;;Parça beklendi'];
    const satirlar = Array.from({ length: 60 }, (_, i) => satir(i).split(';').slice(0, 4).join(';') + son[i % 6]);
    const d = tamam(await iste('/v1/arizalar/ice', { csv: [BASLIK, ...satirlar].join('\r\n'), dene: true }, YONETICI));
    assert.deepEqual([d.okunan, d.kuskulu.length, d.uyarilar.length, d.kisaSatir], [60, 0, 0, 40]);
    // Bitiş alanı düşmüş satır: "onarıldı" bitiş sütununa kayar
    const kaymis = satirlar.with(9, 'FL-02;FL-HID;10.03.2025 09:09;onarıldı');
    const r = await iste('/v1/arizalar/ice', { csv: [BASLIK, ...kaymis].join('\r\n') }, YONETICI);
    assert.equal(r.durum, 400);
    assert.match(r.govde.hata, /11\. satır: Bitiş/);
    assert.equal(tamam(await iste('/v1/arizalar?gun=1000')).toplam, 0);
  } finally { await kapat(); }
});

test('5-01: üretim dosyasında fazla alanlı satır sessizce düşmez; hiçbir satır yazılmaz, onay da yetmez', async () => {
  const { iste, kapat } = await kur();
  try {
    await temel(iste);
    const csv = 'Gün;Vardiya;Ekipman;İş adedi\r\n2026-12-15;1;FL-01;100\r\n2026-12-15;1;FL-02;;200\r\n2026-12-15;1;FL-03;300\r\n2026-12-15;2;FL-03;300';
    for (const ek of [{ dene: true }, {}, { onay: true }]) {
      const r = await iste('/v1/uretim/ice', { csv, ...ek }, NABIZ);
      assert.equal(r.durum, 400, JSON.stringify(r.govde));
      assert.deepEqual(r.govde.satirSorunlari, [{ satir: 3, neden: 'alan-fazla' }]);
    }
    assert.equal(tamam(await iste('/v1/uretim?gun=30')).satirlar.length, 0);
    assert.equal(tamam(await iste('/v1/uretim/ice', { csv: csv.replace(';;200', ';200') }, NABIZ)).yazilan, 4);
  } finally { await kapat(); }
});

test('satır yutmuş olabilecek tırnak: denemede satırıyla söylenir, onaysız yazılmaz; anahtarsız onay geçmez', async () => {
  const { iste, kapat } = await kur();
  try {
    await temel(iste);
    // 3. satırın notunda açılan tırnak 4. satırın sonunda kapanıyor: 4. satırın kaydı nota karışır (5 kayıt 4 görünür)
    const csv = dosya(5, { 2: satir(1, '"hortum'), 3: satir(2, 'vana"') });
    const d = tamam(await iste('/v1/arizalar/ice', { csv, dene: true }, YONETICI));
    assert.deepEqual([d.okunan, d.kuskulu], [4, [{ satir: 3, neden: 'satir-yutmus' }]]);
    const r = await iste('/v1/arizalar/ice', { csv }, YONETICI);
    assert.deepEqual([r.durum, r.govde.kod], [400, 'onay']);
    assert.equal((await iste('/v1/arizalar/ice', { csv, onay: true }, NABIZ)).durum, 403, 'uygulama anahtarı onay veremez');
    assert.equal((await iste('/v1/arizalar/ice', { csv, onay: true }, 'yanlis')).durum, 401);
    assert.equal(tamam(await iste('/v1/arizalar?gun=1000')).toplam, 0);
    assert.equal(tamam(await iste('/v1/arizalar/ice', { csv, onay: true }, YONETICI)).yazilan, 4);
  } finally { await kapat(); }
});

test('tanım dosyasında olmayan ekipman kapanmaz (ekler ve günceller)', async () => {
  const { iste, kapat } = await kur();
  try {
    await temel(iste);
    tamam(await iste('/v1/tanimlar/ekipman/ice', { csv: 'Kod;Ad;Tip;Bölge\r\nFL-01;Forklift bir;forklift;Sevkiyat' }));
    assert.deepEqual(tamam(await iste('/v1/ana-veriler')).ekipmanlar.filter((e) => !e.pasif).map((e) => e.kod).sort(), ['FL-01', 'FL-02', 'FL-03', 'FL-04']);
  } finally { await kapat(); }
});

test('04: dönem başından önce başlayan, çakışan ve başka vardiyada başlayan bakım', async () => {
  const { iste, kapat } = await kur(anMs('2026-12-24', 10, 15));
  try {
    await temel(iste);
    const csv = ['Ekipman;Arıza türü;Başlangıç;Bitiş',
      'FL-01;Planlı bakım;16.11.2026 22:00;17.11.2026 05:30',  // 17 Kasım'a düşen: 330 dk
      'FL-02;Planlı bakım;10.12.2026 09:00;10.12.2026 11:30',  // çakışan iki bakım: birleşim 09:00-12:00 = 180 dk
      'FL-02;Planlı bakım;10.12.2026 10:15;10.12.2026 12:00',
      'FL-03;Planlı bakım;23.12.2026 08:15;23.12.2026 13:15',  // son 24 saat 10:15'te başlıyor: 180 dk
      'FL-04;Planlı bakım;12.12.2026 12:00;12.12.2026 22:00',  // 2. vardiyada (16-24) 360 dk
    ].join('\r\n');
    assert.equal(tamam(await iste('/v1/arizalar/ice', { csv }, YONETICI)).yazilan, 5);
    const planli = async (sorgu, kod) => {
      const o = tamam(await iste(`/v1/ozet?${sorgu}`)), p = tamam(await iste(`/v1/pano?${sorgu}`));
      const [x, y] = [o, p].map((g) => g.ekipmanlar.find((e) => e.kod === kod).planliDk);
      assert.equal(x, y, 'özet = pano');
      return x;
    };
    const gun = (a, b = a) => `bas=${a}&bit=${b}`;
    assert.equal(await planli(gun('2026-11-17'), 'FL-01'), 1440 - 330);
    assert.equal(await planli(gun('2026-11-16'), 'FL-01'), 1440 - 120);
    assert.equal(await planli(gun('2026-11-16', '2026-11-17'), 'FL-01'), 2880 - 450, 'iki günün toplamı = aralık');
    assert.equal(await planli(gun('2026-12-10'), 'FL-02'), 1440 - 180);
    assert.equal(await planli('donem=24s', 'FL-03'), 1440 - 180);
    assert.equal(await planli(`${gun('2026-12-12')}&vardiya=2`, 'FL-04'), 480 - 360, 'bakım 1. vardiyada başladı, 2. vardiyadan da düşülür');
    // /v1/uretim aynı sayıları verir
    tamam(await iste('/v1/uretim', { satirlar: [['2026-12-10', 'FL-02'], ['2026-12-12', 'FL-04']].flatMap(([g, ekipman]) => [1, 2, 3].map((vardiya) => ({ gun: g, vardiya, ekipman, uretilen: 10 }))) }, NABIZ));
    const u = tamam(await iste('/v1/uretim?gun=30')).satirlar, topla = (kod) => u.filter((s) => s.ekipman === kod).reduce((t, s) => t + s.planli_dk, 0);
    assert.deepEqual([topla('FL-02'), topla('FL-04')], [1440 - 180, 1440 - 600]);
  } finally { await kapat(); }
});

test('04: rastgele bakımlarda planlı süre, dakika dakika sayımla aynıdır (60 dönem, 4 ekipman)', async () => {
  const { iste, store, kapat } = await kur();
  try {
    await temel(iste);
    let t = 7;
    const rnd = (n) => { t = (t * 48271) % 2147483647; return t % n; };
    const G0 = anMs('2026-12-01'), DK = 60_000, dolu = new Map(), kayitlar = [];
    for (const ekipman of ['FL-01', 'FL-02', 'FL-03', 'FL-04']) {
      const m = new Uint8Array(24 * 1440); // 1 Aralık 00:00'dan başlayarak bakımda geçen dakikalar: bağımsız hesap
      dolu.set(ekipman, m);
      for (let i = 0; i < 12; i++) {
        const b = rnd(22 * 1440), s = b + 1 + rnd(1600);
        m.fill(1, b, s);
        kayitlar.push({ gun: new Date(G0 + b * DK + 3 * 3600e3).toISOString().slice(0, 10), ekipman, tur: '', kayip: 'planli', onem: 'orta', vardiya: 1, baslangic: G0 + b * DK, bitis: G0 + s * DK, sure_dk: s - b, islem: 'bakım' });
      }
    }
    const planTuru = tamam(await iste('/v1/ana-veriler')).tipler.forklift.onek;
    store.gecmisEkle(kayitlar.map((k) => ({ ...k, tur: `${planTuru}-PLN` })), SIMDI);
    store.gecmisEkle([{ gun: '2026-11-01', ekipman: 'FL-01', tur: 'FL-HID', kayip: 'ariza', onem: 'orta', vardiya: 1, baslangic: anMs('2026-11-01', 9), bitis: anMs('2026-11-01', 9, 5), sure_dk: 5, islem: 'x' }], SIMDI); // veri başlangıcı
    for (let i = 0; i < 60; i++) {
      const a = rnd(20), b = a + rnd(22 - a), gun = (n) => new Date(G0 + n * 864e5 + 3 * 3600e3).toISOString().slice(0, 10);
      const o = tamam(await iste(`/v1/ozet?bas=${gun(a)}&bit=${gun(b)}`));
      for (const e of o.ekipmanlar) {
        const bos = dolu.get(e.kod).subarray(a * 1440, (b + 1) * 1440).reduce((n, x) => n + (x ? 0 : 1), 0);
        assert.equal(e.planliDk, bos, `${e.kod} ${gun(a)}..${gun(b)}`);
      }
    }
  } finally { await kapat(); }
});

test('100.000 kayıtta özet, pano ve üretim 64 MB yığınla hesaplanır (kayıt listesi belleğe alınmaz)', async () => {
  const { iste, store, dbFile, kapat } = await kur();
  try {
    await temel(iste);
    const N = 100_000;
    store.gecmisEkle(Array.from({ length: N }, (_, i) => { const bas = SIMDI - (N - i) * 60_000; return { gun: new Date(bas + 3 * 3600e3).toISOString().slice(0, 10), ekipman: `FL-0${(i % 4) + 1}`, tur: 'FL-HID', kayip: 'ariza', onem: 'orta', vardiya: 1, baslangic: bas, bitis: bas + 60_000, sure_dk: 1, islem: 'Hortum değişti, sızdırmazlık denendi', aciklama: 'Zeminde yağ izi görüldü' }; }), SIMDI);
    store.gercekUretimYaz([{ gun: '2026-12-20', vardiya: 1, ekipman: 'FL-01', uretilen: 5, hatali: 0 }]);
    const kod = `await import('./server/i18n.js'); const { openStore } = await import('./server/store.js'), { servisOlustur } = await import('./server/servis.js');
      const s = servisOlustur({ store: openStore(process.env.DB), simdi: () => ${SIMDI}, ornekTanimlar: false });
      console.log(JSON.stringify([s.pano({ donem: '90g' }).kartlar.ariza, s.ozet({ gun: 90 }).ekipmanlar.reduce((t, e) => t + e.arizaSayisi, 0), s.uretim({ gun: 90 }).satirlar[0].durus_dk]));`;
    const cikti = execFileSync(process.execPath, ['--max-old-space-size=64', '--disable-warning=ExperimentalWarning', '--input-type=module', '-e', kod], { cwd: join(import.meta.dirname, '..'), env: { ...process.env, DB: dbFile, NODE_OPTIONS: '' }, encoding: 'utf8' });
    // FL-01'in 20 Aralık 1. vardiyasında 480 dakikanın dörtte biri: 120 dk
    assert.deepEqual(JSON.parse(cikti), [N, N, 120]);
  } finally { await kapat(); }
});

test('K1: gece 00:00-03:00 arasında özel dönemin etiketi Türkiye gününü yazar', async () => {
  for (const [an, bas, bit] of [[anMs('2026-12-24', 1, 30), '2026-12-20', '2026-12-24'], [anMs('2027-01-01', 0, 1), '2026-12-28', '2027-01-01'], [anMs('2026-12-24'), '2026-12-24', '2026-12-24'], [anMs('2026-12-24', 13), '2026-12-20', '2026-12-22']]) {
    const { iste, kapat } = await kur(an);
    try {
      const { secim } = tamam(await iste(`/v1/pano?donem=ozel&bas=${bas}&bit=${bit}`));
      assert.deepEqual([secim.basGun, secim.bitGun], [bas, bit], 'istenen aralık');
    } finally { await kapat(); }
  }
  // Ekran etiketi günü kendisi hesaplamaz (UTC günü bir gün geri gösteriyordu), sunucunun verdiği günü yazar
  const kaynak = readFileSync(new URL('../web/app.js', import.meta.url), 'utf8');
  assert.match(kaynak, /tarihTr\(sec\.basGun\)\} – \$\{tarihTr\(sec\.bitGun\)\}/);
  assert.doesNotMatch(kaynak, /toISOString\(\)\.slice\(0, 10\)/);
});

// ---- Altıncı tur (27 Aralık 2026) --------------------------------------------------------------------------------
test('6-04: Excel gibi 16 satırdan sonra sondaki boş hücrelerin ayracı yazılmamış dosya geçmiş, üretim ve tanımda uyarısız alınır', async () => {
  const { iste, kapat } = await kur();
  try {
    await temel(iste);
    const excel = (bas, n, f, bos) => [bas, ...Array.from({ length: n }, (_, i) => f(i) + (i < 16 ? ';'.repeat(bos) : ''))].join('\r\n') + '\r\n';
    const dosyalar = [
      ['/v1/arizalar/ice', YONETICI, excel(BASLIK, 25, (i) => satir(i).split(';').slice(0, 4).join(';'), 3)],
      ['/v1/uretim/ice', NABIZ, excel('Gün;Vardiya;Ekipman;İş adedi;Hatalı;Planlı süre (dk)', 25, (i) => `2026-11-${String(i + 1).padStart(2, '0')};1;FL-01;${100 + i}`, 2)],
      ['/v1/tanimlar/kisi/ice', TANIM, excel('Kod;Ad;Rol;Vardiya;Uzmanlık;Pasif;Ayrılış tarihi', 25, (i) => `K-X${i};Kişi ${String.fromCharCode(65 + i)};operator;1`, 3)],
    ];
    for (const [yol, anahtar, csv] of dosyalar) {
      const d = tamam(await iste(yol, { csv, dene: true }, anahtar));
      assert.deepEqual([d.okunan ?? d.kayit, d.uyarilar ?? [], d.kuskulu ?? []], [25, [], []], yol);
      assert.equal(tamam(await iste(yol, { csv }, anahtar)).yazilan, 25, `${yol}: onaysız yazılır`);
    }
  } finally { await kapat(); }
});

test('6-07: birkaç vardiyayı bütünüyle örten duruş /v1/uretim satırlarının hepsine düşer', async () => {
  const { iste, store, kapat } = await kur();
  try {
    await temel(iste);
    // 14 Aralık 12:00 - 15 Aralık 10:00: 1. vardiya 240, 2. vardiya 480, ertesi 3. vardiya 480, ertesi 1. vardiya 120 dk
    const b = anMs('2026-12-14', 12), s = anMs('2026-12-15', 10);
    store.gecmisEkle([{ gun: '2026-12-14', ekipman: 'FL-01', tur: 'FL-HID', kayip: 'ariza', onem: 'yuksek', vardiya: 1, baslangic: b, bitis: s, sure_dk: 1320, islem: 'x' }], SIMDI);
    tamam(await iste('/v1/uretim', { satirlar: ['2026-12-14', '2026-12-15'].flatMap((gun) => [1, 2, 3].map((vardiya) => ({ gun, vardiya, ekipman: 'FL-01', uretilen: 10 }))) }, NABIZ));
    const u = Object.fromEntries(tamam(await iste('/v1/uretim?gun=30')).satirlar.map((x) => [`${x.gun.slice(8)}/${x.vardiya}`, x.durus_dk]));
    assert.deepEqual(u, { '14/3': 0, '14/1': 240, '14/2': 480, '15/3': 480, '15/1': 120, '15/2': 0 });
  } finally { await kapat(); }
});

test('6-01: hızlı istemcide de her parçadan sonra sıra başka isteklere verilir', () => {
  assert.match(readFileSync(new URL('../server/app.js', import.meta.url), 'utf8'), /if \(!res\.write\(cevir\(parca\)\)\) await bosalsin\(res\); await siraVer\(\);/);
});

// --- Yarış, 27 Aralık 2026: beklenen değerler elle yazılan dosyadan gelir ------------------------------------------
const UB = 'Gün;Vardiya;Ekipman;İş adedi;Hatalı;Planlı süre (dk)';
const uretimDosyasi = (n, degisen = {}) => [UB, ...Array.from({ length: n }, (_, i) => degisen[i] ?? `2026-11-${String(i + 1).padStart(2, '0')};1;FL-01;${900 + i};${i % 5};${420 + i}`)].join('\r\n') + '\r\n';

test('alanı ortadan düşmüş tek satır onaysız yazılmaz: planlı süre "hatalı adet" diye kaydediliyordu', async () => {
  const { iste, kapat } = await kur();
  try {
    await temel(iste);
    const csv = uretimDosyasi(20, { 6: '2026-11-07;1;FL-01;906;426' }), d = tamam(await iste('/v1/uretim/ice', { csv, dene: true }, NABIZ));
    assert.deepEqual(d.kuskulu, [{ satir: 8, neden: 'dolduruldu' }]);
    assert.equal((await iste('/v1/uretim/ice', { csv }, NABIZ)).durum, 400);
    assert.equal(tamam(await iste('/v1/uretim?gun=60')).satirlar.length, 0);
    assert.equal(tamam(await iste('/v1/uretim/ice', { csv, onay: true }, NABIZ)).yazilan, 20);
    // Az satırlı dosyada kanıt zayıf: yalnız söylenir. Planlı süresi başka satırda da boş olan dosyada hiç söylenmez.
    const az = tamam(await iste('/v1/uretim/ice', { csv: uretimDosyasi(5, { 3: '2026-11-04;1;FL-01;903;3' }), dene: true }, NABIZ));
    assert.deepEqual([az.kuskulu, az.uyariKodlari.map((u) => [u.kod, u.sayi, u.ilk])], [[], [['alan-dolduruldu', 1, 5]]]);
    // Boş son hücrenin ayracını yazan programda kısa satır kuşkuludur (ayraçlı boş satır, kısa satırdan sonra)
    const sonra = tamam(await iste('/v1/uretim/ice', { csv: uretimDosyasi(20, { 9: '2026-11-10;1;FL-01;909;429', 14: '2026-11-15;1;FL-01;914;4;' }), dene: true }, NABIZ));
    assert.deepEqual(sonra.kuskulu, [{ satir: 11, neden: 'dolduruldu' }]);
    // Birkaç satırın son hücresi yazılmamış; birinin "hatalı"sı (427) kendi sütununda hiç görülmeyen, planlı süre aralığında bir sayı
    const sayi = tamam(await iste('/v1/uretim/ice', { csv: uretimDosyasi(20, { 3: '2026-11-04;1;FL-01;903;3', 5: '2026-11-06;1;FL-01;905;0', 11: '2026-11-12;1;FL-01;911;427', 16: '2026-11-17;1;FL-01;916;1' }), dene: true }, NABIZ));
    assert.deepEqual(sayi.kuskulu, [{ satir: 13, neden: 'dolduruldu' }]);
    const bos = tamam(await iste('/v1/uretim/ice', { csv: uretimDosyasi(20, { 2: '2026-11-03;1;FL-01;902;2;', 9: '2026-11-10;1;FL-01;909;3' }), dene: true }, NABIZ));
    assert.deepEqual([bos.kuskulu, bos.uyariKodlari], [[], []]);
  } finally { await kapat(); }
});

test('tırnağın yuttuğu satır, içinde yutulduğu satır kısa kalsa da onaysız yazılmaz', async () => {
  const { iste, kapat } = await kur();
  try {
    await temel(iste);
    const l = Array.from({ length: 14 }, (_, i) => satir(i, 'sızıntı')); // tırnak 5. kaydın işleminde açılır, 6. kaydın işleminden sonra kapanır
    l[4] = l[4].replace('onarıldı', '"onarıldı'); l[5] = l[5].replace(/;sızıntı$/, ';sızıntı"');
    const csv = [BASLIK, ...l].join('\r\n') + '\r\n', d = tamam(await iste('/v1/arizalar/ice', { csv, dene: true }, YONETICI));
    assert.deepEqual(d.kuskulu, [{ satir: 6, neden: 'satir-yutmus' }]);
    assert.equal((await iste('/v1/arizalar/ice', { csv }, YONETICI)).durum, 400);
    assert.equal(tamam(await iste('/v1/arizalar?gun=1000')).toplam, 0);
  } finally { await kapat(); }
});

test('"Yapılan işlem" alanı düşmüş satırda açıklama işlem diye onaysız yazılmaz; serbest yazılan yeni işlem sorulmaz', async () => {
  const { iste, kapat } = await kur();
  try {
    await temel(iste);
    const ISLEM = ['rot ayarlandı', 'pompa değişti', 'yağ eklendi'], NOT = ['', 'titreme var', '', 'ses geliyor'];
    // Sonu boş satırın ayracı yazılmamış (12 satırda not var, 12'sinde yok)
    const l = Array.from({ length: 24 }, (_, i) => `${satir(i).split(';').slice(0, 5).join(';')};${ISLEM[i % 3]}${NOT[i % 4] ? `;${NOT[i % 4]}` : ''}`);
    const dene = async (satirlar) => tamam(await iste('/v1/arizalar/ice', { csv: [BASLIK, ...satirlar].join('\r\n') + '\r\n', dene: true }, YONETICI)).kuskulu;
    const degis = (i, yeni) => l.with(i, `${satir(i).split(';').slice(0, 5).join(';')};${yeni}`);
    assert.deepEqual(await dene(l), []);
    assert.deepEqual(await dene(degis(9, 'titreme var')), [{ satir: 11, neden: 'dolduruldu' }], 'söz açıklama sütununda var, işlem sütununda yok');
    assert.deepEqual(await dene(degis(9, 'uğultu')), [{ satir: 11, neden: 'dolduruldu' }], 'işlem sütunu yinelenen üç söz');
    // İşlem serbest yazılıyorsa (bir söz bir kez geçiyor) yeni söz olağandır
    const serbest = l.with(1, l[1].replace('pompa değişti', 'filtre temizlendi, conta takıldı'));
    assert.deepEqual(await dene(serbest.with(8, `${satir(8).split(';').slice(0, 5).join(';')};hortum kelepçesi sıkıldı`)), []);
  } finally { await kapat(); }
});

test('üretim: dosyada olmayan Hatalı ve Planlı süre sütunu kayıtlı değeri silmez', async () => {
  const { iste, kapat } = await kur();
  try {
    await temel(iste);
    const oku = async () => Object.fromEntries(tamam(await iste('/v1/uretim?gun=60')).satirlar.map((x) => [x.gun.slice(8), [x.uretilen, x.hatali, x.planli_dk]]));
    const ice = (csv, ek = {}) => iste('/v1/uretim/ice', { csv, ...ek }, NABIZ);
    tamam(await ice(uretimDosyasi(3)));
    assert.deepEqual(await oku(), { '01': [900, 0, 420], '02': [901, 1, 421], '03': [902, 2, 422] });
    const kisa = 'Gün;Vardiya;Ekipman;İş adedi\r\n2026-11-02;1;FL-01;1000\r\n2026-11-03;1;FL-01;1001\r\n2026-11-04;1;FL-01;50\r\n';
    const d = tamam(await ice(kisa, { dene: true }));
    assert.deepEqual([d.korunan, d.uyarilar.length], [2, 1]);
    tamam(await ice(kisa));
    const o = await oku();
    assert.deepEqual([o['01'], o['02'], o['03'], o['04'].slice(0, 2)], [[900, 0, 420], [1000, 1, 421], [1001, 2, 422], [50, 0]]);
    const az = await ice('Gün;Vardiya;Ekipman;İş adedi\r\n2026-11-03;1;FL-01;1\r\n');
    assert.equal(az.durum, 400); assert.match(az.govde.hata, /^2\. satır.*hatalı adet \(2\)/i);
    tamam(await iste('/v1/uretim', { satirlar: [{ gun: '2026-11-03', vardiya: 1, ekipman: 'FL-01', uretilen: 700 }] }, NABIZ));
    assert.deepEqual((await oku())['03'], [700, 2, 422], 'API: gönderilmeyen alan korunur');
  } finally { await kapat(); }
});

test('tanım: dosyada olmayan sütun kaydı değiştirmez; Pasif hücresindeki tanınmayan söz kişiyi yeniden aktif yapmaz', async () => {
  const { iste, kapat } = await kur();
  try {
    await temel(iste);
    const ice = (csv) => iste('/v1/tanimlar/kisi/ice', { csv }, TANIM), kisi = async () => (({ ad, rol, vardiya, pasif, uzmanlik }) => [ad, rol, vardiya, pasif, uzmanlik])((tamam(await iste('/v1/tanimlar'))).kisiler.find((k) => k.kod === 'K-Z1'));
    tamam(await ice('Kod;Ad;Rol;Vardiya;Uzmanlık;Pasif\r\nK-Z1;Deniz Ak;teknisyen;2;mekanik:0.8;evet'));
    const bek = (ad) => [ad, 'teknisyen', 2, true, { mekanik: 0.8 }];
    assert.deepEqual(await kisi(), bek('Deniz Ak'));
    tamam(await ice('Kod;Ad\r\nK-Z1;Deniz Akın'));
    assert.deepEqual(await kisi(), bek('Deniz Akın'));
    const r = await ice('Kod;Ad;Pasif\r\nK-Z1;Deniz Akın;ayrıldı');
    assert.equal(r.durum, 400); assert.match(r.govde.hata, /^2\. satır: Pasif/);
    assert.deepEqual(await kisi(), bek('Deniz Akın'));
    tamam(await ice('Kod;Ad;Pasif\r\nK-Z1;Deniz Akın;hayır'));
    assert.equal((await kisi())[3], false);
  } finally { await kapat(); }
});

test('K3: "Ali SIK" ile "Ali SİK" ayrı kişidir; yalnız biri kayıtlıysa eşleşme önizlemede söylenir', async () => {
  const { iste, store, kapat } = await kur();
  try {
    await temel(iste);
    const kisi = (kod, ad) => iste('/v1/tanimlar/kisi', { kayit: { kod, ad, rol: 'teknisyen', vardiya: 1 } });
    const tur = (kod, ad) => iste('/v1/tanimlar/tur', { kayit: { kod, ad, tip: 'forklift', kayip: 'ariza', uzmanlik: 'mekanik', onem: 'orta' } });
    tamam(await kisi('K-S1', 'Ali SIK')); tamam(await kisi('K-S2', 'Ali SİK')); tamam(await kisi('K-T1', 'Naz TIR')); tamam(await tur('FL-KLI', 'KIL kopması')); tamam(await tur('FL-KLN', 'KİL kopması'));
    const csv = (l) => 'Ekipman;Arıza türü;Başlangıç;Bitiş;Bildiren;Çözen\r\n' + l.map((x, i) => `FL-01;${x[0]};0${i + 1}.03.2025 10:00;0${i + 1}.03.2025 11:00;${x[1]};${x[2]}`).join('\r\n') + '\r\n';
    const ice = (l, ek = {}) => iste('/v1/arizalar/ice', { csv: csv(l), ...ek }, YONETICI);
    const ayri = [['KIL kopması', 'Ali SIK', 'Ali SİK'], ['KİL kopması', 'Ali SİK', 'Ali SIK'], ['kıl kopması', 'ali sık', 'ALİ SİK'], ['kil KOPMASI', 'ali sik', 'K-S1']];
    const d = tamam(await ice(ayri, { dene: true }));
    assert.deepEqual([d.uyarilar, d.yakinAdlar], [[], undefined], 'birebir ya da yalnız büyük küçük harf farkı sorulmaz');
    tamam(await ice(ayri));
    const l = store.kayitlar({ simdi: SIMDI, yeniEnUstte: false });
    assert.deepEqual(l.map((k) => [k.tur, k.bildiren, k.cozen]), [['FL-KLI', 'K-S1', 'K-S2'], ['FL-KLN', 'K-S2', 'K-S1'], ['FL-KLI', 'K-S1', 'K-S2'], ['FL-KLN', 'K-S2', 'K-S1']]);
    const tek = tamam(await ice([['FL-HID', 'Naz TİR', '']], { dene: true }));
    assert.deepEqual(tek.yakinAdlar.map((x) => [x.satir, x.yazilan, x.eslesen, x.kod]), [[2, 'Naz TİR', 'Naz TIR', 'K-T1']]);
    assert.equal(tek.uyarilar.length, 1);
    // Aynı adlı iki çalışan: yalnız o satır yazılmaz, kalanı alınır
    tamam(await kisi('K-T2', 'Naz TIR'));
    const cift = tamam(await ice([['FL-HID', 'Naz TIR', ''], ['FL-HID', 'K-T2', '']]));
    assert.deepEqual([cift.dosyaSatiri, cift.okunan, cift.yazilan, cift.adsiz, cift.belirsizAdlar], [2, 1, 1, 1, [{ satir: 2, alan: 'Bildiren', yazilan: 'Naz TIR', kodlar: ['K-T1', 'K-T2'] }]]);
  } finally { await kapat(); }
});

test('eşadlı iki kişiden biri kayıttan önce ayrılmışsa kayıt çalışana yazılır ve söylenir; ikisi de çalışıyorsa yalnız o satır kalır', async () => {
  for (const sira of [0, 1]) {
    const { iste, store, kapat } = await kur();
    try {
      await temel(iste);
      const l = [{ kod: 'K-ESK', ayrilis: '2025-06-10' }, { kod: 'K-YEN' }].map((k) => ({ ad: 'Ali Demir', rol: 'teknisyen', vardiya: 1, ...k }));
      tamam(await iste('/v1/tanimlar/kisi', { kayitlar: sira ? l.reverse() : l }));
      tamam(await iste('/v1/tanimlar/kisi', { kayitlar: [{ kod: 'K-PAS', ad: 'Can Uz', rol: 'teknisyen', vardiya: 1, pasif: true }, { kod: 'K-AKT', ad: 'Can Uz', rol: 'teknisyen', vardiya: 1 }] }));
      // Çözen bitiş gününe bakar: 10 Haziran ayrılanın son günüdür (ikisi de olabilir), gece yarısını geçen onarım 11 Haziran'dır
      const satirlar = ['12.06.2025 10:00;12.06.2025 11:00;ali demir', '10.06.2025 10:00;10.06.2025 11:00;Ali Demir', '10.06.2025 23:30;11.06.2025 00:30;Ali Demir', '13.06.2025 10:00;13.06.2025 11:00;Can Uz', '01.07.2025 08:00;01.07.2025 09:00;Ali Demir'];
      const csv = 'Ekipman;Arıza türü;Başlangıç;Bitiş;Çözen\r\n' + satirlar.map((x) => `FL-01;FL-HID;${x}`).join('\r\n') + '\r\n';
      const d = tamam(await iste('/v1/arizalar/ice', { csv, dene: true }, YONETICI));
      assert.deepEqual(d.esadli.map((x) => [x.ad, x.kod, x.sayi]).sort(), [['Ali Demir', 'K-YEN', 3], ['Can Uz', 'K-AKT', 1]], 'çalışan seçilir');
      // Gerekçe bilinenle sınırlı: Can Uz'un pasif adaşının ayrılış tarihi yazılmamış
      assert.deepEqual(d.uyarilar.slice(0, 2).sort(), ['1 kayıt Can Uz (K-AKT) adına yazılacak: aynı adlı pasif kişinin ayrılış tarihi yazılı değil; çalışan kişi seçildi.', '3 kayıt Ali Demir (K-YEN) adına yazılacak: aynı adlı öteki kişi o tarihte ayrılmıştı.']);
      // Yazılmayan satır dosyadaki hâliyle döner (ekrandan indirilir)
      assert.deepEqual(d.yazilmayan, { basliklar: ['Ekipman', 'Arıza türü', 'Başlangıç', 'Bitiş', 'Çözen'], satirlar: [{ satir: 3, hucreler: ['FL-01', 'FL-HID', '10.06.2025 10:00', '10.06.2025 11:00', 'Ali Demir'] }] });
      assert.deepEqual([d.okunan, d.adsiz, d.belirsizAdlar.map((x) => x.satir)], [4, 1, [3]]);
      assert.equal(tamam(await iste('/v1/arizalar/ice', { csv }, YONETICI)).yazilan, 4);
      assert.deepEqual(store.kayitlar({ simdi: SIMDI, yeniEnUstte: false }).map((k) => k.cozen), ['K-YEN', 'K-YEN', 'K-AKT', 'K-YEN']);
    } finally { await kapat(); }
  }
});

test('üretim: boş Hatalı ve Planlı hücresi de kayıtlı değeri korur; yazılan 0 geçerlidir', async () => {
  const { iste, kapat } = await kur();
  try {
    await temel(iste);
    const ice = (son) => iste('/v1/uretim/ice', { csv: `${UB}\r\n2026-11-02;1;FL-01;${son}\r\n` }, NABIZ), oku = async () => tamam(await iste('/v1/uretim?gun=60')).satirlar.map((x) => [x.uretilen, x.hatali, x.planli_dk])[0];
    tamam(await ice('1000;12;400'));
    assert.equal(tamam(await ice('1100;;')).korunan, 1);
    assert.deepEqual(await oku(), [1100, 12, 400]);
    tamam(await ice('1100;0;'));
    assert.deepEqual(await oku(), [1100, 0, 400]);
    const cift = await iste('/v1/uretim/ice', { csv: 'Gün;Vardiya;Ekipman;İş adedi;Hatalı;Hatalı\r\n2026-11-02;1;FL-01;900;1;2\r\n' }, NABIZ);
    assert.equal(cift.durum, 400); assert.match(cift.govde.hata, /"Hatalı" ve "Hatalı" sütunları/);
    // Eş adla: "Çözen" ve "Fixed by" çelişiyorsa biri sessizce seçilmez; aynıysa ya da biri boşsa sorulmaz
    const g = (a, b) => iste('/v1/arizalar/ice', { csv: `Ekipman;Arıza türü;Başlangıç;Bitiş;Yapılan işlem;Action taken\r\nFL-01;FL-HID;01.03.2025 10:00;01.03.2025 11:00;${a};${b}\r\n`, dene: true }, YONETICI);
    const c = await g('conta', 'hortum');
    assert.equal(c.durum, 400); assert.match(c.govde.hata, /"Yapılan işlem" ve "Action taken" sütunları/);
    for (const [a, b] of [['conta', 'conta'], ['conta', '']]) assert.equal((await g(a, b)).durum, 200);
  } finally { await kapat(); }
});

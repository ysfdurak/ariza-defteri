// Tanımlar (17 Aralık 2026): ekipman tipi, ekipman, arıza türü ve kişi ekranla ya da Excel'le eklenir, düzeltilir,
// pasife alınır. Kod değişmez, kayıt silinmez; üretici yalnız yerleşik kataloğu kullanır; demoda gece silinir.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { loadConfig } from '../server/config.js';
import { openStore } from '../server/store.js';
import { createApp } from '../server/app.js';
import { uretimiTamamla } from '../server/zamanlayici.js';
import { anMs } from '../src/cekirdek/zaman.js';
import { gunuUret, varsayilanSenaryo } from '../src/cekirdek/uretici.js';
import { EKIPMANLAR, YERLESIK } from '../src/cekirdek/katalog.js';

const YAZMA = 'y'.repeat(40);
const TANIM = 't'.repeat(40);
const SIMDI = anMs('2026-12-17', 14, 30);
const KAYNAK = 'https://ariza.ornek.test';

async function kur(ek = {}) {
  const config = loadConfig({ SENTETIK: 'true', DATA_DIR: mkdtempSync(join(tmpdir(), 'ariza-tanim-')), APP_URL: `${KAYNAK}/`, YAZMA_ANAHTARLARI: YAZMA, ...ek });
  assert.deepEqual(config.errors, []);
  const store = openStore(config.dbFile);
  if (config.sentetik) uretimiTamamla({ store, simdi: SIMDI, gecmisGun: 40 });
  let an = SIMDI;
  const app = createApp({ config, store, simdi: () => an });
  const server = createServer(app.handle);
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const kok = `http://127.0.0.1:${server.address().port}`;
  const iste = (yol, govde, basliklar = { origin: KAYNAK }) => fetch(kok + yol, govde === undefined ? {} : { method: 'POST', headers: { 'content-type': 'application/json', ...basliklar }, body: JSON.stringify(govde) })
    .then(async (r) => ({ durum: r.status, govde: await r.json().catch(() => null), metin: null }));
  const metin = (yol) => fetch(kok + yol).then((r) => r.text());
  return { iste, metin, app, store, kapat: () => new Promise((r) => server.close(r)), saat: (ms) => { an = ms; } };
}

test('demo: ekipman eklenir, ana veride ve pano listesinde görünür; üretici onu bilmez, örnek veri aynı kalır', async () => {
  const once = gunuUret('2026-12-18', varsayilanSenaryo);
  const { iste, kapat } = await kur();
  try {
    const r = await iste('/v1/tanimlar/ekipman', { kayit: { kod: 'FL-09', ad: 'Forklift 9', tip: 'forklift', bolge: 'Sevkiyat', devreye: '2026-12-01' } });
    assert.equal(r.durum, 200, JSON.stringify(r.govde));
    assert.equal(r.govde.eklenen, 1);
    const ana = (await iste('/v1/ana-veriler')).govde;
    assert.ok(ana.ekipmanlar.some((e) => e.kod === 'FL-09' && e.tipAd));
    assert.equal(YERLESIK.EKIPMANLAR.some((e) => e.kod === 'FL-09'), false);
    // Eklenen ekipmanın örnek verisi yok: planlı süresi 0, uydurma bakım tarihi yok
    const oz = (await iste('/v1/ozet?gun=30')).govde.ekipmanlar.find((e) => e.kod === 'FL-09');
    assert.equal(oz.planliDk, 0);
    assert.equal(oz.bakim.sonBakim, null);
    assert.deepEqual(gunuUret('2026-12-18', varsayilanSenaryo), once, 'üretici çıktısı eklenen tanımdan etkilenmez');
    // Arıza bildirimi yeni ekipmana yapılabilir
    const b = await iste('/v1/arizalar', { ekipman: 'FL-09', tur: 'FL-HID' }, { authorization: `Bearer ${YAZMA}` });
    assert.equal(b.durum, 201, JSON.stringify(b.govde));
  } finally { await kapat(); }
});

test('kurallar: kod değişmez, tip değişmez, yerleşik kayıtta demoda yalnız ad; pasif ekipmana yeni kayıt açılmaz', async () => {
  const { iste, kapat } = await kur();
  try {
    const hata = async (tur, kayit, kod) => {
      const r = await iste(`/v1/tanimlar/${tur}`, { kayit });
      assert.equal(r.durum, 400, `${JSON.stringify(kayit)} → ${JSON.stringify(r.govde)}`);
      if (kod) assert.equal(r.govde.kod, kod);
      return r.govde.hata;
    };
    await hata('ekipman', { kod: 'fl 9', ad: 'X9', tip: 'forklift', bolge: 'Sevkiyat' }, 'alan:kod');
    await hata('ekipman', { kod: 'FL-01', tip: 'reach_truck' }, 'alan:tip');
    await hata('ekipman', { kod: 'FL-01', bolge: 'Ana depo' }, 'alan:bolge');
    await hata('ekipman', { kod: 'FL-10', ad: '<b>x</b>', tip: 'forklift', bolge: 'Sevkiyat' }, 'alan:ad');
    await hata('ekipman', { kod: 'FL-10', ad: 'Forklift 10', tip: 'yok', bolge: 'Sevkiyat' }, 'alan:tip');
    await hata('ekipman', { kod: 'FL-10', ad: 'Forklift 10', tip: 'forklift', bolge: 'Sevkiyat', devreye: '2027-01-01' }, 'alan:devreye');
    await hata('tur', { kod: 'FL-HID', kayip: 'ayar' }, 'alan:kayip');
    await hata('tur', { kod: 'FL-PLN', ad: 'Bakım', tip: 'forklift', kayip: 'ariza', uzmanlik: 'mekanik' }, 'alan:kod');
    await hata('tip', { kod: 'forklift', bakimGun: 45 }, 'alan:bakimGun');
    await hata('tip', { kod: 'transpalet', ad: 'Transpalet', onek: 'FL', bakimGun: 60, vardiyalar: '1 2', idealHiz: 30, birim: 'palet' }, 'alan:onek');
    await hata('kisi', { kod: 'K-MKAYA', rol: 'sef' }, 'alan:rol');
    // Ad düzeltme ve pasife alma yerleşik kayıtta da olur
    assert.equal((await iste('/v1/tanimlar/ekipman', { kayit: { kod: 'FL-02', ad: 'Forklift 2 (yedek)', pasif: true } })).durum, 200);
    const ana = (await iste('/v1/ana-veriler')).govde.ekipmanlar.find((e) => e.kod === 'FL-02');
    assert.equal(ana.ad, 'Forklift 2 (yedek)');
    assert.equal(ana.pasif, true);
    const r = await iste('/v1/arizalar', { ekipman: 'FL-02', tur: 'FL-HID' }, { authorization: `Bearer ${YAZMA}` });
    assert.equal(r.durum, 400);
    assert.equal(r.govde.kod, 'pasif');
    // Eski kayıtlar adla görünmeye devam eder
    const eski = (await iste('/v1/arizalar?ekipman=FL-02&gun=40')).govde.kayitlar;
    assert.ok(eski.length && eski.every((k) => k.ekipman.ad === 'Forklift 2 (yedek)'));
  } finally { await kapat(); }
});

test('yeni tip: öneki ve planlı bakım kodu; o tipe tür ve ekipman eklenir, kayıt açılır', async () => {
  const { iste, kapat } = await kur();
  try {
    assert.equal((await iste('/v1/tanimlar/tip', { kayit: { kod: 'transpalet', ad: 'Akülü transpalet', onek: 'TP', bakimGun: 60, vardiyalar: '1 2', idealHiz: 30, birim: 'palet' } })).durum, 200);
    assert.equal((await iste('/v1/tanimlar/tur', { kayit: { kod: 'TP-TKR', ad: 'Teker hasarı', tip: 'transpalet', kayip: 'ariza', uzmanlik: 'mekanik', onem: 'orta' } })).durum, 200);
    assert.equal((await iste('/v1/tanimlar/ekipman', { kayit: { kod: 'TP-01', ad: 'Transpalet 1', tip: 'transpalet', bolge: 'Mal kabul' } })).durum, 200);
    const ana = (await iste('/v1/ana-veriler')).govde;
    assert.equal(ana.tipler.transpalet.onek, 'TP');
    assert.equal((await iste('/v1/arizalar', { ekipman: 'TP-01', tur: 'TP-TKR' }, { authorization: `Bearer ${YAZMA}` })).durum, 201);
    assert.equal((await iste('/v1/arizalar', { ekipman: 'TP-01', tur: 'TP-PLN' }, { authorization: `Bearer ${YAZMA}` })).durum, 201, 'planlı bakım kodu önekten');
    assert.equal((await iste('/v1/arizalar', { ekipman: 'TP-01', tur: 'FL-HID' }, { authorization: `Bearer ${YAZMA}` })).durum, 400, 'başka tipin türü');
    // Pano yeni tip ve ekipmanla açılır (tip adı, sıfır planlı süre)
    assert.equal((await iste('/v1/pano')).durum, 200);
  } finally { await kapat(); }
});

test('Excel: dışa aktarılan dosya içe aktarmanın şablonudur; dene yazmaz, hatalı satır numarasıyla döner, hiçbir şey yazılmaz', async () => {
  const { iste, metin, kapat } = await kur();
  try {
    const disa = await metin('/v1/disa/tanimlar-kisi.csv');
    assert.match(disa, /^\uFEFF?Kod;Ad;Rol;Vardiya;Uzmanlık;Pasif;Ayrılış tarihi\r\n/);
    assert.match(disa, /K-MKAYA;Murat Kaya;teknisyen;1;sorter:1 elektrik:0.9 mekanik:0.5;hayır/);
    const dosya = 'Kod;Ad;Rol;Vardiya;Uzmanlık\r\nK-AYILMAZ;Ahmet Yılmaz;teknisyen;2;mekanik:0,8 hidrolik:1\r\nK-ZKARA;Zehra Kara;operator;3;\r\n';
    const d = await iste('/v1/tanimlar/kisi/ice', { csv: dosya, dene: true });
    assert.deepEqual(d.govde, { dene: true, kayit: 2, ekle: 2, duzelt: 0 });
    assert.equal((await iste('/v1/ana-veriler')).govde.kisiler.some((k) => k.kod === 'K-AYILMAZ'), false, 'dene yazmaz');
    const hatali = await iste('/v1/tanimlar/kisi/ice', { csv: dosya + 'K-X;Y;mudur;1;\r\n' });
    assert.equal(hatali.durum, 400);
    assert.match(hatali.govde.hata, /^4\. satır/);
    assert.equal((await iste('/v1/ana-veriler')).govde.kisiler.some((k) => k.kod === 'K-AYILMAZ'), false, 'hep ya da hiç');
    const ok = await iste('/v1/tanimlar/kisi/ice', { csv: dosya });
    assert.equal(ok.durum, 200, JSON.stringify(ok.govde));
    const k = (await iste('/v1/ana-veriler')).govde.kisiler.find((x) => x.kod === 'K-AYILMAZ');
    assert.deepEqual(k.uzmanlik, { mekanik: 0.8, hidrolik: 1 });
    // İngilizce başlıklarla da okunur (İngilizce Excel virgülle ayırır)
    const en = await iste('/v1/tanimlar/ekipman/ice', { csv: 'Code,Name,Type,Area\nFL-11,Forklift 11,forklift,Shipping\n', dene: true });
    assert.equal(en.durum, 200, JSON.stringify(en.govde));
  } finally { await kapat(); }
});

test('yetki: kurumda anahtarsız 401, anahtarla yazılır; örnek tanımlar kapalıysa liste boş başlar, tipler kalır; kapali 403', async () => {
  let k = await kur({ SENTETIK: 'false', ORNEK_TANIMLAR: 'false', TANIM_ANAHTARLARI: TANIM });
  try {
    assert.equal(EKIPMANLAR.length, 0);
    const t = (await k.iste('/v1/tanimlar')).govde;
    assert.equal(t.duzenleme, 'anahtar');
    assert.equal(t.geceSilinir, false);
    assert.ok(t.tipler.length >= 5);
    const kayit = { kod: 'FL-01', ad: 'Forklift A', tip: 'forklift', bolge: 'Ana depo' };
    assert.equal((await k.iste('/v1/tanimlar/ekipman', { kayit })).durum, 401);
    assert.equal((await k.iste('/v1/tanimlar/ekipman', { kayit }, { origin: KAYNAK, authorization: `Bearer ${TANIM}` })).durum, 200);
    // Kurumda yerleşik tipin alanları değişebilir (üretici çalışmıyor)
    assert.equal((await k.iste('/v1/tanimlar/tip', { kayit: { kod: 'forklift', bakimGun: 45 } }, { origin: KAYNAK, authorization: `Bearer ${TANIM}` })).durum, 200);
    assert.equal((await k.iste('/v1/ana-veriler')).govde.tipler.forklift.bakimGun, 45);
  } finally { await k.kapat(); }
  k = await kur({ SENTETIK: 'false' });
  try {
    assert.equal((await k.iste('/v1/tanimlar')).govde.duzenleme, 'kapali');
    assert.equal((await k.iste('/v1/tanimlar/ekipman', { kayit: { kod: 'FL-20' } })).durum, 403);
  } finally { await k.kapat(); }
  // Demo: yabancı sitenin tarayıcısından gelen istek reddedilir
  k = await kur();
  try {
    assert.equal((await k.iste('/v1/tanimlar/ekipman', { kayit: { kod: 'FL-20', ad: 'Forklift 20', tip: 'forklift', bolge: 'Sevkiyat' } }, { origin: 'https://kotu.example' })).durum, 403);
  } finally { await k.kapat(); }
});

test('demo gece temizliği: dünden kalan tanımlar silinir, katalog yerleşik hâline döner; günlük sınır', async () => {
  const { iste, app, saat, kapat } = await kur();
  try {
    assert.equal((await iste('/v1/tanimlar/ekipman', { kayit: { kod: 'FL-09', ad: 'Forklift 9', tip: 'forklift', bolge: 'Sevkiyat' } })).durum, 200);
    assert.equal((await iste('/v1/tanimlar/ekipman', { kayit: { kod: 'FL-01', ad: 'Forklift Bir' } })).durum, 200);
    assert.equal(app.servis.tanimGeceTemizligi(), 0, 'aynı gün silinmez');
    saat(anMs('2026-12-18', 0, 30));
    assert.equal(app.servis.tanimGeceTemizligi(), 2);
    const ana = (await iste('/v1/ana-veriler')).govde.ekipmanlar;
    assert.equal(ana.some((e) => e.kod === 'FL-09'), false);
    assert.equal(ana.find((e) => e.kod === 'FL-01').ad, 'Forklift 1');
    const kayitlar = Array.from({ length: 101 }, (_, i) => ({ kod: `FL-${String(i + 10).padStart(3, '0')}`, ad: `Forklift ${i + 10}`, tip: 'forklift', bolge: 'Sevkiyat' }));
    const r = await iste('/v1/tanimlar/ekipman', { kayitlar });
    assert.ok([400, 429].includes(r.durum), JSON.stringify(r.govde));
  } finally { await kapat(); }
});

test('"Yeni ekle" var olan kodu düzeltmez: 409 ve kaydın adı; düzeltme ayrı istekle (ön test, 18 Aralık 2026)', async () => {
  const { iste, kapat } = await kur();
  try {
    const ekle = { kod: 'K-ONTEST', ad: 'Ayşegül Işık', rol: 'operator', vardiya: 1 };
    assert.equal((await iste('/v1/tanimlar/kisi', { kayit: ekle, yeni: true })).durum, 200);
    const r = await iste('/v1/tanimlar/kisi', { kayit: { ...ekle, ad: 'Başka Biri' }, yeni: true });
    assert.equal(r.durum, 409, JSON.stringify(r.govde));
    assert.match(r.govde.hata, /zaten var \(Ayşegül Işık\)/);
    assert.equal(r.govde.kod, 'alan:kod');
    // Yerleşik koda da: örnek kişinin adı ekleme formundan ezilmez
    assert.equal((await iste('/v1/tanimlar/kisi', { kayit: { kod: 'K-MKAYA', ad: 'Ezen Ad', rol: 'teknisyen', vardiya: 1 }, yeni: true })).durum, 409);
    const t = (await iste('/v1/tanimlar')).govde;
    assert.deepEqual([t.kisiler.find((k) => k.kod === 'K-ONTEST').ad, t.kisiler.find((k) => k.kod === 'K-MKAYA').ad], ['Ayşegül Işık', 'Murat Kaya']);
    // Düzenle yolu (yeni bayrağı yok) düzeltir
    assert.equal((await iste('/v1/tanimlar/kisi', { kayit: { kod: 'K-ONTEST', ad: 'Ayşegül Işık Yılmaz' } })).durum, 200);
  } finally { await kapat(); }
});

test('Excel\'den alınan tamsayıda binlik ayraç bin kat küçültmez: "1.000" ve "1,000" reddedilir (ön test, 18 Aralık 2026)', async () => {
  const { iste, kapat } = await kur();
  try {
    const satir = (hiz) => `Kod;Ad;Önek;Bakım aralığı (gün);Vardiyalar;İdeal hız (saatte);Birim\r\ntranspalet;Transpalet;TP;30;1 2;${hiz};palet\r\n`;
    for (const hiz of ['"1.000"', '"1,000"', '"1,5"']) {
      const r = await iste('/v1/tanimlar/tip/ice', { csv: satir(hiz), dene: true });
      assert.equal(r.durum, 400, `${hiz} → ${JSON.stringify(r.govde)}`);
    }
    assert.match((await iste('/v1/tanimlar/tip/ice', { csv: satir('"1.000"'), dene: true })).govde.hata, /ayraçsız/);
    assert.equal((await iste('/v1/tanimlar/tip/ice', { csv: satir('1000') })).durum, 200);
    assert.equal((await iste('/v1/tanimlar')).govde.tipler.find((t) => t.kod === 'transpalet').idealHiz, 1000);
  } finally { await kapat(); }
});

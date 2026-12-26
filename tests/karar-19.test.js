// 19 Aralık 2026 kararları (tur 2 soruları; Yusuf). Her test eski kodda kırmızıydı.
//   1. Anahtarsız okumada kayıtların kişi alanları (bildiren, çözen) boş gelir; okuma ya da yönetici anahtarıyla tam.
//      Demoda ("kim çözüyor" herkese açık) değişmez. Nabız ve Nabız Analiz kişi alanını kullanmaz.
//   2. Kaydı yalnız açan istemci ya da yönetici kapatır.
//   3. Çözenin rolü arıza türüne uymuyorsa (operatör, operatörün gideremeyeceği arıza) kayıt kabul edilir, "rol uyuşmuyor"
//      uyarısı döner, kayıtta işaret kalır, "kim çözüyor"da ayrı sayılır.
//   (Demoda yerleşik tanımlar kilitlenmez: kullanıcı kararı, değişiklik yok.)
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

const NABIZ = 'n'.repeat(40);
const ELLE = 'l'.repeat(40);
const YONETICI = 'v'.repeat(40);
const OKUMA = 'o'.repeat(40);
const ESKI = 'e'.repeat(40);
const MCP = 'm'.repeat(40);
const SIMDI = anMs('2026-12-19', 14, 30);
const KAYNAK = 'https://ariza.ornek.test';
const iso = (gun, s, d = 0) => new Date(anMs(gun, s, d)).toISOString();

async function kur(ortam = {}) {
  const dizin = mkdtempSync(join(tmpdir(), 'ariza-karar19-'));
  const config = loadConfig({ SENTETIK: 'true', DATA_DIR: dizin, APP_URL: `${KAYNAK}/`, ...ortam });
  assert.deepEqual(config.errors, []);
  const store = openStore(config.dbFile);
  if (config.sentetik) uretimiTamamla({ store, simdi: SIMDI, gecmisGun: 30 });
  const app = createApp({ config, store, simdi: () => SIMDI });
  const server = createServer(app.handle);
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const kok = `http://127.0.0.1:${server.address().port}`;
  const iste = (yol, { govde, anahtar, basliklar = {} } = {}) => fetch(kok + yol, {
    method: govde === undefined ? 'GET' : 'POST',
    headers: { accept: 'application/json', ...(govde !== undefined ? { 'content-type': 'application/json' } : {}), ...(anahtar ? { authorization: `Bearer ${anahtar}` } : {}), ...basliklar },
    body: govde === undefined ? undefined : JSON.stringify(govde),
  }).then(async (r) => ({ durum: r.status, govde: await r.json().catch(() => null) }));
  const arac = async (name, args = {}) => {
    const r = await iste('/mcp', { govde: { jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args } }, anahtar: MCP, basliklar: { accept: 'application/json, text/event-stream' } });
    return JSON.parse(r.govde.result.content[0].text);
  };
  return { iste, arac, kapat: () => new Promise((r) => server.close(r)) };
}
const KURUM = { SENTETIK: 'false' };
const kisiVar = (k) => k.bildiren != null || k.cozen != null;

// --- 1. Anahtarsız okumada kişi alanları ---------------------------------------------------------------------------
async function kapaliKayit(iste) {
  const a = await iste('/v1/arizalar', { govde: { ekipman: 'FL-01', tur: 'FL-HID', bildiren: 'K-O01', baslangic: iso('2026-12-19', 9) }, anahtar: NABIZ });
  assert.equal(a.durum, 201, JSON.stringify(a.govde));
  const k = await iste(`/v1/arizalar/${a.govde.id}/kapat`, { govde: { cozen: 'K-SAYDIN', islem: 'Hortum', bitis: iso('2026-12-19', 10) }, anahtar: NABIZ });
  assert.equal(k.durum, 200, JSON.stringify(k.govde));
  return a.govde.id;
}

for (const [ad, ortam] of [['kapali', {}], ['anahtar', { KIM_COZUYOR: 'anahtar' }]]) {
  test(`kurum (KIM_COZUYOR=${ad}): anahtarsız okumada bildiren ve çözen boş; okuma ve yönetici anahtarıyla tam`, async () => {
    const { iste, kapat } = await kur({ ...KURUM, ...ortam, ISTEMCI_ANAHTARLARI: `nabiz:${NABIZ}`, OKUMA_ANAHTARLARI: OKUMA, YONETICI_ANAHTARLARI: YONETICI });
    try {
      const id = await kapaliKayit(iste);
      // Düzeltmede kişinin eski değeri izde kalır: o da süzülmeli
      assert.equal((await iste(`/v1/arizalar/${id}/duzelt`, { govde: { cozen: 'K-O02', gerekce: 'yanlış kişi' }, anahtar: YONETICI })).durum, 200);
      const liste = (await iste('/v1/arizalar?gun=1')).govde.kayitlar;
      assert.ok(liste.length > 0);
      assert.ok(liste.every((k) => !kisiVar(k)), 'liste: ' + JSON.stringify(liste[0]));
      const tek = (await iste(`/v1/arizalar/${id}`)).govde;
      assert.equal(tek.bildiren, null);
      assert.equal(tek.cozen, null);
      assert.equal(tek.durum, 'kapali', 'kaydın geri kalanı aynen gelir');
      assert.equal(tek.sure_dk, 60);
      const iz = (await iste(`/v1/arizalar/${id}/iz`)).govde.iz;
      assert.ok(!JSON.stringify(iz).match(/K-(SAYDIN|O0)/), JSON.stringify(iz));
      const ekipman = (await iste('/v1/ekipman/FL-01?gun=1')).govde.sonKayitlar;
      assert.ok(ekipman.every((k) => !kisiVar(k)));
      const pano = (await iste('/v1/pano?donem=7g')).govde;
      assert.ok([...pano.kayitlar, ...pano.acikIsler, ...pano.akis].every((k) => !kisiVar(k)), 'pano (arayüz) da anahtarsız');
      // Yazma anahtarı okuma anahtarı değildir
      assert.ok((await iste('/v1/arizalar?gun=1', { anahtar: NABIZ })).govde.kayitlar.every((k) => !kisiVar(k)));
      for (const anahtar of [OKUMA, YONETICI]) {
        const tam = (await iste(`/v1/arizalar/${id}`, { anahtar })).govde;
        assert.equal(tam.bildiren.kod, 'K-O01');
        assert.equal(tam.cozen.kod, 'K-O02');
        assert.ok((await iste('/v1/arizalar?gun=1', { anahtar })).govde.kayitlar.some(kisiVar));
        assert.match(JSON.stringify((await iste(`/v1/arizalar/${id}/iz`, { anahtar })).govde.iz), /K-SAYDIN/);
      }
    } finally { await kapat(); }
  });
}

test('MCP: her araç tanınmayan alanı reddeder ve geçerli alanları söyler (24 Aralık 2026)', async () => {
  const s = await kur({ ...KURUM, MCP_ENABLED: 'true', MCP_ANAHTARLARI: MCP });
  try {
    const ham = async (method, params) => (await s.iste('/mcp', { govde: { jsonrpc: '2.0', id: 1, method, params }, anahtar: MCP, basliklar: { accept: 'application/json, text/event-stream' } })).govde.result;
    for (const { name } of (await ham('tools/list', {})).tools) assert.match(JSON.stringify(await ham('tools/call', { name, arguments: { boyle_bir_alan_yok: 1 } })), /boyle_bir_alan_yok.*Geçerli alanlar/, name);
  } finally { await s.kapat(); }
});

test('kurum: MCP "kim çözüyor" kapalıyken kayıt listesinde kişi vermez', async () => {
  const { iste, arac, kapat } = await kur({ ...KURUM, ISTEMCI_ANAHTARLARI: `nabiz:${NABIZ}`, MCP_ENABLED: 'true', MCP_ANAHTARLARI: MCP });
  try {
    await kapaliKayit(iste);
    const l = await arac('arizalari_listele', { gun: 1 });
    assert.ok(l.kayitlar.length > 0 && l.kayitlar.every((k) => !kisiVar(k)), JSON.stringify(l.kayitlar[0]));
    assert.ok((await arac('ekipman_detayi', { kod: 'FL-01', gun: 1 })).sonKayitlar.every((k) => !kisiVar(k)));
  } finally { await kapat(); }
});

test('demo: kişi alanları anahtarsız da gelir (kim çözüyor herkese açık)', async () => {
  const { iste, kapat } = await kur({});
  try {
    const l = (await iste('/v1/arizalar?gun=7')).govde.kayitlar;
    assert.ok(l.some((k) => k.bildiren && k.cozen), 'örnek veride kişi görünür');
  } finally { await kapat(); }
});

// --- 2. Kaydı kim kapatır -------------------------------------------------------------------------------------------
test('kaydı yalnız açan istemci ya da yönetici kapatır; başka istemci 403 alır ve kayıt açık kalır', async () => {
  const { iste, kapat } = await kur({ ...KURUM, ISTEMCI_ANAHTARLARI: `nabiz:${NABIZ},elle:${ELLE}`, YONETICI_ANAHTARLARI: YONETICI });
  try {
    const a = await iste('/v1/arizalar', { govde: { ekipman: 'FL-01', tur: 'FL-HID' }, anahtar: NABIZ });
    const govde = { cozen: 'K-SAYDIN', islem: 'Hortum' };
    const red = await iste(`/v1/arizalar/${a.govde.id}/kapat`, { govde, anahtar: ELLE });
    assert.equal(red.durum, 403, JSON.stringify(red.govde));
    assert.equal(red.govde.kod, 'acan_degil');
    assert.match(red.govde.hata, /nabiz/);
    // Idempotency-Key ile tekrar denemek de kapatmaz
    assert.equal((await iste(`/v1/arizalar/${a.govde.id}/kapat`, { govde, anahtar: ELLE, basliklar: { 'idempotency-key': 'elle-deneme-1' } })).durum, 403);
    assert.equal((await iste(`/v1/arizalar/${a.govde.id}`)).govde.durum, 'acik');
    const ok = await iste(`/v1/arizalar/${a.govde.id}/kapat`, { govde, anahtar: NABIZ });
    assert.equal(ok.durum, 200);
    assert.equal(ok.govde.kapatan, 'nabiz');
    // Yönetici başkasının açtığı kaydı kapatabilir
    const b = await iste('/v1/arizalar', { govde: { ekipman: 'FL-02', tur: 'FL-HID' }, anahtar: ELLE });
    const y = await iste(`/v1/arizalar/${b.govde.id}/kapat`, { govde, anahtar: YONETICI });
    assert.equal(y.durum, 200);
    assert.equal(y.govde.kapatan, 'yonetici');
    // Kapalı kaydı yönetici kapattıysa açan istemcinin sonraki kapatması "zaten kapalı" (409) alır, kuyruk bunu sonuç sayar
    assert.equal((await iste(`/v1/arizalar/${b.govde.id}/kapat`, { govde, anahtar: ELLE })).durum, 409);
  } finally { await kapat(); }
});

test('eski tek anahtarlı kurulum: tek istemci kendi kayıtlarını kapatmaya devam eder', async () => {
  const { iste, kapat } = await kur({ ...KURUM, YAZMA_ANAHTARLARI: ESKI });
  try {
    const a = await iste('/v1/arizalar', { govde: { ekipman: 'FL-01', tur: 'FL-HID' }, anahtar: ESKI });
    assert.equal((await iste(`/v1/arizalar/${a.govde.id}/kapat`, { govde: { cozen: 'K-SAYDIN', islem: 'x' }, anahtar: ESKI })).durum, 200);
  } finally { await kapat(); }
});

// --- 3. Çözen rolü ----------------------------------------------------------------------------------------------------
test('operatör, operatörün gideremeyeceği arızayı çözen olarak girerse kayıt kabul edilir, "rol uyuşmuyor" uyarısı ve işareti', async () => {
  const { iste, kapat } = await kur({ ...KURUM, ISTEMCI_ANAHTARLARI: `nabiz:${NABIZ}`, KIM_COZUYOR: 'anahtar', OKUMA_ANAHTARLARI: OKUMA });
  try {
    const a = await iste('/v1/arizalar', { govde: { ekipman: 'FL-01', tur: 'FL-HID', baslangic: iso('2026-12-19', 9) }, anahtar: NABIZ });
    const k = await iste(`/v1/arizalar/${a.govde.id}/kapat`, { govde: { cozen: 'K-O01', islem: 'Hortum', bitis: iso('2026-12-19', 10) }, anahtar: NABIZ });
    assert.equal(k.durum, 200, 'Nabız akışı kırılmaz (4xx kalıcı hata olurdu)');
    assert.equal(k.govde.uyari?.kod, 'rol_uyusmuyor', JSON.stringify(k.govde));
    assert.equal(k.govde.rolUyusmuyor, true);
    assert.equal((await iste(`/v1/arizalar/${a.govde.id}`)).govde.rolUyusmuyor, true, 'işaret kayıtta kalır (anahtarsız da)');
    const c = (await iste('/v1/cozenler', { anahtar: OKUMA })).govde.tipler.find((t) => t.tip === 'forklift');
    assert.equal(c.rolUyusmuyor, 1, '"kim çözüyor"da ayrı sayılır');
    assert.equal(c.toplam, 0, 'teknisyen payına girmez');
    // Teknisyen ya da operatörün giderdiği arıza türünde uyarı yok
    const b = await iste('/v1/arizalar', { govde: { ekipman: 'FL-02', tur: 'FL-HID', baslangic: iso('2026-12-19', 11) }, anahtar: NABIZ });
    const t = await iste(`/v1/arizalar/${b.govde.id}/kapat`, { govde: { cozen: 'K-SAYDIN', islem: 'Hortum', bitis: iso('2026-12-19', 12) }, anahtar: NABIZ });
    assert.equal(t.govde.uyari, undefined);
    assert.equal(t.govde.rolUyusmuyor, false);
  } finally { await kapat(); }
});

// HTTP: okuma açık, yazma anahtarla, güvenlik başlıkları, sınırlar, MCP kapısı.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { mkdtempSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { loadConfig } from '../server/config.js';
import { openStore } from '../server/store.js';
import { createApp } from '../server/app.js';
import { uretimiTamamla } from '../server/zamanlayici.js';
import { anMs } from '../src/cekirdek/zaman.js';

const YAZMA = 'y'.repeat(40);
const MCP = 'm'.repeat(40);
const SIMDI = anMs('2026-11-24', 14, 30);

async function kur(ek = {}) {
  const dizin = mkdtempSync(join(tmpdir(), 'ariza-api-'));
  mkdirSync(dizin, { recursive: true });
  const config = loadConfig({ SENTETIK: 'true', DATA_DIR: dizin, APP_URL: 'https://ariza.ornek.test/', YAZMA_ANAHTARLARI: YAZMA, MCP_ENABLED: 'true', MCP_ANAHTARLARI: MCP, ...ek });
  assert.deepEqual(config.errors, []);
  const store = openStore(config.dbFile);
  uretimiTamamla({ store, simdi: SIMDI, gecmisGun: 185 }) // bulgular 180 günle çalışır;
  let an = SIMDI;
  const app = createApp({ config, store, simdi: () => an });
  const server = createServer(app.handle);
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const kok = `http://127.0.0.1:${server.address().port}`;
  const iste = (yol, o = {}) => fetch(kok + yol, o).then(async (r) => ({ durum: r.status, basliklar: r.headers, govde: await r.json().catch(() => null) }));
  return { kok, iste, kapat: () => new Promise((r) => server.close(r)), saat: (ms) => { an = ms; } };
}

test('okuma API\'si: durum, liste, tek kayıt, pano, güvenlik başlıkları', async () => {
  const { kok, iste, kapat } = await kur();
  try {
    const d = await iste('/v1/durum');
    assert.equal(d.durum, 200);
    assert.equal(d.govde.bugun, '2026-11-24');
    for (const b of ['content-security-policy', 'x-content-type-options', 'x-frame-options', 'referrer-policy', 'permissions-policy', 'cross-origin-opener-policy']) assert.ok(d.basliklar.get(b), b);
    assert.equal(d.basliklar.get('cache-control'), 'no-store');
    // Veri adresleri arama dizinine girmez; ana sayfa girer.
    for (const yol of ['/v1/durum', '/v1/bulgular', '/v1/disa/ozet.csv', '/v1/yok', '/healthz']) assert.equal((await fetch(kok + yol)).headers.get('x-robots-tag'), 'noindex', yol);
    assert.equal((await fetch(kok + '/')).headers.get('x-robots-tag'), null);

    const l = await iste('/v1/arizalar?gun=7&limit=500'); // gerçek sıklıkta günde 1-3 kayıt
    assert.equal(l.durum, 200);
    assert.ok(l.govde.kayitlar.length > 0);
    assert.ok(l.govde.kayitlar.every((k) => k.baslangic <= '2026-11-24T14:30:00+03:00'), 'gelecek kayıt sızmamalı');
    const tek = await iste('/v1/arizalar/' + l.govde.kayitlar[0].id);
    assert.equal(tek.govde.id, l.govde.kayitlar[0].id);

    const p = await iste('/v1/pano');
    assert.equal(p.durum, 200);
    assert.equal(p.govde.ekipmanlar30.length, 18);
    assert.ok(p.govde.bulgular180.some((b) => b.ekipman === 'RT-03'));
    // 24 saatlik kartların yanında 7 günlük bağlam (Aralık 2026): 7 gün 24 saatten az olamaz
    assert.ok(p.govde.son7.adet >= p.govde.son24.adet && p.govde.son7.durusDk >= p.govde.son24.durusDk, JSON.stringify(p.govde.son7));

    for (const yol of ['/v1/uretim?gun=3', '/v1/ozet?gun=7', '/v1/cozenler', '/v1/bulgular', '/v1/ana-veriler', '/v1/ekipman', '/v1/ekipman/RT-03']) assert.equal((await iste(yol)).durum, 200, yol);

    const u = await iste('/v1/uretim?gun=1');
    assert.ok(u.govde.satirlar.length > 0);
    assert.ok(u.govde.satirlar.every((r) => r.vardiya === 3), '14:30 itibarıyla yalnız 3. vardiya (00-08) bitti');
    const sayfa = await fetch(kok + '/');
    assert.equal(sayfa.status, 200);
    assert.match(sayfa.headers.get('content-type'), /text\/html/);
    assert.match(sayfa.headers.get('content-security-policy'), /default-src 'self'/);
    assert.match(await sayfa.text(), /Arıza Defteri/);
  } finally { await kapat(); }
});

test('hatalı girdi 400, bilinmeyen 404, gelecekteki kayıt 404, beklenmeyen hata ayrıntısı sızmaz', async () => {
  const { iste, kapat } = await kur();
  try {
    assert.equal((await iste('/v1/arizalar?gun=0')).durum, 400);
    assert.equal((await iste('/v1/arizalar?gun=abc')).durum, 400);
    assert.equal((await iste('/v1/arizalar?ekipman=XX-99')).durum, 400);
    assert.equal((await iste('/v1/arizalar?bas=2026-02-30')).durum, 400);
    assert.equal((await iste('/v1/arizalar/../../etc/passwd')).durum, 404);
    assert.equal((await iste('/v1/arizalar/S-20261125-001')).durum, 404, 'yarının kaydı görünmez');
    assert.equal((await iste('/v1/yok')).durum, 404);
    assert.equal((await iste('/%E0%A4%A')).durum, 400);
  } finally { await kapat(); }
});

test('yazma: anahtarsız 401, yabancı kaynak 403, büyük gövde 413, anahtarla bildir ve kapat', async () => {
  const { iste, kapat, saat } = await kur();
  const json = (govde, ek = {}) => ({ method: 'POST', headers: { 'content-type': 'application/json', authorization: `Bearer ${YAZMA}`, ...ek }, body: JSON.stringify(govde) });
  try {
    assert.equal((await iste('/v1/arizalar', { ...json({}), headers: { 'content-type': 'application/json' } })).durum, 401);
    assert.equal((await iste('/v1/arizalar', json({}, { authorization: `Bearer ${MCP}` }))).durum, 401, 'MCP anahtarı yazamaz');
    assert.equal((await iste('/v1/arizalar', json({ ekipman: 'FL-01', tur: 'FL-HID' }, { origin: 'https://kotu.test' }))).durum, 403);
    assert.equal((await iste('/v1/arizalar', json({ aciklama: 'x'.repeat(9000) }))).durum, 413);
    assert.equal((await iste('/v1/arizalar', json({ ekipman: 'FL-01', tur: 'SR-OKU' }))).durum, 400, 'tür ekipmana ait değil');
    assert.equal((await iste('/v1/arizalar', json({ ekipman: 'FL-01', tur: 'FL-HID', aciklama: 'a\u0000b' }))).durum, 400);
    assert.equal((await iste('/v1/arizalar', json({ ekipman: 'FL-01', tur: 'FL-HID', baslangic: '2026-12-30T10:00:00+03:00' }))).durum, 400, 'gelecek');

    const b = await iste('/v1/arizalar', json({ ekipman: 'FL-01', tur: 'FL-HID', bildiren: 'K-O01', aciklama: 'Sol silindirden yağ damlıyor' }, { origin: 'https://ariza.ornek.test' }));
    assert.equal(b.durum, 201);
    assert.match(b.govde.id, /^G-20261124-[0-9a-f]{8}$/);
    assert.equal(b.govde.durum, 'acik');
    assert.equal(b.govde.kaynak, 'gercek');

    saat(SIMDI + 45 * 60_000);
    assert.equal((await iste(`/v1/arizalar/${b.govde.id}/kapat`, json({ cozen: 'Ahmet' , islem: 'x' }))).durum, 400, 'kişi kodu olmalı');
    const k = await iste(`/v1/arizalar/${b.govde.id}/kapat`, json({ cozen: 'K-SAYDIN', islem: 'Hortum değiştirildi' }));
    assert.equal(k.durum, 200);
    assert.equal(k.govde.sure_dk, 45);
    assert.equal((await iste(`/v1/arizalar/${b.govde.id}/kapat`, json({ cozen: 'K-SAYDIN', islem: 'tekrar' }))).durum, 409);
    assert.equal((await iste('/v1/arizalar/S-20261124-001/kapat', json({ cozen: 'K-SAYDIN', islem: 'x' }))).durum, 400, 'sentetik kapatılamaz');
    const liste = await iste('/v1/arizalar?gun=1&kaynak=gercek');
    assert.equal(liste.govde.kayitlar.length, 1);
  } finally { await kapat(); }
});

test('Idempotency-Key (GH-012): yanıtı kaybolan istek tekrar gelince çift kayıt olmaz, kapatma tekrarı 409 değil ilk yanıt', async () => {
  const { iste, kapat, saat } = await kur();
  const json = (govde, ek = {}) => ({ method: 'POST', headers: { 'content-type': 'application/json', authorization: `Bearer ${YAZMA}`, ...ek }, body: JSON.stringify(govde) });
  try {
    const govde = { ekipman: 'FL-01', tur: 'FL-HID', bildiren: 'K-O01', aciklama: 'Yağ kaçağı' };
    const a = await iste('/v1/arizalar', json(govde, { 'idempotency-key': 'nabiz-giden-41' }));
    const b = await iste('/v1/arizalar', json(govde, { 'idempotency-key': 'nabiz-giden-41' }));
    assert.equal(a.durum, 201);
    assert.equal(b.durum, 201);
    assert.equal(b.govde.id, a.govde.id, 'aynı kayıt döner');
    assert.equal((await iste('/v1/arizalar?gun=1&kaynak=gercek')).govde.kayitlar.length, 1, 'tek kayıt');
    assert.equal((await iste('/v1/arizalar', json({ ...govde, aciklama: 'başka' }, { 'idempotency-key': 'nabiz-giden-41' }))).durum, 422, 'aynı anahtar başka istekle');
    assert.equal((await iste('/v1/arizalar', json(govde, { 'idempotency-key': 'kisa' }))).durum, 400);
    saat(SIMDI + 30 * 60_000);
    const kg = { cozen: 'K-SAYDIN', islem: 'Hortum değiştirildi' };
    const k1 = await iste(`/v1/arizalar/${a.govde.id}/kapat`, json(kg, { 'idempotency-key': 'nabiz-giden-42' }));
    const k2 = await iste(`/v1/arizalar/${a.govde.id}/kapat`, json(kg, { 'idempotency-key': 'nabiz-giden-42' }));
    assert.equal(k1.durum, 200);
    assert.equal(k2.durum, 200, 'tekrar 409 değil, ilk yanıt');
    assert.deepEqual(k2.govde, k1.govde);
    // Hatalı istek saklanmaz: düzeltilip aynı anahtarla tekrar gönderilebilir.
    assert.equal((await iste('/v1/arizalar', json({ ekipman: 'FL-01', tur: 'SR-OKU' }, { 'idempotency-key': 'nabiz-giden-43' }))).durum, 400);
  } finally { await kapat(); }
});

test('hız sınırı 429', async () => {
  const { iste, kapat } = await kur({ DAKIKALIK_ISTEK: '5' });
  try {
    // Caddy'den geçen dış ziyaretçi: X-Forwarded-For'da genel adres
    const dis = { headers: { 'x-forwarded-for': '203.0.113.7' } };
    const sonuclar = [];
    for (let i = 0; i < 7; i++) sonuclar.push((await iste('/v1/durum', dis)).durum);
    assert.deepEqual(sonuclar.slice(-2), [429, 429]);
    // İç ağdan doğrudan gelen servis (Nabız): X-Forwarded-For yok, sınıra girmez
    for (let i = 0; i < 7; i++) assert.equal((await iste('/v1/durum')).durum, 200, 'iç ağ servisi sınırsız');
    const saglik = await iste('/healthz');
    assert.equal(saglik.durum, 200, 'sağlık denetimi sınırsız');
    assert.match(saglik.govde.surum, /^\d+\.\d+\.\d+$/, 'izleme için sürüm');
  } finally { await kapat(); }
});

test('MCP: anahtarsız 401, araç listesi ve salt okuma çağrısı', async () => {
  const { iste, kapat } = await kur();
  const rpc = (govde, anahtar = MCP) => iste('/mcp', { method: 'POST', headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream', ...(anahtar ? { authorization: `Bearer ${anahtar}` } : {}) }, body: JSON.stringify(govde) });
  try {
    assert.equal((await rpc({ jsonrpc: '2.0', id: 1, method: 'tools/list' }, null)).durum, 401);
    assert.equal((await rpc({ jsonrpc: '2.0', id: 1, method: 'tools/list' }, YAZMA)).durum, 401);
    await rpc({ jsonrpc: '2.0', id: 0, method: 'initialize', params: { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'test', version: '1' } } });
    const l = await rpc({ jsonrpc: '2.0', id: 1, method: 'tools/list' });
    assert.equal(l.durum, 200);
    const adlar = l.govde.result.tools.map((t) => t.name);
    assert.deepEqual(adlar.sort(), ['ana_veriler', 'arizalari_listele', 'bulgular', 'durum', 'ekipman_detayi', 'ekipman_ozeti', 'kim_cozuyor', 'pareto', 'vardiya_uretimi']);
    assert.ok(l.govde.result.tools.every((t) => t.annotations.readOnlyHint === true));
    const c = await rpc({ jsonrpc: '2.0', id: 2, method: 'tools/call', params: { name: 'bulgular', arguments: {} } }); // varsayılan 180 gün
    const veri = JSON.parse(c.govde.result.content[0].text);
    assert.ok(veri.bulgular.some((b) => b.ekipman === 'RT-03'));
    const h = await rpc({ jsonrpc: '2.0', id: 3, method: 'tools/call', params: { name: 'ekipman_detayi', arguments: { kod: 'YOK-1' } } });
    assert.equal(h.govde.result.isError, true);
    // MCP turu 4c (19 Aralık 2026): vardiya_uretimi varsayılanı 397 bin karakterdi (30 gün, her vardiya satırı); gun=90 1,2 milyon.
    const u = await rpc({ jsonrpc: '2.0', id: 4, method: 'tools/call', params: { name: 'vardiya_uretimi', arguments: { gun: 90 } } });
    const um = u.govde.result.content[0].text;
    assert.ok(um.length < 20000, `ekipmansız çağrı özet olmalı (${um.length} karakter)`);
    const uo = JSON.parse(um);
    assert.equal(uo.donemGun, 90);
    assert.ok(uo.ekipmanlar.length > 10 && uo.ekipmanlar.every((e) => e.vardiyaSayisi > 0 && e.planli_dk > 0));
    assert.equal(JSON.parse((await rpc({ jsonrpc: '2.0', id: 5, method: 'tools/call', params: { name: 'vardiya_uretimi', arguments: {} } })).govde.result.content[0].text).donemGun, 7, 'açıklamadaki varsayılan');
    const ue = JSON.parse((await rpc({ jsonrpc: '2.0', id: 6, method: 'tools/call', params: { name: 'vardiya_uretimi', arguments: { ekipman: 'SR-01', gun: 90 } } })).govde.result.content[0].text);
    assert.equal(ue.satirlar.length, 100);
    assert.equal(ue.kesildi, true);
    assert.ok(ue.satirlar.every((x) => x.ekipman === 'SR-01'));
  } finally { await kapat(); }
});

test('MCP kapalıyken 404; zayıf anahtar ayarı reddedilir', async () => {
  assert.ok(loadConfig({ SENTETIK: 'true', YAZMA_ANAHTARLARI: 'kisa' }).errors.length);
  assert.ok(loadConfig({ SENTETIK: 'true', MCP_ENABLED: 'true' }).errors.length);
  const { iste, kapat } = await kur({ MCP_ENABLED: 'false', MCP_ANAHTARLARI: '' });
  try {
    assert.equal((await iste('/mcp', { method: 'POST', body: '{}' })).durum, 404);
  } finally { await kapat(); }
});

test('dışa aktarma: dönem özeti Excel CSV olarak iner (ekipman başına MTTR, MTBF)', async () => {
  const { kok, kapat } = await kur();
  try {
    const r = await fetch(kok + '/v1/disa/ozet.csv?gun=30');
    assert.equal(r.status, 200);
    assert.match(r.headers.get('content-type'), /^text\/csv; charset=utf-8/);
    assert.match(r.headers.get('content-disposition'), /ariza-defteri-ozet-30gun-\d{4}-\d{2}-\d{2}\.csv/);
    const bayt = Buffer.from(await r.arrayBuffer());
    assert.deepEqual([...bayt.subarray(0, 3)], [0xef, 0xbb, 0xbf], 'UTF-8 BOM');
    const satirlar = bayt.subarray(3).toString('utf8').split('\r\n');
    assert.ok(satirlar[0].startsWith('Kod;Ekipman;Tip;Bölge;Dönem (gün);Arıza sayısı'));
    assert.ok(satirlar.length > 10, 'her ekipman bir satır');
    assert.match(satirlar[1], /^[A-Z]{2}-\d{2};/);
    const en = await fetch(kok + '/v1/disa/ozet.csv?gun=30&lang=en');   // İngilizce Excel virgül ve noktalı ondalık bekler
    const ilk = (await en.text()).replace(/^\ufeff/, '').split('\r\n');
    assert.ok(!ilk[0].includes(';') && /^[A-Z]{2}-\d{2},/.test(ilk[1]) && !/[çğışöüİ]/.test(ilk[0]), ilk[0]);
    assert.match(en.headers.get('content-disposition'), /failure-log-summary-30d-/);
  } finally { await kapat(); }
});

test('İngilizce demoda kişi adları İngilizcedir; Türkçe istekte ve kurumda ad değişmez', async () => {
  const demo = await kur({ }), kurum = await kur({ SENTETIK: 'false' });
  try {
    const en = { headers: { 'x-dil': 'en' } }, ADLAR = /Murat Kaya|Emre Çelik/, EN = /Daniel Hughes|Ben Archer/;
    const metin = async (k, o) => JSON.stringify((await k.iste('/v1/cozenler', o)).govde) + JSON.stringify((await k.iste('/v1/arizalar?gun=30&limit=500', o)).govde);
    assert.match(await metin(demo), ADLAR); assert.doesNotMatch(await metin(demo), EN);
    assert.match(await metin(demo, en), EN); assert.doesNotMatch(await metin(demo, en), ADLAR);
    assert.doesNotMatch(await metin(kurum, en), EN);
  } finally { await demo.kapat(); await kurum.kapat(); }
});

// NB-07 (24 Aralık 2026): Nabız'da reddedilen onarım yeni kayıt açıyordu; aynı arıza iki sayılıyor, kapanış ile ret
// arasındaki duruş kayboluyordu. Artık aynı kayıt yeniden açılır (POST /v1/arizalar/{id}/yeniden-ac).
import test from 'node:test';
import assert from 'node:assert/strict';
import { copyFileSync, mkdtempSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { loadConfig } from '../server/config.js';
import { openStore } from '../server/store.js';
import { createApp } from '../server/app.js';
import { anMs } from '../src/cekirdek/zaman.js';

const NABIZ = 'n'.repeat(40), ELLE = 'l'.repeat(40), YONETICI = 'v'.repeat(40);
const iso = (gun, s, d = 0) => new Date(anMs(gun, s, d)).toISOString();

async function kur() {
  let an = anMs('2026-12-22', 20);
  const config = loadConfig({ DATA_DIR: mkdtempSync(join(tmpdir(), 'ariza-yeniden-')), APP_URL: 'https://ariza.ornek.test/', SENTETIK: 'false', ORNEK_TANIMLAR: 'true', ISTEMCI_ANAHTARLARI: `nabiz:${NABIZ},elle:${ELLE}`, YONETICI_ANAHTARLARI: YONETICI });
  assert.deepEqual(config.errors, []);
  const store = openStore(config.dbFile);
  const app = createApp({ config, store, simdi: () => an });
  const server = createServer(app.handle);
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const kok = `http://127.0.0.1:${server.address().port}`;
  const iste = async (yol, govde, anahtar = NABIZ, ek = {}) => {
    const r = await fetch(kok + yol, { method: govde ? 'POST' : 'GET', headers: { 'content-type': 'application/json', authorization: `Bearer ${anahtar}`, ...ek }, body: govde && JSON.stringify(govde) });
    return { durum: r.status, govde: await r.json() };
  };
  iste.ham = (yol, anahtar) => fetch(kok + yol, { headers: anahtar ? { authorization: `Bearer ${anahtar}` } : {} }).then((r) => r.text());
  return { iste, saat: (gun, s, d) => { an = anMs(gun, s, d); }, kapat: () => new Promise((r) => server.close(() => { store.close(); r(); })) };
}

test('NB-07: reddedilen onarım aynı kaydı açar; tek arıza kalır, aradaki 8 saat duruş sayılır', async () => {
  const { iste, saat, kapat } = await kur();
  const a = (await iste('/v1/arizalar', { ekipman: 'FL-01', tur: 'FL-HID', baslangic: iso('2026-12-22', 20) })).govde;
  saat('2026-12-22', 22);
  assert.equal((await iste(`/v1/arizalar/${a.id}/kapat`, { cozen: 'K-SAYDIN', islem: 'Hortum sıkıldı' })).durum, 200);
  saat('2026-12-23', 6); // onay sabaha kaldı
  const r = await iste(`/v1/arizalar/${a.id}/yeniden-ac`, { gerekce: 'Hâlâ damlatıyor' }, NABIZ, { 'idempotency-key': 'yeniden-0001' });
  assert.equal(r.durum, 200);
  assert.deepEqual([r.govde.id, r.govde.durum, r.govde.bitis, r.govde.cozen, r.govde.islem, r.govde.yenidenAcildi], [a.id, 'acik', null, null, null, 1]);
  const tekrar = await iste(`/v1/arizalar/${a.id}/yeniden-ac`, { gerekce: 'Hâlâ damlatıyor' }, NABIZ, { 'idempotency-key': 'yeniden-0001' });
  assert.deepEqual([tekrar.durum, tekrar.govde.yenidenAcildi], [200, 1], 'yanıtı kaybolan istek ikinci kez açmaz');
  saat('2026-12-23', 7);
  const k = await iste(`/v1/arizalar/${a.id}/kapat`, { cozen: 'K-SAYDIN', islem: 'Hortum değişti' });
  assert.deepEqual([k.durum, k.govde.sure_dk], [200, 11 * 60], 'süre ilk başlangıçtan son kapanışa');
  const o = (await iste('/v1/ozet?gun=7')).govde.ekipmanlar.find((e) => e.kod === 'FL-01');
  assert.deepEqual([o.arizaSayisi, o.durusDk], [1, 11 * 60]);
  const iz = (await iste(`/v1/arizalar/${a.id}/iz`, undefined, YONETICI)).govde.iz;
  assert.deepEqual(iz.map((x) => x.islem), ['ekle', 'kapat', 'yeniden_ac', 'kapat']);
  assert.deepEqual([iz[2].uygulama, iz[2].gerekce, iz[2].onceki.islem], ['nabiz', 'Hâlâ damlatıyor', 'Hortum sıkıldı'], 'eski çözüm izde kalır');
  await kapat();
});

test('NB-07: yeniden açma yetkisi ve sınırları', async () => {
  const { iste, saat, kapat } = await kur();
  const ac = async () => (await iste('/v1/arizalar', { ekipman: 'FL-01', tur: 'FL-HID' })).govde.id;
  const yeniden = (id, anahtar, govde = { gerekce: 'olmadı' }) => iste(`/v1/arizalar/${id}/yeniden-ac`, govde, anahtar);
  const id = await ac();
  assert.deepEqual([(await yeniden(id)).durum, (await yeniden(id)).govde.kod], [409, 'acik']);
  await iste(`/v1/arizalar/${id}/kapat`, { cozen: 'K-SAYDIN', islem: 'x' });
  const baska = await yeniden(id, ELLE);
  assert.deepEqual([baska.durum, baska.govde.kod], [403, 'acan_degil'], 'başka istemci açamaz');
  assert.equal((await yeniden(id, 'z'.repeat(40))).durum, 401);
  assert.equal((await yeniden(id, NABIZ, {})).durum, 400, 'gerekçe zorunlu');
  assert.equal((await iste(`/v1/arizalar/${id}`)).govde.durum, 'kapali', 'reddedilen istek kaydı değiştirmez');
  assert.equal((await yeniden(id, YONETICI)).durum, 200, 'yönetici açar');
  await iste(`/v1/arizalar/${id}/kapat`, { cozen: 'K-SAYDIN', islem: 'x' });
  await iste(`/v1/arizalar/${id}/iptal`, { gerekce: 'deneme' }, YONETICI);
  assert.equal((await yeniden(id)).govde.kod, 'iptal');
  const eski = await ac();
  await iste(`/v1/arizalar/${eski}/kapat`, { cozen: 'K-SAYDIN', islem: 'x' });
  saat('2026-12-30', 21);
  assert.equal((await yeniden(eski)).govde.kod, 'eski');
  assert.equal((await yeniden('G-20261222-00000000')).govde.kod, 'yok');
  await kapat();
});

test('Eski veritabanına yeniden açma sütunu açılışta eklenir, kayıtlar okunur', () => {
  const db = join(mkdtempSync(join(tmpdir(), 'ariza-yeniden-goc-')), 'a.db');
  copyFileSync(new URL('./veri/surum-0.2.0.db', import.meta.url).pathname, db);
  const s = openStore(db);
  const l = s.kayitlar({ simdi: Date.now(), limit: 5 });
  assert.ok(l.length === 5 && l.every((k) => k.yeniden === 0));
  s.close();
});

test('EM-04: kayıt CSV\'sinde tür ve çözen adı da var; anahtarsız okuyan çözen adını görmez, dosya geri alınabilir', async () => {
  const { iste, kapat } = await kur();
  const a = (await iste('/v1/arizalar', { ekipman: 'FL-01', tur: 'FL-HID' })).govde;
  await iste(`/v1/arizalar/${a.id}/kapat`, { cozen: 'K-SAYDIN', islem: 'Hortum değişti' });
  const csv = (anahtar) => iste.ham('/v1/disa/arizalar.csv', anahtar);
  const [bas, satir] = (await csv(YONETICI)).split('\r\n').map((x) => x.split(';'));
  assert.deepEqual(bas.slice(-2), ['Arıza türü adı', 'Çözen adı']);
  assert.deepEqual(satir.slice(-2), ['Hidrolik kaçak', 'Serkan Aydın']);
  const anahtarsiz = (await csv('')).split('\r\n')[1].split(';');
  assert.deepEqual([anahtarsiz[5], anahtarsiz.at(-1)], ['', ''], 'çözenin kodu da adı da kapalı');
  const geri = await iste('/v1/arizalar/ice', { csv: await csv(YONETICI), dene: true }, YONETICI);
  assert.deepEqual([geri.durum, geri.govde.okunan, geri.govde.atlanan], [200, 1, 1]);
  await kapat();
});

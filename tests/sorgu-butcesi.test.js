// Sorgu bütçesi: yük senaryosunun (tests/yuk/senaryo.py: pano, kim çözüyor, Excel) ve Nabız'ın çağırdığı uçların SQL sayısı
// veriden bağımsızdır ve tests/sorgu-butcesi.json'daki bütçeyi aşmaz. Şablon: ysfdurak.com/sablonlar/sorgu-butcesi.
//
// Neden (25 Aralık 2026): Zimmet'te satır başına sorgu PR testlerinden geçip gece 1000 kullanıcıda p95'i 11 → 433 ms yaptı.
// Sorgu sayısı gürültüsüzdür ve PR'da sayılabilir. Her uç iki veritabanında çağrılır: 185 günlük sentetik geçmiş ve aynı
// dönemde 5 katı arıza kaydı. Sayı büyürse ya da bütçeyi aşarsa kırmızı; ileti en çok yinelenen sorguyu söyler.
// Bütçeyi güncellemek: SORGU_BUTCESI_YAZ=1 node --test tests/sorgu-butcesi.test.js
import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { loadConfig } from '../server/config.js';
import { openStore } from '../server/store.js';
import { createApp } from '../server/app.js';
import { uretimiTamamla } from '../server/zamanlayici.js';
import { anMs } from '../src/cekirdek/zaman.js';
import { sorguSayaci, nodeSqliteSay, butceDenetle, butceOku } from './sorgu-butcesi.mjs';

const YAZMA = 'y'.repeat(40);
const SIMDI = anMs('2026-11-24', 14, 30);
const KAT = 4; // her arıza kaydına 4 kopya

async function kur(buyuk, acik) {
  const config = loadConfig({ SENTETIK: 'true', DATA_DIR: mkdtempSync(join(tmpdir(), 'ariza-sorgu-')), APP_URL: 'https://ariza.ornek.test/', YAZMA_ANAHTARLARI: YAZMA, DAKIKALIK_ISTEK: '1000' });
  assert.deepEqual(config.errors, []);
  const store = openStore(config.dbFile);
  uretimiTamamla({ store, simdi: SIMDI, gecmisGun: 185 });
  if (buyuk) {
    // Aynı dönemde daha çok kayıt: her arızanın kopyası (S-20261124-001 → S-20261124-1001), aynı ekipman, gün ve saat
    const db = new DatabaseSync(config.dbFile);
    const sutun = db.prepare('PRAGMA table_info(ariza)').all().map((c) => c.name);
    for (let k = 1; k <= KAT; k++) db.exec(`INSERT INTO ariza (${sutun.join(', ')}) SELECT ${sutun.map((c) => (c === 'id' ? `substr(id, 1, 11) || (CAST(substr(id, 12) AS INTEGER) + ${k * 1000})` : c)).join(', ')} FROM ariza WHERE CAST(substr(id, 12) AS INTEGER) < 1000`);
    db.close();
  }
  const app = createApp({ config, store, simdi: () => SIMDI });
  const server = createServer(app.handle);
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  acik.push(server);
  const kok = `http://127.0.0.1:${server.address().port}`;
  const iste = async (yol, govde) => {
    const r = await fetch(kok + yol, govde ? { method: 'POST', headers: { 'content-type': 'application/json', authorization: `Bearer ${YAZMA}` }, body: JSON.stringify(govde) } : {});
    const metin = await r.text();
    assert.ok(r.status < 300, `${yol}: ${r.status} ${metin.slice(0, 200)}`);
    return (r.headers.get('content-type') || '').includes('json') ? JSON.parse(metin) : metin;
  };
  const kayit = (await iste('/v1/arizalar?limit=1')).kayitlar[0].id;
  return { iste, kayit };
}

const UCLAR = {
  // Pano ekranı (şef, teknisyen, yönetici): sayfa açılışı ve 60 sn'lik yenileme
  'GET /v1/ana-veriler': (o) => o.iste('/v1/ana-veriler'),
  'GET /v1/pano': (o) => o.iste('/v1/pano'),
  'GET /v1/pano?donem=30g': (o) => o.iste('/v1/pano?donem=30g'),
  'GET /v1/cozenler': (o) => o.iste('/v1/cozenler'),
  'GET /v1/disa/arizalar.csv': (o) => o.iste('/v1/disa/arizalar.csv'),
  // Nabız'ın okuduğu ve yazdığı uçlar (kayıp, A3, kırmızı etiket)
  'GET /v1/arizalar': (o) => o.iste('/v1/arizalar'),
  'GET /v1/arizalar/:id/iz': (o) => o.iste(`/v1/arizalar/${o.kayit}/iz`),
  'GET /v1/ozet': (o) => o.iste('/v1/ozet'),
  'GET /v1/uretim': (o) => o.iste('/v1/uretim'),
  'GET /v1/bulgular': (o) => o.iste('/v1/bulgular'),
  'GET /v1/ekipman': (o) => o.iste('/v1/ekipman'),
  'GET /v1/durum': (o) => o.iste('/v1/durum'),
  'POST /v1/arizalar': (o) => o.iste('/v1/arizalar', { ekipman: 'FL-01', tur: 'FL-HID', baslangic: '2026-11-24T13:00:00+03:00', aciklama: 'Hidrolik kaçak' }),
};

test('yük senaryosunun uçları: sorgu sayısı veriyle büyümez ve bütçede kalır', async (t) => {
  const sayac = sorguSayaci();
  await nodeSqliteSay(sayac);
  t.after(() => sayac.kaldir());
  const acik = [];
  t.after(() => Promise.all(acik.map((s) => new Promise((r) => s.close(r)))));
  const { olcum, hatalar } = await butceDenetle({ sayac, uclar: UCLAR, butce: butceOku(new URL('./sorgu-butcesi.json', import.meta.url)), kur: (buyuk) => kur(buyuk, acik) });
  assert.ok(olcum.length >= 13);
  assert.deepEqual(hatalar, []);
});

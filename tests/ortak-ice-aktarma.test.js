// Ortak çatı paket 1 (içe aktarma, web/ice-aktarma.js): Tanımlar CSV'si ortak paketle okunur (22 Aralık 2026).
// 1. ve 2. test eski kodda kırmızıydı.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { loadConfig } from '../server/config.js';
import { openStore } from '../server/store.js';
import { createApp } from '../server/app.js';
import { anMs } from '../src/cekirdek/zaman.js';

const KAYNAK = 'https://ariza.ornek.test';
async function kur() {
  const config = loadConfig({ SENTETIK: 'true', DATA_DIR: mkdtempSync(join(tmpdir(), 'ariza-ice-')), APP_URL: `${KAYNAK}/`, YAZMA_ANAHTARLARI: 'y'.repeat(40) });
  const store = openStore(config.dbFile);
  const app = createApp({ config, store, simdi: () => anMs('2026-12-22', 10, 30) });
  const server = createServer(app.handle);
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const kok = `http://127.0.0.1:${server.address().port}`;
  const iste = async (yol, govde) => {
    const r = await fetch(kok + yol, govde ? { method: 'POST', headers: { 'content-type': 'application/json', origin: KAYNAK }, body: JSON.stringify(govde) } : {});
    const metin = await r.text();
    return { durum: r.status, metin, govde: (r.headers.get('content-type') || '').includes('json') ? JSON.parse(metin) : null };
  };
  return { iste, kapat: () => new Promise((r) => server.close(r)) };
}

test('büyük harfle yazılan PASIF ve INACTIVE pasife alır (Türkçe küçültme "ınactıve" yapıyordu, kayıt aktif kalıyordu)', async () => {
  const { iste, kapat } = await kur();
  try {
    const r = await iste('/v1/tanimlar/kisi/ice', { csv: 'CODE,NAME,ROLE,SHIFT,INACTIVE\r\nK-YENI1,Ali Yeni,operator,1,INACTIVE\r\nK-YENI2,Veli Yeni,operator,1,PASIF\r\nK-YENI3,Can Yeni,operator,1,no\r\n' });
    assert.equal(r.durum, 200, r.metin);
    const kisiler = (await iste('/v1/ana-veriler')).govde.kisiler;
    assert.deepEqual(['K-YENI1', 'K-YENI2', 'K-YENI3'].map((k) => !!kisiler.find((x) => x.kod === k).pasif), [true, true, false]);
  } finally { await kapat(); }
});

test('hata Excel\'deki satır numarasını söyler (denemede ve yazarken); boş satır sayıyı kaydırmaz', async () => {
  const { iste, kapat } = await kur();
  try {
    const csv = 'Kod;Ad;Rol;Vardiya\r\nK-YENI1;Ali Yeni;operator;1\r\n;;;\r\n\r\nK-YENI2;Veli Yeni;kaptan;1\r\n';
    for (const dene of [true, false]) {
      const r = await iste('/v1/tanimlar/kisi/ice', { csv, dene });
      assert.equal(r.durum, 400);
      assert.match(r.govde.hata, /^5\. satır/, `dene=${dene}: ${r.govde.hata}`);
    }
  } finally { await kapat(); }
});

test('dışa aktarılan her liste geri okunur', async () => {
  const { iste, kapat } = await kur();
  try {
    for (const tur of ['tip', 'ekipman', 'tur', 'kisi']) {
      const csv = (await iste(`/v1/disa/tanimlar-${tur}.csv`)).metin;
      const r = await iste(`/v1/tanimlar/${tur}/ice`, { csv, dene: true });
      assert.equal(r.durum, 200, `${tur}: ${r.metin.slice(0, 300)}`);
      assert.equal(r.govde.ekle, 0, tur);
    }
  } finally { await kapat(); }
});

test('tarayıcı dosyayı ortak paketle çözer; pakette olan işin ikinci kopyası yok', async () => {
  const kaynak = readFileSync(new URL('../web/tanimlar.js', import.meta.url), 'utf8');
  assert.match(kaynak, /metinCoz\(/);
  assert.doesNotMatch(kaynak, /new TextDecoder/);
});

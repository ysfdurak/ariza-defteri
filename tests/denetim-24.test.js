// 24 Aralık 2026 denetimi (AD-07, AD-09, AD-10): hurdadaki ekipmanın bakım uyarısı, kurum panosunda kurgusal şirket adı,
// kılavuzda olmayan dosya adı. Her test düzeltmeden önceki kodda kırmızıydı.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { basename, join } from 'node:path';
import { createApp } from '../server/app.js';
import { loadConfig } from '../server/config.js';
import { servisOlustur } from '../server/servis.js';
import { openStore } from '../server/store.js';
import { anMs } from '../src/cekirdek/zaman.js';

const dizin = () => mkdtempSync(join(tmpdir(), 'ariza-denetim-'));

test('AD-07: pasife alınan (hurda) ekipman için "bakım gecikti" uyarısı kalmaz, geri açılınca döner', () => {
  let an = anMs('2026-12-20', 10);
  const store = openStore(join(dizin(), 't.db'));
  store.veriBaslangici('2026-09-01');
  const servis = servisOlustur({ store, simdi: () => an, tanimDuzenleme: 'anahtar' });
  const kaydet = (pasif) => servis.tanimKaydet('ekipman', [{ kod: 'FL-90', ad: 'Hurda forklift', tip: 'forklift', bolge: 'Ana depo', devreye: '2026-09-01', pasif }], { kim: 'anahtar' });
  const uyarilar = () => servis.pano({ donem: '30g' }).bulgular.filter((b) => b.tur === 'geciken_bakim' && b.ekipman === 'FL-90');
  kaydet(false);
  const iso = (gun, s) => new Date(anMs(gun, s)).toISOString();
  an = anMs('2026-10-21', 10); // 60 gün önce bakımı yapıldı
  const b = servis.arizaBildir({ ekipman: 'FL-90', tur: 'FL-PLN', baslangic: iso('2026-10-21', 8) });
  servis.arizaKapat(b.id, { bitis: iso('2026-10-21', 9), cozen: 'K-SAYDIN', islem: 'Periyodik bakım' });
  an = anMs('2026-12-20', 10);
  assert.equal(uyarilar().length, 1, 'çalışan ekipmanda gecikme görünür');
  kaydet(true);
  assert.deepEqual(uyarilar(), [], 'hurdaya ayrılan ekipmanın bakımı beklenmez');
  assert.deepEqual(servis.bulgular({ gun: 180 }).bulgular.filter((x) => x.ekipman === 'FL-90'), [], 'API ve MCP aynı listeyi verir');
  kaydet(false);
  assert.equal(uyarilar().length, 1, 'yeniden kullanıma alınınca uyarı döner');
});

async function anaSayfa(env) {
  const config = loadConfig({ SENTETIK: 'true', DATA_DIR: dizin(), APP_URL: 'http://127.0.0.1/', ...env });
  assert.deepEqual(config.errors, []);
  const app = createApp({ config, store: openStore(config.dbFile) });
  const srv = createServer(app.handle);
  await new Promise((r) => srv.listen(0, '127.0.0.1', r));
  try { return await (await fetch(`http://127.0.0.1:${srv.address().port}/`)).text(); } finally { srv.close(); app.kapat?.(); }
}
const baslik = (html) => /<title>(.*?)<\/title>/.exec(html)[1];
const ustYazi = (html) => /<header[\s\S]*?<\/header>/.exec(html)[0];

test('AD-09: kurum panosunda kurgusal şirketin adı ve "veri sentetiktir" yazmaz; kurum adı ayardan gelir', async () => {
  const bos = await anaSayfa({ SENTETIK: 'false' });
  assert.equal(baslik(bos), 'Arıza Defteri');
  assert.doesNotMatch(/<head>[\s\S]*?<\/head>/.exec(bos)[0] + ustYazi(bos), /Yıldız Ev|sentetiktir/);
  for (const id of ['ornek-rozet', 'ornek-not']) assert.match(bos, new RegExp(`id="${id}" hidden`), 'örnek veri yazısı bir an bile görünmez');
  assert.doesNotMatch(ustYazi(bos), /class="alt"/, 'ad yoksa boş satır da kalmaz');

  const adli = await anaSayfa({ SENTETIK: 'false', KURUM_ADI: ' Örnek <b>Lojistik</b> $& ' });
  assert.equal(baslik(adli), 'Arıza Defteri · Örnek &#60;b&#62;Lojistik&#60;/b&#62; $&#38;');
  assert.match(ustYazi(adli), /<p class="alt" translate="no">Örnek &#60;b&#62;Lojistik&#60;\/b&#62; \$&#38;<\/p>/);

  const demo = await anaSayfa({ SENTETIK: 'true', KURUM_ADI: 'Örnek Lojistik' });
  assert.match(ustYazi(demo), /Yıldız Ev &amp; Yaşam deposu/, 'demoda hikâye değişmez');
});

test('AD-10: kılavuzdaki veritabanı adı gerçek dosyanın adıdır; olmayan bağlantı "okur" diye yazmaz', () => {
  const oku = (f) => readFileSync(new URL(`../${f}`, import.meta.url), 'utf8');
  const gercek = basename(loadConfig({ SENTETIK: 'true', DATA_DIR: '/data' }).dbFile);
  for (const f of ['kurulum/KURULUM.md', 'docs/SUNUCU_KURULUMU.md', 'README.md']) {
    for (const [ad] of oku(f).matchAll(/(?<![\w.-])[a-z][\w-]*\.db\b/g)) assert.equal(ad, gercek, `${f}: ${ad}`);
  }
  // Emanet ve Usta'nın kodunda bu servise bağlantı yok: aynı cümlede "okur/okuyan" geçmemeli
  for (const f of ['README.md', 'deploy/docker-compose.ortak.yml', 'package.json']) {
    for (const cumle of oku(f).split(/[.\n]/)) if (/Emanet|Usta\b/.test(cumle)) assert.doesNotMatch(cumle, /oku(r|yan)/, `${f}: ${cumle}`);
  }
});

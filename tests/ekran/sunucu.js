// Ekran testlerinin sunucusu: uygulamayı SABİT SAATTE, üretilmiş veriyle açar.
// Gerçek saatte koşan testte açık arıza çoğu zaman yoktur; süren arızaya dair hatalar görünmez kalıyordu. Seçilen anda
// (12 Aralık 2026 Cumartesi 00:30) RT-03 bir önceki günün 22:53'ünden beri arızalıdır: süren arıza ve gün dönümü birlikte.
//   PORT=8080 node tests/ekran/sunucu.js            · KOK=<klasör>: başka bir sürümün kodunu açar (düzeltme öncesi denemesi)
import { createServer } from 'node:http';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const kok = resolve(process.env.KOK || join(import.meta.dirname, '..', '..'));
const al = (yol) => import(pathToFileURL(join(kok, yol)).href);
const [{ loadConfig }, { openStore }, { createApp }, { uretimiTamamla }] = await Promise.all(['server/config.js', 'server/store.js', 'server/app.js', 'server/zamanlayici.js'].map(al));

let SIMDI = Date.parse(process.env.SAAT || '2026-12-12T00:30:00+03:00');
const port = Number(process.env.PORT || 8080);
// Her an temiz veriyle: o anda üretilmiş 200 günlük geçmiş (gece yarısı, ay sonu ve kayıpsız gün gerçek saatteki gibi)
function kur(an) {
  const config = loadConfig({ SENTETIK: 'true', DATA_DIR: mkdtempSync(join(tmpdir(), 'ariza-ekran-')), APP_URL: `http://localhost:${port}/`, DAKIKALIK_ISTEK: '1000' });
  const store = openStore(config.dbFile);
  uretimiTamamla({ store, simdi: an, gecmisGun: 200 });
  return createApp({ config, store, simdi: () => SIMDI });
}
let app = kur(SIMDI);
// Zaman matrisi (sablonlar/ekran-testleri/zaman_matrisi.py) saati buradan değiştirir: /__test/saat?an=<ISO>&uret=0|1.
// uret=0 (boş dönem anı): veri yeniden üretilmez, saat ileri alınır; bütün dönemler boş kalır. Yalnız bu test sunucusunda var.
createServer((istek, yanit) => {
  if (!istek.url.startsWith('/__test/saat')) return app.handle(istek, yanit);
  const u = new URL(istek.url, 'http://x'), an = Date.parse(u.searchParams.get('an') || '');
  if (Number.isNaN(an)) { yanit.writeHead(400); return yanit.end('an=<ISO> gerekli'); }
  SIMDI = an;
  if (u.searchParams.get('uret') !== '0') app = kur(an);
  yanit.end(new Date(SIMDI).toISOString());
}).listen(port, () => console.log(`Ekran testi sunucusu: http://localhost:${port}/ (saat ${new Date(SIMDI).toISOString()})`));

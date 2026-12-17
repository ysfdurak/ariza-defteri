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

const SIMDI = Date.parse(process.env.SAAT || '2026-12-12T00:30:00+03:00');
const port = Number(process.env.PORT || 8080);
const config = loadConfig({ DATA_DIR: mkdtempSync(join(tmpdir(), 'ariza-ekran-')), APP_URL: `http://localhost:${port}/`, DAKIKALIK_ISTEK: '1000' });
const store = openStore(config.dbFile);
uretimiTamamla({ store, simdi: SIMDI, gecmisGun: 200 });
const app = createApp({ config, store, simdi: () => SIMDI });
createServer(app.handle).listen(port, () => console.log(`Ekran testi sunucusu: http://localhost:${port}/ (saat ${new Date(SIMDI).toISOString()})`));

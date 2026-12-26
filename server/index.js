// Arıza Defteri sunucusu — başlatma.  Kullanım: npm start   (ayarlar: .env.example, docs/SUNUCU_KURULUMU.md)
import { createServer } from 'node:http';
import { mkdirSync } from 'node:fs';
import { loadConfig } from './config.js';
import { openStore } from './store.js';
import { createApp } from './app.js';
import { uretimiTamamla } from './zamanlayici.js';

const log = (msg) => console.log(`${new Date().toISOString()} ${msg}`);
// `npm run demo` (node server/index.js --demo): ayar dosyası olmadan örnek veriyle açar; SENTETIK yazılıysa ona dokunmaz.
const config = loadConfig(process.argv.includes('--demo') ? { SENTETIK: 'true', ...process.env } : process.env);
if (config.errors.length) {
  console.error('Arıza Defteri başlatılamadı, ayarları kontrol et:\n - ' + config.errors.join('\n - '));
  process.exit(1);
}

mkdirSync(config.dataDir, { recursive: true });
const store = openStore(config.dbFile);
const app = createApp({ config, store, log });

// Açılışta eksik günler (ilk kurulumda geçmiş dahil) tamamlanır; sonra her saat bugün ve yarın kontrol edilir.
const uret = () => {
  if (!config.sentetik) return;
  try {
    uretimiTamamla({ store, gecmisGun: config.gecmisGun, log });
  } catch (err) {
    log(`Üretim hatası: ${err?.stack || err}`);
  }
};
uret();
// Demo: Tanımlar ekranından eklenenler her gece silinir (ziyaretçinin eklediği herkese görünür; Nabız'a da gider)
const tanimTemizle = () => {
  if (!config.tanimGeceSifirla) return;
  const n = app.servis.tanimGeceTemizligi();
  if (n) log(`Tanımlar: dünden kalan ${n} tanım silindi (demo gece temizliği).`);
};
tanimTemizle();
setInterval(() => { uret(); app.bakim(); tanimTemizle(); }, 3600e3).unref();

const server = createServer(app.handle);
server.requestTimeout = 30_000;
server.headersTimeout = 15_000;
// Boşta bağlantı 65 sn açık kalır (Node varsayılanı 5 sn): Caddy ve tarayıcı bağlantıyı yeniden kullanır. 5 sn'de
// kapanınca yük altında her istek yeni bağlantı açıyor, kabul kuyruğu taşıyordu (Zimmet yük testi, Aralık 2026).
server.keepAliveTimeout = 65_000;
server.listen({ port: config.port, host: config.host, backlog: 2048 }, () => {
  log(`Arıza Defteri: ${config.appUrl} (dinlenen ${config.host}:${config.port}) · sentetik: ${config.sentetik ? `açık (geçmiş ${config.gecmisGun} gün)` : 'kapalı'} · yazma: ${config.yazmaAnahtarlari.length ? 'anahtarla' : 'kapalı'} · MCP: ${config.mcpEnabled ? 'açık' : 'kapalı'} · tanımlar: ${config.tanimDuzenleme}${config.ornekTanimlar ? '' : ' (örnek tanımlar kapalı)'}`);
});

function shutdown(signal) {
  log(`${signal} alındı, kapanıyor…`);
  server.close(() => {
    store.close();
    process.exit(0);
  });
  setTimeout(() => process.exit(0), 5000).unref();
}
process.on('SIGTERM', () => shutdown('SIGTERM'));
process.on('SIGINT', () => shutdown('SIGINT'));

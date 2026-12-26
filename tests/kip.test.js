// Kip açıkça yazılır (26 Aralık 2026). Eskiden SENTETIK yoksa demo açılırdı: elle kurulumda unutulan ayar gerçek kayıtlara
// örnek veri karıştırır, Tanımlar ekranını herkese açardı (aynı sınıf: hata defteri "Nabız kurum kiti kurumu demo kipinde açıyordu", 15 Aralık 2026).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { loadConfig } from '../server/config.js';

const kok = new URL('..', import.meta.url);
const oku = (yol) => readFileSync(new URL(yol, kok), 'utf8');
const kipHatasi = (env) => loadConfig(env).errors.filter((e) => e.startsWith('SENTETIK yazılmamış'));

test('kip yazılmadıysa ya da tanınmıyorsa ayar hatası; true ve false hatasız', () => {
  for (const env of [{}, { SENTETIK: '' }, { SENTETIK: 'evet' }, { SENTETIK: 'TRUE' }, { SENTETIK: '1' }]) assert.equal(kipHatasi(env).length, 1, JSON.stringify(env));
  assert.match(kipHatasi({})[0], /npm run demo/, 'hata ne yazılacağını söyler');
  assert.deepEqual(loadConfig({ SENTETIK: 'true', APP_URL: 'http://127.0.0.1/' }).errors, []);
  assert.equal(kipHatasi({ SENTETIK: 'false' }).length, 0);
});

test('sunucu kipsiz başlamaz: çıkış kodu 1, iletide SENTETIK', () => {
  const env = { ...process.env, DATA_DIR: mkdtempSync(join(tmpdir(), 'kip-')), PORT: '0' };
  delete env.SENTETIK;
  const r = spawnSync(process.execPath, ['--disable-warning=ExperimentalWarning', 'server/index.js'], { cwd: kok, env, encoding: 'utf8', timeout: 20000 });
  assert.equal(r.status, 1, r.stderr || 'sunucu kipsiz açıldı');
  assert.match(r.stderr, /SENTETIK yazılmamış/);
});

test('portföy sunucusu ve demo komutu kipi açıkça yazar', () => {
  assert.match(oku('deploy/docker-compose.ortak.yml'), /^\s+SENTETIK: "true"$/m, 'dağıtım dosyasında kip yok: güncelleme sonrası sunucu başlamaz');
  const p = JSON.parse(oku('package.json')).scripts;
  assert.match(p.demo, /server\/index\.js --demo$/); assert.match(p['start:dev'], /--demo$/);
  assert.match(oku('.env.example'), /^SENTETIK=true$/m);
  // İş akışlarında sunucuyu başlatan her satır kipi yazar (yoksa test ortamı sessizce düşer, sağlık beklemesi zaman aşımına uğrar).
  for (const f of ['test.yml']) {
    for (const satir of oku(`.github/workflows/${f}`).split('\n')) {
      if (/^\s+DATA_DIR=\S+ PORT=/.test(satir)) assert.fail(`${f}: kipsiz başlatma: ${satir.trim().slice(0, 80)}`);
    }
  }
});

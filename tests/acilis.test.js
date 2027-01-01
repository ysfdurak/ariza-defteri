// Açılış zinciri (1 Ocak 2027): telefonda yavaş ağda pano ve Tanımlar ilk boyamayı ~4,6 sn'de yapıyordu. <head>'deki altı
// engelleyen betik, sayfadaki <meta http-equiv="Content-Security-Policy"> Chrome'un önden tarayıcısını kapattığı için sırayla
// iniyordu (her biri bir gidiş-dönüş); Türkçede kullanılmayan İngilizce katalog da bunlardandı. Ayrıntı: web/i18n-yukle.js başı,
// docs/PROJE.md 8j.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import vm from 'node:vm';

const kok = new URL('../web/', import.meta.url);
const oku = (ad) => readFileSync(new URL(ad, kok), 'utf8');
const sayfalar = readdirSync(kok).filter((f) => f.endsWith('.html'));
const coz = (s) => s.replace(/&amp;/g, '&').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').trim();

test('iki sayfa da denetleniyor', () => {
  assert.ok(sayfalar.includes('index.html') && sayfalar.includes('tanimlar.html'), sayfalar.join(', '));
});

for (const sayfa of sayfalar) {
  const html = oku(sayfa);
  const bas = html.slice(0, html.indexOf('</head>'));
  const betikler = [...bas.matchAll(/<script\b([^>]*)>/g)].map((m) => m[1]);
  const src = (a) => /src="([^"]+)"/.exec(a)?.[1];

  test(`${sayfa}: <head>de engelleyen tek betik i18n-yukle.js; ötekiler defer ve sırası korunur`, () => {
    const engelleyen = betikler.filter((a) => !/\b(defer|async)\b/.test(a) && !/type="module"/.test(a));
    assert.deepEqual(engelleyen.map(src), ['i18n-yukle.js'],
      'ilk boyamayı bekleten yeni betik eklenmiş: defer yap ya da i18n-yukle.js başındaki nedeni oku');
    const sira = betikler.map(src);
    assert.equal(sira[0], 'i18n-yukle.js', 'katalog etiketi öteki betiklerden önce yazılmalı');
    assert.ok(sira.indexOf('i18n.js') > 0 && sira.indexOf('i18n.js') < sira.length - 1, 'i18n.js sayfa betiğinden önce');
  });

  test(`${sayfa}: İngilizce katalog sayfada doğrudan istenmez (Türkçede inmez)`, () => {
    assert.doesNotMatch(html, /src="i18n-en\.js"/);
  });

  test(`${sayfa}: yükleyici sözlüğü her hazır metni kapsar ve katalogla aynıdır`, () => {
    const kat = {};
    vm.runInNewContext(oku('i18n-en.js'), { window: kat });
    const yukle = oku('i18n-yukle.js');
    const i = yukle.indexOf('ACILIS_EN = ');
    const sozluk = JSON.parse(yukle.slice(yukle.indexOf('{', i), yukle.indexOf('};', i) + 1));
    const metinler = new Set();
    for (const m of html.matchAll(/<(\w+)\b[^>]*\bdata-i18n\b(?!-)[^>]*>([^<]*)</g)) if (coz(m[2])) metinler.add(coz(m[2]));
    for (const m of html.matchAll(/<\w+\b([^>]*)\bdata-i18n-attr="([^"]+)"([^>]*)>/g)) {
      for (const ad of m[2].split(/\s+/)) {
        const v = new RegExp(`\\b${ad}="([^"]*)"`).exec(m[1] + m[3])?.[1];
        if (v) metinler.add(coz(v));
      }
    }
    assert.ok(metinler.size >= 5, `hazır metinler okunamadı (${metinler.size})`);
    for (const t of metinler) {
      assert.ok(Object.hasOwn(sozluk, t), `ACILIS_EN'de yok: ${t} (i18n-yukle.js sözlüğüne katalogdaki çevirisiyle ekle)`);
      assert.equal(sozluk[t], kat.I18N_EN[t], `ACILIS_EN katalogdan farklı: ${t}`);
    }
  });
}

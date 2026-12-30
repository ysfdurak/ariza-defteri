// Yanlış demo geçmişi sessizce başka güne dönmez (30 Aralık 2026).
import test from 'node:test';
import assert from 'node:assert/strict';
import { loadConfig } from '../server/config.js';

const oku = (GECMIS_GUN, SENTETIK = 'true') => loadConfig({ SENTETIK, ...(GECMIS_GUN === undefined ? {} : { GECMIS_GUN }) });

test('GECMIS_GUN: geçersiz değer adıyla söylenir, sunucu başlamaz', () => {
  for (const v of ['abc', '-1', '5000', '1e3', '365.5', 'NaN', 'Infinity']) {
    const h = oku(v).errors;
    assert.equal(h.length, 1, v);
    assert.ok(h[0].startsWith('GECMIS_GUN') && h[0].includes(v), h[0]);
  }
});
test('GECMIS_GUN: geçerli değer aynen, boş değer varsayılan', () => {
  for (const [v, g] of [['0', 0], ['365', 365], [' 1095 ', 1095], ['', 1095], [undefined, 1095]]) assert.deepEqual([oku(v).errors, oku(v).gecmisGun], [[], g]);
});
test('kurum kipinde örnek veri üretilmez: ayar açılışı durdurmaz', () => assert.deepEqual(oku('abc', 'false').errors, []));

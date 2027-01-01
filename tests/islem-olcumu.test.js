// Anonim işlem ölçümü (1 Ocak 2027): adlar ölçüm servisinin kabul ettiği biçimde, içerik taşımaz; kurum kurulumunda hiçbir şey olmaz.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const oku = (p) => readFileSync(new URL(`../web/${p}`, import.meta.url), 'utf8');
const BEKLENEN = { 'app.js': ['islem:bulgu_gordum', 'islem:ekipman_inceledi', 'islem:suzgec'], 'tanimlar.js': ['islem:tanim_ice-al', 'islem:tanim_kaydet'] };

for (const [dosya, adlar] of Object.entries(BEKLENEN)) {
  test(`${dosya}: yalnız sabit işlem adları sayılır`, () => {
    const s = oku(dosya);
    const cagri = [...s.matchAll(/olcumIslem\(([^)]*)\)/g)].map((m) => m[1]);
    assert.deepEqual(cagri.sort(), adlar.map((a) => `'${a}'`), 'değişken ya da kayıt bilgisi geçirilmez');
    for (const a of adlar) assert.match(a, /^[a-z0-9_:-]{1,48}$/);
    const tanim = s.match(/const olcumIslem = .*;/)[0];
    const calis = (w) => vm.runInNewContext(`${tanim}; olcumIslem('islem:suzgec');`, { window: w });
    assert.doesNotThrow(() => calis({}));
    const k = []; calis({ olcumKuyruk: k });
    assert.deepEqual(JSON.parse(JSON.stringify(k)), [['olay', 'islem:suzgec']]);
  });
}

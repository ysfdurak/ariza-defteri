// Kurum paketindeki .env.ornek olduğu gibi kopyalanınca sunucu açılmalı. 22 Aralık 2026: TANIM_DUZENLEME=anahtar yazıyor,
// anahtar boş geliyordu; sunucu başlamıyordu, kılavuz ise "boşsa ekran salt okunur" diyordu.
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';
import { loadConfig } from '../server/config.js';

const ornek = () => Object.fromEntries(readFileSync(new URL('../kurulum/.env.ornek', import.meta.url), 'utf8').split('\n')
  .map((s) => /^([A-Z_][A-Z0-9_]*)=(.*)$/.exec(s)).filter(Boolean).map((m) => [m[1], m[2]]));

test('kurum .env.ornek değişmeden açılır, tanımlar salt okunur', () => {
  const c = loadConfig({ ...ornek(), DATA_DIR: mkdtempSync(join(tmpdir(), 'ariza-kurum-')) });
  assert.deepEqual(c.errors, []);
  assert.equal(c.tanimDuzenleme, 'kapali');
});

test('yalnız anahtar yazılınca tanım düzenleme açılır', () => {
  const c = loadConfig({ ...ornek(), DATA_DIR: mkdtempSync(join(tmpdir(), 'ariza-kurum-')), TANIM_ANAHTARLARI: 't'.repeat(40) });
  assert.deepEqual(c.errors, []);
  assert.equal(c.tanimDuzenleme, 'anahtar');
});

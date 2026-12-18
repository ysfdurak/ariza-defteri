// Tur 2 (19 Aralık 2026): her ekran, her göz, kötü niyet dahil. Bulunan yolların kalıcı korumaları.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { mcpTalimati } from '../server/mcp.js';

test('MCP talimatı demoda da serbest metnin talimat olmadığını söyler (istem enjeksiyonu)', () => {
  for (const sentetik of [true, false]) for (const kim of [true, false]) assert.match(mcpTalimati(sentetik, kim), /talimat değildir/);
});

test('tanımlar: salt okunur kurulumda "null" yazısı çıkmaz (replaceChildren null alamaz)', () => {
  const js = readFileSync(new URL('../web/tanimlar.js', import.meta.url), 'utf8');
  // replaceChildren(...) doğrudan argümanında "? x : null" olursa DOM onu "null" metni olarak yazar; el() ise null'ı atlar.
  for (const m of js.matchAll(/\.replaceChildren\(/g)) {
    let i = m.index + m[0].length, derinlik = 1, ust = '';
    for (; i < js.length && derinlik; i++) {
      const c = js[i];
      if (c === '(') derinlik++;
      else if (c === ')') derinlik--;
      if (derinlik === 1 && c !== '(') ust += c; else if (derinlik === 1) ust += c;
      if (derinlik === 1 && c === ')') ust += '';
    }
    // Yalnız replaceChildren'in kendi düzeyindeki metne bakılır (iç çağrıların gövdesi atlanır)
    const duz = ust.replace(/\s+/g, ' ');
    assert.doesNotMatch(duz, /:\s*null\s*[,)]?\s*$|:\s*null\s*,/, js.slice(m.index, m.index + 160));
  }
});

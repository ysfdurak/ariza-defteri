// Her sayfa, betiğinin kullandığı ortak parçayı kendisi yükler (23 Aralık 2026): ortak dosyalar yalnız index.html'e
// eklenmişti; tanimlar.html "OrtakMetin is not defined" ile boş açılıyordu ve hiçbir test o listeye bakmıyordu.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';

const web = new URL('../web/', import.meta.url);
const oku = (f) => readFileSync(new URL(f, web), 'utf8');
for (const sayfa of readdirSync(web).filter((f) => f.endsWith('.html'))) {
  test(`${sayfa}: kullanılan ortak parçaların hepsi yükleniyor`, () => {
    const betikler = [...oku(sayfa).matchAll(/<script[^>]*\ssrc="([^":?]+)/g)].map((m) => m[1]);
    assert.ok(betikler.length > 0);
    const kaynak = betikler.map(oku);
    const var_ = new Set(kaynak.flatMap((s) => [...s.matchAll(/\bkok\.(Ortak\w+)\s*=/g)].map((m) => m[1])));
    kaynak.forEach((s, i) => {
      for (const [, ad] of s.matchAll(/(?<![\w.])(Ortak[A-Z]\w+)\./g)) assert.ok(var_.has(ad), `${betikler[i]} ${ad} kullanıyor, ${sayfa} yüklemiyor`);
    });
  });
}

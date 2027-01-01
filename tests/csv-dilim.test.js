// Kayıt CSV'si: okunan parça küçük dilimlerle yazılır, dosya tek dilimle yazılanla birebir aynıdır, okuma sayısı artmaz.
import test from 'node:test';
import assert from 'node:assert/strict';
import { topluIslemler } from '../server/toplu.js';

const toplu = topluIslemler({ store: {}, simdi: () => 1.79e12, Hata: Error, ornekVeri: () => false, degisti: () => {} });

test('CSV dilimleri: içerik aynı, okuma sayısı aynı, boş listede yalnız başlık', () => {
  const kayit = (i) => ({ id: i, ekipman: 'FL-01', tur: 'x', baslangic: 1.79e12 + i * 6e4, bitis: null, islem: null, aciklama: `a${i}`, vardiya: 1, kaynak: 'gercek' });
  for (const n of [0, 1, 499, 500, 501, 2000, 2001, 4300]) {
    const l = Array.from({ length: n }, (_, i) => kayit(i));
    const yazdir = (ayar) => {
      let okuma = 0;
      const oku = (sonra, limit) => { okuma++; const b = sonra ? sonra.id + 1 : 0; return l.slice(b, b + limit); };
      return [[...toplu.kayitCsvParcalari(oku, { kisiler: true, ...ayar })], () => okuma];
    };
    const [a, oa] = yazdir({}), [b, ob] = yazdir({ yazim: 1e9 });
    assert.equal(a.join(''), b.join(''), `${n} kayıt`);
    assert.equal(oa(), ob());
    assert.ok(a.every((x) => x.split('\r\n').length <= 502));
    assert.equal(a.join('').split('\r\n').length, n + 2);
  }
});

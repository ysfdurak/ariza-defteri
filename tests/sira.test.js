// Uzun hesap sıra verir (27 Aralık 2026): beş eşzamanlı ağır istekte /healthz on saniyeler bekliyordu.
import assert from 'node:assert/strict';
import test from 'node:test';
import { bitir, sirali } from '../server/sira.js';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { openStore } from '../server/store.js';
import { servisOlustur } from '../server/servis.js';
import { anMs } from '../src/cekirdek/zaman.js';

/** ms kadar işlemci yakan, toplam adım adımlık hesap. */
function* mesgul(adim, ms) { for (let i = 0; i < adim; i++) { const t = performance.now(); while (performance.now() - t < ms); yield; } return adim; }

test('beş hesap birlikte sürerken kısa istek en çok bir parça bekler; sonuçlar tek seferde koşanla aynı', async () => {
  // Saat yerine sıra sayılır: yüklü makinede de aynı sonucu verir. Kısa istek her olay döngüsünde bir kez çalışabilmeli.
  let tur = 0, acik = true;
  const kisa = (function don() { return new Promise((r) => { const f = () => { tur++; if (acik) setImmediate(f); else r(); }; setImmediate(f); }); })();
  const s = await Promise.all([1, 2, 3, 4, 5].map(() => sirali(mesgul(20, 2), 4)));
  acik = false; await kisa;
  assert.deepEqual(s, [20, 20, 20, 20, 20]);
  assert.ok(tur >= 25, `100 adımlık iş en az 25 parçada koşmalı, araya ${tur} kısa istek girdi`);
  assert.equal(bitir(mesgul(3, 0)), 3);
});

test('hata fırlatan ya da ilk adımda biten hesap sırayı tıkamaz', async () => {
  await assert.rejects(sirali((function* () { yield; throw new Error('bozuk'); })()), /bozuk/);
  assert.equal(await sirali((function* () { return 7; })()), 7);
});

test('HTTP yolundaki hesap eşzamanlı hesapla aynı; hesap sürerken yazılan kayıt eski panoyu önbelleğe bırakmaz', async () => {
  const SIMDI = anMs('2026-12-24', 14, 30);
  const store = openStore(join(mkdtempSync(join(tmpdir(), 'ariza-sira-')), 'a.db')), servis = servisOlustur({ store, simdi: () => SIMDI });
  const kayit = (i) => ({ gun: '2026-12-24', ekipman: `FL-0${(i % 4) + 1}`, tur: 'FL-HID', kayip: 'ariza', onem: 'yuksek', vardiya: 1, baslangic: SIMDI - (i + 2) * 60_000, bitis: SIMDI - (i + 1) * 60_000, sure_dk: 1, islem: 'x', yazan: 't', kapatan: 't' });
  store.gecmisEkle(Array.from({ length: 600 }, (_, i) => kayit(i)), SIMDI);
  for (const [ad, ...a] of [['ozet', { gun: 30 }], ['ozet', { donem: '7g', tip: 'forklift' }], ['bulgular', {}], ['cozenler', {}], ['uretim', { gun: 7 }], ['ekipmanDetayi', 'FL-01', {}], ['disaOzet', {}]]) assert.deepEqual(await servis.sirali(ad, ...a), servis[ad](...a), ad);
  const u = servis.panoUret({ donem: '7g' });
  for (let i = 0; i < 4; i++) u.next();
  servis.gecmisCsvIce('Ekipman;Arıza türü;Başlangıç;Bitiş\r\nFL-05;FL-HID;23.12.2026 10:00;23.12.2026 11:00');
  const eski = bitir(u), yeni = servis.pano({ donem: '7g' });
  assert.equal(yeni.kartlar.ariza, 601, 'yeni istek yazılan kaydı görür');
  assert.ok(eski.kartlar.ariza >= 600);
  store.close();
});

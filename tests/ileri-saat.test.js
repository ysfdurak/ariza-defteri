// 1 Ocak 2027: saati birkaç dakika ileri olan istemcinin kaydı yazılıyor ama yanıt 404 dönüyordu; yeniden deneyince ikinci kayıt açılıyordu.
import test from 'node:test';
import assert from 'node:assert/strict';
import { openStore } from '../server/store.js';
import { servisOlustur } from '../server/servis.js';
import { anMs } from '../src/cekirdek/zaman.js';

test('ileri saatli bildirim ve kapatma "şimdi"ye çekilir: kayıt hemen görünür; 5 dakikadan ötesi yine reddedilir', (t) => {
  const store = openStore(':memory:');
  t.after(() => store.close());
  const saat = { an: anMs('2026-01-02', 10) }, servis = servisOlustur({ store, simdi: () => saat.an });
  const k = servis.arizaBildir({ ekipman: 'RT-01', tur: 'RT-HID', baslangic: '2026-01-02T10:03:00+03:00' }, { uygulama: 'x' });
  assert.deepEqual([k.baslangic, k.durum, servis.arizalar().toplam], ['2026-01-02T10:00:00+03:00', 'acik', 1]);
  saat.an += 3_600_000;
  const b = servis.arizaKapat(k.id, { cozen: 'K-MKAYA', islem: 'Hortum değişti', bitis: '2026-01-02T11:04:00+03:00' }, { uygulama: 'x' });
  assert.deepEqual([b.durum, b.bitis, b.sure_dk], ['kapali', '2026-01-02T11:00:00+03:00', 60]);
  assert.throws(() => servis.arizaBildir({ ekipman: 'RT-01', tur: 'RT-HID', baslangic: '2026-01-02T11:06:00+03:00' }), /gelecekte olamaz/);
  const g = servis.arizaBildir({ ekipman: 'RT-02', tur: 'RT-HID', baslangic: '2026-01-02T10:58:30+03:00' });
  assert.equal(g.baslangic.slice(0, 16), '2026-01-02T10:58', 'geçmiş saat olduğu gibi kalır');
});

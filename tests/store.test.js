// Depo: aynı gün iki kez yazılınca çift kayıt olmaz; saati gelmeyen kayıt görünmez; açık arızanın sonucu gizlenir.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { openStore } from '../server/store.js';
import { uretimiTamamla } from '../server/zamanlayici.js';
import { gunuUret } from '../src/cekirdek/uretici.js';
import { anMs } from '../src/cekirdek/zaman.js';

const yeniDepo = () => openStore(join(mkdtempSync(join(tmpdir(), 'ariza-')), 'test.db'));

test('gün yeniden yazılırsa çift kayıt olmaz, gerçek kayıtlara dokunulmaz', () => {
  const s = yeniDepo();
  const gun = '2026-11-20';
  s.gunuYaz(gun, gunuUret(gun), '1');
  s.gercekEkle({ gun, ekipman: 'FL-01', tur: 'FL-HID', kayip: 'ariza', vardiya: 1, baslangic: anMs(gun, 10), onem: 'yuksek' });
  s.gunuYaz(gun, gunuUret(gun), '1');
  const hepsi = s.kayitlar({ simdi: anMs(gun, 24) });
  assert.equal(hepsi.filter((k) => k.kaynak === 'sentetik').length, gunuUret(gun).length);
  assert.equal(hepsi.filter((k) => k.kaynak === 'gercek').length, 1);
});

test('görünürlük: gelecekteki kayıt yok, süren arıza açık ve sonucu gizli', () => {
  const s = yeniDepo();
  // Gerçek sıklıkta (surum 6) her gün 10 dakikayı geçen bir kayıt olmayabilir: olan ilk günü al.
  const gun = ['2026-11-20', '2026-11-19', '2026-11-18', '2026-11-17', '2026-11-16', '2026-11-15', '2026-11-14']
    .find((g) => gunuUret(g).some((k) => k.sure_dk >= 10));
  const uretilen = gunuUret(gun);
  s.gunuYaz(gun, uretilen, '1');
  const hedef = uretilen.find((k) => k.sure_dk >= 10);
  const simdi = hedef.baslangic + 5 * 60_000; // arıza başlamış, bitmemiş
  const gorunen = s.kayitlar({ simdi });
  assert.equal(gorunen.length, uretilen.filter((k) => k.baslangic <= simdi).length);
  const acik = gorunen.find((k) => k.id === hedef.id);
  assert.equal(acik.bitis, null);
  assert.equal(acik.cozen, null);
  assert.equal(acik.islem, null);
  assert.equal(s.kayitBul(uretilen.at(-1).id, simdi), null, 'saati gelmemiş kayıt tek tek de okunamaz');
  assert.ok(s.kayitlar({ simdi, acik: true }).some((k) => k.id === hedef.id));
});

test('zamanlayıcı eksik günleri tamamlar, ikinci çalıştırmada bir şey yapmaz; eski kayıtlar özetlenir', () => {
  const s = yeniDepo();
  const simdi = anMs('2026-11-24', 12);
  const ilk = uretimiTamamla({ store: s, simdi, gecmisGun: 10 });
  assert.equal(ilk.uretilenGun, 12); // 10 geçmiş + bugün + yarın
  assert.equal(uretimiTamamla({ store: s, simdi, gecmisGun: 10 }).uretilenGun, 0);
  // 1200 gün sonra: hepsi saklama süresini (1100 gün, 3 yıllık analiz için) aşar
  const sonra = uretimiTamamla({ store: s, simdi: anMs('2030-03-10', 12), gecmisGun: 0 });
  assert.ok(sonra.silinen > 0);
  assert.ok(s.aylikOzet().length > 0);
  assert.equal(s.kayitlar({ simdi: anMs('2030-03-10', 12), bit: anMs('2026-12-01') }).length, 0);
});

test('görünürlük sınırları (GH-013): eşit an, açık arıza özetlere girmez, gün sınırı İstanbul saatiyle', async () => {
  const { servisOlustur } = await import('../server/servis.js');
  const s = yeniDepo();
  const gun = '2026-11-20';
  const bas = anMs(gun, 10);
  s.gercekEkle({ gun, ekipman: 'FL-01', tur: 'FL-HID', kayip: 'ariza', vardiya: 1, baslangic: bas, onem: 'yuksek' });
  const id = s.kayitlar({ simdi: bas }).find((k) => k.kaynak === 'gercek').id;
  // baslangic == simdi: görünür (başlamış). Bir ms önce: görünmez.
  assert.ok(s.kayitBul(id, bas));
  assert.equal(s.kayitBul(id, bas - 1), null);
  s.gercekKapat(id, { bitis: bas + 60 * 60_000, cozen: 'K-SAYDIN', islem: 'Hortum' });
  // bitis == simdi: kapanmış görünür; bir ms önce: açık, çözen ve işlem gizli.
  assert.equal(s.kayitBul(id, bas + 60 * 60_000).cozen, 'K-SAYDIN');
  const once = s.kayitBul(id, bas + 60 * 60_000 - 1);
  assert.deepEqual([once.bitis, once.sure_dk, once.cozen, once.islem], [null, null, null, null]);
  // Özetler: arıza bitmeden MTTR ve "kim çözüyor" listesine girmez.
  let saat = bas + 30 * 60_000;
  const servis = servisOlustur({ store: s, simdi: () => saat });
  const json = (v) => JSON.stringify(v);
  assert.ok(!json(servis.cozenler({ gun: '30', kaynak: 'gercek' })).includes('K-SAYDIN'), 'çözülmemiş arızanın çözeni sızmaz');
  assert.ok(!json(servis.ariza(id)).includes('Hortum'), 'tek kayıtta işlem sızmaz');
  saat = bas + 61 * 60_000;
  assert.ok(json(servis.ariza(id)).includes('Hortum'), 'bitince görünür');
  // Gün sınırı: 23:59 İstanbul → aynı gün; 00:00 → ertesi gün (UTC'ye göre değil).
  const { istanbulGunu } = await import('../src/cekirdek/zaman.js');
  assert.equal(istanbulGunu(anMs('2026-11-20', 23, 59)), '2026-11-20');
  assert.equal(istanbulGunu(anMs('2026-11-21', 0, 0)), '2026-11-21');
  assert.equal(istanbulGunu(Date.parse('2026-11-20T21:30:00Z')), '2026-11-21', 'UTC 21:30 = İstanbul 00:30');
  // Türkiye 2016'dan beri yaz saati uygulamıyor: 31 Mart ve 27 Ekim'de saat atlaması yok.
  assert.equal(anMs('2026-03-29', 3) - anMs('2026-03-29', 2), 3_600_000);
  assert.equal(anMs('2026-10-25', 3) - anMs('2026-10-25', 2), 3_600_000);
});

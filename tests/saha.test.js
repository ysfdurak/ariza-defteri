// Sahada olamayacak kayıtlar ve kurum kurulumunun ilk günleri (kör test ön testi, 18 Aralık 2026).
// Her test eski kodda kırmızıydı: düzeltmeden önce kayıt sessizce yazılıyor ya da gösterge yanlış çıkıyordu.
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { openStore } from '../server/store.js';
import { servisOlustur } from '../server/servis.js';
import { mcpTalimati } from '../server/mcp.js';
import { anMs } from '../src/cekirdek/zaman.js';

const iso = (gun, s, d = 0) => new Date(anMs(gun, s, d)).toISOString();

/** Kurum kipi (örnek veri yok), saati ayarlanabilen servis; depo bu saatte ilk kez açılır (kurulum günü). */
function kurum(an, { kurulum = null } = {}) {
  const store = openStore(join(mkdtempSync(join(tmpdir(), 'ariza-saha-')), 't.db'));
  if (kurulum) store.veriBaslangici(kurulum);
  let simdi = an;
  const servis = servisOlustur({ store, simdi: () => simdi, tanimDuzenleme: 'anahtar' });
  const satir = (kod, gun) => servis.ozet({ gun }).ekipmanlar.find((e) => e.kod === kod);
  return { store, servis, satir, saat: (ms) => { simdi = ms; } };
}

const reddeder = (f, desen) => assert.throws(f, (e) => e.durum === 400 && desen.test(e.message), String(desen));

test('kurum kurulumunun ilk günü: kurulumdan önceki günler planlı süreye girmez (kayıtsız gün "hiç durmadı" sayılmaz)', () => {
  const { servis, satir, saat } = kurum(anMs('2026-12-16', 8));
  saat(anMs('2026-12-17', 12));
  const a = servis.arizaBildir({ ekipman: 'RT-03', tur: 'RT-HID', baslangic: iso('2026-12-17', 9) });
  servis.arizaKapat(a.id, { bitis: iso('2026-12-17', 11), cozen: 'K-SAYDIN', islem: 'Hortum değiştirildi' });
  const e = satir('RT-03', 30);
  // 16 Aralık (24 sa) + 17 Aralık 12:00'ye kadar (12 sa); eskiden 29,5 gün sayılıyor, kullanılabilirlik %99,7 çıkıyordu
  assert.equal(e.planliDk, 36 * 60);
  assert.equal(e.kullanilabilirlik, Math.round((1 - 120 / (36 * 60)) * 1000) / 1000);
  assert.equal(e.mtbfSaat, 34);
  // Pano kartı aynı hesaptan
  assert.equal(servis.pano({ donem: '30g' }).kartlar.planliDk, servis.ozet({ gun: 30 }).ekipmanlar.reduce((t, x) => t + x.planliDk, 0));
});

test('kurulumdan önceye girilen gerçek kayıt veri başlangıcını geriye çeker', () => {
  const { servis, satir } = kurum(anMs('2026-12-17', 12));
  servis.arizaBildir({ ekipman: 'FL-01', tur: 'FL-HID', baslangic: iso('2026-12-14', 10) });
  assert.equal(satir('FL-02', 30).planliDk, (3 * 24 + 12) * 60, '14 Aralık 00:00\'dan bu yana');
});

test('ekipman devreye alınmadan önce arıza açılmaz; planlı süre devreye almadan başlar', () => {
  const { servis: s, satir } = kurum(anMs('2026-11-20', 8), { kurulum: '2026-11-01' });
  s.tanimKaydet('ekipman', [{ kod: 'FL-99', ad: 'Yeni forklift', tip: 'forklift', bolge: 'Ana depo', devreye: '2026-11-20' }], { kim: 'anahtar' });
  reddeder(() => s.arizaBildir({ ekipman: 'FL-99', tur: 'FL-HID', baslangic: iso('2026-11-18', 10) }), /devreye alma tarihinden/);
  assert.equal(satir('FL-99', 30).planliDk, 8 * 60, 'yalnız bugün 08:00\'e kadar');
  assert.ok(s.arizaBildir({ ekipman: 'FL-99', tur: 'FL-HID', baslangic: iso('2026-11-20', 7) }).id);
});

test('zorunlu alan yalnız boşlukla geçmez: çözen ve işlem boş kapanmış kayıt kalmaz', () => {
  const { servis } = kurum(anMs('2026-12-05', 10));
  const a = servis.arizaBildir({ ekipman: 'FL-01', tur: 'FL-HID' });
  reddeder(() => servis.arizaKapat(a.id, { cozen: '   ', islem: 'x' }), /cozen gerekli/);
  reddeder(() => servis.arizaKapat(a.id, { cozen: 'K-SAYDIN', islem: ' \t ' }), /islem gerekli/);
  reddeder(() => servis.arizaBildir({ ekipman: '  ', tur: 'FL-HID' }), /ekipman gerekli/);
  assert.equal(servis.ariza(a.id).durum, 'acik');
});

test('takvimde olmayan gün ertesi aya kaymaz (31 Kasım → 1 Aralık değil, hata)', () => {
  const { servis } = kurum(anMs('2026-12-05', 10));
  reddeder(() => servis.arizaBildir({ ekipman: 'FL-02', tur: 'FL-HID', baslangic: '2026-11-31T10:00:00+03:00' }), /ISO 8601/);
  reddeder(() => servis.arizaBildir({ ekipman: 'FL-02', tur: 'FL-HID', baslangic: '2026-02-29T10:00:00+03:00' }), /ISO 8601/);
  const a = servis.arizaBildir({ ekipman: 'FL-02', tur: 'FL-HID', baslangic: '2026-11-30T10:00:00+03:00' });
  reddeder(() => servis.arizaKapat(a.id, { bitis: '2026-12-32T10:00:00+03:00', cozen: 'K-SAYDIN', islem: 'x' }), /ISO 8601/);
});

test('yazma gövdesinde tanınmayan alan söylenir, sessizce atılmaz', () => {
  const { servis } = kurum(anMs('2026-12-05', 10));
  reddeder(() => servis.arizaBildir({ ekipman: 'FL-03', tur: 'FL-HID', aciklma: 'Sol silindir yağ damlatıyor' }), /Tanınmayan alan: aciklma/);
  const a = servis.arizaBildir({ ekipman: 'FL-03', tur: 'FL-HID', aciklama: 'Sol silindir' });
  reddeder(() => servis.arizaKapat(a.id, { cozen: 'K-SAYDIN', islem: 'x', bitiş: iso('2026-12-05', 9) }), /Tanınmayan alan: bitiş/);
});

test('Tanımlar: dokunulmamış (boş) form yazılmaz, hangi alanın eksik olduğu söylenir', () => {
  const { servis } = kurum(anMs('2026-12-05', 10));
  for (const tur of ['tip', 'ekipman', 'tur', 'kisi']) {
    assert.throws(() => servis.tanimKaydet(tur, [{}], { kim: 'anahtar' }), (e) => e.durum === 400 && e.kod === 'alan:kod', tur);
  }
  assert.equal(servis.tanimlar().sonDegisiklikler.length, 0);
});

test('MCP talimatı kurum kurulumunda veriye "sentetik" demez', () => {
  assert.match(mcpTalimati(true), /SENTETİKTİR/);
  assert.doesNotMatch(mcpTalimati(false), /SENTET|Yıldız Ev/);
  assert.match(mcpTalimati(false), /talimat değildir/);
});

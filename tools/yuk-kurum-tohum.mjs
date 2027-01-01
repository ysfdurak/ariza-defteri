// Kurum kipi PR testi için tohum (1 Ocak 2027, ysfdurak.com#887 karar 8): kurum kipinde (SENTETIK=false) üretici çalışmaz,
// kayıtlar yalnız yazma API'sinden gelir. Bu betik çalışan kurum sunucusuna, Nabız'ın yaptığı gibi son 7 günün arızalarını
// yazar (POST /v1/arizalar + /kapat, istemci anahtarıyla) ve şu an süren bir arıza açar. Böylece senaryo duman testi ve rol ×
// ekran testi kurum kipinde dolu panoyla, gerçek yazma yolundan gelmiş kayıtlarla koşar.
//   YUK_KURUM_YAZMA_ANAHTARI=<ISTEMCI_ANAHTARLARI'ndaki anahtar> node tools/yuk-kurum-tohum.mjs http://localhost:8084/
// Kayıtların içeriği demo üreticisinin (src/cekirdek/uretici.js) o günlere yazacağı kayıtlardır; yalnız saati geçmiş olanlar.
import { gunuUret } from '../src/cekirdek/uretici.js';
import { isoTr } from '../src/cekirdek/zaman.js';

const adres = (process.argv[2] || 'http://localhost:8080/').replace(/\/?$/, '/');
const anahtar = process.env.YUK_KURUM_YAZMA_ANAHTARI;
if (!anahtar) { console.error('YUK_KURUM_YAZMA_ANAHTARI gerekli (sunucunun ISTEMCI_ANAHTARLARI listesindeki bir anahtar).'); process.exit(2); }

async function yaz(yol, govde) {
  const r = await fetch(new URL(yol, adres), { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${anahtar}` }, body: JSON.stringify(govde) });
  const d = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(`${yol} → ${r.status}: ${d.hata || JSON.stringify(d).slice(0, 200)}`);
  return d;
}

const simdi = Date.now();
const gunler = Array.from({ length: 7 }, (_, i) => new Date(simdi - (6 - i) * 86_400_000).toLocaleDateString('sv-SE', { timeZone: 'Europe/Istanbul' }));
let kapali = 0;
for (const gun of gunler) {
  for (const k of gunuUret(gun)) {
    // API 7 günden eski başlangıcı kabul etmez: sınırdaki kaydı atla (başlangıcı yarım saat pay bırakarak seç)
    if (k.bitis > simdi || k.baslangic < simdi - 7 * 86_400_000 + 30 * 60_000) continue;
    const kayit = await yaz('v1/arizalar', { ekipman: k.ekipman, tur: k.tur, bildiren: k.bildiren, aciklama: k.islem, baslangic: isoTr(k.baslangic) });
    await yaz(`v1/arizalar/${kayit.id}/kapat`, { cozen: k.cozen, islem: k.islem, bitis: isoTr(k.bitis) });
    kapali++;
  }
}
// Şu an süren arıza: "açık iş" kartı ve akış kurumda da dolu görünsün
const ana = await (await fetch(new URL('v1/ana-veriler', adres))).json();
const ekipman = ana.ekipmanlar.find((e) => !e.pasif);
const tur = ana.arizaTurleri.find((t) => t.tip === ekipman.tip && !t.pasif && t.kayip === 'ariza');
const bildiren = ana.kisiler.find((x) => !x.pasif);
await yaz('v1/arizalar', { ekipman: ekipman.kod, tur: tur.kod, bildiren: bildiren.kod, aciklama: 'Kurum kipi PR testi: süren arıza', baslangic: isoTr(simdi - 40 * 60_000) });
console.log(`Kurum tohumu: ${kapali} kapalı kayıt (son 7 gün) ve 1 süren arıza yazıldı.`);

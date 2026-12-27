// HTTP katmanı: okuma API'si (/v1, herkese açık), yazma API'si (/v1, anahtarla), MCP kapısı (/mcp, anahtarla) ve arayüz.
// Kural içermez: isteği servise iletir, hatayı HTTP'ye çevirir, güvenlik başlıklarını ve sınırları uygular.
import { setImmediate as siraVer } from 'node:timers/promises';
import { VARSAYILAN, saatDilimi } from '../src/cekirdek/saat-dilimi.js';
import { dilleCalistir } from './i18n.js';
import { adCevirici, adlariSar } from './adlar-en.mjs';
import evrenAdlari from '../src/evren/evren.json' with { type: 'json' };
import { createHash } from 'node:crypto';
import { readFileSync, readdirSync } from 'node:fs';
import { extname, join } from 'node:path';
import { gercekIp, icAgMi, sinirAnahtari } from './gercek-ip.js';
import { KuralHatasi, servisOlustur } from './servis.js';
import { createMcpHandler } from './mcp.js';
import { csv, csvGonder } from './csv.js';
import { istanbulGunu } from '../src/cekirdek/zaman.js';
import { anahtarBul, sunulanAnahtar } from './ortak-mcp.js';
import { statikSunucu } from './statik.js';

const TURLER = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml', '.json': 'application/json; charset=utf-8' };
const GOVDE_SINIRI = 8 * 1024;
const TOPLU_SINIRI = 4 * 1024 * 1024; // Excel dosyaları (yalnız anahtarla): yaklaşık 40.000 satır
// Arayüz kendi dosyalarını ve kendi API'sini kullanır; tek dış adres ortak ölçüm servisi (olcum.ysfdurak.com),
// betiği de yalnız resmî demo adresinde yüklenir (web/app.js). Dış yazı tipi yok.
const CSP = "default-src 'self'; script-src 'self' https://olcum.ysfdurak.com; style-src 'self'; img-src 'self' data:; connect-src 'self' https://olcum.ysfdurak.com; font-src 'self'; object-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'";

/**
 * @param {object} o
 * @param {ReturnType<import('./config.js').loadConfig>} o.config
 * @param {ReturnType<import('./store.js').openStore>} o.store
 */
const SURUM = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8')).version;

export function createApp({ config, store, log = () => {}, simdi = Date.now }) {
  const BASLANGIC = simdi();
  const servis = servisOlustur({ store, simdi, ornekTanimlar: config.ornekTanimlar, tanimDuzenleme: config.tanimDuzenleme, varsayilanDonem: config.panoDonem, nabizUrl: config.nabizUrl, kimCozuyor: config.kimCozuyor });
  const ozet = (v) => createHash('sha256').update(String(v)).digest();
  // Yazma anahtarları istemci adıyla: { ad, yonetici, ozet }. Kayda yazan/kapatan uygulama olarak ad girer.
  const istemciler = config.yazmaAnahtarlari.map((x) => ({ ad: x.ad, yonetici: !!x.yonetici, ozet: ozet(x.anahtar) }));
  const yazmaAnahtarlari = istemciler.map((x) => x.ozet);
  const okumaAnahtarlari = [...config.okumaAnahtarlari.map(ozet), ...istemciler.filter((x) => x.yonetici).map((x) => x.ozet)];
  const mcpAnahtarlari = config.mcpAnahtarlari.map(ozet);
  const tanimAnahtarlari = config.tanimAnahtarlari.map(ozet);
  const mcp = config.mcpEnabled ? createMcpHandler({ servis, log, sentetik: config.sentetik, kimCozuyor: config.kimCozuyor !== 'kapali', yerlesikTanimlar: config.tanimDuzenleme === 'acik' }) : null;
  const tuz = store.tuz();
  const appOrigin = new URL(config.appUrl).origin;

  // Arayüz dosyaları açılışta belleğe alınır; yalnız web/ klasöründeki bilinen türler sunulur (dizin gezme olmaz).
  const statikGonder = statikSunucu();
  const dosyalar = new Map();
  for (const ad of readdirSync(config.webDir)) {
    if (TURLER[extname(ad)]) dosyalar.set('/' + ad, { tur: TURLER[extname(ad)], icerik: readFileSync(join(config.webDir, ad)) });
  }
  // Kurum geri bildirimi (ysfdurak.com/sablonlar/geri-bildirim): index.html'deki <meta name="geri-bildirim"> etiketine
  // ARIZA_GERI_BILDIRIM_ADRES (data-adres: GitHub ve geliştirici adresi gizlenir) ya da ARIZA_GERI_BILDIRIM=kapali (data-kapali)
  // yazılır. Kurum hazır imajı kullandığı için ayar dosyadan değil ortamdan gelir.
  // Kurulumun saat dilimi her sayfanın <html> etiketine yazılır; tarayıcı tarih ve saati ona göre gösterir (web/saat-dilimi.js).
  if (saatDilimi() !== VARSAYILAN) for (const [yol, x] of dosyalar) if (yol.endsWith('.html')) x.icerik = Buffer.from(x.icerik.toString('utf8').replace('<html ', `<html data-saat-dilimi="${saatDilimi().replace(/[^A-Za-z0-9_+/-]/g, '')}" `));
  const anaSayfa = dosyalar.get('/index.html');
  if (anaSayfa) {
    let html = geriBildirimMeta(anaSayfa.icerik.toString('utf8'), config.geriBildirim);
    if (!config.sentetik) html = kurumBasligi(html, config.kurumAdi);
    anaSayfa.icerik = Buffer.from(html);
  }

  /** Ziyaretçi anahtarı: IP'nin tuzlu özeti, yalnız bellekte (hız sınırı için). IP hiçbir yere yazılmaz. */
  const ziyaretci = (req) => ozet(tuz + sinirAnahtari(gercekIp(req))).toString('base64url').slice(0, 22);
  const istekler = new Map();
  function hizSiniri(kim) {
    const an = simdi();
    const k = istekler.get(kim);
    if (!k || an - k.baslangic > 60_000) {
      istekler.set(kim, { baslangic: an, sayi: 1 });
      return true;
    }
    return ++k.sayi <= config.dakikalikIstek;
  }

  /** "Authorization: Bearer <anahtar>" sabit sürede karşılaştırılır; anahtarlar bellekte yalnız özet olarak durur. */
  function yetkili(req, liste, yedek = '') {
    return !!anahtarBul(sunulanAnahtar(req) || yedek, liste.map((ozet) => ({ ozet })));
  }
  /** Anahtarın sahibi olan istemci ({ ad, yonetici }) ya da null. Bütün anahtarlar sabit sürede karşılaştırılır. */
  function istemci(req) {
    return anahtarBul(sunulanAnahtar(req), istemciler);
  }
  /** "Kim çözüyor" okunabilir mi: demoda herkes; kurumda okuma ya da yönetici anahtarıyla (KIM_COZUYOR=anahtar). */
  const kimCozuyorOkur = (req) => config.kimCozuyor === 'acik' || (config.kimCozuyor === 'anahtar' && yetkili(req, okumaAnahtarlari));

  function basliklar(res) {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    res.setHeader('X-Frame-Options', 'DENY');
    res.setHeader('Cross-Origin-Opener-Policy', 'same-origin');
    res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=(), payment=(), usb=()');
    res.setHeader('Content-Security-Policy', CSP);
  }

  function json(res, durum, veri) {
    res.statusCode = durum;
    res.setHeader('Content-Type', 'application/json; charset=utf-8');
    res.setHeader('Cache-Control', 'no-store');
    res.end(JSON.stringify(veri));
  }

  function readJson(req, sinir = GOVDE_SINIRI) {
    return new Promise((resolve, reject) => {
      if (Number(req.headers['content-length'] || 0) > sinir) {
        reject(new KuralHatasi(__('İstek çok büyük.'), { durum: 413 }));
        req.resume();
        return;
      }
      let boyut = 0;
      const parcalar = [];
      req.on('data', (p) => {
        boyut += p.length;
        if (boyut > sinir) {
          reject(new KuralHatasi(__('İstek çok büyük.'), { durum: 413 }));
          req.destroy();
        } else parcalar.push(p);
      });
      req.on('end', () => {
        try {
          const metin = Buffer.concat(parcalar).toString('utf8');
          const veri = metin ? JSON.parse(req.adlarTr?.(metin) ?? metin) : {};
          if (!veri || typeof veri !== 'object' || Array.isArray(veri)) throw new Error(__('nesne değil'));
          resolve(veri);
        } catch {
          reject(new KuralHatasi(__('İstek gövdesi geçerli JSON nesnesi olmalı.')));
        }
      });
      req.on('error', reject);
    });
  }

  /**
   * CSV'yi parça parça yazar (K2, 27 Aralık 2026): kayıt dışa aktarmasında üst sınır yok, dosya bellekte bütün kurulmaz.
   * İstemci yavaşsa beklenir (drain); istemci koparsa okuma durur. Yazarken hata olursa bağlantı KOPARILIR: yanıt düzgün
   * bitirilseydi yarım dosya tam sanılırdı. Süzgeç hataları üreteç dönmeden önce fırlar (400 olarak gider).
   */
  const bosalsin = (res) => new Promise((coz) => {
    const bitti = () => { res.off('drain', bitti); res.off('close', bitti); coz(); };
    res.once('drain', bitti); res.once('close', bitti);
  });
  async function csvAkisi(req, res, dosyaAdi, parcalar) {
    const ad = String(dosyaAdi).replace(/[^A-Za-z0-9._-]/g, '-');
    // İngilizce demoda adlar çevrilir (adlar-en.mjs res.end'i sarar; akışta parça parça burada). Parçalar satır sonunda biter.
    const cevir = req.adlarTr && adlar ? adlar.en : (x) => x;
    res.writeHead(200, { 'content-type': 'text/csv; charset=utf-8', 'content-disposition': `attachment; filename="${ad}"`, 'cache-control': 'no-store' });
    if (req.method === 'HEAD') return void res.end();
    try {
      // Son parça res.end ile gider: tek parçalık (küçük) dosya ek yazma ve bekleme olmadan bir seferde biter
      const oku = parcalar[Symbol.iterator]();
      let a = oku.next();
      while (!a.done) {
        const parca = a.value;
        a = oku.next();
        if (a.done) return void res.end(cevir(parca));
        if (res.destroyed) return void oku.return?.();
        if (!res.write(cevir(parca))) await bosalsin(res); await siraVer(); // hızlı istemcide drain aynı turda gelir: sıra her parçada verilir, yoksa /healthz bekler
      }
      res.end('');
    } catch (err) {
      log(__('Beklenmeyen hata: {0}', [err?.stack || err]));
      res.destroy(err);
    }
  }

  async function v1(req, res, path, sorgu) {
    const q = Object.fromEntries(sorgu);
    if (req.method === 'GET' || req.method === 'HEAD') {
      if (path === '/v1/durum') return json(res, 200, servis.durum(q));
      if (path === '/v1/ana-veriler') return json(res, 200, servis.anaVeriler(q));
      if (path === '/v1/ekipman') return json(res, 200, { ekipmanlar: servis.ekipmanlar(q) });
      // Kişi alanları (bildiren, çözen): demoda herkese, kurumda okuma ya da yönetici anahtarıyla (19 Aralık 2026)
      const kisiler = config.kimCozuyor === 'acik' || yetkili(req, okumaAnahtarlari);
      if (path === '/v1/arizalar') return json(res, 200, servis.arizalar(q, { kisiler }));
      if (path.startsWith('/v1/arizalar/') && !path.endsWith('/iz')) return json(res, 200, servis.ariza(path.slice('/v1/arizalar/'.length), q, { kisiler }));
      if (path === '/v1/ozet') return json(res, 200, await servis.sirali('ozet', q));
      // Excel'de açılan dışa aktarma (formül önlemli CSV; sablonlar/kurum-paketi/node/csv.js)
      if (path === '/v1/disa/ozet.csv') {
        const { donemGun, basliklar, satirlar } = await servis.sirali('disaOzet', q);
        return csvGonder(res, globalThis.I18N_DIL?.() === 'en' ? `failure-log-summary-${donemGun}d-${istanbulGunu()}.csv` : `ariza-defteri-ozet-${donemGun}gun-${istanbulGunu()}.csv`, csv(basliklar, satirlar));
      }
      if (path.startsWith('/v1/ekipman/')) return json(res, 200, await servis.sirali('ekipmanDetayi', path.slice('/v1/ekipman/'.length), q, { kisiler }));
      if (path === '/v1/cozenler') {
        if (config.kimCozuyor === 'kapali') return json(res, 404, { hata: __('"Kim çözüyor" bu kurulumda kapalı (KIM_COZUYOR=kapali).'), kod: 'kapali' });
        if (!kimCozuyorOkur(req)) return json(res, 401, { hata: __('"Kim çözüyor" kişi bazlı bir ölçüdür: okumak için okuma anahtarı gerekli (Authorization: Bearer ...).'), kod: 'anahtar' });
        return json(res, 200, await servis.sirali('cozenler', q));
      }
      if (path === '/v1/bulgular') return json(res, 200, await servis.sirali('bulgular', q, { kimCozuyor: kimCozuyorOkur(req) }));
      const iz = /^\/v1\/arizalar\/([^/]+)\/iz$/.exec(path);
      if (iz) return json(res, 200, servis.arizaIzi(iz[1], q, { kisiler }));
      if (path === '/v1/pano') return json(res, 200, await servis.sirali('pano', q, { kimCozuyor: config.kimCozuyor === 'acik' }));
      if (path === '/v1/uretim') return json(res, 200, await servis.sirali('uretim', q));
      const en = globalThis.I18N_DIL?.() === 'en';
      if (path === '/v1/disa/arizalar.csv') return csvAkisi(req, res, `${en ? 'failure-log-records' : 'ariza-defteri-kayitlar'}-${istanbulGunu()}.csv`, servis.disaArizalar(q, { kisiler }));
      if (path === '/v1/disa/uretim-sablonu.csv') return csvGonder(res, en ? 'failure-log-output-template.csv' : 'ariza-defteri-uretim-sablonu.csv', servis.uretimSablonu());
      if (path === '/v1/tanimlar') return json(res, 200, servis.tanimlar(q));
      const t = /^\/v1\/disa\/tanimlar-(tip|ekipman|tur|kisi)\.csv$/.exec(path);
      if (t) return csvGonder(res, globalThis.I18N_DIL?.() === 'en' ? `failure-log-setup-${{ tip: 'types', ekipman: 'equipment', tur: 'failure-types', kisi: 'people' }[t[1]]}-${istanbulGunu()}.csv` : `ariza-defteri-tanimlar-${t[1]}-${istanbulGunu()}.csv`, servis.tanimCsv(t[1]));
      return json(res, 404, { hata: __('Bulunamadı.') });
    }
    if (req.method !== 'POST') return json(res, 405, { hata: __('Yöntem desteklenmiyor.') });
    // Yazma: tarayıcıdan başka bir siteden gelen istek reddedilir; sunucudan sunucuya istekte Origin olmaz, anahtar yeter.
    const origin = req.headers.origin;
    if (origin && origin !== appOrigin) return json(res, 403, { hata: __('İstek kaynağı reddedildi.') });
    if (req.headers['sec-fetch-site'] && !['same-origin', 'none'].includes(req.headers['sec-fetch-site'])) return json(res, 403, { hata: __('İstek kaynağı reddedildi.') });
    // Tanımlar (17 Aralık 2026): kendi kapısı. Demoda (acik) tarayıcıdan anahtarsız, ziyaretçi başına günlük sınırla;
    // kurumda (anahtar) yönetici anahtarıyla; kapali'da yazılamaz. Excel dosyası için gövde sınırı 128 KB.
    const tm = /^\/v1\/tanimlar\/(tip|ekipman|tur|kisi|takvim)(\/ice)?$/.exec(path);
    if (tm) {
      if (config.tanimDuzenleme === 'kapali') return json(res, 403, { hata: __('Bu kurulumda tanımlar yalnız okunur (TANIM_DUZENLEME=kapali).'), kod: 'kapali' });
      if (config.tanimDuzenleme === 'anahtar' && !yetkili(req, tanimAnahtarlari)) return json(res, 401, { hata: __('Tanımları değiştirmek için yönetici anahtarı gerekli.'), kod: 'anahtar' });
      if (config.tanimDuzenleme === 'acik' && !origin && !yetkili(req, yazmaAnahtarlari)) return json(res, 403, { hata: __('İstek kaynağı reddedildi.') });
      const demo = config.tanimDuzenleme === 'acik';
      const g = await readJson(req, demo ? 128 * 1024 : TOPLU_SINIRI);
      const ayar = { kim: demo ? ziyaretci(req) : 'anahtar', gunlukSinir: demo ? 100 : null };
      if (tm[1] === 'takvim') return tm[2] ? json(res, 404, { hata: __('Bulunamadı.') }) : json(res, 200, { takvim: servis.takvimKaydet(g, { kim: ayar.kim }) });
      if (tm[2]) return json(res, 200, servis.tanimCsvIce(tm[1], g.csv, { ...ayar, dene: g.dene === true, onay: g.onay === true }));
      const kayitlar = Array.isArray(g.kayitlar) ? g.kayitlar : g.kayit ? [g.kayit] : [];
      return json(res, 200, servis.tanimKaydet(tm[1], kayitlar, { ...ayar, yalnizEkle: g.yeni === true }));
    }
    const kim = istemci(req);
    if (!kim) return json(res, 401, { hata: __('Yazma için geçerli bir anahtar gerekli (Authorization: Bearer ...).') });
    // Toplu giriş: geçmiş arıza kayıtları yalnız yönetici anahtarıyla; üretim adedi (WMS) her yazma anahtarıyla
    if (path === '/v1/arizalar/ice' || path === '/v1/uretim' || path === '/v1/uretim/ice') {
      if (path === '/v1/arizalar/ice' && !kim.yonetici) return json(res, 403, { hata: __('Geçmiş kayıtları almak için yönetici anahtarı gerekli (YONETICI_ANAHTARLARI).'), kod: 'yonetici' });
      const g = await readJson(req, TOPLU_SINIRI);
      const dene = g.dene === true, onay = g.onay === true; // onay: kuşkulu okunan satırlar görülüp onaylandı
      if (path === '/v1/arizalar/ice') return json(res, 200, servis.gecmisCsvIce(g.csv, { dene, onay, uygulama: kim.ad }));
      return json(res, 200, path === '/v1/uretim' ? servis.uretimYaz(g.satirlar, { dene }) : servis.uretimCsvIce(g.csv, { dene, onay }));
    }
    const govde = await readJson(req);
    const m = /^\/v1\/arizalar\/([^/]+)\/(kapat|yeniden-ac|duzelt|iptal)$/.exec(path);
    // Düzeltme ve iptal yalnız yönetici anahtarıyla (18 Aralık 2026); eski değer kaydın izinde kalır
    if (m && ['duzelt', 'iptal'].includes(m[2]) && !kim.yonetici) return json(res, 403, { hata: __('Kaydı düzeltmek ya da iptal etmek için yönetici anahtarı gerekli (YONETICI_ANAHTARLARI).'), kod: 'yonetici' });
    const yap = path === '/v1/arizalar' ? () => ({ durum: 201, veri: servis.arizaBildir(govde, { uygulama: kim.ad }) })
      : m?.[2] === 'kapat' ? () => ({ durum: 200, veri: servis.arizaKapat(m[1], govde, { uygulama: kim.ad, yonetici: kim.yonetici }) })
        : m?.[2] === 'yeniden-ac' ? () => ({ durum: 200, veri: servis.arizaYenidenAc(m[1], govde, { uygulama: kim.ad, yonetici: kim.yonetici }) })
        : m?.[2] === 'duzelt' ? () => ({ durum: 200, veri: servis.arizaDuzelt(m[1], govde, { uygulama: kim.ad }) })
          : m?.[2] === 'iptal' ? () => ({ durum: 200, veri: servis.arizaIptal(m[1], govde, { uygulama: kim.ad }) }) : null;
    if (!yap) return json(res, 404, { hata: __('Bulunamadı.') });
    // Idempotency-Key (GH-012): yanıtı kaybolan istek aynı anahtarla tekrar gelirse işlem yinelenmez, ilk yanıt döner.
    const anahtar = req.headers['idempotency-key'];
    if (anahtar === undefined) { const r = yap(); return json(res, r.durum, r.veri); }
    if (typeof anahtar !== 'string' || !/^[A-Za-z0-9._:-]{8,100}$/.test(anahtar)) return json(res, 400, { hata: __('Idempotency-Key 8-100 karakter olmalı (harf, rakam, . _ : -).') });
    const istek = createHash('sha256').update(path + '\n' + JSON.stringify(govde)).digest('hex');
    const onceki = store.tekrarBul(anahtar);
    if (onceki) {
      if (onceki.istek !== istek) return json(res, 422, { hata: __('Bu Idempotency-Key başka bir istekle kullanılmış.') });
      res.setHeader('Idempotent-Replayed', 'true');
      return json(res, onceki.durum, onceki.yanit);
    }
    const r = store.tekrarIleYaz(anahtar, istek, yap);
    return json(res, r.durum, r.veri);
  }

  async function handle(req, res) {
    basliklar(res);
    let url;
    try {
      url = new URL(req.url, 'http://x');
      decodeURIComponent(url.pathname);
    } catch {
      return json(res, 400, { hata: __('Geçersiz adres.') });
    }
    const path = url.pathname;
    // API yanıtları sayfa değil veridir: Google bunları tarayıp dizin kuyruğuna alıyordu (Search Console, Aralık 2026).
    // robots.txt yerine başlık: engellenen adres taranamadığı için dizinden çıkmaz, noindex'i görmesi gerekir.
    if (path !== '/' && !dosyalar.has(path)) res.setHeader('X-Robots-Tag', 'noindex');
    try {
      // İzleme (Uptime Kuma vb.): sürüm ve çalışma süresi; süre küçülürse sunucu yeniden başlamıştır. Sürüm GitHub'da zaten açık.
      if (path === '/healthz') return json(res, 200, { ok: true, surum: SURUM, calismaSn: Math.round((simdi() - BASLANGIC) / 1000) });
      // İç ağdaki servisler (Nabız, Nabız Analiz) sınıra girmez: kullanıcıların hepsi onlar üzerinden aynı adresten
      // gelir ve yoğun anda dakikada 60 istekte kesilirlerdi (28 Kasım 2026 yük testi bulgusu).
      // Bellekten sunulan arayüz dosyaları (index.html, app.js, geri-bildirim.js…) sınıra girmez: ucuzdur ve her sayfa
      // açılışında birkaç tane birden gelir; sınır API'yi korur (15 Aralık 2026, geri-bildirim.js sayfa başına bir istek ekledi).
      const statikDosya = (req.method === 'GET' || req.method === 'HEAD') && dosyalar.has(path === '/' ? '/index.html' : path);
      if (!statikDosya && !icAgMi(req) && !hizSiniri(ziyaretci(req))) {
        res.setHeader('Retry-After', '60');
        return json(res, 429, { hata: __('Çok hızlı istek gönderiyorsun. Bir dakika sonra tekrar dene.') });
      }

      if (path === '/mcp' || path.startsWith('/mcp/')) {
        if (!mcp) return json(res, 404, { hata: __('MCP kapısı bu kurulumda kapalı.') });
        if (!yetkili(req, mcpAnahtarlari, path.slice('/mcp/'.length))) return json(res, 401, { hata: __('Geçerli bir MCP erişim anahtarı gerekli.') });
        if (req.method !== 'POST') {
          res.setHeader('Allow', 'POST');
          return json(res, 405, { hata: __('Yöntem desteklenmiyor.') });
        }
        return await mcp.handle(req, res, await readJson(req));
      }

      if (path.startsWith('/v1/')) return await v1(req, res, path, url.searchParams);

      if (req.method !== 'GET' && req.method !== 'HEAD') return json(res, 405, { hata: __('Yöntem desteklenmiyor.') });
      const dosya = dosyalar.get(path === '/' ? '/index.html' : path);
      if (!dosya) return json(res, 404, { hata: __('Bulunamadı.') });
      res.statusCode = 200;
      res.setHeader('Content-Type', dosya.tur);
      res.setHeader('Cache-Control', dosya.tur.startsWith('text/html') ? 'no-cache' : 'public, max-age=300');
      return statikGonder(req, res, path === '/' ? '/index.html' : path, dosya.icerik);
    } catch (err) {
      if (res.headersSent) return res.end();
      if (err instanceof KuralHatasi) return json(res, err.durum, { hata: err.message, kod: err.kod, ...err.ek });
      log(__('Beklenmeyen hata: {0}', [err?.stack || err]));
      return json(res, 500, { hata: __('İstek işlenemedi.') });
    }
  }

  /** Saatlik: hız sınırı kayıtlarını temizler. */
  function bakim() {
    for (const [kim, k] of istekler) if (simdi() - k.baslangic > 60_000) istekler.delete(kim);
  }

  // İstek dili: tarayıcı İngilizcede X-Dil: en gönderir; API'yi okuyan servisler (Nabız, Nabız Analiz) göndermez → Türkçe
  // İngilizce demoda kişi adları da İngilizcedir (adlar-en.mjs); kurumda adlar gerçek kişidir, dokunulmaz.
  const adlar = config.sentetik ? adCevirici(evrenAdlari.kisiler) : null;
  return { handle: (req, res) => { adlariSar(req, res, adlar); return dilleCalistir(req, () => handle(req, res)); }, bakim, servis };
}

/** <meta name="geri-bildirim"> etiketine kurum ayarını ekler; adres yalnız [A-Za-z0-9.@_+-] (config.js süzer). */
export function geriBildirimMeta(html, gb = {}) {
  const ek = gb.kapali ? ' data-kapali' : gb.adres ? ` data-adres="${String(gb.adres).replace(/[^A-Za-z0-9.@_+-]/g, '')}"` : '';
  return ek ? html.replace(/(<meta name="geri-bildirim"[^>]*?)>/, `$1${ek}>`) : html;
}

/**
 * Kurum kipinde panonun başlığı: kurgusal depo adı ve "Veri sentetiktir" kalkar, yerine KURUM_ADI gelir (boşsa satır hiç
 * basılmaz). Ad HTML'e kaçışla yazılır; değiştirme işlevle yapılır ki addaki "$&" gibi parçalar yorumlanmasın.
 */
export function kurumBasligi(html, ad = '') {
  const guvenli = String(ad).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
  return html
    .replace(/<title>[^<]*<\/title>/, () => `<title>${['Arıza Defteri', guvenli].filter(Boolean).join(' · ')}</title>`)
    .replace(/ id="ornek-(rozet|not)"/g, ' id="ornek-$1" hidden') // app.js örnek veri varsa açar
    .replace(/ Veri sentetiktir\./, '')
    .replace(/<p data-i18n class="alt">[^<]*<\/p>/, () => (guvenli ? `<p class="alt" translate="no">${guvenli}</p>` : ''));
}

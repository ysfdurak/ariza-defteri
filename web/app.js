// Anonim kullanım ölçümü ve geri bildirim düğmesi (ortak servis: olcum.ysfdurak.com; kaynak: ysfdurak.com → sunucu/olcum).
// Yalnız resmî demo adresinde yüklenir: kurum kurulumları dışarıya hiç istek atmaz.
// Gönderilenler: ekran adı ("pano"), yapılan işlemin adı ("panoyu süzdü"), aktif süre, cihaz türü, dil. Arıza kaydı içeriği gönderilmez; çerez yok; DNT/GPC'ye uyar.
if (location.hostname === 'ariza.ysfdurak.com') {
  (window.olcumKuyruk ||= []).push(['ekran', 'pano']);
  const s = document.createElement('script');
  s.src = 'https://olcum.ysfdurak.com/olcum.js';
  s.defer = true;
  s.dataset.proje = 'ariza';
  document.head.appendChild(s);
} else {
  // Resmî demo dışında (kurum kurulumu, yerel kopya) ortak ölçüm yüklenmez; yerine ağ isteği göndermeyen
  // "Geri bildirim ver" düğmesi gelir (ysfdurak.com/sablonlar/geri-bildirim). Ayarı index.html'deki
  // <meta name="geri-bildirim">; kurum adresi ve kapatma sunucuda ARIZA_GERI_BILDIRIM_ADRES / ARIZA_GERI_BILDIRIM=kapali.
  const g = document.createElement('script');
  g.src = '/geri-bildirim.js';
  g.defer = true;
  document.head.appendChild(g);
}

// Arıza Defteri arayüzü. Tek istek (/v1/pano), dakikada bir yenilenir.
// Güvenlik: sayfaya giden her metin textContent ile yazılır; innerHTML kullanılmaz.
'use strict';

// Dil düğmesi: İngilizcedeyken Türkçeye, Türkçedeyken İngilizceye geçer (çeviri: i18n.js + i18n-en.js, anahtar tabanlı)
const dilDugmesi = document.getElementById('dil');
if (dilDugmesi) {
  dilDugmesi.textContent = window.DIL === 'en' ? 'Türkçe' : 'English';
  dilDugmesi.lang = window.DIL === 'en' ? 'tr' : 'en';
  dilDugmesi.addEventListener('click', () => window.dilDegistir(window.DIL === 'en' ? 'tr' : 'en'));
}

const $ = (id) => document.getElementById(id);

/** Küçük DOM yardımcısı: el('li', { class: 'x' }, 'metin', çocukEleman) */
function el(etiket, ozellik = {}, ...cocuklar) {
  const e = document.createElement(etiket);
  for (const [k, v] of Object.entries(ozellik)) {
    if (v == null || v === false) continue;
    if (k === 'class') e.className = v;
    else e.setAttribute(k, String(v));
  }
  // Sunucudan gelen değer (ekipman, arıza türü adı, sunucu cümlesi) İngilizcede __d() ile katalogdan çevrilir;
  // kullanıcının yazdığı açıklama translate="no" öğede durur ve çevrilmez.
  const cevir = ozellik.translate === 'no' ? String : (x) => window.__d(String(x));
  for (const c of cocuklar.flat()) if (c != null && c !== false) e.append(c instanceof Node ? c : document.createTextNode(cevir(c)));
  return e;
}

// Gün.ay İngilizcede ay adıyla ("17 Dec"): "09.01" ve "09/01" ABD'li okura 1 Eylül'dür. yil: yıl da yazılır.
const GUN_EN = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' });
const gunYaz = (g, yil = false) => (window.DIL === 'en' ? `${GUN_EN.format(new Date(`${g.slice(0, 10)}T12:00:00Z`))}${yil ? ` ${g.slice(0, 4)}` : ''}` : `${g.slice(8, 10)}.${g.slice(5, 7)}${yil ? `.${g.slice(0, 4)}` : ''}`);
const saat = (iso) => (iso ? iso.slice(11, 16) : '');
// Denetim 2026-12-02: akış günlere yayılır; yalnız saat yazınca sıra karışık görünüyordu ("09:18, 00:23, 10:29…")
const gunTR = (ms) => OrtakSaat.kurulumGunu(ms);
const akisZamani = (iso, simdi) => {
  if (!iso) return '';
  const g = iso.slice(0, 10), s = saat(iso);
  if (g === gunTR(simdi)) return __('Bugün {0}', [s]);
  if (g === OrtakZaman.gunEkle(gunTR(simdi), -1)) return __('Dün {0}', [s]);
  return `${gunYaz(g)} ${s}`;
};
const gunSaat = (iso) => (iso ? `${gunYaz(iso)} ${iso.slice(11, 16)}` : '');
// Süreler tek biçimde: bir saatten kısa "45 dk", uzunu "1 sa 43 dk" ("103 dk" ile "2,3 sa" yan yana duruyordu)
const sure = (dk) => {
  if (dk == null) return '–';
  const t = Math.round(dk), sa = Math.floor(t / 60);
  if (!sa) return __('{0} dk', [t]);
  return t % 60 ? __('{0} sa {1} dk', [sayi(sa), t % 60]) : __('{0} sa', [sayi(sa)]);
};
// Yüzde işareti Türkçede başta (%36), İngilizcede sonda (36%)
const yuzde = (x, b = 0) => {
  if (x == null) return '–';
  const n = (x * 100).toLocaleString('tr-TR', { minimumFractionDigits: b, maximumFractionDigits: b });
  return window.DIL === 'en' ? `${n}%` : `%${n}`;
};
const sayi = (x, b = 0) => (x == null ? '–' : x.toLocaleString('tr-TR', { maximumFractionDigits: b }));
const tarihTr = (g) => (g ? gunYaz(g, true) : '–');

function bar(oran, sinif = '') {
  const ic = el('span', { class: 'bar-ic ' + sinif });
  ic.style.width = `${Math.max(0, Math.min(1, oran)) * 100}%`; // CSSOM: CSP'nin satır içi stil yasağına takılmaz
  return el('span', { class: 'bar', 'aria-hidden': 'true' }, ic);
}

/** Payları toplamı tam 100 olan tam yüzdelere çevirir (tek tek yuvarlanınca %101 çıkıyordu). */
function yuzdeDagit(degerler) {
  const toplam = degerler.reduce((t, x) => t + x, 0);
  if (!toplam) return degerler.map(() => 0);
  const ham = degerler.map((x) => (x * 100) / toplam);
  const tam = ham.map(Math.floor);
  const sira = ham.map((x, i) => [x - tam[i], i]).sort((a, b) => b[0] - a[0]);
  for (let i = 0, kalan = 100 - tam.reduce((t, x) => t + x, 0); i < kalan && i < sira.length; i++) tam[sira[i][1]]++;
  return tam.map((x) => x / 100);
}

// --- Süzgeç (17 Aralık 2026): dönem, ekipman tipi, ekipman, vardiya. Adres satırında durur (paylaşılabilir) ve
// tarayıcı son seçimi hatırlar. Bütün kartlar ve bölümler aynı dönemi kullanır; uzun dönem isteyen desen bölümleri
// (dikkat çekenler, kim çözüyor) kendi dönemini başlığında söyler.
const SUZGEC_ALANLARI = ['donem', 'bas', 'bit', 'tip', 'ekipman', 'vardiya'];
const depo = {
  oku: (a) => { try { return JSON.parse(localStorage.getItem(a) ?? 'null'); } catch { return null; } },
  yaz: (a, v) => { try { localStorage.setItem(a, JSON.stringify(v)); } catch { /* gizli kip: yalnız bu oturum */ } },
};
let ANA = null; // /v1/ana-veriler (tip ve ekipman seçenekleri)
let SON = null; // son pano yanıtı
const DONEM_AD = { '24s': __('son 24 saat'), '7g': __('son 7 gün'), '30g': __('son 30 gün'), '90g': __('son 90 gün') };

function suzgecOku() {
  const q = new URLSearchParams(location.search);
  const kayitli = SUZGEC_ALANLARI.some((a) => q.has(a)) ? null : depo.oku('ariza-suzgec');
  const s = {};
  for (const a of SUZGEC_ALANLARI) { const v = kayitli ? kayitli[a] : q.get(a); if (v) s[a] = String(v); }
  return s;
}
function suzgecYaz(s) {
  const q = new URLSearchParams(location.search);
  for (const a of SUZGEC_ALANLARI) q.delete(a);
  for (const [a, v] of Object.entries(s)) if (v) q.set(a, v);
  history.replaceState(null, '', `${location.pathname}${q.toString() ? `?${q}` : ''}`);
  depo.yaz('ariza-suzgec', s);
}
function suzgecFormu(s) {
  $('s-donem').value = s.donem || SON?.secim.varsayilan || '24s';
  const ozel = $('s-donem').value === 'ozel';
  document.querySelectorAll('.ozel-tarih').forEach((x) => { x.hidden = !ozel; });
  const bugun = OrtakSaat.kurulumGunu();
  $('s-bas').value = s.bas || ''; $('s-bit').value = s.bit || bugun; $('s-bas').max = bugun; $('s-bit').max = bugun;
  if (ANA) {
    $('s-tip').replaceChildren(el('option', { value: '' }, __('Bütün tipler')), ...Object.entries(ANA.tipler).map(([k, t]) => el('option', { value: k }, t.ad)));
    $('s-tip').value = s.tip || '';
    const ekipmanlar = ANA.ekipmanlar.filter((e) => (!s.tip || e.tip === s.tip) && (!e.pasif || e.kod === s.ekipman));
    $('s-ekipman').replaceChildren(el('option', { value: '' }, __('Bütün ekipman')), ...ekipmanlar.map((e) => el('option', { value: e.kod }, `${e.kod} · ${__d(e.ad)}`)));
    $('s-ekipman').value = ekipmanlar.some((e) => e.kod === s.ekipman) ? s.ekipman : '';
  }
  $('s-vardiya').value = s.vardiya || '';
}
function formdanSuzgec() {
  const s = {};
  const donem = $('s-donem').value;
  if (donem !== (SON?.secim.varsayilan || '24s')) s.donem = donem;
  if (donem === 'ozel') { s.donem = 'ozel'; if ($('s-bas').value) s.bas = $('s-bas').value; if ($('s-bit').value) s.bit = $('s-bit').value; }
  for (const a of ['tip', 'ekipman', 'vardiya']) if ($(`s-${a}`).value) s[a] = $(`s-${a}`).value;
  // Tip değişince seçili ekipman o tipte değilse düşer
  if (s.ekipman && s.tip && ANA?.ekipmanlar.find((e) => e.kod === s.ekipman)?.tip !== s.tip) delete s.ekipman;
  return s;
}
function suzgecUygula(s) {
  if (s.donem === 'ozel' && !s.bas) { suzgecFormu(s); $('s-bas').focus(); return; } // tarih seçilene kadar bekler
  suzgecYaz(s);
  suzgecFormu(s);
  yukle();
}
// Anonim ölçüm (1 Ocak 2027): yalnız işlemin adı gider. olcumKuyruk yalnız resmî demo adresinde vardır, kurumda hiçbir şey yapmaz.
const olcumIslem = (ad) => { if (window.olcumKuyruk) window.olcumKuyruk.push(['olay', ad]); };
$('suzgec').addEventListener('change', () => { suzgecUygula(formdanSuzgec()); olcumIslem('islem:suzgec'); });
$('suzgec').addEventListener('submit', (ev) => ev.preventDefault());
$('s-sifirla').addEventListener('click', () => suzgecUygula({}));

/** "son 24 saat · Forklift · FL-03 · 1. vardiya" */
function secimMetni(sec) {
  const d = sec.donem === 'ozel' ? `${tarihTr(sec.basGun)} – ${tarihTr(sec.bitGun)}` : DONEM_AD[sec.donem];
  return [d, sec.tip && ANA ? __d(ANA.tipler[sec.tip]?.ad ?? sec.tip) : null, sec.ekipman, sec.vardiya ? __('{0}. vardiya', [sec.vardiya]) : null].filter(Boolean).join(' · ');
}

function kayitSatiri(k, simdi, cift = null, vardiya = null) {
  return el('li', { class: 'akis-satir' + (k.durum === 'acik' ? ' acik' : '') + (k.kayip.kod === 'planli' ? ' planli' : '') },
    el('time', { datetime: k.baslangic, class: 'akis-saat' }, akisZamani(k.baslangic, simdi)),
    el('div', { class: 'akis-govde' },
      el('div', { class: 'akis-ust' }, el('strong', {}, k.ekipman.kod), ' ', el('span', {}, k.tur.ad)),
      el('div', { class: 'akis-alt' },
        k.durum === 'acik'
          ? el('span', { class: 'cip cip-acik' }, __('Açık · {0}', [sure((simdi - Date.parse(k.baslangic)) / 60_000)]))
          : el('span', { class: 'cip' }, sure(k.sure_dk)),
        ` ${k.kayip.ad}`,
        // Vardiya süzgecinde başka vardiyadan taşan süren kayıt
        vardiya && k.vardiya !== vardiya ? ` · ${k.vardiya ? __('{0}. vardiyada başladı', [k.vardiya]) : __('vardiya dışında başladı')}` : '',
        k.cozen ? ` · ${k.cozen.ad}${k.cozen.rol === 'operator' ? (' ' + __('(operatör)')) : ''}` : '',
        k.islem ? ` · ${k.islem}` : '',
        // Çözen operatör ama arıza operatörün gidereceği türden değil (19 Aralık 2026): kabul edilir, işaretlenir
        k.rolUyusmuyor ? el('span', { class: 'cip cip-uyari', title: __('Çözen operatör; bu arıza türünü operatör gidermez. Teknisyen payına girmez.') }, __('Rol uyuşmuyor')) : '',
        // Onarım reddedildi, kayıt yeniden açıldı (NB-07): süre ilk başlangıçtan sayılır
        k.yenidenAcildi ? [' ', el('span', { class: 'cip cip-uyari', title: __('Onarım tutmadı; süre ilk başlangıçtan beri sayılır, arıza sayısı artmaz.') }, __('Yeniden açıldı'))] : '',
        // Aynı ekipmanda aynı türden önceki açık kayıt (18 Aralık 2026): kabul edilir, göstergeler tek arıza sayar
        cift ? el('span', { class: 'cip cip-uyari', title: __('Göstergeler ikisini tek arıza sayar.') }, __('Aynı arıza zaten açık: #{0}', [cift])) : '')));
}

/** Açık işler ve dönemin kayıtları: gerçek depoda günde birkaç kayıt olur; boş liste "kayıt yok, son kayıt şu" der. */
function kayitlar(v, simdi) {
  const ilkAcik = new Map(); // ekipman|tür → ilk açık kaydın kimliği (liste başlangıca göre sıralı gelir)
  const cift = (k) => {
    if (k.kayip.kod === 'planli') return null;
    const a = `${k.ekipman.kod}|${k.tur.kod}`;
    if (ilkAcik.has(a)) return ilkAcik.get(a);
    ilkAcik.set(a, k.id);
    return null;
  };
  $('acik-isler').replaceChildren(...(v.acikIsler.length ? v.acikIsler.map((k) => kayitSatiri(k, simdi, cift(k), v.secim.vardiya))
    : [el('li', { class: 'bos' }, __('Şu an açık arıza ya da bakım yok.'))]));
  $('b-kayitlar').textContent = __('Dönemin kayıtları ({0})', [v.kayitSayisi]);
  const liste = v.kayitlar.filter((k) => k.durum !== 'acik');
  $('akis').replaceChildren(...(liste.length ? liste.map((k) => kayitSatiri(k, simdi)) : [el('li', { class: 'bos' },
    v.sonKayit ? __('Bu dönemde kayıt yok. Son kayıt {0}: {1}, {2}.', [akisZamani(v.sonKayit.baslangic, simdi), v.sonKayit.ekipman.kod, __d(v.sonKayit.tur.ad)])
      : __('Bu dönemde kayıt yok.'))]),
    ...(v.kayitSayisi > v.kayitlar.length ? [el('li', { class: 'bos' }, __('En yeni {0} kayıt gösteriliyor; hepsi için Excel\'e aktar (CSV) ya da dönemi daralt.', [v.kayitlar.length]))] : []));
}

/** Dikkat çekenler: her bulgunun yanında ne yapılacağı; "gördüm" işareti bu tarayıcıda saklanır. */
function bulgular(liste, baglantilar) {
  const gorulen = new Set(depo.oku('ariza-gorulen') ?? []);
  const etiket = { tekrarlayan_ariza: __('Tekrarlayan arıza'), tekrarlayan_gun: __('Tekrarlayan gün'), tek_kisi: __('Tek kişiye bağımlılık'), geciken_bakim: __('Geciken bakım') };
  const nabiz = baglantilar?.nabiz;
  const eylemler = (b) => {
    const l = [];
    if (b.ekipman) l.push(el('button', { type: 'button', class: 'dugme kucuk', 'data-ekipman': b.ekipman }, __('{0} ekipmanını süz', [b.ekipman])));
    if (b.arizaTuru && nabiz) l.push(el('a', { class: 'dugme kucuk', href: `${nabiz}#/a3/${encodeURIComponent(b.arizaTuru)}`, rel: 'noopener' }, __('A3 başlat (Nabız)')));
    if (b.tur === 'geciken_bakim' && nabiz) l.push(el('a', { class: 'dugme kucuk', href: `${nabiz}#/bakim`, rel: 'noopener' }, __('Bakım takvimi (Nabız)')));
    if (b.tur === 'tek_kisi') l.push(el('a', { class: 'dugme kucuk', href: '#kim-cozuyor' }, __('Kim çözüyor')));
    l.push(el('button', { type: 'button', class: 'dugme kucuk', 'data-gordum': b.id }, __('Gördüm, gizle')));
    return l;
  };
  const gorunen = liste.filter((b) => !gorulen.has(b.id));
  $('bulgular').replaceChildren(...(gorunen.length ? gorunen.map((b) => el('li', { class: 'bulgu bulgu-' + b.onem },
    el('span', { class: 'bulgu-tur' }, etiket[b.tur] || b.tur), el('p', {}, b.metin), el('div', { class: 'dugmeler' }, eylemler(b))))
    : [el('li', { class: 'bos' }, liste.length ? __('Gördüğün bulgular gizli; yeni bulgu yok.') : __('Şu an dikkat çeken bir desen yok.'))]));
  const gizli = liste.length - gorunen.length;
  $('gorulen').replaceChildren(gizli ? el('button', { type: 'button', class: 'metin-dugme', id: 'gorulen-goster' }, __('Gizlenen {0} bulguyu yeniden göster', [gizli])) : '');
}
document.addEventListener('click', (ev) => {
  const g = ev.target.closest('[data-gordum]');
  if (g) { olcumIslem('islem:bulgu_gordum'); const l = new Set(depo.oku('ariza-gorulen') ?? []); l.add(g.dataset.gordum); depo.yaz('ariza-gorulen', [...l].slice(-200)); bulgular(SON.bulgular, SON.baglantilar); return; }
  if (ev.target.closest('#gorulen-goster')) { depo.yaz('ariza-gorulen', []); bulgular(SON.bulgular, SON.baglantilar); return; }
  const e = ev.target.closest('[data-ekipman]');
  if (e) { olcumIslem('islem:ekipman_inceledi'); suzgecUygula({ ...suzgecOku(), ekipman: e.dataset.ekipman, tip: '' }); window.scrollTo({ top: 0, behavior: 'smooth' }); }
});

/**
 * Kim çözüyor bölümü (18 Aralık 2026): kişi başına onarım payı kişiyi değerlendirir. Demoda herkese açık; kurumda
 * varsayılan kapalı (bölüm görünmez), açıksa okuma anahtarıyla /v1/cozenler'den gelir. Anahtar yalnız bu sekmede tutulur.
 */
const OKUMA_ANAHTARI = 'ariza-okuma-anahtari';
const okumaAnahtari = () => { try { return sessionStorage.getItem(OKUMA_ANAHTARI) || ''; } catch { return ''; } };
async function kimCozuyorBolumu(v) {
  $('kim-cozuyor').hidden = v.kimCozuyor === 'kapali';
  if (v.kimCozuyor === 'kapali') return;
  if (v.cozenler) { $('kim-anahtar').replaceChildren(); kimler(v.cozenler); return; }
  const anahtar = okumaAnahtari();
  let hata = null;
  if (anahtar) {
    const r = await fetch('/v1/cozenler', { headers: { Accept: 'application/json', Authorization: `Bearer ${anahtar}` } }).catch(() => null);
    if (r?.ok) {
      const d = await r.json();
      $('kim-anahtar').replaceChildren(el('p', { class: 'aciklama' }, __('Okuma anahtarı girildi (yalnız bu sekmede).'), ' ',
        el('button', { type: 'button', class: 'metin-dugme', id: 'kim-unut' }, __('Anahtarı unut'))));
      kimler(d.tipler.filter((t) => !v.secim.tip || t.tip === v.secim.tip));
      return;
    }
    if (r?.status === 401) { try { sessionStorage.removeItem(OKUMA_ANAHTARI); } catch { /* gizli kip */ } hata = __('Anahtar geçersiz.'); }
    else hata = __('Veri alınamadı.');
  }
  const girdi = el('input', { type: 'password', id: 'kim-girdi', autocomplete: 'off', 'aria-label': __('Okuma anahtarı'), placeholder: __('Okuma anahtarı') });
  $('kim-anahtar').replaceChildren(el('form', { class: 'durum-kutu anahtar', id: 'kim-form' },
    el('span', {}, __('Bu bölüm kişi bazlıdır: yalnız yönetici ve ekip lideri görür. Görmek için okuma anahtarını gir (kurulumdaki OKUMA_ANAHTARLARI).')),
    girdi, el('button', { type: 'submit', class: 'dugme kucuk' }, __('Gir')), hata ? el('span', { class: 'hata', role: 'alert' }, hata) : ''));
  $('kimler').replaceChildren();
}
document.addEventListener('submit', (ev) => {
  if (ev.target.id !== 'kim-form') return;
  ev.preventDefault();
  try { sessionStorage.setItem(OKUMA_ANAHTARI, $('kim-girdi').value.trim()); } catch { /* gizli kip */ }
  if (SON) kimCozuyorBolumu(SON);
});
document.addEventListener('click', (ev) => {
  if (!ev.target.closest('#kim-unut')) return;
  try { sessionStorage.removeItem(OKUMA_ANAHTARI); } catch { /* gizli kip */ }
  if (SON) kimCozuyorBolumu(SON);
});

/** Kim çözüyor: iş yükü dağılımı ve tipi düzenli çözebilen kişi sayısı. Kişi başına süre gösterilmez (hız sıralaması değil). */
function kimler(tipler) {
  if (!tipler.length) { $('kimler').replaceChildren(el('li', { class: 'bos' }, __('Bu süzgeçte teknisyen onarımı yok.'))); return; }
  $('kimler').replaceChildren(...tipler.map((t) => {
    const durum = t.veriAz ? ['dusuk', __('Veri az')] : t.cozebilen <= 1 ? ['yuksek', __('Tek kişiye bağlı')] : t.cozebilen === 2 ? ['orta', __('2 kişi')] : ['dusuk', __('{0} kişi', [t.cozebilen])];
    const ilkUc = t.kisiler.slice(0, 3);
    const kalan = 1 - ilkUc.reduce((x, k) => x + k.pay, 0);
    return el('li', { class: 'kim' },
      el('div', { class: 'kim-ust' }, el('strong', {}, __d(t.tipAd)), el('span', { class: 'kim-adet' }, __('{0} onarım', [t.toplam])),
        el('span', { class: 'rozet risk-' + durum[0] }, durum[1])),
      el('div', { class: 'kim-yigin', role: 'img', 'aria-label': ilkUc.map((k) => `${k.ad} ${yuzde(k.pay)}`).join(', ') },
        ...ilkUc.map((k, i) => { const p = el('span', { class: `yigin-parca p${i}` }); p.style.width = `${k.pay * 100}%`; return p; }),
        ...(kalan > 0.005 ? [(() => { const p = el('span', { class: 'yigin-parca diger' }); p.style.width = `${kalan * 100}%`; return p; })()] : [])),
      el('div', { class: 'kim-not' }, ilkUc.map((k) => `${k.ad} ${yuzde(k.pay)}`).join(' · ') + (kalan > 0.005 ? ` · ${__('diğer')} ${yuzde(kalan)}` : '')),
      !t.veriAz && t.cozebilen <= 1 ? el('div', { class: 'kim-not uyari' }, __('Bu tipi düzenli çözen tek kişi var: izne çıktığında onarım uzar. Yedek kişi yetiştirilmeli.')) : null,
      t.rolUyusmuyor ? el('div', { class: 'kim-not' }, __('Ayrıca {0} kayıtta çözen operatör, arıza ise operatörün gidereceği türden değil (rol uyuşmuyor): bu kayıtlar paya girmez.', [t.rolUyusmuyor])) : null);
  }));
}

/** Pareto: SVG çubuk (kendi payı) + kümülatif çizgi + %80 çizgisi; altında tablo. Ölçü süre ya da adet. */
let PARETO_OLCU = depo.oku('ariza-pareto-olcu') === 'adet' ? 'adet' : 'sure';
function paretoCiz(olculer, kayiplar) {
  const olcu = PARETO_OLCU;
  // Sunucu iki ölçüyü ayrı sıralar ve keser; pay bütün türlerin toplamına bölünür, listeye sığmayanlar tek satırda durur
  const secili = olculer[olcu], toplam = secili.toplam || 1;
  const sirali = secili.satirlar.map((s) => ({ ...s, deger: olcu === 'adet' ? s.adet : s.durusDk }));
  if (secili.tur > sirali.length) sirali.push({ kod: __('Diğer'), ad: __('Diğer ({0} tür)', [secili.tur - sirali.length]), diger: true, durus: true, deger: secili.toplam - sirali.reduce((t, s) => t + s.deger, 0) });
  let kum = 0;
  for (const s of sirali) { s.pay = s.deger / toplam; kum += s.deger; s.kum = kum / toplam; }
  document.querySelectorAll('[data-olcu]').forEach((b) => { const sec = b.dataset.olcu === olcu; b.classList.toggle('secili', sec); b.setAttribute('aria-pressed', String(sec)); });
  $('p-olcu-baslik').textContent = olcu === 'adet' ? __('Adet') : __('Süre');
  const svgNs = 'http://www.w3.org/2000/svg';
  const s = (ad, o = {}, ...c) => { const e = document.createElementNS(svgNs, ad); for (const [k, v] of Object.entries(o)) e.setAttribute(k, String(v)); for (const x of c) e.append(x instanceof Node ? x : document.createTextNode(String(x))); return e; };
  const G = Math.max(300, Math.min(1100, $('pareto-grafik').clientWidth || 340)), Y = 200, sol = 34, sag = 36, ust = 12, alt = 46;
  const n = sirali.length;
  if (!n) { $('pareto-grafik').replaceChildren(el('p', { class: 'bos' }, __('Bu dönemde kayıp kaydı yok.'))); $('pareto').replaceChildren(); kayipCiz(kayiplar); return; }
  const w = (G - sol - sag) / n;
  const y = (v) => ust + (1 - v) * (Y - ust - alt);
  // Çubuk ve kümülatif çizgi aynı 0–%100 ölçekte: ilk çubuğun tepesi ile çizginin ilk noktası aynı yerde durur
  const yb = y;
  const svg = s('svg', { viewBox: `0 0 ${G} ${Y}`, role: 'img', 'aria-label': __('Pareto: {0}', [sirali.slice(0, 3).map((x) => `${x.kod} ${yuzde(x.pay)}`).join(', ')]) },
    ...[0, 0.5, 1].map((v) => s('line', { x1: sol, x2: G - sag, y1: y(v), y2: y(v), class: 'izgara' })),
    ...[0.5, 1].map((v) => s('text', { x: sol - 4, y: y(v) + 4, class: 'eksen', 'text-anchor': 'end' }, yuzde(v))),
    s('text', { x: G - sag + 4, y: y(0.8) + 4, class: 'eksen' }, yuzde(0.8)),
    s('line', { x1: sol, x2: G - sag, y1: y(0.8), y2: y(0.8), class: 'seksen' }),
    ...sirali.map((x, i) => s('rect', { x: sol + i * w + w * 0.15, y: yb(x.pay), width: w * 0.7, height: Math.max(1, Y - alt - yb(x.pay)), class: 'cubuk' + (x.diger ? ' diger' : x.durus === false ? ' durus-degil' : '') }, s('title', {}, `${x.kod}: ${yuzde(x.pay)}`))),
    ...(w >= 26 ? sirali.map((x, i) => s('text', { x: sol + i * w + w / 2, y: yb(x.pay) - 3, class: 'deger', 'text-anchor': 'middle' }, yuzde(x.pay))) : []),
    s('polyline', { points: sirali.map((x, i) => `${sol + i * w + w / 2},${y(x.kum)}`).join(' '), class: 'kumulatif' }),
    ...sirali.map((x, i) => s('circle', { cx: sol + i * w + w / 2, cy: y(x.kum), r: 2.5, class: 'kumulatif-nokta' })),
    ...sirali.map((x, i) => s('text', { x: sol + i * w + w / 2, y: Y - alt + 12, class: 'eksen etiket', 'text-anchor': 'end', transform: `rotate(-40 ${sol + i * w + w / 2} ${Y - alt + 12})` }, x.kod)));
  $('pareto-grafik').replaceChildren(svg);
  $('pareto').replaceChildren(...sirali.map((x) => el('tr', {},
    el('td', {}, x.diger ? '' : el('code', {}, x.kod), x.diger ? '' : ' ', x.ad, x.durus ? '' : el('span', { class: 'kucuk' }, ' ' + __('(duruş değil)'))),
    el('td', { class: 'sag' }, olcu === 'adet' ? sayi(x.deger) : sure(x.deger), olcu === 'adet' || x.diger ? '' : el('div', { class: 'kucuk' }, x.adet ? __('{0} kez', [x.adet]) : __('başka vardiyada başladı'))),
    el('td', { class: 'sag' }, yuzde(x.pay)), el('td', { class: 'sag' }, yuzde(x.kum)))));
  kayipCiz(kayiplar);
}
function kayipCiz(kayiplar) {
  const dolu = kayiplar.filter((k) => k.adet > 0 || k.durusDk > 0); // vardiya süzgecinde başka vardiyada başlayanın adedi 0, dakikası var
  const paylar = yuzdeDagit(dolu.map((k) => k.durusDk));
  $('kayiplar').replaceChildren(el('span', { class: 'kayip-baslik' }, __('6 büyük kayıp, süreye göre:')),
    ...dolu.map((k, i) => el('span', { class: 'kayip' }, `${k.ad} ${yuzde(paylar[i])}`)),
    dolu.length < kayiplar.length ? el('span', { class: 'kayip' }, __('kalan {0} türde kayıt yok', [kayiplar.length - dolu.length])) : '');
}
document.querySelectorAll('[data-olcu]').forEach((b) => b.addEventListener('click', () => { PARETO_OLCU = b.dataset.olcu; depo.yaz('ariza-pareto-olcu', PARETO_OLCU); if (SON) paretoCiz(SON.paretoOlcu, SON.kayiplar); }));

/** Tablo hücresi. ad: telefonda satır kart olur, sütun başlığı hücrenin içinde yazar (style.css, data-ad). */
const hucre = (ad, sinif, ...icerik) => el('td', { role: 'cell', class: sinif, 'data-ad': ad }, el('div', {}, ...icerik));

// Sıralanabilir sütunlar: [anahtar, başlık, sınıf, sıralama değeri]
const EKIPMAN_SUTUN = [
  ['kod', __('Ekipman'), '', (e) => e.kod],
  ['ariza', __('Arıza'), 'sag', (e) => e.arizaSayisi],
  ['durus', __('Duruş'), 'sag', (e) => e.durusDk],
  ['mttr', 'MTTR', 'sag', (e) => e.mttrDk ?? -1],
  ['mtbf', 'MTBF', 'sag', (e) => e.mtbfSaat ?? Infinity],
  ['kul', __('Kullanılabilirlik'), 'sag', (e) => e.kullanilabilirlik ?? 2],
  ['ensik', __('En sık kayıt'), '', (e) => (e.enSikTur && !e.enSikTur.esit ? e.enSikTur.adet : 0)],
  ['bakim', __('Bakım'), '', (e) => (e.bakimda ? -1 : e.bakim.gecikmede ? -e.bakim.gecikmeGun - 1 : e.bakim.sonrakiPlan ? Date.parse(e.bakim.sonrakiPlan) : Infinity)],
];
let SIRA = depo.oku('ariza-sira') ?? { sutun: 'durus', yon: -1 };
function ekipman(liste) {
  const sutun = EKIPMAN_SUTUN.find((x) => x[0] === SIRA.sutun) ?? EKIPMAN_SUTUN[2];
  $('ekipman-baslik').replaceChildren(...EKIPMAN_SUTUN.map(([a, b, sinif]) => el('th', { scope: 'col', class: sinif, 'aria-sort': a === sutun[0] ? (SIRA.yon > 0 ? 'ascending' : 'descending') : null },
    el('button', { type: 'button', class: 'sirala', 'data-sutun': a }, b, a === sutun[0] ? (SIRA.yon > 0 ? ' ▲' : ' ▼') : ''))));
  const sirali = [...liste].sort((x, y) => {
    const a = sutun[3](x), b = sutun[3](y);
    return (typeof a === 'string' ? a.localeCompare(b) : a - b) * SIRA.yon || x.kod.localeCompare(y.kod);
  });
  $('ekipman').replaceChildren(...(sirali.length ? sirali.map((e) => el('tr', { role: 'row' },
    el('th', { scope: 'row', role: 'rowheader' }, el('button', { type: 'button', class: 'kod-dugme', 'data-ekipman': e.kod, title: __('Yalnız bu ekipmanı süz') }, el('code', {}, e.kod)), el('span', { class: 'ekipman-ad' }, e.ad.replace(/\s*\(.*\)$/, '')), e.pasif ? el('span', { class: 'rozet' }, __('Pasif')) : null),
    hucre(__('Arıza'), 'sag', e.arizaSayisi,
      e.acik ? el('div', { class: 'kucuk acik-sayi' }, __('{0} açık kayıt', [e.acik])) : '',
      e.digerKayipSayisi ? el('div', { class: 'kucuk' }, __('+{0} diğer kayıp', [e.digerKayipSayisi])) : ''),
    hucre(__('Duruş'), 'sag', sure(e.durusDk)),
    hucre('MTTR', 'sag', sure(e.mttrDk)),
    hucre('MTBF', 'sag', e.mtbfSaat == null ? '–' : __('{0} sa', [sayi(e.mtbfSaat)])),
    hucre(__('Kullanılabilirlik'), 'sag', yuzde(e.kullanilabilirlik, 1), el('div', { class: 'kucuk' }, e.planliKaynak === 'varsayim' ? __('{0} sa (varsayım)', [sayi(e.planliDk / 60)]) : __('{0} sa planlı', [sayi(e.planliDk / 60)]))),
    hucre(__('En sık kayıt'), 'kucuk', !e.enSikTur ? '–' : e.enSikTur.esit ? __('öne çıkan yok') : `${e.enSikTur.ad} (${e.enSikTur.adet})`),
    hucre(__('Bakım'), 'kucuk bakim', e.bakimda ? el('span', { class: 'rozet' }, __('Şu an bakımda')) : e.bakim.gecikmede
      ? el('span', { class: 'rozet risk-yuksek' }, __('{0} gün gecikmede', [e.bakim.gecikmeGun]))
      : e.bakim.sonrakiPlan ? __('Sonraki {0}', [tarihTr(e.bakim.sonrakiPlan)]) : __('Bakım kaydı yok'))))
    : [el('tr', {}, el('td', { colspan: 8, class: 'bos' }, __('Bu süzgeçte ekipman yok.')))]));
}
$('ekipman-baslik').addEventListener('click', (ev) => {
  const b = ev.target.closest('[data-sutun]');
  if (!b) return;
  SIRA = { sutun: b.dataset.sutun, yon: SIRA.sutun === b.dataset.sutun ? -SIRA.yon : (b.dataset.sutun === 'kod' ? 1 : -1) };
  depo.yaz('ariza-sira', SIRA);
  if (SON) ekipman(SON.ekipmanlar);
  $('ekipman-baslik').querySelector(`[data-sutun="${SIRA.sutun}"]`)?.focus();
});

let yuklemeSirasi = 0;
async function yukle() {
  const sira = ++yuklemeSirasi; // geç gelen eski yanıt yeni süzgecin ekranını ezmesin
  const s = suzgecOku();
  try {
    if (!ANA) { const r = await fetch('/v1/ana-veriler'); if (r.ok) ANA = await r.json(); suzgecFormu(s); }
    const q = new URLSearchParams(s);
    const yanit = await fetch(`/v1/pano${q.toString() ? `?${q}` : ''}`, { headers: { Accept: 'application/json' } });
    const veri = await yanit.json();
    if (sira !== yuklemeSirasi) return;
    if (!yanit.ok) {
      // Kayıtlı süzgeç artık geçersizse (ör. silinen ekipman, eski tarih) süzgeç sıfırlanır
      if (yanit.status === 400 && Object.keys(s).length) { suzgecYaz({}); suzgecFormu({}); return yukle(); }
      throw new Error(veri.hata || __('Veri alınamadı.'));
    }
    SON = veri;
    suzgecFormu(s);
    $('hata').classList.add('gizli');
    const sec = veri.secim, k = veri.kartlar, ozet = secimMetni(sec), donem = sec.donem === 'ozel' ? __('seçilen dönem') : DONEM_AD[sec.donem];
    $('secim-ozet').textContent = __('Gösterilen: {0}', [ozet]);
    $('k-adet-ad').textContent = __('Arıza · {0}', [donem]);
    $('k-adet').textContent = sayi(k.ariza);
    $('k-adet-not').textContent = __('planlı bakım hariç · ayrıca {0} diğer kayıp', [sayi(k.digerKayip)]);
    $('k-acik').textContent = sayi(k.acik);
    $('k-acik-not').textContent = k.bakimda ? __('onarımı süren · ayrıca {0} ekipman bakımda', [sayi(k.bakimda)]) : __('onarımı süren, dönemden bağımsız');
    if (k.acikBaskaVardiyadan) $('k-acik-not').textContent += ` · ${__('{0} tanesi başka vardiyada başladı', [sayi(k.acikBaskaVardiyadan)])}`;
    $('k-durus-ad').textContent = __('Duruş · {0}', [donem]);
    $('k-durus').textContent = sure(k.durusDk);
    $('k-durus-not').textContent = k.baskaVardiyadanDk ? __('{0} başka vardiyada başlayan kayıttan', [sure(k.baskaVardiyadanDk)]) : __('süren duruş dahil');
    $('k-kul-ad').textContent = __('Kullanılabilirlik · {0}', [donem]);
    $('k-kul').textContent = yuzde(k.kullanilabilirlik, 1);
    $('k-kul-not').textContent = sec.donem === '30g' ? __('planlı süreyle ağırlıklı') : __('kıyas: son 30 gün {0}', [yuzde(k.kullanilabilirlik30, 1)]);
    $('b-pareto').textContent = __('En çok kaybettiren arızalar (Pareto) · {0}', [ozet]);
    $('b-ekipman').textContent = __('Ekipman · {0}', [ozet]);
    $('csv-baglanti').href = `/v1/disa/ozet.csv?${new URLSearchParams({ ...s, donem: s.donem || sec.donem, ...(window.DIL === 'en' ? { lang: 'en' } : {}) })}`;
    $('guncel').textContent = __('Güncellendi {0}', [gunSaat(veri.simdi)]);
    kayitlar(veri, Date.parse(veri.simdi));
    bulgular(veri.bulgular, veri.baglantilar);
    kimCozuyorBolumu(veri);
    paretoCiz(veri.paretoOlcu, veri.kayiplar);
    ekipman(veri.ekipmanlar);
    document.querySelector('main').classList.remove('yukleniyor'); // ayrılan yer bırakılır (style.css)
    // Kurumda (üretici kapalı) "örnek veri" yazmaz; planlı sürenin varsayım olduğu yazar
    for (const id of ['ornek-rozet', 'ornek-not']) $(id).hidden = !veri.durum.ornekVeri;
    $('varsayim-not').hidden = !veri.ekipmanlar.some((e) => e.planliKaynak === 'varsayim');
  } catch (err) {
    if (sira !== yuklemeSirasi) return;
    // Bağlantı koptuysa (fetch TypeError) tarayıcının ham iletisi gösterilmez (hata defteri: "bağlantı kopunca ham hata kalmaz")
    $('hata').textContent = err instanceof TypeError
      ? __('Sunucuya ulaşılamadı: bağlantınızı kontrol edin. Pano bir dakika içinde kendiliğinden yeniden denenecek.')
      : __('Veri alınamadı: {0} Bir dakika içinde yeniden denenecek.', [err.message]);
    $('hata').classList.remove('gizli');
    document.querySelector('main').classList.remove('yukleniyor');
  }
}

suzgecFormu(suzgecOku());
yukle();
setInterval(yukle, 60_000);
let boyutZamani;
window.addEventListener('resize', () => { clearTimeout(boyutZamani); boyutZamani = setTimeout(() => { if (SON) paretoCiz(SON.paretoOlcu, SON.kayiplar); }, 200); });

// Gizlilik bağlantısı (Aralık 2026): yalnız canlı demoda (*.ysfdurak.com) görünür; ölçüm de yalnız orada yapılır.
// Kurum kurulumunda görünmez: kurumun çalışanı ölçülmez, aydınlatmayı kurum kendisi yapar.
(() => { const g = document.getElementById('gizlilik-baglanti'); if (g && /(^|\.)ysfdurak\.com$/.test(location.hostname)) g.hidden = false; })();

OrtakArayuz.sayiAlaniKoru();   // sayfayı kaydırmak odaktaki sayı alanını değiştirmesin

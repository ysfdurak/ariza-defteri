// Anonim kullanım ölçümü ve geri bildirim düğmesi (ortak servis: olcum.ysfdurak.com; kaynak: ysfdurak.com → sunucu/olcum).
// Yalnız resmî demo adresinde yüklenir: kurum kurulumları dışarıya hiç istek atmaz.
// Gönderilenler: ekran adı ("pano"), aktif süre, cihaz türü, dil. Arıza kaydı içeriği gönderilmez; çerez yok; DNT/GPC'ye uyar.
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

const saat = (iso) => (iso ? iso.slice(11, 16) : '');
// Denetim 2026-12-02: akış günlere yayılır; yalnız saat yazınca sıra karışık görünüyordu ("09:18, 00:23, 10:29…")
const gunTR = (ms) => new Date(ms).toLocaleDateString('sv-SE', { timeZone: 'Europe/Istanbul' });
const akisZamani = (iso) => {
  if (!iso) return '';
  const g = iso.slice(0, 10), s = saat(iso);
  if (g === gunTR(Date.now())) return __('Bugün {0}', [s]);
  if (g === gunTR(Date.now() - 864e5)) return __('Dün {0}', [s]);
  return `${g.slice(8, 10)}.${g.slice(5, 7)} ${s}`;
};
const gunSaat = (iso) => (iso ? `${iso.slice(8, 10)}.${iso.slice(5, 7)} ${iso.slice(11, 16)}` : '');
const sure = (dk) => (dk == null ? '–' : dk >= 120 ? __('{0} sa', [(dk / 60).toLocaleString('tr-TR', { maximumFractionDigits: 1 })]) : __('{0} dk', [dk]));
// Yüzde işareti Türkçede başta (%36), İngilizcede sonda (36%)
const yuzde = (x, b = 0) => {
  if (x == null) return '–';
  const n = (x * 100).toLocaleString('tr-TR', { minimumFractionDigits: b, maximumFractionDigits: b });
  return window.DIL === 'en' ? `${n}%` : `%${n}`;
};
const sayi = (x, b = 0) => (x == null ? '–' : x.toLocaleString('tr-TR', { maximumFractionDigits: b }));
const tarihTr = (g) => (g ? `${g.slice(8, 10)}.${g.slice(5, 7)}.${g.slice(0, 4)}` : '–');
const RISK = { yuksek: __('Yüksek risk'), orta: __('Orta'), dusuk: __('Dağılmış') };

function bar(oran, sinif = '') {
  const ic = el('span', { class: 'bar-ic ' + sinif });
  ic.style.width = `${Math.max(0, Math.min(1, oran)) * 100}%`; // CSSOM: CSP'nin satır içi stil yasağına takılmaz
  return el('span', { class: 'bar', 'aria-hidden': 'true' }, ic);
}

function akis(kayitlar) {
  $('akis').replaceChildren(...kayitlar.map((k) => el('li', { class: 'akis-satir' + (k.durum === 'acik' ? ' acik' : '') + (k.kayip.kod === 'planli' ? ' planli' : '') },
    el('time', { datetime: k.baslangic, class: 'akis-saat' }, akisZamani(k.baslangic)),
    el('div', { class: 'akis-govde' },
      el('div', { class: 'akis-ust' }, el('strong', {}, k.ekipman.kod), ' ', el('span', {}, k.tur.ad)),
      el('div', { class: 'akis-alt' },
        k.durum === 'acik'
          ? el('span', { class: 'cip cip-acik' }, __('Açık'))
          : el('span', { class: 'cip' }, sure(k.sure_dk)),
        ` ${k.kayip.ad}`,
        k.cozen ? ` · ${k.cozen.ad}${k.cozen.rol === 'operator' ? (' ' + __('(operatör)')) : ''}` : '',
        k.islem ? ` · ${k.islem}` : '')))));
}

function bulgular(liste) {
  if (!liste.length) {
    $('bulgular').replaceChildren(el('li', { class: 'bos' }, __('Şu an dikkat çeken bir desen yok.')));
    return;
  }
  const etiket = { tekrarlayan_gun: __('Tekrarlayan gün'), tek_kisi: __('Tek kişiye bağımlılık'), geciken_bakim: __('Geciken bakım') };
  $('bulgular').replaceChildren(...liste.map((b) => el('li', { class: 'bulgu bulgu-' + b.onem },
    el('span', { class: 'bulgu-tur' }, etiket[b.tur] || b.tur), el('p', {}, b.metin))));
}

function kimler(tipler) {
  $('kimler').replaceChildren(...tipler.map((t) => {
    const ilk = t.kisiler[0];
    return el('li', { class: 'kim' },
      el('div', { class: 'kim-ust' }, el('strong', {}, t.tipAd), el('span', { class: 'rozet risk-' + t.risk }, RISK[t.risk])),
      el('div', { class: 'kim-satir' }, bar(ilk?.pay ?? 0, `risk-${t.risk}`), el('span', { class: 'kim-ad' }, ilk ? `${ilk.ad} ${yuzde(ilk.pay)}` : '–')),
      el('div', { class: 'kim-not' }, t.kisiler.slice(1, 3).map((k) => `${k.ad} ${yuzde(k.pay)}`).join(' · ') || ' '));
  }));
}

function pareto(satirlar, kayiplar) {
  const enBuyuk = satirlar[0]?.durusDk || 1;
  $('pareto').replaceChildren(...satirlar.map((s) => el('li', { class: 'pareto-satir' },
    el('span', { class: 'pareto-ad' }, el('code', {}, s.kod), ' ', s.ad),
    bar(s.durusDk / enBuyuk),
    el('span', { class: 'pareto-deger' }, __('{0} · {1} kez', [sure(s.durusDk), s.adet])),
    el('span', { class: 'pareto-kum' }, yuzde(s.kumulatif)))));
  const toplam = kayiplar.reduce((t, k) => t + k.durusDk, 0) || 1;
  $('kayiplar').replaceChildren(el('span', { class: 'kayip-baslik' }, __('6 büyük kayıp:')),
    ...kayiplar.filter((k) => k.durusDk > 0).map((k) => el('span', { class: 'kayip' }, `${k.ad} ${yuzde(k.durusDk / toplam)}`)));
}

function ekipman(liste) {
  $('ekipman').replaceChildren(...liste.map((e) => el('tr', {},
    el('th', { scope: 'row' }, el('code', {}, e.kod), el('span', { class: 'ekipman-ad' }, e.ad.replace(/\s*\(.*\)$/, ''))),
    el('td', { class: 'sag' }, e.arizaSayisi + (e.acik ? (' ' + __('(+{0} açık)', [e.acik])) : ''), e.digerKayipSayisi ? el('div', { class: 'kucuk' }, __('+{0} küçük kayıp', [e.digerKayipSayisi])) : ''),
    el('td', { class: 'sag' }, sure(e.durusDk)),
    el('td', { class: 'sag' }, e.mttrDk == null ? '–' : __('{0} dk', [sayi(e.mttrDk)])),
    el('td', { class: 'sag' }, e.mtbfSaat == null ? '–' : __('{0} sa', [sayi(e.mtbfSaat)])),
    el('td', { class: 'sag' }, yuzde(e.kullanilabilirlik, 1)),
    el('td', { class: 'kucuk' }, e.enSikTur ? `${e.enSikTur.ad} (${e.enSikTur.adet})` : '–'),
    el('td', { class: 'kucuk' }, e.bakim.gecikmede
      ? el('span', { class: 'rozet risk-yuksek' }, __('{0} gün gecikmede', [e.bakim.gecikmeGun]))
      : __('Sonraki {0}', [tarihTr(e.bakim.sonrakiPlan)])))));
}

async function yukle() {
  try {
    const yanit = await fetch('/v1/pano', { headers: { Accept: 'application/json' } });
    const veri = await yanit.json();
    if (!yanit.ok) throw new Error(veri.hata || __('Veri alınamadı.'));
    $('hata').classList.add('gizli');
    $('k-adet').textContent = sayi(veri.son24.adet);
    $('k-acik').textContent = sayi(veri.son24.acik);
    $('k-durus').textContent = sure(veri.son24.durusDk);
    if (veri.son7) {
      $('k-adet-not').textContent = __('planlı bakım hariç · son 7 günde {0}', [sayi(veri.son7.adet)]);
      $('k-durus-not').textContent = __('kapanan arızalar · son 7 günde {0}', [sure(veri.son7.durusDk)]);
    }
    $('k-kul').textContent = yuzde(veri.kullanilabilirlik30, 1);
    $('guncel').textContent = __('Güncellendi {0}', [gunSaat(veri.simdi)]);
    akis(veri.akis);
    bulgular(veri.bulgular180);
    kimler(veri.cozenler180);
    pareto(veri.pareto30, veri.kayiplar30);
    ekipman(veri.ekipmanlar30);
  } catch (err) {
    // Bağlantı koptuysa (fetch TypeError) tarayıcının ham iletisi gösterilmez (hata defteri: "bağlantı kopunca ham hata kalmaz")
    $('hata').textContent = err instanceof TypeError
      ? __('Sunucuya ulaşılamadı: bağlantınızı kontrol edin. Pano bir dakika içinde kendiliğinden yeniden denenecek.')
      : __('Veri alınamadı: {0} Bir dakika içinde yeniden denenecek.', [err.message]);
    $('hata').classList.remove('gizli');
  }
}

yukle();
setInterval(yukle, 60_000);

// Gizlilik bağlantısı (Aralık 2026): yalnız canlı demoda (*.ysfdurak.com) görünür; ölçüm de yalnız orada yapılır.
// Kurum kurulumunda görünmez: kurumun çalışanı ölçülmez, aydınlatmayı kurum kendisi yapar.
(() => { const g = document.getElementById('gizlilik-baglanti'); if (g && /(^|\.)ysfdurak\.com$/.test(location.hostname)) g.hidden = false; })();

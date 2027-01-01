// Açılışın bekleme zincirini kısaltır (engelleyen, <head>'de öteki betiklerden önce; ~9 KB, sıkıştırılmış ~4 KB).
//
// Neden (1 Ocak 2027): telefonda yavaş ağda pano ve Tanımlar ilk boyamayı ~4,6 sn'de yapıyordu. <head>'deki altı betik
// (İngilizce katalog, i18n.js, dört ortak çatı dosyası) engelleyen betikti ve sırayla iniyordu: sayfadaki
// <meta http-equiv="Content-Security-Policy"> Chrome'un önden tarayıcısını (preload scanner) kapatır, her betik bir öncekinin
// çalışması bitince istenir; her biri bir gidiş-dönüş (yavaş 4G'de ~600 ms). Türkçede hiç kullanılmayan İngilizce katalog
// (i18n-en.js, sıkıştırılmış 16 KB) da bunlardandı. CSP satırı bilerek duruyor (dosya başka yerden sunulursa korur). Ölçüm: docs/PROJE.md 8j.
// Aynı yol Zimmet, Emanet ve Nabız'da (web/i18n-yukle.js).
//
// 1) İngilizce katalog yalnız İngilizce açılışta iner, `defer` ile: öteki defer betiklerden (i18n.js, app.js/tanimlar.js) önce
//    ve sırayla çalışır, çünkü bu betiğin yazdığı etiket onlardan önce gelir. i18n.js kataloğu her çeviride okur (kat()).
//    Dil kuralı i18n.js ile aynı: ?lang → localStorage "dil" → Türkçe. Dil düğmesi sayfayı yeniden yükler (dilDegistir).
// 2) Defer betikler ilk boyamadan sonra çalışır; İngilizce açılışta index.html ve tanimlar.html'deki hazır Türkçe metinler
//    bir an görünmesin diye burada küçük sözlükle çevrilir (her karenin başında ve ayrıştırma bitince). i18n.js bunları
//    zaten çevrilmiş sayar (katalogdaki metinle aynı).
//    Sözlük katalogla aynı olmalı ve iki sayfanın her hazır metnini kapsamalı (tests/acilis.test.js).
(function () {
  'use strict';
  /* ACILIS_EN başı */
  var ACILIS_EN = {
    "Yıldız Ev & Yaşam deposu · forklift, reach truck, konveyör, sorter ve streç makinesi arızaları": "Yıldız Ev & Yaşam warehouse · forklift, reach truck, conveyor, sorter and stretch wrapper failures",
    "Örnek (sentetik) veri": "Sample (synthetic) data",
    "Yükleniyor…": "Loading…",
    "Tanımlar": "Definitions",
    "Dönem": "Period",
    "Son 24 saat": "Last 24 hours",
    "Son 7 gün": "Last 7 days",
    "Son 30 gün": "Last 30 days",
    "Son 90 gün": "Last 90 days",
    "Tarih aralığı": "Date range",
    "Başlangıç": "Start",
    "Bitiş": "End",
    "Ekipman tipi": "Equipment type",
    "Ekipman": "Equipment",
    "Vardiya": "Shift",
    "Bütün vardiyalar": "All shifts",
    "3. vardiya (00-08)": "Shift 3 (00-08)",
    "1. vardiya (08-16)": "Shift 1 (08-16)",
    "2. vardiya (16-24)": "Shift 2 (16-24)",
    "Süzgeci sıfırla": "Reset filter",
    "Arıza": "Failures",
    "Şu an açık": "Open now",
    "Duruş": "Downtime",
    "süren duruş dahil": "ongoing downtime included",
    "Kullanılabilirlik": "Availability",
    "Açık işler ve dönemin kayıtları": "Open work and records in the period",
    "Dikkat çekenler": "Worth a look",
    "Kurallarla çıkarıldı: tekrarlayan arıza son 30 gün, diğerleri son 180 gün (desen görmek için uzun dönem gerekir). Tip ve ekipman süzgecine uyar.": "Derived by rules: repeat failures from the last 30 days, the others from the last 180 days (patterns need a long period). Follows the type and equipment filter.",
    "Kim çözüyor": "Who fixes it",
    "Ekipman tipine göre onarımların kişilere dağılımı, son 180 gün. Hız sıralaması yapılmaz: zor arıza zaten en deneyimliye gider. Asıl soru: bu tipi kaç kişi düzenli çözebiliyor?": "How repairs are spread across people by equipment type, last 180 days. No speed ranking: hard failures go to the most experienced anyway. The real question: how many people can regularly fix this type?",
    "Süreye göre": "By duration",
    "Adede göre": "By count",
    "Çubuk: türün kendi payı. Çizgi: kümülatif pay; kesik çizgi %80. Hız ve hasar kayıtları ekipmanı durdurmuş sayılmaz, “duruş değil” diye işaretlidir.": "Bar: the type's own share. Line: cumulative share; dashed line 80%. Speed and damage records do not count as stopping the equipment and are marked \"not a stop\".",
    "Tür": "Type",
    "Süre": "Duration",
    "Kendi payı": "Own share",
    "Kümülatif": "Cumulative",
    "Excel'e aktar (CSV, bu süzgeçle)": "Export to Excel (CSV, with this filter)",
    "Sütun başlığına dokun: sıralar. Ekipman koduna dokun: yalnız o ekipman süzülür.": "Tap a column header to sort. Tap an equipment code to filter to it.",
    "Sütunlar ne demek?": "What do the columns mean?",
    "MTTR: arızaların ortalama onarım süresi. MTBF: arızalar arası ortalama çalışma süresi. Yalnız arıza sayılır: küçük duruş, ayar, hız ve kalite kayıpları ayrı gösterilir. Duruşa arıza, ayar, küçük duruş ve başlangıç girer. Planlı bakım arıza sayılmaz. Planlı süre, ekipmanın vardiyalarda kullanıldığı süredir; süren arıza şu ana kadar duruş sayılır.": "MTTR: mean time to repair. MTBF: mean operating time between failures. Only breakdowns count: minor stops, setup, speed and quality losses are shown separately. Downtime includes breakdowns, setup, minor stops and start-up. Planned maintenance is not a failure. Planned time is the time the equipment is in use during shifts; an ongoing failure counts as downtime up to now.",
    "Planlı süre varsayımdır: üretim kaydı olmadığı için her vardiya tam dolu (8 saat) sayılır. MTBF ve kullanılabilirlik bu varsayıma dayanır.": "Planned time is an assumption: with no production data, every shift counts as fully used (8 hours). MTBF and availability rest on this assumption.",
    "Veri sentetiktir.": "Data is synthetic.",
    "Her gün kurallı ve hikâyeli desenlerle üretilir: yaşlanan ekipman sık bozulur, bakımı geciken daha da sık, bir reach truck'ın tekrarlayan sorunu, tek kişiye bağlı bir ekipman. Desenleri bulmak bu panonun işi.": "It is generated every day with rule-based, story-driven patterns: ageing equipment breaks down often, equipment with overdue maintenance even more, one reach truck has a recurring problem, one machine depends on a single person. Finding the patterns is this board's job.",
    "Geliştirici bilgisi": "Developer information",
    "Örnek verinin gelecek saatleri önceden yazılıdır; saati gelmeyen kayıt görünmez.": "The coming hours of the sample data are written in advance; a record stays hidden until its time.",
    "Kaynak kodu:": "Source code:",
    "· PolyForm Shield 1.0.0 ·": "· PolyForm Shield 1.0.0 ·",
    "Gizlilik": "Privacy",
    "Süzgeç": "Filter",
    "Özet göstergeler": "Summary indicators",
    "Pareto ölçüsü": "Pareto measure",
    "6 büyük kayıp": "Six big losses",
    "← Panoya dön": "← Back to dashboard",
    "Ekipman, arıza türü, kişi ve ekipman tipi burada tanımlanır; Nabız ve Nabız Analiz aynı listeyi kullanır. Kod sonradan değişmez, kayıt silinmez: kullanılmayanı pasife al, eski kayıtlar adını göstermeye devam eder.": "Equipment, failure types, people and equipment types are defined here; Nabız and Nabız Analiz use the same list. Codes cannot change later and records are not deleted: make unused ones inactive and old records keep showing their name.",
    "Excel ile": "With Excel",
    "Listeyi Excel'e aktar (CSV), düzenle, \"CSV UTF-8\" olarak kaydedip geri al. Önce dosya denetlenir; uygulamadan hiçbir şey değişmez. Dosyadaki bir satır hatalıysa hiçbiri yazılmaz.": "Export the list to Excel, edit it, save as \"CSV UTF-8\" and import it back. The file is checked first; nothing changes until you apply. If any row is wrong, none is written.",
    "Son değişiklikler": "Recent changes",
    "Tanım listeleri": "Definition lists"
  };
  /* ACILIS_EN sonu */
  var dil = null;
  var q = /[?&]lang=(en|tr)(?:&|$)/.exec(location.search);
  if (q) dil = q[1];
  else try { dil = localStorage.getItem('dil'); } catch (e) { /* depolama kapalı: Türkçe */ }
  if (dil !== 'en') return;
  document.write('<script src="i18n-en.js" defer><\/script>');
  // Gövde henüz yok. Hazır metinler her karenin başında (requestAnimationFrame, boyamadan önce) ve ayrıştırma bitince çevrilir:
  // Chrome uzun gövdeyi ayrıştırma bitmeden de boyayabilir; yalnız readystatechange'i beklemek o karede Türkçe gösteriyordu
  // (Playwright ile ilk karede görüldü). Çeviri tekrar edilebilir: çevrilmiş metin sözlükte anahtar değildir.
  var c = function (v) { return Object.prototype.hasOwnProperty.call(ACILIS_EN, v) && ACILIS_EN[v] ? ACILIS_EN[v] : v; };
  function cevir() {
    document.documentElement.lang = 'en';
    document.querySelectorAll('[data-i18n],[data-i18n-attr]').forEach(function (e) {
      if (e.hasAttribute('data-i18n')) { var t = e.textContent.trim(), y = c(t); if (y !== t) e.textContent = y; }
      (e.getAttribute('data-i18n-attr') || '').split(/\s+/).forEach(function (n) {
        var v = n && e.getAttribute(n); if (v && c(v) !== v) e.setAttribute(n, c(v));
      });
    });
  }
  requestAnimationFrame(function kare() { cevir(); if (document.readyState === 'loading') requestAnimationFrame(kare); });
  document.addEventListener('readystatechange', function son() {
    document.removeEventListener('readystatechange', son);
    cevir();
  });
})();

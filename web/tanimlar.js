// Anonim kullanım ölçümü (yalnız resmî demo) ya da ağ isteği göndermeyen geri bildirim düğmesi: app.js ile aynı kural.
if (location.hostname === 'ariza.ysfdurak.com') {
  (window.olcumKuyruk ||= []).push(['ekran', 'tanimlar']);
  const s = document.createElement('script');
  s.src = 'https://olcum.ysfdurak.com/olcum.js';
  s.defer = true;
  s.dataset.proje = 'ariza';
  document.head.appendChild(s);
} else {
  const g = document.createElement('script');
  g.src = '/geri-bildirim.js';
  g.defer = true;
  document.head.appendChild(g);
}

// Tanımlar ekranı (17 Aralık 2026). Ekipman, arıza türü, kişi, ekipman tipi: ekle, düzelt, pasife al; Excel ile al ve ver.
// Kural sunucuda (src/cekirdek/tanimlar.js); ekran yalnız değişebilen alanları açar. Metin textContent ile yazılır.
'use strict';

const dilDugmesi = document.getElementById('dil');
if (dilDugmesi) {
  dilDugmesi.textContent = window.DIL === 'en' ? 'Türkçe' : 'English';
  dilDugmesi.lang = window.DIL === 'en' ? 'tr' : 'en';
  dilDugmesi.addEventListener('click', () => window.dilDegistir(window.DIL === 'en' ? 'tr' : 'en'));
}

const $ = (id) => document.getElementById(id);
function el(etiket, ozellik = {}, ...cocuklar) {
  const e = document.createElement(etiket);
  for (const [k, v] of Object.entries(ozellik)) {
    if (v == null || v === false) continue;
    if (k === 'class') e.className = v;
    else if (k.startsWith('on')) e.addEventListener(k.slice(2), v);
    else if (k === 'value') e.value = v;
    else if (k === 'checked') e.checked = !!v;
    else e.setAttribute(k, v === true ? '' : String(v));
  }
  const cevir = ozellik.translate === 'no' ? String : (x) => window.__d(String(x));
  for (const c of cocuklar.flat(2)) if (c != null && c !== false) e.append(c instanceof Node ? c : document.createTextNode(cevir(c)));
  return e;
}

const SEKMELER = [
  ['ekipman', __('Ekipman'), 'ekipmanlar'],
  ['tur', __('Arıza türleri'), 'turler'],
  ['kisi', __('Kişiler'), 'kisiler'],
  ['tip', __('Ekipman tipleri'), 'tipler'],
];
const ROL = { operator: __('Operatör'), teknisyen: __('Teknisyen'), sef: __('Mühendislik yöneticisi') };
const UZMANLIK = { mekanik: __('Mekanik'), elektrik: __('Elektrik'), hidrolik: __('Hidrolik'), aku: __('Akü'), sorter: __('Sorter') };
const ONEM = { dusuk: __('Düşük'), orta: __('Orta'), yuksek: __('Yüksek') };

let V = null; // /v1/tanimlar
let acik = null; // düzenlenen kaydın kodu ya da '+' (yeni)
const sekme = () => (SEKMELER.find(([k]) => k === location.hash.slice(1)) ?? SEKMELER[0]);
const anahtar = () => { try { return sessionStorage.getItem('tanim-anahtari') || ''; } catch { return ''; } };
const yazabilir = () => V && (V.duzenleme === 'acik' || (V.duzenleme === 'anahtar' && anahtar()));

function hata(m) { $('hata').textContent = m ? __d(m) : ''; $('hata').classList.toggle('gizli', !m); }

async function api(yol, govde) {
  const r = await fetch(yol, govde === undefined ? { headers: { Accept: 'application/json' } } : {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Accept: 'application/json', ...(anahtar() ? { Authorization: 'Bearer ' + anahtar() } : {}) },
    body: JSON.stringify(govde),
  });
  const g = await r.json().catch(() => ({}));
  if (!r.ok) { const e = new Error(g.hata || __('İstek tamamlanamadı ({0}).', [r.status])); e.kod = g.kod; throw e; }
  return g;
}

async function yukle() {
  try {
    V = await api('/v1/tanimlar');
    hata('');
    ciz();
  } catch (err) { hata(err.message); }
}

function kipCiz() {
  const k = $('kip');
  if (V.duzenleme === 'acik') {
    k.replaceChildren(el('p', { class: 'durum-kutu' }, V.geceSilinir
      ? __('Demo: eklediğin ve değiştirdiğin tanımlar herkese görünür ve bu gece silinir. Örnek ekipmanın yalnız adı değişir ve pasife alınır; örnek veri onu eski hâliyle üretmeye devam eder.')
      : __('Tanımlar herkes tarafından değiştirilebilir.')));
  } else if (V.duzenleme === 'anahtar') {
    const girdi = el('input', { type: 'password', id: 'anahtar', autocomplete: 'off', 'aria-label': __('Yönetici anahtarı'), placeholder: __('Yönetici anahtarı') });
    k.replaceChildren(el('form', { class: 'durum-kutu anahtar', onsubmit: (ev) => { ev.preventDefault(); try { sessionStorage.setItem('tanim-anahtari', girdi.value.trim()); } catch { /* gizli kip */ } ciz(); } },
      anahtar() ? [el('span', {}, __('Yönetici anahtarı girildi; değişiklikler kaydedilir.')), ' ', el('button', { type: 'button', class: 'dugme kucuk', onclick: () => { try { sessionStorage.removeItem('tanim-anahtari'); } catch { /* */ } ciz(); } }, __('Anahtarı unut'))]
        : [el('span', {}, __('Değiştirmek için yönetici anahtarını gir (kurulumdaki TANIM_ANAHTARLARI). Anahtar yalnız bu sekmede tutulur.')), girdi, el('button', { type: 'submit', class: 'dugme kucuk' }, __('Gir'))]));
  } else {
    k.replaceChildren(el('p', { class: 'durum-kutu' }, __('Bu kurulumda tanımlar yalnız okunur. Açmak için yöneticiye TANIM_DUZENLEME ve TANIM_ANAHTARLARI ayarlarını sor.')));
  }
}

function ciz() {
  kipCiz();
  const [tur, , anahtarAd] = sekme();
  $('sekmeler').replaceChildren(...SEKMELER.map(([k, ad, a]) => el('a', { href: `#${k}`, class: 'sekme' + (k === tur ? ' secili' : ''), 'aria-current': k === tur ? 'page' : null },
    ad, ' ', el('small', {}, String(V[a].filter((x) => !x.pasif).length)))));
  listeCiz(tur, V[anahtarAd]);
  $('excel').replaceChildren(
    el('a', { class: 'dugme kucuk', href: `/v1/disa/tanimlar-${tur}.csv${window.DIL === 'en' ? '?lang=en' : ''}`, download: '' }, __('Excel\'e aktar (CSV)')),
    // Salt okunur kurulumda düğme yok; replaceChildren null'ı "null" yazısına çeviriyordu (tur 2, 19 Aralık 2026)
    ...(yazabilir() ? [el('button', { type: 'button', class: 'dugme kucuk', onclick: () => $('dosya').click() }, __('Excel\'den al (CSV)'))] : []),
    el('input', { type: 'file', id: 'dosya', accept: '.csv,text/csv', hidden: true, onchange: (ev) => iceAl(tur, ev.target) }));
  $('iz').replaceChildren(...(V.sonDegisiklikler.length ? V.sonDegisiklikler.map((x) => el('li', {},
    `${gunYaz(x.zaman)} ${x.zaman.slice(11, 16)} · `, x.islem === 'ekle' ? __('eklendi') : __('düzeltildi'), ` · ${x.kod}`))
    : [el('li', { class: 'soluk' }, __('Henüz değişiklik yok.'))]));
}

// Gün.ay İngilizcede ay adıyla ("17 Dec"): "09.01" ve "09/01" ABD'li okura 1 Eylül'dür. yil: yıl da yazılır.
const GUN_EN = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' });
const gunYaz = (g, yil = false) => (window.DIL === 'en' ? `${GUN_EN.format(new Date(`${g.slice(0, 10)}T12:00:00Z`))}${yil ? ` ${g.slice(0, 4)}` : ''}` : `${g.slice(8, 10)}.${g.slice(5, 7)}${yil ? `.${g.slice(0, 4)}` : ''}`);
const tipAd = (kod) => __d(V.tipler.find((t) => t.kod === kod)?.ad ?? kod);
function ozet(tur, x) {
  if (tur === 'ekipman') return [tipAd(x.tip), __d(x.bolge ?? ''), x.devreye ? __('devreye {0}', [gunYaz(x.devreye, true)]) : ''];
  if (tur === 'tur') return [tipAd(x.tip), __d(V.secenekler.kayiplar.find((k) => k.kod === x.kayip)?.ad ?? x.kayip), UZMANLIK[x.uzmanlik] ?? x.uzmanlik, ONEM[x.onem] ?? x.onem, x.operator ? __('operatör giderir') : ''];
  if (tur === 'kisi') return [ROL[x.rol] ?? x.rol, __('{0}. vardiya', [x.vardiya]), Object.keys(x.uzmanlik ?? {}).map((k) => UZMANLIK[k] ?? k).join(', '), x.ayrilis ? __('ayrılış {0}', [gunYaz(x.ayrilis, true)]) : ''];
  return [__('{0} gün bakım', [x.bakimGun]), __('vardiya {0}', [x.vardiyalar.join(', ')]), __('saatte {0} {1}', [x.idealHiz.toLocaleString('tr-TR'), __d(x.birim)]), __('önek {0}', [x.onek])];
}

function listeCiz(tur, liste) {
  const kart = $('liste-kart');
  const ara = el('input', { type: 'search', class: 'ara', placeholder: __('Kod ya da adla ara'), 'aria-label': __('Kod ya da adla ara'), value: kart.dataset.ara ?? '' });
  const pasifGoster = el('input', { type: 'checkbox', id: 'pasif-goster', checked: kart.dataset.pasif === '1' });
  const ul = el('ul', { class: 'tanim-liste' });
  const doldur = () => {
    kart.dataset.ara = ara.value; kart.dataset.pasif = pasifGoster.checked ? '1' : '0';
    const q = ara.value.trim().toLocaleLowerCase('tr-TR');
    const l = liste.filter((x) => (pasifGoster.checked || !x.pasif || x.kod === acik) && (!q || `${x.kod} ${__d(x.ad)}`.toLocaleLowerCase('tr-TR').includes(q)));
    ul.replaceChildren(...(acik === '+' ? [el('li', { class: 'tanim-satir acik' }, form(tur, null))] : []),
      ...l.map((x) => el('li', { class: 'tanim-satir' + (x.pasif ? ' pasif' : '') + (acik === x.kod ? ' acik' : '') },
        el('div', { class: 'tanim-ust' },
          el('strong', { translate: 'no' }, x.kod), ' ', el('span', {}, __d(x.ad)), ' ',
          x.pasif ? el('span', { class: 'rozet' }, __('Pasif')) : null,
          !x.yerlesik ? el('span', { class: 'rozet eklenen' }, __('Eklendi')) : null,
          yazabilir() && acik !== x.kod ? el('button', { type: 'button', class: 'dugme kucuk sag', onclick: () => { acik = x.kod; listeCiz(tur, liste); } }, __('Düzenle')) : null),
        el('div', { class: 'tanim-alt soluk' }, ozet(tur, x).filter(Boolean).join(' · ')),
        acik === x.kod ? form(tur, x) : null)),
      ...(l.length ? [] : [el('li', { class: 'soluk' }, liste.length ? __('Aramaya uyan kayıt yok.') : __('Henüz kayıt yok. "Yeni ekle" ile başla.'))]));
  };
  ara.addEventListener('input', doldur);
  pasifGoster.addEventListener('change', doldur);
  kart.replaceChildren(
    el('div', { class: 'liste-ust' }, ara, el('label', { class: 'onay', for: 'pasif-goster' }, pasifGoster, ' ', __('Pasifleri göster ({0})', [liste.filter((x) => x.pasif).length])),
      yazabilir() && acik !== '+' ? el('button', { type: 'button', class: 'dugme birincil', onclick: () => { acik = '+'; listeCiz(tur, liste); kart.querySelector('form input, form select')?.focus(); } }, __('Yeni ekle')) : null),
    ul);
  doldur();
}

/** Düzenleme formu: yeni kayıtta bütün alanlar; var olanda kod ve tip kilitli, örnek kayıtta (demo) yalnız ad ve pasif. */
function form(tur, x) {
  const yeni = !x;
  const kilit = !!x?.kilitli;
  const alanlar = [];
  const alan = (ad, etiket, girdi, not = null) => { girdi.name = ad; girdi.id = `a-${ad}`; alanlar.push(el('div', { class: 'alan' }, el('label', { for: girdi.id }, etiket), girdi, not ? el('small', { class: 'soluk' }, not) : null)); return girdi; };
  const metin = (ad, etiket, deger, o = {}) => alan(ad, etiket, el('input', { type: 'text', value: deger ?? '', maxlength: 60, ...o }), o.not);
  const sec = (ad, etiket, deger, secenekler, o = {}) => alan(ad, etiket, el('select', o, ...secenekler.map(([k, a]) => el('option', { value: k, selected: k === deger }, a))));
  const tipler = V.tipler.map((t) => [t.kod, __d(t.ad)]);

  metin('kod', __('Kod'), x?.kod, { disabled: !yeni, required: true, autocapitalize: 'characters', not: yeni ? { tip: __('küçük harf, örnek: transpalet'), ekipman: __('örnek: TP-01'), tur: __('örnek: TP-TKR'), kisi: __('örnek: K-AYILMAZ') }[tur] + ' · ' + __('sonradan değişmez') : null });
  metin('ad', __('Ad'), x ? __d(x.ad) : '', { required: true });
  if (tur === 'ekipman') {
    sec('tip', __('Tip'), x?.tip, tipler, { disabled: !yeni });
    const bolgeler = [...new Set(V.ekipmanlar.map((e) => __d(e.bolge ?? '')).filter(Boolean))];
    metin('bolge', __('Bölge'), x ? __d(x.bolge ?? '') : '', { list: 'bolgeler', disabled: kilit, required: true });
    alanlar.push(el('datalist', { id: 'bolgeler' }, ...bolgeler.map((b) => el('option', { value: b }))));
    alan('devreye', __('Devreye alma'), el('input', { type: 'date', value: x?.devreye ?? '', disabled: kilit, max: new Date().toISOString().slice(0, 10) }));
  } else if (tur === 'tur') {
    sec('tip', __('Tip'), x?.tip, tipler, { disabled: !yeni });
    sec('kayip', __('Kayıp'), x?.kayip, V.secenekler.kayiplar.map((k) => [k.kod, __d(k.ad)]), { disabled: !yeni });
    sec('uzmanlik', __('Gereken uzmanlık'), x?.uzmanlik, Object.entries(UZMANLIK), { disabled: kilit });
    sec('onem', __('Önem'), x?.onem ?? 'orta', Object.entries(ONEM), { disabled: kilit });
    alanlar.push(el('label', { class: 'onay' }, el('input', { type: 'checkbox', name: 'operator', checked: x?.operator, disabled: kilit }), ' ', __('Operatör kendisi giderir (teknisyen çağrılmaz)')));
  } else if (tur === 'kisi') {
    const rol = sec('rol', __('Rol'), x?.rol ?? 'operator', Object.entries(ROL), { disabled: kilit });
    sec('vardiya', __('Vardiya'), String(x?.vardiya ?? 1), [['1', '1'], ['2', '2'], ['3', '3']], { disabled: kilit });
    const uz = el('fieldset', { class: 'uzmanlik', hidden: rol.value !== 'teknisyen' }, el('legend', {}, __('Uzmanlık (0–1; boş: yok)')),
      ...Object.entries(UZMANLIK).map(([k, a]) => el('label', {}, a, ' ', el('input', { type: 'number', name: `uz-${k}`, min: 0.1, max: 1, step: 0.1, value: x?.uzmanlik?.[k] ?? '', disabled: kilit, inputmode: 'decimal' }))));
    rol.addEventListener('change', () => { uz.hidden = rol.value !== 'teknisyen'; });
    alanlar.push(uz);
    // Ayrılış tarihi (18 Aralık 2026): sonraki günlerde başlayan kayıtta bildiren/çözen olamaz; boş bırakılırsa silinir
    alan('ayrilis', __('Ayrılış tarihi'), el('input', { type: 'date', value: x?.ayrilis ?? '', disabled: kilit }), __('Bu tarihten sonraki kayıtlarda bildiren ya da çözen olamaz; önceki günler girilebilir.'));
  } else {
    if (yeni) metin('onek', __('Önek'), '', { maxlength: 3, required: true, not: __('2–3 büyük harf; planlı bakım kodu: ÖNEK-PLN') });
    alan('bakimGun', __('Bakım aralığı (gün)'), el('input', { type: 'number', min: 1, max: 365, value: x?.bakimGun ?? 30, disabled: kilit, inputmode: 'numeric' }));
    alanlar.push(el('fieldset', { class: 'vardiyalar' }, el('legend', {}, __('Çalıştığı vardiyalar')),
      ...[1, 2, 3].map((v) => el('label', { class: 'onay' }, el('input', { type: 'checkbox', name: `v-${v}`, checked: !x || x.vardiyalar.includes(v), disabled: kilit }), ` ${v}`))));
    alan('idealHiz', __('İdeal hız (saatte iş)'), el('input', { type: 'number', min: 1, max: 100000, value: x?.idealHiz ?? '', disabled: kilit, inputmode: 'numeric', required: true }), __('OEE performansının paydası: en iyi koşulda saatte kaç iş'));
    metin('birim', __('İş birimi'), x ? __d(x.birim) : '', { disabled: kilit, required: true, placeholder: __('ör. palet, koli') });
  }
  if (!yeni && tur !== 'tip') alanlar.push(el('label', { class: 'onay' }, el('input', { type: 'checkbox', name: 'pasif', checked: x.pasif }), ' ',
    __('Pasif (yeni kayıtta seçilmez; eski kayıtlar adını gösterir)')));
  const ileti = el('p', { class: 'form-ileti', role: 'status' });
  const f = el('form', { class: 'tanim-form', novalidate: true },
    kilit ? el('p', { class: 'soluk' }, __('Örnek kayıt: demoda yalnız adı değişir ve pasife alınır.')) : null,
    ...alanlar,
    el('div', { class: 'dugmeler' }, el('button', { type: 'submit', class: 'dugme birincil' }, yeni ? __('Ekle') : __('Kaydet')),
      el('button', { type: 'button', class: 'dugme', onclick: () => { acik = null; ciz(); } }, __('Vazgeç'))), ileti);
  f.addEventListener('submit', async (ev) => {
    ev.preventDefault();
    const d = new FormData(f);
    const g = { kod: yeni ? String(d.get('kod') ?? '').trim() : x.kod };
    for (const a of ['ad', 'tip', 'bolge', 'devreye', 'kayip', 'uzmanlik', 'onem', 'rol', 'vardiya', 'onek', 'bakimGun', 'idealHiz', 'birim']) {
      const el2 = f.elements.namedItem(a);
      if (el2 && !el2.disabled && d.get(a) != null && d.get(a) !== '') g[a] = String(d.get(a));
    }
    if (g.ad && !yeni && g.ad === __d(x.ad)) g.ad = x.ad; // çevrilmiş adı geri yazma
    if (tur === 'tur' && !kilit) g.operator = d.get('operator') === 'on';
    if (tur === 'kisi' && !kilit) g.ayrilis = String(d.get('ayrilis') ?? '');
    if (tur === 'kisi' && !kilit) g.uzmanlik = Object.fromEntries(Object.keys(UZMANLIK).map((k) => [k, Number(String(d.get(`uz-${k}`) ?? '').replace(',', '.'))]).filter(([, v]) => v > 0));
    if (tur === 'tip' && !kilit) g.vardiyalar = [1, 2, 3].filter((v) => d.get(`v-${v}`) === 'on');
    if (tur === 'tip' && g.onek) g.onek = g.onek.toUpperCase();
    if (tur !== 'tip' && !yeni) g.pasif = d.get('pasif') === 'on';
    // Kaydedilirken ikinci basış ikinci istek göndermez (art arda 10 basış 1 ekleme + 9 düzeltme izi bırakıyordu)
    const gonder = f.querySelector('button[type=submit]');
    if (gonder.disabled) return;
    gonder.disabled = true;
    ileti.textContent = __('Kaydediliyor…');
    try {
      await api(`/v1/tanimlar/${tur}`, yeni ? { kayit: g, yeni: true } : { kayit: g });
      acik = null;
      await yukle();
      const satir = [...document.querySelectorAll('.tanim-satir strong')].find((s) => s.textContent === g.kod);
      satir?.closest('li')?.classList.add('yeni-kaydedildi');
      satir?.scrollIntoView({ block: 'nearest' });
    } catch (err) {
      gonder.disabled = false;
      ileti.textContent = __d(err.message);
      const alanAdi = String(err.kod ?? '').startsWith('alan:') ? err.kod.slice(5) : null;
      f.elements.namedItem(alanAdi)?.focus?.();
    }
  });
  return f;
}

/** Dosya okunamadıysa ortak paketin hata kodu → arayüz dilinde ileti. */
const dosyaHatasi = (err) => ({
  bos: __('Dosya boş.'), xlsx: __('Bu bir Excel çalışma kitabı (.xlsx). Excel\'de "CSV UTF-8" olarak kaydedip onu seç.'),
  xls: __('Eski Excel dosyası (.xls) okunmuyor. Excel\'de "CSV UTF-8" olarak kaydedip onu seç.'),
  'metin-degil': __('Dosya CSV değil ya da bozuk.'), kodlama: __('Dosya CSV değil ya da bozuk.'),
}[err.kod] ?? err.message);

async function iceAl(tur, girdi) {
  const dosya = girdi.files?.[0];
  girdi.value = '';
  if (!dosya) return;
  const sonuc = $('ice-sonuc');
  if (dosya.size > 120 * 1024) { sonuc.replaceChildren(el('p', { class: 'hata' }, __('Dosya çok büyük (en çok 120 KB).'))); return; }
  // Bayt olarak okunur; Türkçe Excel'in Windows-1254 CSV'sini ortak paket çözer (File.text() "Ayşe"yi bozuyordu).
  let csv;
  try {
    const { metinCoz } = await import('./ice-aktarma.js');
    csv = metinCoz(new Uint8Array(await dosya.arrayBuffer())).metin;
  } catch (err) { sonuc.replaceChildren(el('p', { class: 'hata', role: 'alert' }, dosyaHatasi(err))); return; }
  try {
    const d = await api(`/v1/tanimlar/${tur}/ice`, { csv, dene: true });
    sonuc.replaceChildren(el('div', { class: 'durum-kutu', role: 'status' },
      el('p', {}, __('{0}: {1} kayıt okundu · {2} yeni · {3} düzeltme. Uygularsan bu kayıtlar yazılır; dosyada olmayanlar değişmez.', [dosya.name, d.kayit, d.ekle, d.duzelt])),
      el('div', { class: 'dugmeler' },
        el('button', { type: 'button', class: 'dugme birincil', onclick: async () => {
          try { const r = await api(`/v1/tanimlar/${tur}/ice`, { csv }); sonuc.replaceChildren(el('p', { role: 'status' }, __('{0} kayıt yazıldı.', [r.yazilan]))); await yukle(); }
          catch (err) { sonuc.replaceChildren(el('p', { class: 'hata', role: 'alert' }, __d(err.message))); }
        } }, __('Uygula')),
        el('button', { type: 'button', class: 'dugme', onclick: () => sonuc.replaceChildren() }, __('Vazgeç')))));
  } catch (err) {
    sonuc.replaceChildren(el('div', { class: 'hata', role: 'alert' }, el('p', {}, __('Dosyada hata var, hiçbir şey değişmedi:')), el('p', {}, __d(err.message))));
  }
}

window.addEventListener('hashchange', () => { acik = null; $('ice-sonuc').replaceChildren(); if (V) ciz(); });
yukle();

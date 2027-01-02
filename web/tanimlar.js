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
  ['takvim', __('Vardiya'), null],
  ['toplu', __('Geçmiş ve üretim'), null],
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

/** 200 durumuyla JSON olmayan yanıt: araya ağın giriş ya da vekil sayfası girmiştir, kayıt yapılmamıştır. */
const yanitOku = (r) => r.json().catch(() => { if (r.ok) throw new Error(__('Sunucudan beklenmeyen bir yanıt geldi, kaydedilmemiş olabilir: araya ağın giriş sayfası girmiş olabilir. Sayfayı yenileyip kontrol et.')); return {}; });
// Anonim ölçüm (1 Ocak 2027): yalnız işlemin adı gider. olcumKuyruk yalnız resmî demo adresinde vardır, kurumda hiçbir şey yapmaz.
const olcumIslem = (ad) => { if (window.olcumKuyruk) window.olcumKuyruk.push(['olay', ad]); };
async function api(yol, govde) {
  const r = await fetch(yol, govde === undefined ? { headers: { Accept: 'application/json' } } : {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Accept: 'application/json', ...(anahtar() ? { Authorization: 'Bearer ' + anahtar() } : {}) },
    body: JSON.stringify(govde),
  });
  const g = await yanitOku(r);
  if (!r.ok) { const e = new Error(g.hata || __('İstek tamamlanamadı ({0}).', [r.status])); e.kod = g.kod; e.satirSorunlari = g.satirSorunlari; throw e; }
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
    ad, a ? [' ', el('small', {}, String(V[a].filter((x) => !x.pasif).length))] : null)));
  // Vardiya ve toplu giriş liste değildir: kendi kartları vardır
  const ozel = tur === 'takvim' ? takvimCiz : tur === 'toplu' ? topluCiz : null;
  for (const [id, gizli] of [['liste-kart', !!ozel], ['excel-kart', !!ozel], ['ozel-kart', !ozel]]) $(id).classList.toggle('gizli', gizli);
  if (ozel) ozel($('ozel-kart'));
  else listeCiz(tur, V[anahtarAd]);
  if (ozel) return izCiz();
  $('excel').replaceChildren(
    el('a', { class: 'dugme kucuk', href: `/v1/disa/tanimlar-${tur}.csv${window.DIL === 'en' ? '?lang=en' : ''}`, download: '' }, __('Excel\'e aktar (CSV)')),
    // Salt okunur kurulumda düğme yok; replaceChildren null'ı "null" yazısına çeviriyordu (tur 2, 19 Aralık 2026)
    ...(yazabilir() ? [el('button', { type: 'button', class: 'dugme kucuk', onclick: () => $('dosya').click() }, __('Excel\'den al (CSV)'))] : []),
    el('input', { type: 'file', id: 'dosya', accept: '.csv,text/csv', hidden: true, onchange: (ev) => iceAl(tur, ev.target) }));
  izCiz();
}

function izCiz() {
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
    const q = ara.value;
    const l = liste.filter((x) => (pasifGoster.checked || !x.pasif || x.kod === acik) && OrtakMetin.ara(q, x.kod, __d(x.ad)));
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
    alan('devreye', __('Devreye alma'), el('input', { type: 'date', value: x?.devreye ?? '', disabled: kilit, max: OrtakSaat.kurulumGunu() }));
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
  // Form açılırkenki değerler: düzenlemede yalnız değişen alan gönderilir. Bütün alanlar gidince iki sekmeden (ya da iki yöneticiden)
  // ikinci kayıt, birincinin değiştirdiği adı sessizce eski hâline döndürüyordu (1 Ocak 2027).
  const ilk = new FormData(f);
  const degisti = (...adlar) => yeni || adlar.some((a) => (ilk.get(a) ?? '') !== (new FormData(f).get(a) ?? ''));
  f.addEventListener('submit', async (ev) => {
    ev.preventDefault();
    const d = new FormData(f);
    const g = { kod: yeni ? String(d.get('kod') ?? '').trim() : x.kod };
    for (const a of ['ad', 'tip', 'bolge', 'devreye', 'kayip', 'uzmanlik', 'onem', 'rol', 'vardiya', 'onek', 'bakimGun', 'idealHiz', 'birim']) {
      const el2 = f.elements.namedItem(a);
      if (!el2 || el2.disabled || !degisti(a)) continue;
      const deger = String(d.get(a) ?? '').trim();
      if (deger) g[a] = deger;
      else if (!yeni) { ileti.textContent = __('{0} boş bırakılamaz.', [f.querySelector(`label[for="a-${a}"]`)?.textContent ?? a]); el2.focus(); return; }
    }
    if (tur === 'tur' && !kilit && degisti('operator')) g.operator = d.get('operator') === 'on';
    if (tur === 'kisi' && !kilit && degisti('ayrilis')) g.ayrilis = String(d.get('ayrilis') ?? '');
    if (tur === 'kisi' && !kilit && degisti(...Object.keys(UZMANLIK).map((k) => `uz-${k}`))) g.uzmanlik = Object.fromEntries(Object.keys(UZMANLIK).map((k) => [k, Number(String(d.get(`uz-${k}`) ?? '').replace(',', '.'))]).filter(([, v]) => v > 0));
    if (tur === 'tip' && !kilit && degisti('v-1', 'v-2', 'v-3')) g.vardiyalar = [1, 2, 3].filter((v) => d.get(`v-${v}`) === 'on');
    if (tur === 'tip' && g.onek) g.onek = g.onek.toUpperCase();
    if (tur !== 'tip' && !yeni && degisti('pasif')) g.pasif = d.get('pasif') === 'on';
    // Kaydedilirken ikinci basış ikinci istek göndermez (art arda 10 basış 1 ekleme + 9 düzeltme izi bırakıyordu)
    const gonder = f.querySelector('button[type=submit]');
    if (gonder.disabled) return;
    if (Object.keys(g).length === 1) { acik = null; ciz(); return; } // hiçbir alan değişmedi
    gonder.disabled = true;
    ileti.textContent = __('Kaydediliyor…');
    try {
      await api(`/v1/tanimlar/${tur}`, yeni ? { kayit: g, yeni: true } : { kayit: g });
      olcumIslem('islem:tanim_kaydet');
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

/** Okunamayan ya da kuşkulu satırlar: satır numarası ve cümle, arayüz dilinde (sunucu yazma isteğine Türkçe yanıt verir). */
async function satirListesi(l) {
  const { kodMetni } = await import('./ice-aktarma.js');
  return el('ul', {}, ...l.slice(0, 20).map((x) => el('li', {}, __('{0}. satır: {1}', [x.satir, kodMetni(x.neden, window.DIL)]))), l.length > 20 ? el('li', {}, __('… ve {0} satır daha.', [l.length - 20])) : null);
}
async function dosyaHataKutusu(err) {
  if (!err.satirSorunlari?.length) return [el('p', {}, __('Dosyada hata var, hiçbir şey değişmedi:')), ...String(err.message).split('\n').map((x) => el('p', {}, __d(x)))];
  return [el('p', {}, __('Okunamayan satır var, hiçbir şey yazılmadı:')), await satirListesi(err.satirSorunlari)];
}
const belirsizListesi = (o) => el('ul', {}, ...o.belirsizAdlar.slice(0, 20).map((x) => el('li', {}, __('{0}. satır: {1} "{2}" ({3})', [x.satir, __d(x.alan), x.yazilan, x.kodlar.join(', ')]))), o.belirsizAdlar.length > 20 ? el('li', {}, __('… ve {0} satır daha.', [o.belirsizAdlar.length - 20])) : null);
/** Yazıldıktan sonra: yazılmayan satırlar ekranda kalır ve dosyadaki hâliyle indirilir (düzeltilip yeniden alınabilir). */
async function yazildiKutusu(r) {
  if (!r.adsiz) return el('div', { class: 'durum-kutu', role: 'status' }, el('p', {}, __('{0} kayıt yazıldı.', [r.yazilan])));
  const { csvHucre } = await import('./ice-aktarma.js');
  const ayrac = window.DIL === 'en' ? ',' : ';', neden = new Map(r.belirsizAdlar.map((x) => [x.satir, `${__d(x.alan)}: ${x.yazilan} (${x.kodlar.join(' / ')})`]));
  const metin = '\uFEFF' + [[...r.yazilmayan.basliklar, __('Dosya satırı'), __('Yazılmama nedeni')], ...r.yazilmayan.satirlar.map((x) => [...x.hucreler, x.satir, neden.get(x.satir)])].map((l) => l.map((h) => csvHucre(h, { ayrac, dil: window.DIL === 'en' ? 'en' : 'tr' })).join(ayrac)).join('\r\n') + '\r\n';
  return el('div', { class: 'durum-kutu', role: 'status', id: 'yazilmayanlar' }, el('p', {}, __('{0} kayıt yazıldı, {1} satır yazılmadı:', [r.yazilan, r.adsiz])), belirsizListesi(r),
    el('div', { class: 'dugmeler' }, el('a', { class: 'dugme', href: URL.createObjectURL(new Blob([metin], { type: 'text/csv;charset=utf-8' })), download: __('yazilmayan-satirlar.csv') }, __('Yazılmayan satırları indir (CSV)'))));
}
/** Önizlemedeki uyarılar; kuşkulu satır varsa "Uygula" onlar görülerek basılır. */
async function dosyaUyarilari(o) {
  const { uyariMetni } = await import('./ice-aktarma.js');
  return [...(o.kisaSatir ? [el('p', { class: 'aciklama' }, __('{0} satırın yazılmamış son hücreleri boş sayıldı.', [o.kisaSatir]))] : []),
    ...(o.korunan ? [el('p', { class: 'aciklama' }, __('{0} satırda hatalı adet ya da planlı süre dosyada yok: kayıtlı değer korunur.', [o.korunan]))] : []),
    ...(o.yakinAdlar ?? []).slice(0, 20).map((x) => el('p', {}, el('strong', {}, __('Uyarı:')), ' ', x.sayi > 1 ? __('{0}. satır ve {5} satır daha: {1} "{2}", kayıtlı "{3}" ({4}) sayıldı; değilse kodunu yaz.', [x.satir, __d(x.alan), x.yazilan, x.eslesen, x.kod, x.sayi - 1]) : __('{0}. satır: {1} "{2}", kayıtlı "{3}" ({4}) sayıldı; değilse kodunu yaz.', [x.satir, __d(x.alan), x.yazilan, x.eslesen, x.kod]))),
    ...(o.yakinAdlar?.length > 20 ? [el('p', {}, __('… ve {0} satır daha.', [o.yakinAdlar.length - 20]))] : []),
    ...(o.esadli ?? []).map((x) => (x.tarihsiz ? el('p', {}, el('strong', {}, __('Uyarı:')), ' ', __('{0} kayıt {1} ({2}) adına yazılacak: aynı adlı pasif kişinin ayrılış tarihi yazılı değil; çalışan kişi seçildi.', [x.sayi, x.ad, x.kod])) : el('p', { class: 'aciklama' }, __('{0} kayıt {1} ({2}) adına yazılacak: aynı adlı öteki kişi o tarihte ayrılmıştı.', [x.sayi, x.ad, x.kod])))),
    ...(o.adsiz ? [el('p', {}, el('strong', {}, __('Uyarı:')), ' ', __('{0} satır yazılmayacak: ad birden çok kayda uyuyor, kodunu yaz.', [o.adsiz])),
      belirsizListesi(o)] : []),
    ...(o.uyariKodlari ?? []).map((u) => el('p', {}, el('strong', {}, __('Uyarı:')), ' ', uyariMetni(u, window.DIL))),
    ...(o.kuskulu?.length ? [el('p', {}, el('strong', {}, __('Uyarı:')), ' ', __('Kuşkulu okunan satırlar var. Doğruysa uygula; değilse dosyayı düzelt.')), await satirListesi(o.kuskulu)] : [])];
}

async function iceAl(tur, girdi) {
  const dosya = girdi.files?.[0];
  girdi.value = '';
  if (!dosya) return;
  const sonuc = $('ice-sonuc');
  const kb = V.duzenleme === 'acik' ? 120 : 3500; // sunucu sınırı: demoda 128 KB, kurumda 4 MB
  if (dosya.size > kb * 1024) { sonuc.replaceChildren(el('p', { class: 'hata' }, __('Dosya çok büyük (en çok {0} KB).', [kb]))); return; }
  // Bayt olarak okunur; Türkçe Excel'in Windows-1254 CSV'sini ortak paket çözer (File.text() "Ayşe"yi bozuyordu).
  let csv;
  try {
    const { metinCoz } = await import('./ice-aktarma.js');
    csv = metinCoz(new Uint8Array(await dosya.arrayBuffer())).metin;
  } catch (err) { sonuc.replaceChildren(el('p', { class: 'hata', role: 'alert' }, dosyaHatasi(err))); return; }
  try {
    const d = await api(`/v1/tanimlar/${tur}/ice`, { csv, dene: true });
    sonuc.replaceChildren(el('div', { class: 'durum-kutu', role: 'status' },
      el('p', {}, __('{0}: {1} kayıt okundu · {2} yeni · {3} düzeltme. Uygularsan bu kayıtlar yazılır; dosyada olmayanlar değişmez.', [dosya.name, d.kayit, d.ekle, d.duzelt])), ...await dosyaUyarilari(d),
      el('div', { class: 'dugmeler' },
        el('button', { type: 'button', class: 'dugme birincil', onclick: async () => {
          try { const r = await api(`/v1/tanimlar/${tur}/ice`, { csv, onay: !!d.kuskulu?.length }); olcumIslem('islem:tanim_ice-al'); sonuc.replaceChildren(el('p', { role: 'status' }, __('{0} kayıt yazıldı.', [r.yazilan]))); await yukle(); }
          catch (err) { sonuc.replaceChildren(el('p', { class: 'hata', role: 'alert' }, __d(err.message))); }
        } }, __('Uygula')),
        el('button', { type: 'button', class: 'dugme', onclick: () => sonuc.replaceChildren() }, __('Vazgeç')))));
  } catch (err) {
    sonuc.replaceChildren(el('div', { class: 'hata', role: 'alert' }, ...await dosyaHataKutusu(err)));
  }
}

// --- Vardiya takvimi (24 Aralık 2026) ----------------------------------------------------------------------------------
const GUNLER = [[1, __('Pzt')], [2, __('Sal')], [3, __('Çar')], [4, __('Per')], [5, __('Cum')], [6, __('Cmt')], [0, __('Paz')]];
function takvimCiz(kart) {
  const t = V.takvim, demo = V.ornekVeri, kilit = demo || !yazabilir();
  const satir = (v, i) => el('div', { class: 'vardiya-satiri' }, el('strong', {}, __('{0}. vardiya', [i + 1])),
    el('input', { type: 'time', name: `bas-${i}`, value: v?.bas ?? '', disabled: kilit, 'aria-label': __('{0}. vardiya başlangıcı', [i + 1]) }), ' – ',
    el('input', { type: 'time', name: `bit-${i}`, value: v?.bit ?? '', disabled: kilit, 'aria-label': __('{0}. vardiya bitişi', [i + 1]) }));
  const ileti = el('p', { class: 'form-ileti', role: 'status' });
  const f = el('form', { class: 'tanim-form', novalidate: true },
    el('fieldset', { class: 'vardiya-saatleri' }, el('legend', {}, __('Vardiya saatleri')), ...[0, 1, 2].map((i) => satir(t.vardiyalar[i], i)),
      el('small', { class: 'soluk' }, __('Kullanmadığın vardiyayı boş bırak (12 saatlik düzende iki vardiya). Gece yarısını aşan vardiya, saatlerinin çoğunun düştüğü güne yazılır: 23:00–07:00 bittiği güne.'))),
    el('fieldset', { class: 'vardiyalar' }, el('legend', {}, __('Çalışılan günler')), ...GUNLER.map(([g, a]) => el('label', { class: 'onay' }, el('input', { type: 'checkbox', name: `g-${g}`, checked: t.calismaGunleri.includes(g), disabled: kilit }), ` ${a}`))),
    el('div', { class: 'alan' }, el('label', { for: 't-tatil' }, __('Tatil ve kapalı günler')),
      el('textarea', { id: 't-tatil', name: 'tatiller', rows: 3, disabled: kilit, placeholder: '01.01.2027 23.04.2027', translate: 'no' }),
      el('small', { class: 'soluk' }, __('Aralarına boşluk koyarak yaz (GG.AA.YYYY). Kapalı günde kontrol beklenmez, planlı süre sayılmaz.'))),
    kilit ? null : el('div', { class: 'dugmeler' }, el('button', { type: 'submit', class: 'dugme birincil' }, __('Kaydet'))), ileti);
  f.elements.namedItem('tatiller').value = t.tatiller.map((g) => `${g.slice(8, 10)}.${g.slice(5, 7)}.${g.slice(0, 4)}`).join(' ');
  const takvimOku = () => {
    const d = new FormData(f), vardiyalar = [];
    for (const i of [0, 1, 2]) { const bas = d.get(`bas-${i}`), bit = d.get(`bit-${i}`); if (bas || bit) vardiyalar.push({ bas, bit }); }
    const tatiller = String(d.get('tatiller')).split(/[\s,;]+/).filter(Boolean).map((x) => { const m = /^(\d{1,2})\.(\d{1,2})\.(\d{4})$/.exec(x); return m ? `${m[3]}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}` : x; });
    return { vardiyalar, calismaGunleri: GUNLER.map(([g]) => g).filter((g) => d.get(`g-${g}`) === 'on'), tatiller };
  };
  const ilk = takvimOku(); // yalnız değişen bölüm gönderilir: başka sekmede eklenen tatil, saat düzeltince silinmesin
  f.addEventListener('submit', async (ev) => {
    ev.preventDefault();
    ileti.textContent = __('Kaydediliyor…');
    try {
      const yeni = takvimOku();
      const r = await api('/v1/tanimlar/takvim', Object.fromEntries(Object.entries(yeni).filter(([a, v]) => JSON.stringify(v) !== JSON.stringify(ilk[a]))));
      V.takvim = r.takvim;
      await yukle();
      const son = $('ozel-kart').querySelector('.form-ileti');
      son.classList.add('tamam');
      son.textContent = __('Kaydedildi. Nabız yeni saatleri en geç bir saat içinde alır.');
    } catch (err) { ileti.textContent = __d(err.message); }
  });
  kart.replaceChildren(el('h3', {}, __('Vardiya ve çalışma günleri')),
    el('p', { class: 'aciklama' }, demo ? __('Demoda vardiya saatleri değişmez: örnek kayıtlar 08-16-24 düzeniyle üretilir. Kurum kurulumunda buradan ayarlanır.')
      : __('Kontrol, arıza, bakım sayacı ve OEE bu saatleri kullanır. Eski kayıtlar yazıldıkları vardiyada kalır; geçmiş günlerin planlı süresi yeni düzene göre hesaplanır.')), f);
}

// --- Geçmiş kayıtlar ve vardiya üretimi (24 Aralık 2026) ----------------------------------------------------------------
const yoneticiAnahtari = () => { try { return sessionStorage.getItem('yonetici-anahtari') || ''; } catch { return ''; } };
async function topluGonder(yol, govde) {
  const r = await fetch(yol, { method: 'POST', headers: { 'Content-Type': 'application/json', Accept: 'application/json', Authorization: `Bearer ${yoneticiAnahtari()}` }, body: JSON.stringify(govde) });
  const g = await yanitOku(r);
  if (!r.ok) throw Object.assign(new Error(r.status === 401 ? __('Anahtar tanınmadı. Kurulumdaki YONETICI_ANAHTARLARI değerini gir.') : g.hata || __('İstek tamamlanamadı ({0}).', [r.status])), { satirSorunlari: g.satirSorunlari });
  return g;
}
function topluCiz(kart) {
  const en = window.DIL === 'en' ? '?lang=en' : '';
  if (V.ornekVeri) {
    kart.replaceChildren(el('h3', {}, __('Geçmiş kayıtlar ve vardiya üretimi')),
      el('p', { class: 'aciklama' }, __('Kurum kurulumunda Excel\'deki eski arızalar ve WMS\'ten alınan iş adetleri buradan alınır. Demoda kapalıdır: gerçek kayıtlar örnek kayıtlarla karışırdı.')),
      el('div', { class: 'dugmeler' }, el('a', { class: 'dugme kucuk', href: `/v1/disa/arizalar.csv${en ? en + '&' : '?'}gun=30`, download: '' }, __('Son 30 günün kayıtlarını indir (CSV)'))));
    return;
  }
  const girdi = el('input', { type: 'password', id: 'y-anahtar', autocomplete: 'off', value: yoneticiAnahtari(), 'aria-label': __('Yönetici anahtarı'), placeholder: 'YONETICI_ANAHTARLARI' });
  girdi.addEventListener('change', () => { try { sessionStorage.setItem('yonetici-anahtari', girdi.value.trim()); } catch { /* gizli kip */ } });
  const blok = (baslik, aciklama, yol, ozet, ...dugmeler) => {
    const sonuc = el('div', {});
    const dosya = el('input', { type: 'file', accept: '.csv,text/csv', hidden: true, onchange: async (ev) => {
      const d = ev.target.files?.[0]; ev.target.value = '';
      if (!d) return;
      const yaz = (sinif, m) => sonuc.replaceChildren(el('div', { class: sinif, role: 'status' }, ...String(m).split('\n').map((x) => el('p', {}, __d(x)))));
      if (d.size > 3500 * 1024) return yaz('hata', __('Dosya çok büyük (en çok {0} KB).', [3500]));
      let csv;
      try { const { metinCoz } = await import('./ice-aktarma.js'); csv = metinCoz(new Uint8Array(await d.arrayBuffer())).metin; } catch (err) { return yaz('hata', dosyaHatasi(err)); }
      try {
        const o = await topluGonder(yol, { csv, dene: true });
        sonuc.replaceChildren(el('div', { class: 'durum-kutu', role: 'status' }, el('p', {}, o.adsiz ? __('Dosyada {0} satır var. ', [o.dosyaSatiri]) : '', ozet(o)), o.adsiz && !o.okunan ? el('p', {}, __('Yazılabilecek satır yok.')) : null, ...await dosyaUyarilari(o), el('div', { class: 'dugmeler' },
          el('button', { type: 'button', class: 'dugme birincil', disabled: !!o.adsiz && !o.okunan, onclick: async (e2) => {
            e2.target.disabled = true;
            try { const r = await topluGonder(yol, { csv, onay: !!o.kuskulu?.length }); sonuc.replaceChildren(await yazildiKutusu(r)); } catch (err) { yaz('hata', err.message); }
          } }, __('Uygula')), el('button', { type: 'button', class: 'dugme', onclick: () => sonuc.replaceChildren() }, __('Vazgeç')))));
      } catch (err) { sonuc.replaceChildren(el('div', { class: 'hata', role: 'alert' }, ...await dosyaHataKutusu(err))); }
    } });
    return el('div', { class: 'toplu-blok' }, el('h3', {}, baslik), el('p', { class: 'aciklama' }, aciklama),
      el('div', { class: 'dugmeler' }, ...dugmeler, el('button', { type: 'button', class: 'dugme kucuk', onclick: () => dosya.click() }, __('Excel\'den al (CSV)')), dosya), sonuc);
  };
  kart.replaceChildren(
    el('div', { class: 'alan' }, el('label', { for: 'y-anahtar' }, __('Yönetici anahtarı')), girdi, el('small', { class: 'soluk' }, __('Kurulumdaki YONETICI_ANAHTARLARI. Yalnız bu sekmede tutulur.'))),
    blok(__('Geçmiş arıza kayıtları'), __('Excel\'de tuttuğun eski arızaları ve bakımları al: ekipman, arıza türü, başlangıç, bitiş zorunlu. Planlı bakım için türe "Planlı bakım" yaz. Aynı dosyayı ikinci kez alırsan var olan kayıtlar atlanır.'), '/v1/arizalar/ice',
      (o) => __('{0} satır okundu · {1} yeni ({2} planlı bakım) · {3} zaten var. İlk gün {4}, son gün {5}.', [o.okunan, o.yeni, o.planliBakim, o.atlanan, o.ilkGun ? gunYaz(o.ilkGun, true) : '–', o.sonGun ? gunYaz(o.sonGun, true) : '–']),
      el('a', { class: 'dugme kucuk', href: `/v1/disa/arizalar.csv${en}`, download: '' }, __('Kayıtları indir (şablon da bu)'))),
    blok(__('Vardiya üretimi (OEE için iş adedi)'), __('WMS\'ten ekipman ve vardiya başına yapılan iş adedini al. Girilmeyen dönemde Nabız OEE yerine kullanılabilirlik gösterir. Aynı vardiya yeniden gelirse yeni sayı geçerlidir.'), '/v1/uretim/ice',
      (o) => __('{0} satır okundu · {1} ekipman. Uygularsan yazılır.', [o.okunan, o.ekipman]),
      el('a', { class: 'dugme kucuk', href: `/v1/disa/uretim-sablonu.csv${en}`, download: '' }, __('Şablonu indir'))));
}

window.addEventListener('hashchange', () => { acik = null; $('ice-sonuc').replaceChildren(); if (V) ciz(); });
yukle();

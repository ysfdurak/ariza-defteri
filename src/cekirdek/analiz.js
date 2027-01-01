// Analiz: kayıtlardan TPM göstergeleri. Saf fonksiyonlar (veritabanı yok), web, MCP ve testler aynı kodu çağırır.
//
//   MTTR (ortalama onarım süresi)       = arızaların toplam onarım süresi / biten arıza sayısı
//   MTBF (arızalar arası ortalama süre) = (planlı çalışma süresi - duruş) / arıza sayısı
//   Kullanılabilirlik                   = (planlı çalışma süresi - duruş) / planlı çalışma süresi
// "Arıza" yalnız kayip = 'ariza' olan kayıttır (EN 13306: gereken işlevi yerine getirme yeteneğinin sona ermesi;
// IEC 60050-192 de MTBF/MTTR'yi arıza üzerinden tanımlar). Küçük duruş, ayar ve başlangıç kayıpları
// duruştur (kullanılabilirliği düşürür, MTBF'nin payını azaltır) ama arıza sayısına girmez; hız ve kalite kayıpları
// duruş da değildir (OEE'nin performans ve kalite oranındadır). Planlı bakım planlı süreden düşülür.
// Planlı çalışma süresi /v1/uretim'in planli_dk'sıdır (vardiyadaki kullanım) ve simdi'de biter; süren arıza simdi'ye
// kadar duruş sayılır, MTTR'ye girmez. Önceden vardiya × 8 saat alınıyor, süren arıza hiç sayılmıyordu (Aralık 2026).
// Önceden kayıp türü ayrılmıyordu: 90 günlük veride 19 arızaya 41 küçük duruş eklenince MTBF üçte birine iniyordu
// (FL-03: 2.147 sa olması gereken MTBF 716 sa görünüyordu). Kıyas ve kaynaklar: docs/KIYAS.md.
import '../../server/i18n.js';
import { ARIZA_TURLERI, DURUS_KAYIPLARI, EKIPMANLAR, KAYIPLAR, KISILER, TIPLER, VARDIYALAR, ekipmanBul, kisiBul, planliKod, turBul } from './katalog.js';
import { TAKVIM, araliktakiVardiyalar, oncekiGundenBaslar, vardiyaBasi, vardiyaSonu } from './vardiya.js';
import { bakimGorunumu, kullanimDk } from './uretici.js';
import { GUN_MS, anMs, gunEkle, gunTr, haftaGunu, isoTr, istanbulGunu } from './zaman.js';

const yuvarla = (x, b = 1) => (x == null || !Number.isFinite(x) ? null : Math.round(x * 10 ** b) / 10 ** b);
const kapali = (k) => k.bitis != null;
const kayipMi = (k) => k.kayip !== 'planli';

/** Oran üç haneye yuvarlanır; kayıp varken 1 (%100,0) yazılmaz: 15 dk duran ekipman "hiç durmadı" görünüyordu. */
export const oranYuvarla = (x, kayipVar) => (x == null ? null : Math.min(kayipVar ? 0.999 : 1, yuvarla(x, 3)));

/**
 * Aynı ekipmanda aynı türden çakışan kayıtlar tek arıza sayılır (18 Aralık 2026). Arıza Defteri ikinci açık kaydı
 * reddetmez (Nabız 4xx'i kalıcı hata sayar, kapatma kuyruğu takılırdı), uyarıyla kabul eder; göstergeler ise onu
 * çift saymaz: aynı RT-HID iki kez bildirilince arıza sayısı 2, MTBF yarı oluyordu. Kural: önceki kayıt (ya da küme)
 * kapanmadan başlayan aynı ekipman + aynı tür kaydı ona katılır; küme ilk başlangıçtan son bitişe kadar sürer, biri
 * açıksa küme açıktır, çözen ve işlem en son biten kayıttan gelir. Planlı bakım birleştirilmez.
 * Birleşmeyen kayıt aynı nesne olarak döner (açık iş listesi için; dönem hesapları aynı kuralı kumeAkisi ile akıştan uygular); sıra korunur. İdempotenttir.
 * @returns {object[]} birleşen kümenin temsilcisinde birlesen: [katılan kimlikler]
 */
export function cakisanlariBirlestir(kayitlar) {
  const sirali = kayitlar.filter(kayipMi).sort((a, b) => a.baslangic - b.baslangic || String(a.id).localeCompare(String(b.id)));
  const son = new Map(); // ekipman|tür → { bas, bit (null: açık), uyeler }
  const kumeler = new Map(); // baş kayıt → küme
  const katilan = new Set();
  for (const k of sirali) {
    const a = `${k.ekipman}|${k.tur}`;
    const c = son.get(a);
    if (c && (c.bit == null || k.baslangic < c.bit)) {
      c.uyeler.push(k);
      c.bit = c.bit == null || k.bitis == null ? null : Math.max(c.bit, k.bitis);
      katilan.add(k);
      continue;
    }
    const yeni = { bas: k.baslangic, bit: k.bitis ?? null, uyeler: [k] };
    son.set(a, yeni);
    kumeler.set(k, yeni);
  }
  if (!katilan.size) return kayitlar;
  const sonuc = [];
  for (const k of kayitlar) {
    if (katilan.has(k)) continue;
    const c = kumeler.get(k);
    if (!c || c.uyeler.length === 1) { sonuc.push(k); continue; }
    const enSon = c.bit == null ? null : c.uyeler.reduce((x, y) => (y.bitis > x.bitis ? y : x));
    sonuc.push({
      ...k, bitis: c.bit, sure_dk: c.bit == null ? null : Math.max(1, Math.round((c.bit - c.bas) / 60_000)),
      cozen: enSon ? enSon.cozen : null, islem: enSon ? enSon.islem : null, birlesen: c.uyeler.slice(1).map((x) => x.id),
    });
  }
  return sonuc;
}

/** Kayıt [bas, ...) dönemine değiyor mu: içinde başlamış, önceden başlayıp dönemde bitmiş ya da hâlâ süren. */
export const donemeDeger = (k, bas) => k.baslangic >= bas || !kapali(k) || k.bitis > bas;

/**
 * Akış hesabı (27 Aralık 2026, ikinci tur): göstergeler kayıt dizisinden değil, (ekipman, başlangıç, kayıt no) sırasıyla TEK TEK
 * gelen satırlardan çıkar. Bütün satırları diziye alan hesap 256 MB'lık kapta 100.000 kayıtta süreci düşürüyordu; burada yalnız
 * sayaçlar ve o anda süren arızalar bellekte durur. Veritabanı satırları bu sırayla verir (store.js kayitAkisi); dizi alan eski
 * işlevler (ekipmanOzeti, pareto …) aynı toplayıcıları `besle` ile kullanır: iki ayrı hesap yoktur.
 *
 * Çakışan kayıtların birleştirilmesi (cakisanlariBirlestir ile aynı kural): biten küme, kendisinden sonra ya da bittiği anda
 * başlayan ilk satırla kesinleşir; süren küme hemen kesindir (açık kalır). cikti(küme) çağrıları başlangıç sırasındadır.
 */
function kumeAkisi(cikti) {
  let ekipman = null, sira = [], bas = 0;
  let son = new Map(); // tür → küme
  const birak = (hepsi, an) => {
    while (bas < sira.length && (hepsi || sira[bas].bitis == null || sira[bas].bitis <= an)) {
      const c = sira[bas]; sira[bas++] = undefined;
      if (c.uye) c.sure_dk = c.bitis == null ? null : Math.max(1, Math.round((c.bitis - c.baslangic) / 60_000));
      cikti(c);
    }
    if (bas === sira.length) { sira.length = 0; bas = 0; } else if (bas > 1000) { sira = sira.slice(bas); bas = 0; }
  };
  return {
    /** Planlı bakım verilmez. Tek başına kalan kayıt aynı nesne olarak çıkar (kopyalanmaz), satır değiştirilmez. */
    ekle(k) {
      if (k.ekipman !== ekipman) { birak(true); ekipman = k.ekipman; son = new Map(); }
      let c = son.get(k.tur);
      if (c && (c.bitis == null || k.baslangic < c.bitis)) {
        // Süren küme çoktan çıktı ve açık kalır; bitmiş küme henüz sıradadır (bitişi k'nin başlangıcından sonra)
        if (c.bitis != null) {
          if (!c.uye) { const y = { ...c, uye: 1 }; sira[sira.indexOf(c, bas)] = y; son.set(k.tur, y); c = y; }
          c.uye++;
          if (k.bitis == null) { c.bitis = null; c.cozen = null; } else if (k.bitis > c.bitis) { c.bitis = k.bitis; c.cozen = k.cozen; }
        }
      } else { son.set(k.tur, k); sira.push(k); }
      birak(false, k.baslangic);
    },
    bitir() { birak(true); },
  };
}

/**
 * Sırayla gelen kaydın döneme düşen dakikası: [bas, simdi] ile kesişen kısım. Süren kayıt simdi'ye kadar sayılır. Aynı
 * ekipmanda çakışan duruşlar bir kez sayılır: ortak dakika önce başlayana yazılır. Ekipman tablosu, Pareto, kayıp dağılımı ve
 * 24 saatlik kart aynı dağıtımı kullanır; bu yüzden toplamları birbirini tutar. Hız ve kalite kayıpları duruş değildir:
 * süreleri kesişir ama duruşla çakışması düşülmez. Planlı bakım verilmez.
 * @returns {(k: object) => { dk: number, bas: number, bit: number, durus: boolean }}
 */
export function dakikaSayaci({ bas = -Infinity, simdi }) {
  let ekipman = null, doluluk = -Infinity; // şimdiye kadar sayılan duruşun bitişi
  return (k) => {
    if (k.ekipman !== ekipman) { ekipman = k.ekipman; doluluk = -Infinity; }
    const durus = DURUS_KAYIPLARI.has(k.kayip);
    const b = Math.max(k.baslangic, bas, durus ? doluluk : -Infinity);
    const s = Math.min(k.bitis ?? simdi, simdi);
    const tam = kapali(k) && b === k.baslangic && s === k.bitis;
    if (durus && s > b) doluluk = s;
    return { dk: tam ? k.sure_dk : Math.max(0, Math.round((s - b) / 60_000)), bas: b, bit: s, durus };
  };
}

/**
 * Sayılan duruşun yalnız o vardiyaya düşen dakikası (1 Ocak 2027). Önceden kayıt bütün süresiyle başladığı vardiyaya
 * yazılıyordu: 23:30'da başlayıp ertesi gün boyu süren arızada 3. ve 1. vardiya "duruş 0, %100" görünüyordu. Yuvarlama
 * birikimli yapılır: vardiyaların toplamı kaydın süzgeçsiz dakikasına eşittir (vardiya dışı saat hiçbirine girmez).
 * basladi: kayıt bu vardiyada başladı (süresi sıfır olan kaydın en az 1 dakikası oraya yazılır).
 */
function vardiyaPaylastirici(vardiya) {
  let w = null; // son bakılan vardiya: satırlar zaman sırasında geldiği için kaydın çoğu tek ve aynı vardiyanın içindedir
  return (d, basladi) => {
    if (d.bit <= d.bas) return { ...d, dk: basladi ? d.dk : 0 };
    if (w && w.bas <= d.bas && d.bit <= w.bit) return w.no === vardiya ? d : { ...d, dk: 0 };
    const kadar = (an) => (an <= d.bas ? 0 : an >= d.bit ? d.dk : Math.min(d.dk, Math.round((an - d.bas) / 60_000)));
    let dk = 0;
    for (const v of araliktakiVardiyalar(d.bas, d.bit)) { w = v; if (v.no === vardiya) dk += kadar(v.bit) - kadar(v.bas); }
    return { ...d, dk };
  };
}

/**
 * Süren kayıt vardiya süzgecinde görünür mü: o vardiyada başladı ya da o zamandan beri bu vardiyayla kesişti. Pano kartı, açık iş
 * listesi, ekipman tablosu ve CSV aynı işlevi kullanır; bütün gün duran ekipmanda "%0 kullanılabilir, açık arıza 0" yazmasın.
 * Vardiyalar her gün yinelenir: son iki güne bakmak yeter.
 */
export const surenVardiyada = (k, vardiya, an) => !vardiya || k.vardiya === vardiya
  || araliktakiVardiyalar(Math.max(k.baslangic, an - 2 * GUN_MS), an).some((v) => v.no === vardiya);

/** Dizi → akış: satırlar (ekipman, başlangıç, kayıt no) sırasına konup toplayıcıya verilir. */
export function besle(toplayici, kayitlar) {
  const sirali = [...kayitlar].sort((a, b) => (a.ekipman < b.ekipman ? -1 : a.ekipman > b.ekipman ? 1 : a.baslangic - b.baslangic || String(a.id).localeCompare(String(b.id))));
  for (const k of sirali) toplayici.ekle(k);
  return toplayici.sonuc();
}
/** a, b'den daha yeni mi (listelerdeki sıra: en yeni üstte)? Eşit sayılı satırların sırası buna göredir. */
const dahaYeni = (a, b) => !b || a.baslangic > b.baslangic || (a.baslangic === b.baslangic && String(a.id) > String(b.id));
const yeniUstte = (a, b) => (dahaYeni(a.yeni, b.yeni) ? -1 : 1);

/**
 * Planlı bakım kayıtları → birleştirilmiş, sıralı [bas, bit) aralıkları. Aynı ekipmanda çakışan iki bakım bir kez sayılır
 * (10-12 ve 11-13 bakımları 180 dk'dır, 240 değil). Süren bakım simdi'ye kadardır.
 * @param {{ baslangic: number, bitis: number | null }[]} bakimlar tek ekipmanın planlı bakım kayıtları
 */
export function bakimAraliklari(bakimlar, simdi) {
  const l = bakimlar.map((k) => [k.baslangic, Math.min(k.bitis ?? simdi, simdi)]).filter(([b, s]) => s > b).sort((a, b) => a[0] - b[0]);
  const sonuc = [];
  for (const a of l) {
    const son = sonuc.at(-1);
    if (son && a[0] <= son[1]) son[1] = Math.max(son[1], a[1]); else sonuc.push(a);
  }
  return sonuc;
}
/**
 * Bakım aralıklarının [vb, vs) vardiyasına düşen dakikası. Bakım, başladığı vardiyaya bütün süresiyle yazılmaz: her vardiyadan
 * o vardiyayla kesişen kısmı düşülür (12:00-22:00 bakım 08-16 vardiyasından 240, 16-24 vardiyasından 360 dk). Özet ve
 * /v1/uretim (toplu.js gercekUretimTamamla) AYNI işlevi kullanır (27 Aralık 2026).
 */
export function bakimDakikasi(araliklar, vb, vs) {
  let ms = 0;
  for (const [b, s] of araliklar) { if (b >= vs) break; const ortak = Math.min(vs, s) - Math.max(vb, b); if (ortak > 0) ms += ortak; }
  return ms / 60_000;
}

/** Duruşların ([bas, bit, …] sıralı, çakışmaz) bakım aralıklarıyla kesişen parçaları. Özet ve /v1/uretim aynı işlevi kullanır. */
export function* ortakAraliklar(duruslar, araliklar) {
  for (let i = 0, j = 0; i < duruslar.length && j < araliklar.length;) {
    const [vb, vs] = araliklar[j], b = Math.max(duruslar[i], vb), s = Math.min(duruslar[i + 1], vs);
    if (s > b) yield [b, s];
    if (duruslar[i + 1] <= vs) i += 2; else j++;
  }
}

/**
 * Ekipmanın dönemdeki planlı süresi ve bu sürenin duruşta geçen kısmı (dk). Planlı süre /v1/uretim'deki planli_dk ile
 * aynıdır: ekipmanın vardiyada kullanıldığı süre, planlı bakım düşülmüş. Süren vardiya yalnız geçen kısmı kadar sayılır.
 * Duruş vardiya başına en çok o vardiyanın planlı süresi kadardır (gece çalışmayan sorter'ın gecesi kayıp değildir).
 * Planlı bakım sürerken geçen duruş sayılmaz (1 Ocak 2027): o dakikalar planlı süreden zaten düşülmüştür, bakımda bulunan arıza
 * kalan çalışma süresini de azaltıyordu. Bakım kayıtları sonda belli olduğundan duruş aralıkları (iki sayı) saklanır.
 */
function planliSayaci(ekipman, gunSayisi, bugun, simdi, planli, { basMs = null, vardiya = null } = {}) {
  const ilkGun = gunEkle(bugun, -(gunSayisi - 1)), ilk = anMs(ilkGun);
  // Gün i: takvimde i gün sonrası (saatin değiştiği gün 24 saat değildir)
  const gunler = [], gunu = (i) => (gunler[i] ??= gunEkle(ilkGun, i));
  // basMs: gün başı olmayan dönem (son 24 saat); vardiya: yalnız o vardiya (pano süzgeci)
  const vardiyalar = VARDIYALAR.filter((v) => TIPLER[ekipman.tip].vardiyalar.includes(v.no) && (!vardiya || v.no === vardiya));
  const sinirlar = [], sinir = (i, v) => (sinirlar[i * 4 + v.no] ??= [vardiyaBasi(gunu(i), v.no), vardiyaSonu(gunu(i), v.no)]);
  const durusMs = new Float64Array((gunSayisi + 3) * 4); // gün sırası × 4 + vardiya no → ms
  const duruslar = []; // [bas, bit, bas, bit, …] başlangıç sırasıyla, çakışmaz (dakikaSayaci)
  const dagit = (bas, bit, isaret) => {
    for (let i = Math.max(0, Math.floor((bas - ilk) / GUN_MS) - 1); ilk + (i - 1) * GUN_MS < bit && i < gunSayisi + 3; i++) {
      for (const v of vardiyalar) {
        const [vb, vs] = sinir(i, v);
        const ortak = Math.min(vs, bit) - Math.max(vb, bas);
        if (ortak > 0) durusMs[i * 4 + v.no] += isaret * ortak;
      }
    }
  };
  return {
    durusEkle(d) { dagit(d.bas, d.bit, 1); duruslar.push(d.bas, d.bit); },
    /** bakimlar: döneme değen planlı bakımlar; dönemden önce başlayıp dönemde bitenler DAHİL. */
    sonuc(bakimlar) {
      const araliklar = bakimAraliklari(bakimlar, simdi);
      for (const [b, s] of ortakAraliklar(duruslar, araliklar)) dagit(b, s, -1);
      duruslar.length = 0;
      let planliDk = 0, durus = 0;
      // 23:00'te başlayıp ertesi güne yazılan vardiya sürerken bugünün planlı süresine girsin
      for (let i = 0; i < gunSayisi + (oncekiGundenBaslar() ? 1 : 0); i++) {
        const gun = gunu(i);
        for (const v of vardiyalar) {
          const [vb, vs] = sinir(i, v);
          if (vb >= simdi || (basMs != null && vs <= basMs)) continue;
          // Dönem vardiyanın ortasında başlıyorsa (son 24 saat) planlı süre vardiyanın döneme düşen payı kadar sayılır; bakımın da
          // yalnız döneme düşen dakikası düşülür (08:15-13:15 bakım, dönem 10:15'te başlıyorsa 180 dk)
          const bas = basMs != null && vb < basMs ? basMs : vb;
          const net = Math.max(0, planli(ekipman, gun, v.no) * Math.max(0, Math.min(simdi, vs) - bas) / (vs - vb) - bakimDakikasi(araliklar, bas, vs));
          planliDk += net;
          durus += Math.min(net, durusMs[i * 4 + v.no] / 60_000);
        }
      }
      return { planliDk, durus };
    },
  };
}

/** Bir kaydın dışarıya verilen biçimi: kodların yanında adlar, saatler okunur biçimde. */
/**
 * Çözenin rolü arıza türüne uymuyor mu: operatör, operatörün gideremeyeceği (operator: false) arızayı çözen olarak girilmiş.
 * 19 Aralık 2026 kararı: kayıt kabul edilir, işaretlenir, "kim çözüyor"da ayrı sayılır.
 */
export function rolUyusmuyorMu(k) {
  if (!k.cozen || k.kayip === 'planli') return false;
  return kisiBul(k.cozen)?.rol === 'operator' && !turBul(k.tur)?.operator;
}

export function kayitGorunumu(k) {
  const e = ekipmanBul(k.ekipman), t = turBul(k.tur), b = kisiBul(k.bildiren), c = k.cozen ? kisiBul(k.cozen) : null;
  return {
    id: k.id,
    kaynak: k.kaynak,
    durum: kapali(k) ? 'kapali' : 'acik',
    ekipman: { kod: k.ekipman, ad: e?.ad ?? k.ekipman, tip: e?.tip ?? null },
    tur: { kod: k.tur, ad: t?.ad ?? k.tur },
    kayip: { kod: k.kayip, ad: KAYIPLAR[k.kayip] ?? k.kayip },
    vardiya: k.vardiya,
    baslangic: isoTr(k.baslangic),
    bitis: isoTr(k.bitis),
    sure_dk: k.sure_dk,
    bildiren: k.bildiren ? { kod: k.bildiren, ad: b?.ad ?? k.bildiren } : null,
    cozen: c ? { kod: c.kod, ad: c.ad, rol: c.rol } : k.cozen ? { kod: k.cozen, ad: k.cozen, rol: null } : null,
    islem: k.islem ?? null,
    aciklama: k.aciklama ?? null,
    onem: k.onem,
  };
}

/**
 * Ekipman başına özet (dönem: bugün dahil gunSayisi gün, simdi'ye kadar). kayitlar dönemden önce başlayıp dönemde süren
 * kayıtları da içermelidir (duruşları kesişen dakika kadar sayılır, arıza sayısına girmezler).
 * @param {object} [o]
 * @param {number} [o.simdi] varsayılan: bugünün sonu
 * @param {(e: object, gun: string, vardiya: number) => number} [o.planli] vardiyanın planlı dakikası
 * @param {'uretim'|'varsayim'} [o.planliKaynak] planlı sürenin dayanağı (yanıta yazılır)
 * @param {(e: object) => object} [o.bakim] ekipmanın bakım durumu
 */
export const ekipmanOzeti = (kayitlar, gunSayisi, bugun, o) => besle(gostergeToplayici({ ozet: { gunSayisi, bugun, ...o } }), kayitlar).ozetler;

/**
 * Bir dönemin göstergeleri tek geçişte: ekipman özetleri (ozet verilirse), Pareto, kayıp dağılımı ve kart sayıları.
 * Satırlar (ekipman, başlangıç, kayıt no) sırasıyla ekle()'ye verilir; döneme değen bütün kayıtlar (önceden başlayanlar dahil).
 * @param {object} o
 * @param {number} [o.bas] dönem başı (ozet verilirse ondan)
 * @param {number} [o.simdi]
 * @param {object} [o.ozet] ekipmanOzeti seçenekleri ve { gunSayisi, bugun }
 */
export function gostergeToplayici({ bas: basVer = -Infinity, simdi: simdiVer = Date.now(), ozet = null } = {}) {
  const { gunSayisi, bugun, planli = kullanimDk, planliKaynak = 'uretim', basMs = null, vardiya = null, an = null } = ozet ?? {};
  const simdi = ozet ? ozet.simdi ?? anMs(bugun, 24) : simdiVer;
  const bakim = ozet?.bakim ?? ((e) => bakimGorunumu(e, simdi - 1));
  const bas = ozet ? basMs ?? anMs(gunEkle(bugun, -(gunSayisi - 1))) : basVer;
  const ekipmanlar = new Map(); // kod → sayaçlar
  const turler = new Map();     // Pareto: tür → { adet, durusDk, durus, ilk }
  const kayiplar = new Map();   // kayıp → { adet, durusDk }
  const kart = { ariza: 0, digerKayip: 0, acik: 0, durusDk: 0, baskaVardiyadanDk: 0 };
  const say = dakikaSayaci({ bas, simdi });
  const ek = (kod) => {
    let x = ekipmanlar.get(kod);
    if (!x) {
      const e = ozet ? ekipmanBul(kod) : null;
      ekipmanlar.set(kod, x = { kayit: false, ariza: 0, diger: 0, acik: 0, bakimda: false, durusDk: 0, biten: 0, arizaDk: 0, turler: new Map(), bakimlar: [], sure: e ? planliSayaci(e, gunSayisi, bugun, simdi, planli, { basMs, vardiya }) : null });
    }
    return x;
  };
  // Vardiya süzgeci: arıza bir kez, başladığı vardiyada SAYILIR; duruşu ise sürdüğü her vardiyaya payı kadar yazılır. Çakışan
  // kayıtlar süzgeçten önce, bütün kayıtlar üzerinden birleşir: vardiyaların toplamı süzgeçsiz sayıya eşit kalır.
  const paylastir = vardiya ? vardiyaPaylastirici(vardiya) : null;
  const vardiyasi = (k) => !vardiya || k.vardiya === vardiya;
  const surenBurada = (k) => !kapali(k) && surenVardiyada(k, vardiya, an ?? simdi); // dönemden bağımsız: şu ana kadar bakılır
  const akis = kumeAkisi((k) => {
    const basladi = vardiyasi(k), icinde = basladi && k.baslangic >= bas, ariza = k.kayip === 'ariza';
    const tum = say(k), d = paylastir ? paylastir(tum, basladi) : tum;
    if (ozet && surenBurada(k)) { const x = ek(k.ekipman); x.kayit = true; x.acik++; }
    if (an != null && simdi < an && k.baslangic >= simdi) return; // geçmiş dönem seçili, arıza dönemden sonra başladı: yalnız "şu an açık" sayısına girer
    if (!basladi && !d.dk) return;
    // Pareto ve kayıp dağılımı: dönemden önce başlayıp dönemde süren kayıt da vardır
    let t = turler.get(k.tur);
    if (!t) turler.set(k.tur, t = { kod: k.tur, adet: 0, durusDk: 0, durus: d.durus, ilk: k });
    else if (k.baslangic < t.ilk.baslangic || (k.baslangic === t.ilk.baslangic && k.id < t.ilk.id)) { t.ilk = k; t.durus = d.durus; }
    if (basladi) t.adet++; t.durusDk += d.dk;
    let kg = kayiplar.get(k.kayip);
    if (!kg) kayiplar.set(k.kayip, kg = { adet: 0, durusDk: 0 });
    if (basladi) kg.adet++; kg.durusDk += d.dk;
    if (icinde) { if (ariza) kart.ariza++; else kart.digerKayip++; if (!kapali(k)) kart.acik++; }
    if (d.durus) { kart.durusDk += d.dk; if (!basladi) kart.baskaVardiyadanDk += d.dk; }
    if (!ozet) return;
    const x = ek(k.ekipman);
    x.kayit = true;
    if (d.durus && d.bit > d.bas) { x.durusDk += d.dk; x.sure?.durusEkle(d); }
    if (!icinde) return;
    if (ariza) { x.ariza++; if (kapali(k)) { x.biten++; x.arizaDk += k.sure_dk; } } else x.diger++;
    const g = x.turler.get(k.tur);
    if (!g) x.turler.set(k.tur, { kod: k.tur, adet: 1, yeni: k }); else { g.adet++; if (dahaYeni(k, g.yeni)) g.yeni = k; }
  });
  return {
    /** Vardiya süzgecinin dışında başlayan kayıt da verilir: planlı bakımı süreden, duruşu payı kadar vardiyadan düşülür. */
    ekle(k) {
      if (!kayipMi(k)) {
        if (!ozet) return;
        const x = ek(k.ekipman);
        x.bakimlar.push({ baslangic: k.baslangic, bitis: k.bitis });
        if (vardiyasi(k)) x.kayit = true;
        if (surenBurada(k)) { x.kayit = true; x.bakimda = true; }
        return;
      }
      akis.ekle(k);
    },
    sonuc() {
      akis.bitir();
      return { ozetler: ozet ? ozetler() : null, pareto: paretoSatirlari(), kayiplar: kayipSatirlari(), kart };
    },
  };

  function ozetler() {
    // Pasif ekipman, dönemde kaydı yoksa listelenmez (Tanımlar ekranı; geçmişi olan pasif ekipman görünmeye devam eder)
    return EKIPMANLAR.filter((e) => !e.pasif || ekipmanlar.get(e.kod)?.kayit).map((e) => {
      const x = ek(e.kod);
      const p = x.sure.sonuc(x.bakimlar);
      const [enSik, ikinci] = [...x.turler.values()].sort((a, b) => b.adet - a.adet || yeniUstte(a, b));
      const b = bakim(e);
      return {
        kod: e.kod, ad: e.ad, tip: e.tip, tipAd: TIPLER[e.tip].ad, bolge: e.bolge, ...(e.pasif ? { pasif: true } : {}),
        arizaSayisi: x.ariza,
        digerKayipSayisi: x.diger,
        acik: x.acik,
        bakimda: x.bakimda,
        durusDk: x.durusDk,
        planliDk: Math.round(p.planliDk),
        planliKaynak,
        planliSuredeDurusDk: Math.round(p.durus),
        mttrDk: x.biten ? yuvarla(x.arizaDk / x.biten) : null,
        mtbfSaat: x.ariza && p.planliDk > 0 ? yuvarla((p.planliDk - p.durus) / 60 / x.ariza) : null,
        kullanilabilirlik: p.planliDk > 0 ? oranYuvarla(1 - p.durus / p.planliDk, p.durus > 0) : null,
        enSikTur: enSik ? { kod: enSik.kod, ad: turBul(enSik.kod)?.ad, adet: enSik.adet, esit: ikinci?.adet === enSik.adet } : null,
        bakim: { sonBakim: b.sonBakim, sonrakiPlan: b.sonrakiPlan, gecikmede: b.gecikmede, gecikmeGun: b.gecikmeGun, bakimdanBeriSaat: b.bakimdanBeriSaat, periyotSaat: b.periyotSaat },
      };
    });
  }
  function paretoSatirlari() {
    const satirlar = [...turler.values()].sort((a, b) => b.durusDk - a.durusDk || b.adet - a.adet || a.ilk.baslangic - b.ilk.baslangic || (a.ilk.id < b.ilk.id ? -1 : 1));
    const toplam = satirlar.reduce((t, x) => t + x.durusDk, 0);
    let kum = 0;
    return satirlar.map(({ ilk: _, ...x }) => {
      kum += x.durusDk;
      const t = turBul(x.kod);
      return { ...x, ad: t?.ad, kayip: t?.kayip, pay: yuvarla(x.durusDk / (toplam || 1), 3), kumulatif: yuvarla(kum / (toplam || 1), 3) };
    });
  }
  function kayipSatirlari() {
    return Object.keys(KAYIPLAR).filter((k) => k !== 'planli').map((k) => ({ kod: k, ad: KAYIPLAR[k], adet: 0, durusDk: 0, ...kayiplar.get(k) })).sort((a, b) => b.durusDk - a.durusDk);
  }
}

/**
 * Pareto: arıza türleri kayıp süresine göre büyükten küçüğe, kümülatif payıyla. tip verilirse yalnız o ekipman tipi.
 * Süren kayıt simdi'ye kadar sayılır. durus: false olan satır (hız, kalite) ekipmanın duruş toplamına girmez;
 * durus: true satırların toplamı ekipman tablosunun duruş toplamına eşittir.
 */
export const pareto = (kayitlar, { tip, ekipman, bas, simdi } = {}) => besle(gostergeToplayici({ bas, simdi }),
  kayitlar.filter((k) => (!ekipman || k.ekipman === ekipman) && (!tip || ekipmanBul(k.ekipman)?.tip === tip))).pareto;

/**
 * Ekrandaki Pareto: ilk `sinir` tür. Süre ve adet görünümünün ilk türleri aynı değildir (kısa ama sık arıza süre sırasında geride
 * kalır), bu yüzden iki sıra ayrı kesilir; toplam bütün türlerindir, pay ona bölünür ve kesilenler "Diğer (n tür)" olur
 * (1 Ocak 2027; önceden adet görünümü süreye göre ilk 15'i alıyor, yüzdeyi yalnız onlara bölüyordu).
 */
export function paretoKes(satirlar, sinir) {
  const kes = (alan) => {
    const dolu = satirlar.filter((s) => s[alan] > 0).sort((a, b) => b[alan] - a[alan]);
    return { satirlar: dolu.slice(0, sinir), tur: dolu.length, toplam: dolu.reduce((t, s) => t + s[alan], 0) };
  };
  return { sure: kes('durusDk'), adet: kes('adet') };
}

/** 6 büyük kayba göre kayıp süresi (duruş kayıpları + hız + kalite); dakikalar Pareto ile aynı dağıtımdan. */
export const kayipDagilimi = (kayitlar, { bas, simdi } = {}) => besle(gostergeToplayici({ bas, simdi }), kayitlar).kayiplar;

/**
 * Kim çözüyor: ekipman tipi başına teknisyen dağılımı (operatörün kendi giderdiği basit duruşlar hariç).
 * Tek kişinin payı yüksekse o kişi ayrılınca/izne çıkınca o ekipman tipinde onarım uzar: Emanet'in risk sinyali.
 */
export const cozenDagilimi = (kayitlar) => besle(cozenToplayici(), kayitlar);

/** Kümelenmiş arızalardan çözen sayaçları (cozenToplayici ve bulguToplayici ortak kullanır). */
function cozenSayaci() {
  const tipler = new Map();
  const yenile = (g, k) => { if (dahaYeni(k, g.yeni)) g.yeni = k; return g; };
  const grup = (tip, k) => {
    if (!tipler.has(tip)) tipler.set(tip, { tip, tipAd: TIPLER[tip].ad, toplam: 0, rolUyusmuyor: 0, kisiler: new Map(), yeni: k });
    return yenile(tipler.get(tip), k);
  };
  return {
    ekle(k) {
      if (!kapali(k) || !k.cozen) return;
      const kisi = kisiBul(k.cozen);
      const tip = ekipmanBul(k.ekipman)?.tip;
      // Rolü uymayan çözen (operatör, operatörün gideremeyeceği arıza) teknisyen payına girmez, ayrı sayılır (19 Aralık 2026)
      if (tip && rolUyusmuyorMu(k)) { grup(tip, k).rolUyusmuyor++; return; }
      if (kisi && kisi.rol !== 'teknisyen') return;
      if (!tip) return;
      const g = grup(tip, k);
      g.toplam++;
      if (!g.kisiler.has(k.cozen)) g.kisiler.set(k.cozen, { kod: k.cozen, ad: kisi?.ad ?? k.cozen, adet: 0, sureDk: 0, yeni: k });
      const kk = yenile(g.kisiler.get(k.cozen), k);
      kk.adet++;
      kk.sureDk += k.sure_dk;
    },
    sonuc: () => [...tipler.values()].map((g) => {
      const kisiler = [...g.kisiler.values()].sort((a, b) => b.adet - a.adet || yeniUstte(a, b))
        .map((k) => ({ kod: k.kod, ad: k.ad, adet: k.adet, pay: yuvarla(k.adet / g.toplam, 3), ortSureDk: yuvarla(k.sureDk / k.adet) }));
      const enBuyukPay = kisiler[0]?.pay ?? 0;
      // Düzenli çözen: onarımların en az %15'ini ve en az 3 onarımı yapan kişi. 1 ise o tip tek kişiye bağlıdır
      // (%89'a %11 dağılımda ikinci kişi yedek sayılmaz: "tek kişiye bağımlılık" bulgusuyla aynı sonucu vermeli).
      const cozebilen = kisiler.filter((k) => k.adet >= 3 && k.pay >= 0.15).length;
      return { yeni: g.yeni, tip: g.tip, tipAd: g.tipAd, toplam: g.toplam, rolUyusmuyor: g.rolUyusmuyor, veriAz: g.toplam < AZ_ONARIM, kisiler, enBuyukPay, cozebilen, risk: enBuyukPay >= 0.7 ? 'yuksek' : enBuyukPay >= 0.5 ? 'orta' : 'dusuk' };
    }).sort((a, b) => b.enBuyukPay - a.enBuyukPay || yeniUstte(a, b)).map(({ yeni: _, ...g }) => g),
  };
}
/** Çözen dağılımı, akıştan (satır sırası: ekipman, başlangıç, kayıt no). */
export function cozenToplayici() {
  const s = cozenSayaci(), akis = kumeAkisi((k) => s.ekle(k));
  return { ekle(k) { if (kayipMi(k)) akis.ekle(k); }, sonuc() { akis.bitir(); return s.sonuc(); } };
}

/** Bundan az onarımda pay bir şey söylemez (tek onarım = %100): ekranda risk etiketi yerine "veri az" yazılır. */
export const AZ_ONARIM = 5;

const GUN_ADLARI = [__n('pazar'), __n('pazartesi'), __n('salı'), __n('çarşamba'), __n('perşembe'), __n('cuma'), __n('cumartesi')];

/** Binom kuyruğu: P(X ≥ k), X ~ Bin(n, p). Küçük n için doğrudan toplam yeterli. */
export function binomKuyruk(k, n, p) {
  let toplam = 0;
  let terim = (1 - p) ** n; // P(X = 0)
  for (let i = 0; i <= n; i++) {
    if (i >= k) toplam += terim;
    terim *= ((n - i) / (i + 1)) * (p / (1 - p));
  }
  return Math.min(1, toplam);
}

/**
 * Dikkat çekenler: verinin kendisinden çıkan kural tabanlı bulgular (yapay zekâ yok).
 *  - tekrarlayan gün: bir ekipman + arıza türü belli bir haftanın gününde, deponun genel gün dağılımına göre
 *    tesadüfle açıklanamayacak kadar sık (binom testi; 7 gün × denenen çift sayısı kadar düzeltilmiş, p < 0,01)
 *  - tek kişiye bağımlılık: bir ekipman tipinin onarımlarının %70'inden fazlası tek kişide
 *  - geciken bakım: planlı bakımı geçmiş ekipman
 *  - tekrarlayan arıza (17 Aralık 2026): son 30 günde aynı ekipmanda aynı arıza, öncekinin bitişinden 7 gün içinde yeniden.
 *    "Onarım kalıcı olmadı" demektir. Sık görülen türde kısa aralık zaten beklenir: türün aynı tipteki bütün ekipmanlarda
 *    180 günlük sıklığıyla "7 gün içinde yeniden görülme" olasılığı hesaplanır, gözlenen tekrar bundan anlamlı fazlaysa
 *    (binom, p < 0,01) ve en az 2 tekrar varsa bulgu olur. Operatörün kendi giderdiği basit duruşlar girmez.
 */
export const bulgular = (kayitlar, bugun, o) => besle(bulguToplayici(bugun, o), kayitlar);

/** Bulgular, akıştan (satır sırası: ekipman, başlangıç, kayıt no; en az son 180 gün). */
export function bulguToplayici(bugun, { bakim = (e) => bakimGorunumu(e, anMs(bugun, 24) - 1), gunSayisi = 180 } = {}) {
  const ciftler = new Map();
  const genel = [0, 0, 0, 0, 0, 0, 0];
  const cozen = cozenSayaci(), tekrar = tekrarSayaci(bugun, gunSayisi);
  let genelToplam = 0;
  const akis = kumeAkisi((k) => {
    const hg = haftaGunu(k.gun);
    genel[hg]++;
    genelToplam++;
    const a = `${k.ekipman}|${k.tur}`;
    const g = ciftler.get(a) || { ekipman: k.ekipman, tur: k.tur, toplam: 0, gunler: [0, 0, 0, 0, 0, 0, 0], yeni: k };
    g.toplam++;
    g.gunler[hg]++;
    if (dahaYeni(k, g.yeni)) g.yeni = k;
    ciftler.set(a, g);
    cozen.ekle(k);
    tekrar.ekle(k);
  });
  return { ekle(k) { if (kayipMi(k)) akis.ekle(k); }, sonuc() { akis.bitir(); return bulguCumleleri({ ciftler, genel, genelToplam, cozenler: cozen.sonuc(), tekrarlar: tekrar.sonuc(), bakim }); } };
}

function bulguCumleleri({ ciftler, genel, genelToplam, cozenler, tekrarlar, bakim }) {
  const sonuc = [];
  const denenen = [...ciftler.values()].filter((g) => g.toplam >= 8).sort(yeniUstte);
  for (const g of denenen) {
    let enIyi = null;
    for (let gun = 0; gun < 7; gun++) {
      const beklenen = genel[gun] / genelToplam;
      if (!beklenen || g.gunler[gun] < 5) continue;
      const p = binomKuyruk(g.gunler[gun], g.toplam, beklenen) * 7 * denenen.length;
      if (p < 0.01 && (!enIyi || p < enIyi.p)) enIyi = { gun, p, adet: g.gunler[gun], beklenen: beklenen * g.toplam };
    }
    if (enIyi) {
      sonuc.push({
        tur: 'tekrarlayan_gun', onem: 'yuksek', ekipman: g.ekipman, arizaTuru: g.tur, haftaGunu: enIyi.gun,
        metin: __('{0}: "{1}" arızalarının {2}/{3} tanesi {4} günü (beklenen yaklaşık {5}). Bu güne özgü bir neden aranmalı.', [ekipmanBul(g.ekipman)?.ad, turBul(g.tur)?.ad, enIyi.adet, g.toplam, GUN_ADLARI[enIyi.gun], Math.round(enIyi.beklenen)]),
      });
    }
  }
  for (const c of cozenler) {
    if (c.risk === 'yuksek' && c.toplam >= 10) {
      const k = c.kisiler[0];
      sonuc.push({
        tur: 'tek_kisi', onem: 'yuksek', tip: c.tip, kisi: k.kod,
        metin: __('{0} onarımlarında en büyük pay tek kişide: {1} (%{2}). Bu kişi izne çıktığında ya da ayrıldığında ekipman uzun süre durabilir; yedek kişi yetiştirilmeli.', [c.tipAd, k.ad, Math.round(k.pay * 100)]),
      });
    }
  }
  for (const e of EKIPMANLAR) {
    if (e.pasif) continue; // hurdaya ayrılanın bakımı beklenmez: uyarı hiç kapanmıyordu (AD-07, 24 Aralık 2026)
    const b = bakim(e);
    if (b.gecikmede) sonuc.push({ tur: 'geciken_bakim', onem: 'orta', ekipman: e.kod, plan: b.sonrakiPlan, metin: __('{0}: planlı bakım {1} gündür gecikmede (plan: {2}).', [e.ad, b.gecikmeGun, gunTr(b.sonrakiPlan)]) });
  }
  sonuc.push(...tekrarlar);
  const sira = { tekrarlayan_ariza: 0, tekrarlayan_gun: 1, tek_kisi: 2, geciken_bakim: 3 };
  // id: aynı bulgu her gün aynı kimlikle gelir (ekranda "gördüm" işareti buna bağlanır)
  return sonuc.map((b) => ({ ...b, id: [b.tur, b.ekipman, b.arizaTuru, b.tip, b.kisi, b.haftaGunu, b.tur === 'geciken_bakim' ? b.plan : null].filter((x) => x != null).join('|') }))
    .sort((a, b) => sira[a.tur] - sira[b.tur]);
}

/** Tekrarlayan arıza (bkz. bulgular). kayitlar: en az son 180 gün. */
export function tekrarlayanArizalar(kayitlar, bugun, gunSayisi = 180, o) {
  const t = tekrarSayaci(bugun, gunSayisi, o);
  const sirali = kayitlar.slice().sort((a, b) => a.baslangic - b.baslangic);
  for (const k of sirali) t.ekle(k);
  return t.sonuc();
}
/** Çift (ekipman + tür) başına başlangıç sırasıyla gelen arızalardan tekrar sayaçları; ardışık iki arızanın arası yeter. */
function tekrarSayaci(bugun, gunSayisi = 180, { pencereGun = 30, araGun = 7 } = {}) {
  const sinir = anMs(gunEkle(bugun, -(pencereGun - 1)));
  const tekrarEder = (k) => ['ariza', 'ayar'].includes(k.kayip) && !turBul(k.tur)?.operator;
  // Türün tip başına günlük sıklığı (180 gün, aynı tipteki ekipman sayısına bölünür)
  const turSayisi = new Map();
  const gruplar = new Map(); // ekipman|tür → { adet, onceki bitiş, 7 gün içinde gelenler, en kısa ara, yeni }
  const ekle = (k) => {
    if (!tekrarEder(k)) return;
    turSayisi.set(k.tur, (turSayisi.get(k.tur) || 0) + 1);
    if (k.baslangic < sinir) return;
    const a = `${k.ekipman}|${k.tur}`, son = k.bitis ?? k.baslangic;
    const g = gruplar.get(a);
    if (!g) { gruplar.set(a, { ekipman: k.ekipman, tur: k.tur, adet: 1, son, kisa: 0, enKisa: Infinity, yeni: k }); return; }
    const ara = Math.max(0, (k.baslangic - g.son) / GUN_MS);
    g.adet++; g.son = son; g.yeni = k;
    if (ara <= araGun) { g.kisa++; g.enKisa = Math.min(g.enKisa, ara); }
  };
  return { ekle, sonuc: () => tekrarCumleleri([...gruplar.values()].sort(yeniUstte), { turSayisi, gunSayisi, pencereGun, araGun }) };
}
function tekrarCumleleri(gruplar, { turSayisi, gunSayisi, pencereGun, araGun }) {
  const sonuc = [];
  for (const g of gruplar) {
    if (!g.kisa) continue;
    const e = ekipmanBul(g.ekipman);
    const tipEkipman = EKIPMANLAR.filter((x) => x.tip === e?.tip).length || 1;
    const gunluk = Math.max((turSayisi.get(g.tur) || 0) / (tipEkipman * gunSayisi), 1e-6);
    const { enKisa } = g, araSayisi = g.adet - 1;
    // İki yol: (1) tek bir tekrar bile bu türün sıklığıyla beklenmeyecek kadar kısa arayla geldiyse (onarımdan saatler sonra);
    // (2) 7 gün içinde tekrar sayısı, türün sıklığıyla beklenenden anlamlı fazlaysa
    const p0 = 1 - Math.exp(-araGun * gunluk);
    const hizli = 1 - Math.exp(-enKisa * gunluk) < 0.01;
    const sik = g.kisa >= 2 && binomKuyruk(g.kisa, araSayisi, Math.min(0.999, p0)) < 0.01;
    if (!hizli && !sik) continue;
    const ad = [e?.ad ?? g.ekipman, turBul(g.tur)?.ad ?? g.tur];
    const saat = Math.round(enKisa * 24);
    sonuc.push({
      tur: 'tekrarlayan_ariza', onem: g.kisa >= 2 || enKisa < 1 ? 'yuksek' : 'orta', ekipman: g.ekipman, arizaTuru: g.tur, tekrar: g.kisa, adet: g.adet,
      metin: hizli && !sik
        ? __('{0}: "{1}" onarımdan {2} sonra yeniden geldi (son {3} günde {4} kez). Bu tür için bu kadar kısa arayla tekrar beklenmez: onarım kalıcı olmamış olabilir, kök neden (A3) aranmalı.',
          [...ad, saat < 48 ? __('{0} saat', [saat]) : __('{0} gün', [Math.round(enKisa)]), pencereGun, g.adet])
        : __('{0}: "{1}" son {2} günde {3} kez görüldü; {4} kez öncekinin onarımından sonraki {5} gün içinde yeniden geldi (bu tür için beklenen yaklaşık {6}). Onarım kalıcı olmamış olabilir: kök neden (A3) aranmalı.',
          [...ad, pencereGun, g.adet, g.kisa, araGun, String(Math.round(p0 * araSayisi * 10) / 10).replace('.', ',')]),
    });
  }
  return sonuc.sort((a, b) => b.tekrar - a.tekrar);
}

/** Ana veriler (API ve MCP için). */
export const anaVeriler = () => ({
  ekipmanlar: EKIPMANLAR.map(({ eklenen, ...e }) => ({ ...e, tipAd: TIPLER[e.tip].ad })),
  // oran ve asinma gizlidir: üreticinin "gerçeği"; Nabız Analiz bunları veriden tahmin eder.
  arizaTurleri: ARIZA_TURLERI.map(({ islemler, oran, asinma, eklenen, ...t }) => ({ ...t, kayipAd: KAYIPLAR[t.kayip] })),
  // pasif: Tanımlar ekranında pasife alınan kayıt; eski kayıtlarda adı görünür, yeni işlemde seçilmez
  // ayrilis: bu tarihten sonra başlayan kayıtta kişi bildiren/çözen olamaz (Nabız gibi istemciler seçimde düşebilir)
  kisiler: KISILER.map(({ kod, ad, rol, vardiya, uzmanlik, pasif, ayrilis }) => ({ kod, ad, rol, vardiya, uzmanlik, ...(pasif ? { pasif: true } : {}), ...(ayrilis ? { ayrilis } : {}) })),
  kayiplar: KAYIPLAR,
  tipler: Object.fromEntries(Object.entries(TIPLER).map(([k, t]) => [k, { ad: t.ad, vardiyalar: t.vardiyalar, bakimGun: t.bakimGun, idealHiz: t.idealHiz, birim: t.birim, onek: planliKod(k).slice(0, -4) }])),
  vardiyalar: VARDIYALAR,
  takvim: { calismaGunleri: TAKVIM.calismaGunleri, tatiller: TAKVIM.tatiller },
});

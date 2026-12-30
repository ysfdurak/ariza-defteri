// Ayarlar: hepsi ortam değişkeninden okunur (.env.example). Hatalar toplu döner; sunucu eksik ayarla başlamaz.
import { saatDilimiKur } from '../src/cekirdek/saat-dilimi.js';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const kok = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const sayi = (v, varsayilan, alt, ust) => Math.min(ust, Math.max(alt, Number.isFinite(Number(v)) && v !== '' && v != null ? Math.round(Number(v)) : varsayilan));

/** "a,b,c" → anahtar listesi; her biri en az 32 karakter, yalnız güvenli karakterler. */
function anahtarlar(deger, ad, errors) {
  const liste = String(deger || '').split(',').map((x) => x.trim()).filter(Boolean);
  if (liste.some((a) => a.length < 32 || !/^[A-Za-z0-9_-]+$/.test(a))) {
    errors.push(`${ad}: her anahtar en az 32 karakter olmalı ve yalnızca harf, rakam, tire, alt çizgi içermeli (üretmek için: openssl rand -hex 32).`);
  }
  return liste;
}

export function loadConfig(env = process.env) {
  const errors = [];
  if (!saatDilimiKur(env.ARIZA_SAAT_DILIMI)) errors.push(`ARIZA_SAAT_DILIMI tanınmadı: ${env.ARIZA_SAAT_DILIMI}. Kıta/Şehir biçiminde yazın, ör. Europe/London.`);
  let appUrl = String(env.APP_URL || 'http://localhost:8080/').trim();
  if (!appUrl.endsWith('/')) appUrl += '/';
  try {
    new URL(appUrl);
  } catch {
    errors.push('APP_URL geçerli bir adres olmalı (ör. https://ariza.ysfdurak.com/).');
  }

  // Yazma anahtarları (18 Aralık 2026): her istemcinin kendi anahtarı ve adı (ISTEMCI_ANAHTARLARI=nabiz:...,elle:...);
  // kayda "yazan uygulama" olarak bu ad girer. Eski tek liste (YAZMA_ANAHTARLARI) çalışmaya devam eder: adı "yazma"
  // (birden çoksa yazma-1, yazma-2). Düzeltme ve iptal yalnız YONETICI_ANAHTARLARI ile (adı "yonetici").
  const eskiYazma = anahtarlar(env.YAZMA_ANAHTARLARI, 'YAZMA_ANAHTARLARI', errors);
  const istemciler = [];
  for (const parca of String(env.ISTEMCI_ANAHTARLARI || '').split(',').map((x) => x.trim()).filter(Boolean)) {
    const m = /^([a-z0-9][a-z0-9-]{1,29}):(.+)$/.exec(parca);
    if (!m) { errors.push('ISTEMCI_ANAHTARLARI: her öğe ad:anahtar biçiminde olmalı (ad 2-30 küçük harf, rakam, tire; ör. nabiz:...).'); continue; }
    if (m[1] === 'yonetici' || /^yazma(-\d+)?$/.test(m[1])) { errors.push(`ISTEMCI_ANAHTARLARI: "${m[1]}" adı ayrılmış; başka bir ad seç.`); continue; }
    if (istemciler.some((x) => x.ad === m[1])) errors.push(`ISTEMCI_ANAHTARLARI: "${m[1]}" adı iki kez yazılmış.`);
    istemciler.push({ ad: m[1], anahtar: anahtarlar(m[2], 'ISTEMCI_ANAHTARLARI', errors)[0] });
  }
  const yoneticiAnahtarlari = anahtarlar(env.YONETICI_ANAHTARLARI, 'YONETICI_ANAHTARLARI', errors);
  const yazmaAnahtarlari = [
    ...eskiYazma.map((anahtar, i) => ({ ad: eskiYazma.length > 1 ? `yazma-${i + 1}` : 'yazma', anahtar })),
    ...istemciler.filter((x) => x.anahtar),
    ...yoneticiAnahtarlari.map((anahtar) => ({ ad: 'yonetici', anahtar, yonetici: true })),
  ];
  if (new Set(yazmaAnahtarlari.map((x) => x.anahtar)).size !== yazmaAnahtarlari.length) errors.push('Aynı anahtar iki yerde yazılmış (YAZMA_ANAHTARLARI, ISTEMCI_ANAHTARLARI, YONETICI_ANAHTARLARI): her istemciye ayrı anahtar ver.');
  const mcpEnabled = env.MCP_ENABLED === 'true';
  const mcpAnahtarlari = anahtarlar(env.MCP_ANAHTARLARI, 'MCP_ANAHTARLARI', errors);
  if (mcpEnabled && !mcpAnahtarlari.length) errors.push('MCP_ENABLED=true için MCP_ANAHTARLARI gerekli (anahtarsız MCP kapısı açılmaz).');

  // Kip açıkça yazılır (26 Aralık 2026): eskiden SENTETIK yoksa demo açılırdı; elle kurulumda unutulan ayar kurumun gerçek
  // kayıtlarının arasına örnek veri üretir, Tanımlar ekranını ve kişi bazlı onarım payını herkese açardı. Artık ayarsız
  // başlamaz; öteki denetimler eskisi gibi hesaplanır ki tek hata yerine hepsi birden görünsün.
  if (env.SENTETIK !== 'true' && env.SENTETIK !== 'false') {
    errors.push('SENTETIK yazılmamış. Örnek veriyle denemek için: npm run demo (ya da SENTETIK=true). Kurum kurulumu için: SENTETIK=false. Ayar unutulunca gerçek kayıtlara örnek veri karışmasın ve ekranlar herkese açılmasın diye varsayılan yok.');
  }
  const sentetik = env.SENTETIK !== 'false';
  // Tanımlar ekranı (17 Aralık 2026): demoda herkese açık ve her gece sıfırlanır; kurumda yönetici anahtarıyla.
  // Kurumda anahtar tanımlanmamışsa ekran salt okunur açılır (eski kurulumlar ayarsız başlamaya devam eder).
  const tanimAnahtarlari = anahtarlar(env.TANIM_ANAHTARLARI, 'TANIM_ANAHTARLARI', errors);
  const tanimDuzenleme = env.TANIM_DUZENLEME || (sentetik ? 'acik' : tanimAnahtarlari.length ? 'anahtar' : 'kapali');
  if (!['acik', 'anahtar', 'kapali'].includes(tanimDuzenleme)) errors.push('TANIM_DUZENLEME acik, anahtar ya da kapali olmalı.');
  if (tanimDuzenleme === 'anahtar' && !tanimAnahtarlari.length) errors.push('TANIM_DUZENLEME=anahtar için TANIM_ANAHTARLARI gerekli (anahtarsız düzenleme açılmaz; kapatmak için TANIM_DUZENLEME=kapali).');

  // Pano açılış dönemi (17 Aralık 2026): 24s, 7g, 30g ya da 90g. Ziyaretçi değiştirirse tarayıcısı hatırlar.
  const panoDonem = env.PANO_DONEM || '24s';
  if (!['24s', '7g', '30g', '90g'].includes(panoDonem)) errors.push('PANO_DONEM 24s, 7g, 30g ya da 90g olmalı.');

  // "Kim çözüyor" (kişi başına onarım payı; 18 Aralık 2026): kişiyi değerlendiren bölüm. Demoda herkese açık; kurumda
  // varsayılan kapalı, açılırsa okuma anahtarı (OKUMA_ANAHTARLARI ya da YONETICI_ANAHTARLARI) ister. Kurumda herkese açılmaz.
  const okumaAnahtarlari = anahtarlar(env.OKUMA_ANAHTARLARI, 'OKUMA_ANAHTARLARI', errors);
  const kimCozuyor = env.KIM_COZUYOR || (sentetik ? 'acik' : 'kapali');
  if (!['acik', 'anahtar', 'kapali'].includes(kimCozuyor)) errors.push('KIM_COZUYOR acik, anahtar ya da kapali olmalı.');
  else if (kimCozuyor === 'acik' && !sentetik) errors.push('KIM_COZUYOR=acik yalnız demoda (SENTETIK=true) olur: kurumda kişi bazlı onarım payı anahtarla okunur (KIM_COZUYOR=anahtar).');
  if (kimCozuyor === 'anahtar' && !okumaAnahtarlari.length && !yoneticiAnahtarlari.length) errors.push('KIM_COZUYOR=anahtar için OKUMA_ANAHTARLARI ya da YONETICI_ANAHTARLARI gerekli.');

  // Demo geçmişi (30 Aralık 2026): "abc" 1095'e, 5000 de 1095'e sessizce dönüyordu; Nabız Analiz'in gördüğü dönem yazılandan başka
  // olurdu. Yalnız örnek veri üretirken kullanılır, bu yüzden kurum kipinde (SENTETIK=false) açılışı durdurmaz.
  const gecmisHam = String(env.GECMIS_GUN ?? '').trim();
  const gecmisGecerli = gecmisHam === '' || (/^\d+$/.test(gecmisHam) && Number(gecmisHam) <= 1095);
  if (sentetik && !gecmisGecerli) errors.push(`GECMIS_GUN 0 ile 1095 arasında tam sayı olmalı (yazılan: ${gecmisHam.slice(0, 40)}).`);

  const dataDir = resolve(env.DATA_DIR || join(kok, 'tmp', 'data'));
  return {
    errors,
    appUrl,
    port: sayi(env.PORT, 8080, 1, 65535),
    host: env.HOST || '0.0.0.0',
    dataDir,
    dbFile: join(dataDir, 'ariza-defteri.db'),
    webDir: join(kok, 'web'),
    // Kurum kurulumunda "Geri bildirim ver" (ağ isteği yok): kurumun adresine yönlendirir ya da kapatır (.env.example).
    geriBildirim: { adres: String(env.ARIZA_GERI_BILDIRIM_ADRES || '').trim().replace(/[^A-Za-z0-9.@_+-]/g, ''), kapali: env.ARIZA_GERI_BILDIRIM === 'kapali' },
    // Panonun başlığındaki kurum/depo adı (yalnız kurum kipinde); boşsa başlıkta yalnız "Arıza Defteri" yazar.
    kurumAdi: String(env.KURUM_ADI || '').replace(/[\u0000-\u001f]/g, ' ').trim().slice(0, 80),
    // Gerçek veriyle kurum içi kullanımda SENTETIK=false: üretici hiç çalışmaz, yalnız gerçek kayıtlar tutulur.
    sentetik,
    panoDonem,
    // Nabız adresi (A3 ve bakım bağlantıları için); boşsa resmî demoda nabiz.ysfdurak.com, kurumda bağlantı gösterilmez
    nabizUrl: (() => { const v = String(env.NABIZ_URL || '').trim(); if (v) { try { return new URL(v).href; } catch { errors.push('NABIZ_URL geçerli bir adres olmalı.'); return null; } } return /^https:\/\/ariza\.ysfdurak\.com\//.test(appUrl) ? 'https://nabiz.ysfdurak.com/' : null; })(),
    tanimDuzenleme,
    tanimAnahtarlari,
    // Örnek ekipman, arıza türü ve kişiler (Yıldız Ev & Yaşam) yüklensin mi? Yeni kurum kurulumunda false: kendi tanımlarınla başlarsın.
    ornekTanimlar: env.ORNEK_TANIMLAR !== 'false',
    // Eklenen tanımlar her gece silinsin mi? Demoda evet (ziyaretçinin eklediği herkese görünür), kurumda hayır.
    tanimGeceSifirla: env.TANIM_GECE_SIFIRLA ? env.TANIM_GECE_SIFIRLA === 'true' : sentetik,
    gecmisGun: gecmisHam !== '' && gecmisGecerli ? Number(gecmisHam) : 1095, // güvenilirlik analizi gerçek sıklıkta birkaç yıl ister
    // Okuma API'si herkese açık (veri sentetik); ziyaretçi başına dakikada bu kadar istek.
    dakikalikIstek: sayi(env.DAKIKALIK_ISTEK, 60, 5, 1000),
    yazmaAnahtarlari, // [{ ad, anahtar, yonetici? }]
    kimCozuyor,
    okumaAnahtarlari,
    mcpEnabled,
    mcpAnahtarlari,
  };
}

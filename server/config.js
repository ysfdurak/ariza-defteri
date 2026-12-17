// Ayarlar: hepsi ortam değişkeninden okunur (.env.example). Hatalar toplu döner; sunucu eksik ayarla başlamaz.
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
  let appUrl = String(env.APP_URL || 'http://localhost:8080/').trim();
  if (!appUrl.endsWith('/')) appUrl += '/';
  try {
    new URL(appUrl);
  } catch {
    errors.push('APP_URL geçerli bir adres olmalı (ör. https://ariza.ysfdurak.com/).');
  }

  const yazmaAnahtarlari = anahtarlar(env.YAZMA_ANAHTARLARI, 'YAZMA_ANAHTARLARI', errors);
  const mcpEnabled = env.MCP_ENABLED === 'true';
  const mcpAnahtarlari = anahtarlar(env.MCP_ANAHTARLARI, 'MCP_ANAHTARLARI', errors);
  if (mcpEnabled && !mcpAnahtarlari.length) errors.push('MCP_ENABLED=true için MCP_ANAHTARLARI gerekli (anahtarsız MCP kapısı açılmaz).');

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
    gecmisGun: sayi(env.GECMIS_GUN, 1095, 0, 1095), // güvenilirlik analizi gerçek sıklıkta birkaç yıl ister
    // Okuma API'si herkese açık (veri sentetik); ziyaretçi başına dakikada bu kadar istek.
    dakikalikIstek: sayi(env.DAKIKALIK_ISTEK, 60, 5, 1000),
    yazmaAnahtarlari,
    mcpEnabled,
    mcpAnahtarlari,
  };
}

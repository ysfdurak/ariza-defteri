// Zaman yardımcıları ortak paketten gelir (ortak-zaman.js; kaynağı ysfdurak.com/sablonlar/ortak-cati). Burada yalnız
// projenin eski adları ve buraya özgü kısaltmalar durur.
import { gunYaz, trSaati, trAni, trGunu, trIso, gunGecerli } from './ortak-zaman.js';

export { GUN_MS, gunEkle, gunFarki, haftaGunu } from './ortak-zaman.js';
export { trGunu as istanbulGunu, trAni as anMs, trIso as isoTr, gunGecerli as gecerliGun };

/** Türkiye saatine göre saat (0-23). */
export { trSaati as istanbulSaati };

/** Gün (YYYY-AA-GG) → GG.AA.YYYY (ekranda ve sunucu cümlelerinde tek biçim). */
export const gunTr = (gun) => gunYaz(gun);

/** Ay (1-12). */
export const ay = (gun) => Number(gun.slice(5, 7));

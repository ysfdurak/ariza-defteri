// Zaman yardımcıları ortak paketten gelir (ortak-zaman.js; kaynağı ysfdurak.com/sablonlar/ortak-cati). Burada yalnız
// projenin eski adları ve buraya özgü kısaltmalar durur.
import { trSaati, trAni, trGunu, trIso, gunGecerli } from './ortak-zaman.js';

export { GUN_MS, gunEkle, gunFarki, haftaGunu } from './ortak-zaman.js';
export { trGunu as istanbulGunu, trAni as anMs, trIso as isoTr, gunGecerli as gecerliGun };

/** Türkiye saatine göre saat (0-23). */
export { trSaati as istanbulSaati };

/** Gün (YYYY-AA-GG) → GG.AA.YYYY (ekranda ve sunucu cümlelerinde tek biçim). */
const AY_EN = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
/** Kişinin okuduğu gün: Türkçede 29.11.2026, İngilizce istekte 29 Nov 2026 (gün/ay sırası karışmasın). */
export const gunTr = (gun) => (!gun ? '–' : globalThis.I18N_DIL?.() === 'en' ? `${+gun.slice(8, 10)} ${AY_EN[+gun.slice(5, 7) - 1]} ${gun.slice(0, 4)}` : `${gun.slice(8, 10)}.${gun.slice(5, 7)}.${gun.slice(0, 4)}`);

/** Ay (1-12). */
export const ay = (gun) => Number(gun.slice(5, 7));

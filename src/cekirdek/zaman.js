// Zaman yardımcıları. Türkiye 2016'dan beri yaz saati uygulamıyor: sabit UTC+3.
export const GUN_MS = 86_400_000;
const OFSET = '+03:00';

/** Türkiye saatine göre gün (YYYY-AA-GG). Sabit UTC+3 ile hesaplanır: her çağrıda yeni Intl.DateTimeFormat açmak
 *  (ICU nesnesi, yerel bellek) yük testinde geri verilmeyen bellek birikmesine yol açıyordu (Aralık 2026). */
export const istanbulGunu = (zaman = Date.now()) => new Date(Number(zaman) + 3 * 3600e3).toISOString().slice(0, 10);

/** Türkiye saatine göre saat (0-23). */
export const istanbulSaati = (zaman = Date.now()) => new Date(Number(zaman) + 3 * 3600e3).getUTCHours();

/** Gün + saat + dakika (Türkiye saati) → epoch ms. saat 24 = ertesi gün 00:00. */
export const anMs = (gun, saat = 0, dakika = 0) => Date.parse(`${gun}T00:00:00${OFSET}`) + (saat * 60 + dakika) * 60_000;

/** Günü kaydırır. */
export const gunEkle = (gun, n) => new Date(Date.parse(`${gun}T12:00:00Z`) + n * GUN_MS).toISOString().slice(0, 10);

/** İki gün arasındaki fark (b - a), gün. */
export const gunFarki = (a, b) => Math.round((Date.parse(`${b}T12:00:00Z`) - Date.parse(`${a}T12:00:00Z`)) / GUN_MS);

/** Haftanın günü: 0 pazar … 6 cumartesi. */
export const haftaGunu = (gun) => new Date(`${gun}T12:00:00Z`).getUTCDay();

/** Gün (YYYY-AA-GG) → GG.AA.YYYY (ekranda ve sunucu cümlelerinde tek biçim). */
const AY_EN = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
/** Kişinin okuduğu gün: Türkçede 29.11.2026, İngilizce istekte 29 Nov 2026 (gün/ay sırası karışmasın). */
export const gunTr = (gun) => (!gun ? '–' : globalThis.I18N_DIL?.() === 'en' ? `${+gun.slice(8, 10)} ${AY_EN[+gun.slice(5, 7) - 1]} ${gun.slice(0, 4)}` : `${gun.slice(8, 10)}.${gun.slice(5, 7)}.${gun.slice(0, 4)}`);

/** Ay (1-12). */
export const ay = (gun) => Number(gun.slice(5, 7));

export const gecerliGun = (g) => typeof g === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(g) && !Number.isNaN(Date.parse(`${g}T00:00:00Z`))
  && new Date(`${g}T00:00:00Z`).toISOString().slice(0, 10) === g;

/** epoch ms → "2026-11-24T14:05:00+03:00" (okunur, saat dilimi açık). */
export const isoTr = (ms) => (ms == null ? null : new Date(ms + 3 * 3600e3).toISOString().slice(0, 19) + OFSET);

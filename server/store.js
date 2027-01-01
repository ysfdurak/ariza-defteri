// SQLite deposu (Node'un yerleşik node:sqlite modülü; ek paket gerekmez). SQL'lerin hepsi parametrelidir.
//   ariza      : arıza ve planlı bakım kayıtları (sentetik ve gerçek aynı tabloda, "kaynak" sütunuyla ayrılır)
//   uretim     : hangi gün, ne zaman, hangi üretici sürümüyle üretildi (iki kez üretimi ve boşlukları izlemek için)
//   vardiya_uretim : vardiya başına planlı süre, duruş, iş adedi, hatalı (OEE'nin girdisi; yalnız biten vardiya görünür)
//   aylik_ozet : saklama süresini aşan sentetik kayıtların ay/ekipman/tür özeti (silinmeden önce)
//   meta       : küçük ayarlar
//   tanim      : Tanımlar ekranından eklenen ya da düzeltilen tip, ekipman, arıza türü, kişi (src/cekirdek/tanimlar.js)
//   tanim_iz   : kim, ne zaman, neyi değiştirdi (değişiklik geçmişi; ekranda son değişiklikler)
//
// GÖRÜNÜRLÜK KURALI: Üretici ertesi günü önceden yazar. Okuma sorguları yalnız "başlangıcı şimdiden önce" olan kayıtları
// döndürür; başlamış ama bitişi gelmemiş arıza "açık" görünür (bitiş, süre, çözen ve işlem gizlenir).
// Böylece uygulama gün içinde canlı görünür, arkada sürekli çalışan bir süreç gerekmez.
import { DatabaseSync } from 'node:sqlite';
import { randomBytes } from 'node:crypto';

const SUTUNLAR = 'id, gun, kaynak, ekipman, tur, kayip, vardiya, baslangic, bitis, sure_dk, bildiren, cozen, islem, aciklama, onem, yazan, kapatan, iptal, yeniden';
// Sütun sırası satirEkle'deki değerlerle aynıdır (yazan: kaydı açan uygulama; kapatan: kapatan uygulama; iptal: 0/1; yeniden: kaç kez yeniden açıldı)

export function openStore(dosya) {
  const db = new DatabaseSync(dosya);
  db.exec(`
    PRAGMA journal_mode = WAL;
    PRAGMA busy_timeout = 5000;
    CREATE TABLE IF NOT EXISTS meta (anahtar TEXT PRIMARY KEY, deger TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS ariza (
      id TEXT PRIMARY KEY, gun TEXT NOT NULL, kaynak TEXT NOT NULL CHECK (kaynak IN ('sentetik', 'gercek')),
      ekipman TEXT NOT NULL, tur TEXT NOT NULL, kayip TEXT NOT NULL, vardiya INTEGER,
      baslangic INTEGER NOT NULL, bitis INTEGER, sure_dk INTEGER,
      bildiren TEXT, cozen TEXT, islem TEXT, aciklama TEXT, onem TEXT NOT NULL, olusturma INTEGER NOT NULL);
    CREATE INDEX IF NOT EXISTS ariza_baslangic ON ariza (baslangic);
    CREATE INDEX IF NOT EXISTS ariza_gun_kaynak ON ariza (gun, kaynak);
    CREATE INDEX IF NOT EXISTS ariza_ekipman ON ariza (ekipman, baslangic);
    -- Açık kayıtlar ve son bakımlar her panoda bütün tabloyu tarıyordu (27 Aralık 2026)
    CREATE INDEX IF NOT EXISTS ariza_bitis ON ariza (bitis);
    CREATE INDEX IF NOT EXISTS ariza_bakim ON ariza (kaynak, ekipman, bitis) WHERE kayip = 'planli';
    CREATE TABLE IF NOT EXISTS uretim (gun TEXT PRIMARY KEY, zaman INTEGER NOT NULL, kayit INTEGER NOT NULL, surum TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS vardiya_uretim (
      gun TEXT NOT NULL, vardiya INTEGER NOT NULL, ekipman TEXT NOT NULL, kaynak TEXT NOT NULL,
      planli_dk INTEGER NOT NULL, durus_dk INTEGER NOT NULL, uretilen INTEGER NOT NULL, hatali INTEGER NOT NULL,
      PRIMARY KEY (gun, vardiya, ekipman, kaynak));
    CREATE TABLE IF NOT EXISTS tekrar_anahtari (anahtar TEXT PRIMARY KEY, istek TEXT NOT NULL, yanit TEXT NOT NULL, durum INTEGER NOT NULL, zaman INTEGER NOT NULL);
    CREATE TABLE IF NOT EXISTS tanim (tur TEXT NOT NULL, kod TEXT NOT NULL, veri TEXT NOT NULL, zaman INTEGER NOT NULL, PRIMARY KEY (tur, kod));
    CREATE TABLE IF NOT EXISTS tanim_iz (id INTEGER PRIMARY KEY AUTOINCREMENT, zaman INTEGER NOT NULL, tur TEXT NOT NULL, kod TEXT NOT NULL,
      islem TEXT NOT NULL, kim TEXT, onceki TEXT, sonraki TEXT NOT NULL);
    CREATE TABLE IF NOT EXISTS ariza_iz (id INTEGER PRIMARY KEY AUTOINCREMENT, zaman INTEGER NOT NULL, ariza_id TEXT NOT NULL,
      islem TEXT NOT NULL, uygulama TEXT, onceki TEXT, sonraki TEXT, gerekce TEXT);
    CREATE INDEX IF NOT EXISTS ariza_iz_kayit ON ariza_iz (ariza_id, id);
    CREATE INDEX IF NOT EXISTS tanim_iz_kod ON tanim_iz (tur, kod);
    CREATE TABLE IF NOT EXISTS aylik_ozet (
      ay TEXT NOT NULL, kaynak TEXT NOT NULL, ekipman TEXT NOT NULL, tur TEXT NOT NULL, adet INTEGER NOT NULL, durus_dk INTEGER NOT NULL,
      PRIMARY KEY (ay, kaynak, ekipman, tur));
  `);

  // Sürüm geçişi (0.5.0, 18 Aralık 2026): her istemcinin kendi anahtarı ve kaydın yazan/kapatan uygulaması; silme yerine iptal.
  // Eski veritabanına sütunlar eklenir; eski kayıtlarda yazan boştur (hangi anahtarla yazıldığı bilinmiyordu).
  const sutunlar = new Set(db.prepare('PRAGMA table_info(ariza)').all().map((r) => r.name));
  if (!sutunlar.has('yazan')) db.exec('ALTER TABLE ariza ADD COLUMN yazan TEXT');
  if (!sutunlar.has('kapatan')) db.exec('ALTER TABLE ariza ADD COLUMN kapatan TEXT');
  if (!sutunlar.has('iptal')) db.exec('ALTER TABLE ariza ADD COLUMN iptal INTEGER NOT NULL DEFAULT 0');
  // 0.8.0 (24 Aralık 2026, NB-07): çözümü reddedilen arıza yeni kayıt açmaz, aynı kayıt yeniden açılır.
  if (!sutunlar.has('yeniden')) db.exec('ALTER TABLE ariza ADD COLUMN yeniden INTEGER NOT NULL DEFAULT 0');

  const ekle = db.prepare(`INSERT INTO ariza (${SUTUNLAR}, olusturma) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`);
  const satirEkle = (k, zaman) => ekle.run(k.id, k.gun, k.kaynak, k.ekipman, k.tur, k.kayip, k.vardiya ?? null, k.baslangic, k.bitis ?? null,
    k.sure_dk ?? null, k.bildiren ?? null, k.cozen ?? null, k.islem ?? null, k.aciklama ?? null, k.onem, k.yazan ?? null, k.kapatan ?? null, k.iptal ? 1 : 0, 0, zaman);
  // 8 haneli rastgele ek, bir günde binlerce geçmiş kayıtta yinelenebilir; dolu kimlik yeniden çekilir (yoksa dosyanın tamamı 500 alırdı)
  const kimlikVar = db.prepare('SELECT 1 FROM ariza WHERE id = ?');
  const yeniKimlik = (gun) => { for (;;) { const id = `G-${gun.replaceAll('-', '')}-${randomBytes(4).toString('hex')}`; if (!kimlikVar.get(id)) return id; } };
  const izYaz = db.prepare('INSERT INTO ariza_iz (zaman, ariza_id, islem, uygulama, onceki, sonraki, gerekce) VALUES (?, ?, ?, ?, ?, ?, ?)');
  const izSatiri = (s) => (s ? JSON.stringify(Object.fromEntries(Object.entries(s).filter(([a]) => !['id', 'kaynak'].includes(a)))) : null);

  /** Zamanı gelmemiş bilgiyi gizler: bitişi gelecekteyse kayıt açık görünür. */
  const gorunur = (satir, simdi) => (satir.bitis != null && satir.bitis > simdi
    ? { ...satir, bitis: null, sure_dk: null, cozen: null, islem: null }
    : { ...satir });

  // --- Idempotency-Key: aynı anahtarla gelen tekrar isteğe ilk yanıt döner (GH-012) ---------------
  const tekrarOku = db.prepare('SELECT istek, yanit, durum FROM tekrar_anahtari WHERE anahtar = ?');
  const tekrarYaz = db.prepare('INSERT INTO tekrar_anahtari (anahtar, istek, yanit, durum, zaman) VALUES (?, ?, ?, ?, ?)');

  /** Kayıt süzgecini SQL koşuluna çevirir (liste ve sayım aynı koşulu kullanır). */
  function suzgec(f) {
    const simdi = f.simdi ?? Date.now();
    const kosul = ['baslangic <= ?'];
    const deger = [simdi];
    // İptal edilen kayıt göstergelerden ve listelerden düşer; izde ve /v1/arizalar/<id>'de kalır (iptalDahil: liste ?iptal=1)
    if (!f.iptalDahil) kosul.push('iptal = 0');
    if (f.bas != null) { kosul.push('baslangic >= ?'); deger.push(f.bas); }
    if (f.bit != null) { kosul.push('baslangic < ?'); deger.push(f.bit); }
    if (f.ekipman) { kosul.push('ekipman = ?'); deger.push(f.ekipman); }
    if (f.ekipmanlar) { kosul.push('ekipman IN (SELECT value FROM json_each(?))'); deger.push(JSON.stringify(f.ekipmanlar)); }
    if (f.vardiya != null) { kosul.push('vardiya = ?'); deger.push(f.vardiya); }
    if (f.tur) { kosul.push('tur = ?'); deger.push(f.tur); }
    if (f.kaynak) { kosul.push('kaynak = ?'); deger.push(f.kaynak); }
    // Açıklar bitiş dizininden bulunur; planlayıcı OR ile bütün tabloyu tarıyordu
    if (f.acik) { kosul.push('rowid IN (SELECT rowid FROM ariza INDEXED BY ariza_bitis WHERE bitis IS NULL UNION ALL SELECT rowid FROM ariza INDEXED BY ariza_bitis WHERE bitis > ?)'); deger.push(simdi); }
    if (f.bitisSonra != null) { kosul.push('(bitis IS NULL OR bitis > ?)'); deger.push(f.bitisSonra); }
    return { simdi, kosul: kosul.join(' AND '), deger };
  }

  // İç içe çağrı (tekrarIleYaz içinde gercekEkle) dıştaki işleme katılır: SQLite iç içe BEGIN kabul etmez.
  let derinlik = 0, uretimBul = null;
  function islem(fn) {
    if (derinlik) return fn();
    derinlik++;
    try { return islemBaslat(fn); } finally { derinlik--; }
  }
  function islemBaslat(fn) {
    db.exec('BEGIN IMMEDIATE');
    try {
      const sonuc = fn();
      db.exec('COMMIT');
      return sonuc;
    } catch (err) {
      db.exec('ROLLBACK');
      throw err;
    }
  }

  return {
    /** Bir günün sentetik kayıtlarını yazar. Aynı gün yeniden yazılırsa önce o günün sentetik kayıtları silinir (çift kayıt olmaz). */
    gunuYaz(gun, kayitlar, surum, zaman = Date.now(), uretimSatirlari = []) {
      return islem(() => {
        db.prepare("DELETE FROM ariza WHERE gun = ? AND kaynak = 'sentetik'").run(gun);
        db.prepare("DELETE FROM vardiya_uretim WHERE gun = ? AND kaynak = 'sentetik'").run(gun);
        for (const k of kayitlar) satirEkle(k, zaman);
        const u = db.prepare('INSERT INTO vardiya_uretim (gun, vardiya, ekipman, kaynak, planli_dk, durus_dk, uretilen, hatali) VALUES (?, ?, ?, ?, ?, ?, ?, ?)');
        for (const x of uretimSatirlari) u.run(x.gun, x.vardiya, x.ekipman, x.kaynak, x.planli_dk, x.durus_dk, x.uretilen, x.hatali);
        db.prepare('INSERT INTO uretim (gun, zaman, kayit, surum) VALUES (?, ?, ?, ?) ON CONFLICT(gun) DO UPDATE SET zaman = excluded.zaman, kayit = excluded.kayit, surum = excluded.surum')
          .run(gun, zaman, kayitlar.length, surum);
        return kayitlar.length;
      });
    },

    /** gün → üretici sürümü (sürüm değişince o gün yeniden üretilir). */
    uretilenGunler() {
      return new Map(db.prepare('SELECT gun, surum FROM uretim').all().map((r) => [r.gun, r.surum]));
    },

    /** Biten vardiyaların üretim satırları (bas/bit: gün, bit dahil). bitenler: [gun, vardiya] çiftinin bittiğini söyleyen fonksiyon. */
    vardiyaUretimi({ bas, bit, ekipman }, bitti) {
      const k = ['gun >= ?', 'gun <= ?'];
      const d = [bas, bit];
      if (ekipman) { k.push('ekipman = ?'); d.push(ekipman); }
      return db.prepare(`SELECT gun, vardiya, ekipman, kaynak, planli_dk, durus_dk, uretilen, hatali FROM vardiya_uretim WHERE ${k.join(' AND ')} ORDER BY gun, vardiya, ekipman`)
        .all(...d).filter((r) => bitti(r.gun, r.vardiya));
    },

    sonUretim() {
      return db.prepare('SELECT gun, zaman, kayit, surum FROM uretim ORDER BY zaman DESC, gun DESC LIMIT 1').get() ?? null;
    },
    /** Daha önce görülmüş anahtar: { istek, yanit, durum } ya da null. */
    tekrarBul(anahtar) {
      const r = tekrarOku.get(anahtar);
      return r ? { istek: r.istek, yanit: JSON.parse(r.yanit), durum: r.durum } : null;
    },
    /** İşlem ve anahtar kaydı aynı veritabanı işleminde: yarıda kalırsa ikisi de yazılmaz. */
    tekrarIleYaz(anahtar, istek, fn, zaman = Date.now()) {
      return islem(() => {
        const sonuc = fn();
        tekrarYaz.run(anahtar, istek, JSON.stringify(sonuc.veri), sonuc.durum, zaman);
        return sonuc;
      });
    },
    tekrarTemizle(sinir) {
      return Number(db.prepare('DELETE FROM tekrar_anahtari WHERE zaman < ?').run(sinir).changes);
    },

    /**
     * Görünür kayıtlar, dizi olarak. Filtreler isteğe bağlı. simdi: görünürlük sınırı (varsayılan şimdi).
     * limit verilmezse ÜST SINIR YOKTUR (K2, 27 Aralık 2026). Dönem hesapları (özet, Pareto, pano, /v1/uretim duruşu) bunu
     * KULLANMAZ: bütün satırları belleğe almak 256 MB'lık kapta 100.000 kayıtta süreci düşürüyordu, kayitAkisi ile tek tek
     * okurlar. limitsiz çağrı yalnız az sayıda kayıt içindir (açık işler). Sınırlı liste isteyen (ekrandaki kayıt listesi) limit verir ve toplamı
     * kayitSayisi ile söyler. sonra: { baslangic, id } eskiden yeniye okurken (yeniEnUstte: false) kalınan yer; dışa
     * aktarma bütün kayıtları parça parça bununla okur.
     * @param {{ bas?: number, bit?: number, ekipman?: string, tur?: string, kaynak?: string, acik?: boolean, bitisSonra?: number, limit?: number, simdi?: number, yeniEnUstte?: boolean, sonra?: { baslangic: number, id: string } | null }} f
     */
    kayitlar(f = {}) {
      const { simdi, kosul, deger } = suzgec(f.sonra ? { ...f, bas: null } : f); // sonra varken alt sınır odur: iki alt sınırdan bas seçilirse her parça baştan taranır
      const sira = f.yeniEnUstte === false ? 'ASC' : 'DESC';
      const kosullar = [kosul];
      if (f.sonra) {
        if (sira !== 'ASC') throw new Error('sonra yalnız yeniEnUstte: false ile kullanılır');
        kosullar.push('(baslangic, id) > (?, ?)'); // satır karşılaştırması dizini kullanır: her parça dönem başından taranmaz
        deger.push(f.sonra.baslangic, f.sonra.id);
      }
      const limit = f.limit == null ? '' : ` LIMIT ${Math.max(1, Math.trunc(Number(f.limit)) || 1)}`;
      return db.prepare(`SELECT ${SUTUNLAR} FROM ariza WHERE ${kosullar.join(' AND ')} ORDER BY baslangic ${sira}, id ${sira}${limit}`)
        .all(...deger).map((s) => gorunur(s, simdi));
    },

    /**
     * Döneme değen görünür kayıtlar TEK TEK, (ekipman, başlangıç, kayıt no) sırasıyla; hesaba giren alanlar. Bellek kayıt
     * sayısıyla büyümez (analiz.js toplayıcıları). Dönemde başlayanlar + tasan (varsayılan): önceden başlayıp dönemde süren ya
     * da biten. İki sorgu da ekipman dizininden sırayla okunur ve burada birleştirilir. Okurken yazılmaz (eşzamanlı döngü).
     * @param {{ bas: number, simdi?: number, ekipman?: string, ekipmanlar?: string[], tasan?: boolean }} f
     */
    *kayitAkisi({ bas, tasan = true, ...f }) {
      const oku = (g) => {
        const { kosul, deger } = suzgec(g);
        return db.prepare(`SELECT id, gun, ekipman, tur, kayip, vardiya, baslangic, bitis, sure_dk, cozen FROM ariza INDEXED BY ariza_ekipman WHERE ${kosul} ORDER BY ekipman, baslangic, id`).iterate(...deger);
      };
      const simdi = f.simdi ?? Date.now();
      const akislar = [oku({ ...f, simdi, bas }), ...(tasan ? [oku({ ...f, simdi, bit: bas, bitisSonra: bas })] : [])];
      const bas2 = akislar.map((a) => a.next());
      try {
        for (;;) {
          const [a, b] = bas2;
          // Aynı ekipmanda taşan kayıt her zaman önce başlar
          const i = a.done ? (b && !b.done ? 1 : -1) : b && !b.done && b.value.ekipman <= a.value.ekipman ? 1 : 0;
          if (i < 0) return;
          const s = bas2[i].value;
          if (s.bitis != null && s.bitis > simdi) { s.bitis = null; s.sure_dk = null; s.cozen = null; }
          yield s;
          bas2[i] = akislar[i].next();
        }
      } finally { for (const x of akislar) x.return?.(); }
    },

    /** Aynı süzgeçle (limitsiz) kaç görünür kayıt var. */
    kayitSayisi(f = {}) {
      const { kosul, deger } = suzgec(f);
      return Number(db.prepare(`SELECT COUNT(*) AS n FROM ariza WHERE ${kosul}`).get(...deger).n);
    },

    /** Üreticinin biten planlı bakımları: "ekipman|gün" → bitiş (ms). */
    bakimBitisleri(bas, simdi) {
      return new Map(db.prepare("SELECT ekipman, gun, MAX(bitis) AS bitis FROM ariza INDEXED BY ariza_bakim WHERE kayip = 'planli' AND kaynak = 'sentetik' AND baslangic >= ? AND bitis <= ? GROUP BY ekipman, gun")
        .all(bas, simdi).map((r) => [`${r.ekipman}|${r.gun}`, r.bitis]));
    },

    /** Ekipman → son biten GERÇEK planlı bakımın bitişi (ms), ne kadar eski olursa olsun. */
    gercekBakimlar(simdi) {
      return new Map(db.prepare("SELECT ekipman, MAX(bitis) AS bitis FROM ariza INDEXED BY ariza_bakim WHERE kayip = 'planli' AND kaynak = 'gercek' AND iptal = 0 AND bitis <= ? GROUP BY ekipman")
        .all(simdi).map((r) => [r.ekipman, r.bitis]));
    },

    /** Tek kayıt (iptal edilmiş olsa da döner: iptal alanına bak). */
    kayitBul(id, simdi = Date.now()) {
      const s = db.prepare(`SELECT ${SUTUNLAR} FROM ariza WHERE id = ? AND baslangic <= ?`).get(id, simdi);
      return s ? gorunur(s, simdi) : null;
    },

    /** Gerçek kayıt (Nabız gibi yazma anahtarı olan istemciden). yazan: anahtarın uygulama adı; ize "ekle" yazılır. */
    gercekEkle(k, zaman = Date.now()) {
      const id = yeniKimlik(k.gun);
      islem(() => {
        satirEkle({ ...k, id, kaynak: 'gercek' }, zaman);
        izYaz.run(zaman, id, 'ekle', k.yazan ?? null, null, izSatiri(k), null);
      });
      return id;
    },

    /** Geçmiş kayıtlar (Excel'den, kapalı): hepsi tek işlemde; her birinin izinde "ekle" ve kaynağı (gecmis) kalır. */
    gecmisEkle(kayitlar, zaman = Date.now()) {
      return islem(() => {
        for (const k of kayitlar) {
          const id = yeniKimlik(k.gun);
          satirEkle({ ...k, id, kaynak: 'gercek' }, zaman);
          izYaz.run(zaman, id, 'ekle', k.yazan ?? null, null, izSatiri(k), 'gecmis');
        }
        return kayitlar.length;
      });
    },
    /** Gerçek kayıtların anahtarları (ekipman|tür|başlangıç): geçmiş dosyası ikinci kez alınınca çift kayıt olmasın. */
    gercekAnahtarlari: () => new Set(db.prepare("SELECT ekipman, tur, baslangic FROM ariza WHERE kaynak = 'gercek' AND iptal = 0").all().map((r) => `${r.ekipman}|${r.tur}|${r.baslangic}`)),

    /** Kurumun vardiya üretimi (WMS çıktısı). Aynı gün, vardiya ve ekipman yeniden gelirse yeni sayı geçerlidir. planli_dk -1: takvimden hesapla. */
    gercekUretimYaz(satirlar) {
      return islem(() => {
        const y = db.prepare(`INSERT INTO vardiya_uretim (gun, vardiya, ekipman, kaynak, planli_dk, durus_dk, uretilen, hatali) VALUES (?, ?, ?, 'gercek', ?, 0, ?, ?)
          ON CONFLICT(gun, vardiya, ekipman, kaynak) DO UPDATE SET planli_dk = excluded.planli_dk, uretilen = excluded.uretilen, hatali = excluded.hatali`);
        for (const s of satirlar) y.run(s.gun, s.vardiya, s.ekipman, s.planli_dk ?? -1, s.uretilen, s.hatali);
        return satirlar.length;
      });
    },

    /** Kayıtlı satır; 20.000 satırlık dosyada satır başına çağrılır: sorgu bir kez hazırlanır. */
    gercekUretimBul: ({ gun, vardiya, ekipman }) => (uretimBul ??= db.prepare("SELECT planli_dk, hatali FROM vardiya_uretim WHERE gun = ? AND vardiya = ? AND ekipman = ? AND kaynak = 'gercek'")).get(gun, vardiya, ekipman),

    /** Açık gerçek kaydı kapatır. Sentetik kayıtlar kapatılamaz. Döner: güncellenen satır sayısı. */
    gercekKapat(id, { bitis, cozen, islem: yapilan, kapatan = null }, zaman = Date.now()) {
      return islem(() => {
        const s = db.prepare("SELECT baslangic FROM ariza WHERE id = ? AND kaynak = 'gercek' AND bitis IS NULL").get(id);
        if (!s) return 0;
        const sure = Math.max(1, Math.round((bitis - s.baslangic) / 60_000));
        const n = Number(db.prepare("UPDATE ariza SET bitis = ?, sure_dk = ?, cozen = ?, islem = ?, kapatan = ? WHERE id = ? AND kaynak = 'gercek' AND bitis IS NULL")
          .run(bitis, sure, cozen, yapilan, kapatan, id).changes);
        if (n) izYaz.run(zaman, id, 'kapat', kapatan, null, JSON.stringify({ bitis, sure_dk: sure, cozen, islem: yapilan }), null);
        return n;
      });
    },

    /**
     * Kapanmış gerçek kaydı yeniden açar: bitiş, süre, çözen, işlem silinir ve ize "yeniden_ac" ile eski değerler girer.
     * Kayıt ilk başlangıcından beri sürüyor sayılır; aradaki duruş kaybolmaz, arıza sayısı artmaz. Döner: 1 açıldı, 0 açılamadı.
     */
    gercekYenidenAc(id, { uygulama, gerekce }, zaman = Date.now()) {
      return islem(() => {
        const s = db.prepare("SELECT bitis, sure_dk, cozen, islem, kapatan FROM ariza WHERE id = ? AND kaynak = 'gercek' AND bitis IS NOT NULL AND iptal = 0").get(id);
        if (!s) return 0;
        db.prepare('UPDATE ariza SET bitis = NULL, sure_dk = NULL, cozen = NULL, islem = NULL, kapatan = NULL, yeniden = yeniden + 1 WHERE id = ?').run(id);
        izYaz.run(zaman, id, 'yeniden_ac', uygulama, JSON.stringify(s), JSON.stringify({ bitis: null }), gerekce);
        return 1;
      });
    },

    /**
     * Yönetici düzeltmesi: değişen alanlar yazılır, eski ve yeni değer ize girer (eski değer kaybolmaz).
     * degisen: { gun, ekipman, tur, kayip, onem, vardiya, baslangic, bitis, sure_dk, bildiren, cozen, islem, aciklama } alt kümesi.
     */
    gercekDuzelt(id, degisen, { uygulama, gerekce }, zaman = Date.now()) {
      const IZINLI = ['gun', 'ekipman', 'tur', 'kayip', 'onem', 'vardiya', 'baslangic', 'bitis', 'sure_dk', 'bildiren', 'cozen', 'islem', 'aciklama'];
      return islem(() => {
        const s = db.prepare(`SELECT ${SUTUNLAR} FROM ariza WHERE id = ? AND kaynak = 'gercek'`).get(id);
        if (!s) return 0;
        const alanlar = Object.keys(degisen).filter((a) => IZINLI.includes(a) && degisen[a] !== s[a]);
        if (!alanlar.length) return 0;
        db.prepare(`UPDATE ariza SET ${alanlar.map((a) => `${a} = ?`).join(', ')} WHERE id = ?`).run(...alanlar.map((a) => degisen[a] ?? null), id);
        izYaz.run(zaman, id, 'duzelt', uygulama, JSON.stringify(Object.fromEntries(alanlar.map((a) => [a, s[a]]))), JSON.stringify(Object.fromEntries(alanlar.map((a) => [a, degisen[a] ?? null]))), gerekce);
        return alanlar.length;
      });
    },

    /** Silme yok: kayıt iptal edilir (göstergelerden düşer, izde kalır). Döner: 1 iptal edildi, 0 zaten iptal ya da yok. */
    gercekIptal(id, { uygulama, gerekce }, zaman = Date.now()) {
      return islem(() => {
        const n = Number(db.prepare("UPDATE ariza SET iptal = 1 WHERE id = ? AND kaynak = 'gercek' AND iptal = 0").run(id).changes);
        if (n) izYaz.run(zaman, id, 'iptal', uygulama, JSON.stringify({ iptal: 0 }), JSON.stringify({ iptal: 1 }), gerekce);
        return n;
      });
    },

    /** Kaydın geçmişi (eskiden yeniye). */
    arizaIzi: (id) => db.prepare('SELECT zaman, islem, uygulama, onceki, sonraki, gerekce FROM ariza_iz WHERE ariza_id = ? ORDER BY id').all(id)
      .map((r) => ({ ...r, onceki: r.onceki ? JSON.parse(r.onceki) : null, sonraki: r.sonraki ? JSON.parse(r.sonraki) : null })),

    /** Saklama süresini aşan sentetik kayıtları aylık özete aktarıp siler. "uretim" satırları kalır; o günler yeniden üretilmez. */
    temizle(sinirGun) {
      return islem(() => {
        db.prepare(`INSERT INTO aylik_ozet (ay, kaynak, ekipman, tur, adet, durus_dk)
          SELECT substr(gun, 1, 7), kaynak, ekipman, tur, COUNT(*), COALESCE(SUM(sure_dk), 0) FROM ariza
          WHERE gun < ? AND kaynak = 'sentetik' GROUP BY substr(gun, 1, 7), kaynak, ekipman, tur
          ON CONFLICT(ay, kaynak, ekipman, tur) DO UPDATE SET adet = adet + excluded.adet, durus_dk = durus_dk + excluded.durus_dk`).run(sinirGun);
        db.prepare("DELETE FROM vardiya_uretim WHERE gun < ? AND kaynak = 'sentetik'").run(sinirGun);
        return Number(db.prepare("DELETE FROM ariza WHERE gun < ? AND kaynak = 'sentetik'").run(sinirGun).changes);
      });
    },

    aylikOzet() {
      return db.prepare('SELECT ay, kaynak, ekipman, tur, adet, durus_dk FROM aylik_ozet ORDER BY ay, ekipman, tur').all();
    },

    sayilar(simdi = Date.now()) {
      return db.prepare(`SELECT
        SUM(CASE WHEN baslangic <= ? THEN 1 ELSE 0 END) AS gorunur,
        SUM(CASE WHEN baslangic > ? THEN 1 ELSE 0 END) AS bekleyen,
        SUM(CASE WHEN kaynak = 'gercek' THEN 1 ELSE 0 END) AS gercek,
        MIN(gun) AS ilkGun FROM ariza WHERE iptal = 0`).get(simdi, simdi);
    },

    // --- Tanımlar --------------------------------------------------------------------------------
    // eklendi: kod ilk kez "ekle" diye yazılmış (örnek kaydın düzeltmesi değil). İzden okunur: işareti olmayan eski kayıtlar
    // (kurumun kaybolan FL-01'i, AD-02) güncellemeden sonra kendiliğinden geri gelir.
    tanimlar: () => db.prepare(`SELECT tur, kod, veri, zaman, EXISTS (SELECT 1 FROM tanim_iz i WHERE i.tur = tanim.tur AND i.kod = tanim.kod AND i.islem = 'ekle') AS eklendi
      FROM tanim ORDER BY zaman, tur, kod`).all().map((r) => ({ ...r, eklendi: !!r.eklendi, veri: JSON.parse(r.veri) })),
    /** Bir ya da birkaç tanımı tek işlemde yazar (Excel'den alınan dosya ya hep ya hiç). */
    tanimYaz(satirlar, { kim = null, zaman = Date.now() } = {}) {
      return islem(() => {
        const oku = db.prepare('SELECT veri FROM tanim WHERE tur = ? AND kod = ?');
        const yaz = db.prepare('INSERT INTO tanim (tur, kod, veri, zaman) VALUES (?, ?, ?, ?) ON CONFLICT(tur, kod) DO UPDATE SET veri = excluded.veri, zaman = excluded.zaman');
        const iz = db.prepare('INSERT INTO tanim_iz (zaman, tur, kod, islem, kim, onceki, sonraki) VALUES (?, ?, ?, ?, ?, ?, ?)');
        for (const s of satirlar) {
          const onceki = oku.get(s.tur, s.kod)?.veri ?? null;
          yaz.run(s.tur, s.kod, JSON.stringify(s.veri), zaman);
          iz.run(zaman, s.tur, s.kod, s.islem, kim, onceki, JSON.stringify(s.veri));
        }
        return satirlar.length;
      });
    },
    tanimIzi: (limit = 30) => db.prepare('SELECT zaman, tur, kod, islem, kim FROM tanim_iz ORDER BY id DESC LIMIT ?').all(limit),
    /** Bugün bir kişinin (tuzlu özet) kaç tanım yazdığı: demoda ziyaretçi başına günlük sınır. */
    tanimSayisi: (kim, bas) => Number(db.prepare('SELECT COUNT(*) AS n FROM tanim_iz WHERE kim = ? AND zaman >= ?').get(kim, bas).n),
    /** Demonun gece temizliği: verilen andan önce yazılan tanımlar ve izleri silinir. */
    tanimTemizle(sinir) {
      return islem(() => {
        db.prepare('DELETE FROM tanim_iz WHERE zaman < ?').run(sinir);
        return Number(db.prepare('DELETE FROM tanim WHERE zaman < ?').run(sinir).changes);
      });
    },

    /**
     * Gerçek verinin başladığı gün: kurulum günü (ilk açılışta meta'ya yazılır) ile en eski gerçek kaydın günü,
     * hangisi önceyse (iptal edilen kayıt sayılmaz: yanlış yılla girilen tek kayıt planlı süreyi yıllarca geriye uzatıyordu). Kurum kurulumunda bundan önceki günlerin planlı süresi yoktur: veri yokken "hiç durmadı" sayılmaz.
     */
    veriBaslangici(bugun) {
      let kurulum = db.prepare("SELECT deger FROM meta WHERE anahtar = 'kurulum'").get()?.deger;
      if (!kurulum) {
        kurulum = bugun;
        db.prepare("INSERT INTO meta (anahtar, deger) VALUES ('kurulum', ?) ON CONFLICT(anahtar) DO NOTHING").run(kurulum);
      }
      const ilk = db.prepare("SELECT MIN(gun) AS g FROM ariza WHERE kaynak = 'gercek' AND iptal = 0").get()?.g;
      return ilk && ilk < kurulum ? ilk : kurulum;
    },

    /** Ziyaretçi kimliği özetlenirken kullanılan gizli tuz (IP'nin kendisi hiçbir yerde saklanmaz). */
    tuz() {
      const s = db.prepare("SELECT deger FROM meta WHERE anahtar = 'tuz'").get();
      if (s) return s.deger;
      const deger = randomBytes(24).toString('base64url');
      db.prepare("INSERT INTO meta (anahtar, deger) VALUES ('tuz', ?)").run(deger);
      return deger;
    },

    close: () => db.close(),
  };
}

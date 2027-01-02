# Arıza Defteri API (v1)

Temel adres: `https://ariza.ysfdurak.com` (iç ağdan: `http://ariza-defteri:8080`). Yanıtlar JSON, saatler Türkiye saatiyle ISO 8601 (`2026-11-24T14:05:00+03:00`). Okuma herkese açıktır, ziyaretçi başına dakikada 60 istek sınırı vardır (aşılırsa `429`).

## Görünürlük kuralı

Üretici ertesi günü önceden yazar. API yalnız başlangıcı geçmiş kaydı döndürür. Başlamış ama bitmemiş kayıt `durum: "acik"` döner, `bitis`, `sure_dk`, `cozen` ve `islem` alanları `null` olur.

## Kayıt biçimi

```json
{
  "id": "S-20261124-010", "kaynak": "sentetik", "durum": "kapali",
  "ekipman": { "kod": "KV-02", "ad": "Konveyör hattı 2 (toplama)", "tip": "konveyor" },
  "tur": { "kod": "KV-FTS", "ad": "Fotosel arızası" },
  "kayip": { "kod": "kucuk_durus", "ad": "Küçük duruşlar" },
  "vardiya": 2, "baslangic": "2026-11-24T16:51:00+03:00", "bitis": "2026-11-24T17:21:00+03:00", "sure_dk": 30,
  "bildiren": { "kod": "K-O08", "ad": "Gülay Erdem" },
  "cozen": { "kod": "K-HYILDIZ", "ad": "Hakan Yıldız", "rol": "teknisyen" },
  "islem": "Fotosel değiştirildi", "aciklama": null, "onem": "orta"
}
```

`kaynak`: `sentetik` (üretici) ya da `gercek` (yazma API'si). Kimlikler: `S-YYYYAAGG-NNN` ve `G-YYYYAAGG-xxxxxxxx`.

## Okuma

| Yol | Parametreler | Döner |
| --- | --- | --- |
| `GET /v1/durum` | – | api sürümü, üretici sürümü, bugün, son üretim, kayıt sayıları |
| `GET /v1/ana-veriler` | – | ekipmanlar, arıza türleri, kişiler, kayıp sınıfları |
| `GET /v1/ekipman` | – | ekipmanlar ve bugünkü bakım durumu |
| `GET /v1/ekipman/{kod}` | `gun` (30) | tek ekipmanın özeti, Pareto'su, son 20 kaydı |
| `GET /v1/arizalar` | `gun` (7) ya da `bas`/`bit` (YYYY-AA-GG; verilirse `gun` kullanılmaz), `ekipman`, `tur`, `kaynak`, `acik=1`, `iptal=1`, `limit` (200, en çok 2000) | `{ toplam, limit, devamiVar, kayitlar: [...] }` yeniden eskiye. `devamiVar: true` ise liste kesilmiştir. `acik=1` dönemsiz istenirse başlangıcı ne kadar eski olursa olsun bütün açık kayıtlar döner. İptal edilen kayıt listede yoktur; `iptal=1` ile `durum: "iptal"` olarak gelir. Her kayıtta `yazan` ve `kapatan` (anahtarın uygulama adı; 0.5.0 öncesi kayıtlarda `null`) ve `rolUyusmuyor` (çözen operatör, arıza operatörün gidereceği türden değil). **Kişi alanları (0.6.0):** kurumda (`KIM_COZUYOR` `acik` değilken) anahtarsız okumada `bildiren` ve `cozen` `null` gelir; `Authorization: Bearer <OKUMA_ANAHTARLARI ya da YONETICI_ANAHTARLARI>` ile tam. Demoda herkese tam. Aynı kural `/v1/arizalar/{id}`, `/iz` (düzeltmedeki eski/yeni kişi kodu), `/v1/ekipman/{kod}` ve panodaki kayıtlarda geçerli |
| `GET /v1/arizalar/{id}` | – | tek kayıt (saati gelmemişse 404; iptal edildiyse `iptal: true`, `durum: "iptal"`) |
| `GET /v1/arizalar/{id}/iz` | – | kaydın geçmişi: `ekle`, `kapat`, `yeniden_ac`, `duzelt` (`onceki`/`sonraki` değerleriyle), `iptal`; her satırda uygulama, zaman, gerekçe |
| `GET /v1/ozet` | `gun` (30), `tip`, `ekipman` | ekipman başına arıza, duruş, MTTR, MTBF, kullanılabilirlik, bakım; Pareto; 6 büyük kayıp |
| `GET /v1/uretim` | `gun` (30), `ekipman` | biten vardiyalar: `planli_dk` (ekipmanın o vardiyada kullanıldığı süre, planlı bakım düşülmüş; surum 4), `durus_dk` (o vardiyaya düşen duruş; planlı bakım sırasında geçen kısmı sayılmaz), `uretilen`, `hatali`; tiplerin `idealHiz` ve `birim` değeri |
| `GET /v1/cozenler` | `gun` (180) | ekipman tipi başına teknisyen payları ve risk; `rolUyusmuyor`: çözeni operatör olup arızası operatörün gidereceği türden olmayan kayıt sayısı (paya girmez) (`yuksek` ≥ %70, `orta` ≥ %50); `veriAz: true` (5'ten az onarım) ise risk bir şey söylemez. **Kişi bazlı ölçü:** demoda açık; kurumda `KIM_COZUYOR=kapali` (varsayılan) iken `404`, `KIM_COZUYOR=anahtar` iken `Authorization: Bearer <OKUMA_ANAHTARLARI ya da YONETICI_ANAHTARLARI>` ister (`401`) |
| `GET /v1/bulgular` | `gun` (180; gerçek sıklıkta desen görmek için 6 ay gerekir) | tekrarlayan gün, tek kişiye bağımlılık, geciken bakım. "Tek kişiye bağımlılık" (kişinin adı ve payı) yalnız "Kim çözüyor"u okuyabilene döner |
| `GET /v1/pano` | – | arayüzün tek isteği (dakikada bir hesaplanır). `kimCozuyor`: `acik`, `anahtar`, `kapali`; `acik` değilse `cozenler` `null` |

`gun` 1-1100 arasında olmalıdır (3 yıllık geçmiş), aksi hâlde `400` döner. Tanınmayan parametre ya da değer de (`?ekipmn=…`, `?tip=YOK`, `?acik=0`) sessizce yok sayılmaz, `400` döner.

### Göstergelerin tanımı (`/v1/ozet`, `/v1/ekipman/{kod}`, CSV)

| Alan | Tanım |
| --- | --- |
| `planliDk` | Dönemin başından **şu ana** kadar planlı süre: `/v1/uretim`'deki `planli_dk` (vardiyadaki kullanım, planlı bakım düşülmüş) + süren vardiyanın geçen kısmı |
| `planliKaynak` | `uretim`: yukarıdaki. `varsayim`: üretim verisi yok (`SENTETIK=false`); ekipmanın her vardiyası takvimdeki süresiyle tam dolu (varsayılan 8 saat) sayılır, MTBF ve kullanılabilirlik bu varsayıma dayanır |
| `durusDk` | Döneme düşen duruş (arıza, ayar, küçük duruş, başlangıç). Süren arıza şu ana kadar sayılır; çakışan kayıtlar bir kez; gece yarısını aşan arızanın yalnız döneme düşen dakikası |
| `planliSuredeDurusDk` | Duruşun planlı süreye denk gelen kısmı (vardiya başına en çok o vardiyanın planlı süresi). Planlı bakım sürerken geçen dakika sayılmaz: planlı süreden zaten düşülmüştür |
| `kullanilabilirlik` | 1 − `planliSuredeDurusDk` / `planliDk`; kayıp varken en çok 0,999 |
| `mtbfSaat` | (`planliDk` − `planliSuredeDurusDk`) / `arizaSayisi`; planlı süre 0 ise `null` |
| `kartlar.baskaVardiyadanDk` | (`/v1/pano`) Vardiya süzgecinde `durusDk`'nın başka vardiyada başlayan kayıtlardan gelen kısmı |
| `mttrDk` | Dönemde başlayıp **biten** arızaların ortalama onarım süresi |
| `arizaSayisi`, `digerKayipSayisi` | Dönemde **başlayan** kayıtlar. Aynı ekipmanda aynı türden, öncekinin bitişinden önce başlayan ikinci kayıt aynı arızadır (çift bildirim): bir kez sayılır, onarımı ilk başlangıçtan son bitişe (18 Aralık 2026). Pareto, kayıp dağılımı, MTTR, "Kim çözüyor" ve bulgular da aynı kuralı kullanır. İptal edilen kayıt hiçbir göstergeye girmez |
| `acik`, `bakimda` | Şu an süren kayıt sayısı (planlı bakım hariç, dönemden bağımsız); şu an planlı bakımda mı |
| `enSikTur.esit` | En çok görülen tür başka bir türle eşitse `true` |

Pareto ve `kayiplar`'daki `adet`, döneme **değen** kayıtları sayar: önceden başlayıp dönemde süren arıza burada vardır, `arizaSayisi`'nda yoktur. Pareto ve `kayiplar` hız ile kalite kayıplarını da içerir. Pareto'da `durus: false` olan satır ekipman duruşuna girmez; `durus: true` satırların toplamı ekipmanların `durusDk` toplamına eşittir.

**Vardiya süzgeci (`vardiya=1|2|3`):** arıza bir kez, başladığı vardiyada sayılır (`arizaSayisi`, `adet`, `mttrDk`); duruş dakikası ise sürdüğü her vardiyaya o vardiyayla kesiştiği kadar yazılır. Süren kayıt (`acik`, `bakimda`, `/v1/pano` `acikIsler`) sürdüğü her vardiyada görünür; `kartlar.acikBaskaVardiyadan` bunların kaçının başka vardiyada başladığını söyler, bu yüzden `acik` vardiyalar arasında toplanmaz. Arıza ve dakikada üç vardiyanın toplamı süzgeçsiz sayıya eşittir; vardiya takvimi 24 saati kapsamıyorsa vardiya dışı dakika hiçbir vardiyaya girmez.

**Pano Pareto'su (`/v1/pano` `paretoOlcu.sure` ve `paretoOlcu.adet`):** her ölçü kendi sırasına göre ilk 15 türü verir (`satirlar`); `tur` ve `toplam` bütün türlerindir. Eski `pareto` (süreye göre ilk 15) ve `paretoSayisi` alanları durur.

**Vardiya ve planlı süre (0.7.0):** `/v1/ana-veriler`'deki `vardiyalar` (`no`, `basSaat`, `bitSaat`; `-1` bir önceki günün 23:00'ü, `26` ertesi günün 02:00'si) ve `takvim` (`calismaGunleri` 0 pazar … 6 cumartesi, `tatiller`) Tanımlar › Vardiya'dan gelir. Gece yarısını aşan vardiya saatlerinin çoğunun düştüğü güne yazılır. Vardiya dışı kayıtta `vardiya` `null` olur.

`GET /v1/disa/arizalar.csv` (`gun` ya da `bas`/`bit`, `ekipman`, `tur`, `kaynak`): süzgece uyan BÜTÜN kayıtlar, eskiden yeniye, üst sınır yok (akışla yazılır); kayıt listesi, geçmiş alma dosyasının şablonu. Son iki sütun arıza türünün ve çözenin adıdır (0.8.0; çözen adı da kod gibi yalnız okuma ya da yönetici anahtarıyla gelir). Emanet bu dosyayı olduğu gibi okur. `GET /v1/uretim` yanıtındaki `kaynak`: `ornek`, `gercek` ya da `yok` (iş adedi girilmemiş).

## Yazma (anahtar gerekir)

`Authorization: Bearer <anahtar>`. Her istemcinin kendi anahtarı olur: `ISTEMCI_ANAHTARLARI=nabiz:<anahtar>,elle:<anahtar>`; kayda `yazan` (açan) ve `kapatan` olarak bu ad yazılır. Eski tek liste `YAZMA_ANAHTARLARI` çalışmaya devam eder (ad: `yazma`). `YONETICI_ANAHTARLARI` her şeyi yazar, düzeltme ve iptali yalnız o yapar (ad: `yonetici`). Tarayıcıdan başka bir siteden gelen istek (`Origin` ya da `Sec-Fetch-Site`) `403` alır. Gövde en fazla 8 KB olabilir (`413`).

```http
POST /v1/arizalar
{ "ekipman": "FL-01", "tur": "FL-HID", "bildiren": "K-O01", "aciklama": "Sol silindirden yağ damlıyor", "baslangic": "2026-11-24T14:05:00+03:00" }
→ 201 + kayıt (durum: "acik")

POST /v1/arizalar/G-20261124-1a2b3c4d/kapat
{ "cozen": "K-SAYDIN", "islem": "Hortum değiştirildi", "bitis": "2026-11-24T14:50:00+03:00" }
→ 200 + kayıt (sure_dk hesaplanır) · zaten kapalıysa 409

POST /v1/arizalar/G-20261124-1a2b3c4d/yeniden-ac  (0.8.0; kaydı açan istemci ya da yönetici)
{ "gerekce": "Onarım tutmadı, hâlâ damlatıyor" }
→ 200 + aynı kayıt (durum: "acik", yenidenAcildi: 1). Bitiş, süre, çözen ve işlem boşalır, eski değerler izde kalır.

POST /v1/arizalar/G-20261124-1a2b3c4d/duzelt      (yalnız yönetici anahtarı; değilse 403)
{ "ekipman": "FL-02", "baslangic": "2026-11-24T14:10:00+03:00", "gerekce": "Yanlış forklift seçilmiş" }
→ 200 + kayıt + iz (eski ve yeni değer). Alanlar: ekipman, tur, baslangic, bitis (kapalı kayıtta), bildiren, cozen, islem, aciklama; gerekce zorunlu. 7 gün sınırı yoktur.

POST /v1/arizalar/G-20261124-1a2b3c4d/iptal       (yalnız yönetici anahtarı)
{ "gerekce": "Deneme kaydı" }
→ 200 + kayıt (durum: "iptal") · zaten iptalse 409. Silme yoktur: kayıt göstergelerden ve listelerden düşer, izde kalır.
```

**Planlı bakım:** aynı kapıdan, tipin önekiyle `<ÖNEK>-PLN` koduyla girilir (forklift `FL-PLN`; önek `/v1/ana-veriler` → `tipler.<tip>.onek`). Bildirilip kapatılınca ekipmanın `bakim.sonBakim` ve `bakim.sonrakiPlan` alanları ondan hesaplanır. Nabız bunu ekipman kartındaki "Planlı bakım yapıldı" ile yapar.

```http
POST /v1/arizalar/ice                             (yalnız yönetici anahtarı; gövde 4 MB)
{ "csv": "Ekipman;Arıza türü;Başlangıç;Bitiş\r\nFL-01;FL-HID;12.03.2025 09:10;12.03.2025 10:40", "dene": true }
→ 200 { okunan, yeni, atlanan, planliBakim, ilkGun, sonGun } · dene olmadan yazar. 7 gün sınırı yoktur, süren kayıt alınmaz; bir satır hatalıysa hiçbiri yazılmaz. Yanıtta `dosyaSatiri` (dosyadaki dolu veri satırı; `okunan` ile aynıdır), `uyarilar` (cümle), `uyariKodlari` ve `kuskulu` (`[{ satir, neden }]`) da döner. Hücre içinde satır sonu, tırnak ve ayraç geçerlidir: dışa aktarılan dosya aynen geri alınır. Alınamayan satır varsa (alan sayısı başlıktan fazla, 32.767 karakteri aşan hücre) ya da tırnak dosya sonuna kadar kapanmıyorsa 400 döner, `satirSorunlari` satırları verir ve hiçbir şey yazılmaz. Kuşkulu satır (tırnak sonraki satırları yutmuş olabilir) denemede `kuskulu`da döner; `onay: true` olmadan yazılmaz (400, kod `onay`). Alan sayısı başlıktan az olan satır okunur, sayısı `uyarilar`da yazar. Üretim ve tanım dosyaları da aynı kapıdan geçer; dosyada olmayan kayda dokunulmaz.

POST /v1/uretim                                   (her yazma anahtarı; WMS için ayrı istemci adı verin)
{ "satirlar": [{ "gun": "2026-12-23", "vardiya": 1, "ekipman": "FL-01", "uretilen": 160, "hatali": 3 }] }
→ 200. Aynı gün, vardiya ve ekipman yeniden gelirse yeni sayı geçerlidir. hatali ve planli_dk isteğe bağlıdır; gönderilmezse kayıtlı değer korunur, kayıt yeniyse hatali 0 sayılır ve planli_dk vardiya takviminden hesaplanır (planli_dk: null takvime döndürür; CSV'de boş hücre kayıtlı değeri korur). Duruş kayıtlardan gelir. CSV'si: POST /v1/uretim/ice
```

**Aynı arıza iki kez:** aynı ekipmanda aynı türden açık kayıt varken yeni kayıt **reddedilmez** (Nabız 4xx'i kalıcı hata sayar), `201` ile birlikte `uyari: { kod: "acik_ariza_var", kayitlar: [...], mesaj }` döner; göstergeler ikisini tek arıza sayar.

**Ayrılan kişi:** kişinin `ayrilis` tarihi varsa (Tanımlar › Kişiler), o günden **sonra** başlayan kayıtta bildiren, o günden sonra biten kayıtta çözen olamaz (`400`, `kod: ayrildi`); ayrılış günü ve önceki günler girilebilir.

**Kaydı kim kapatır (0.6.0):** yalnız kaydı açan istemci (`yazan`) ya da yönetici anahtarı. Başka istemci `403` (`kod: "acan_degil"`) alır, kayıt açık kalır. Yazanı bilinmeyen 0.5.0 öncesi kayıt her yazma anahtarıyla kapanır.

**Rol uyuşmuyor (0.6.0):** çözen operatörse ve arıza türü operatörün gidereceği türden değilse (`operator: false`, ör. hidrolik) kayıt reddedilmez; yanıtta `uyari: { kod: "rol_uyusmuyor", mesaj }` ve kayıtta `rolUyusmuyor: true` olur. Bu kayıt "Kim çözüyor"da teknisyen payına girmez, `rolUyusmuyor` sayısında görünür.

**Yeniden açma (0.8.0):** onarımı reddedilen arıza yeni kayıt açmaz; aynı kayıt sürer. Arıza sayısı 1 kalır, duruş ilk başlangıçtan son kapanışa kadar sayılır (kapanış ile ret arasındaki süre dahil). Reddedilen istekler: kayıt açık (`409 acik`), iptal edilmiş (`409 iptal`), 7 günden önce kapanmış (`409 eski`: yeni arıza bildirilir), ekipman pasif (`400 pasif`), başka istemcinin kaydı (`403 acan_degil`). Eski sürüm bu adresi tanımaz ve `404` döner; Nabız o zaman yeni kayıt açar.

**İptal edilmiş kaydı kapatma:** Nabız iptalden habersiz kapatmayı gönderirse `200` alır, kayıt iptal kalır (kuyruğu hataya düşmez).

Kurallar: Tür ekipmanın tipine ait olmalı. Kişi alanları kişi kodu olmalı (`/v1/ana-veriler`). Metinler en fazla 300 karakter olabilir ve kontrol karakteri içeremez; zorunlu alan (`ekipman`, `tur`, `cozen`, `islem`) yalnız boşluk olamaz. Zaman 7 günden eski ya da gelecekte olamaz (istemcinin saati en çok 5 dakika ileriyse zaman "şimdi" yazılır), takvimde olmayan gün (31 Kasım) `400` alır. Arıza ekipmanın devreye alma tarihinden önce başlayamaz. Gövdede yukarıdakiler dışında alan varsa `400` (adıyla); yanlış yazılan alan sessizce atılmaz. Sentetik kayıt kapatılamaz.

**Kurum kurulumunda planlı süre (`SENTETIK=false`):** varsayım (her vardiya, vardiya takvimindeki süresi kadar; varsayılan 8 saat), kurulum gününden (ya da daha eski ilk gerçek kayıttan) ve ekipmanın devreye alma tarihinden başlar; ondan önceki kayıtsız günler kullanılabilirliğe "hiç durmadı" diye girmez.

**Vardiya takvimi:** `POST /v1/tanimlar/takvim` `{ "vardiyalar": [{ "bas": "07:00", "bit": "15:00" }, …], "calismaGunleri": [1,2,3,4,5,6], "tatiller": ["2027-01-01"] }` (Tanımlar anahtarıyla; örnek veri açıkken `409`). Gönderilmeyen bölüm olduğu gibi kalır.

**Tanımlar:** `POST /v1/tanimlar/<tür>` gövdesi `{ "kayit": {...}, "yeni": true }` ise yalnız ekler; kod varsa `409` (`kod: alan:kod`) ve kaydın adı döner. `yeni` yoksa var olan kayıt düzeltilir (ekrandaki Düzenle ve Excel'den alma).


**Bakım durumu (ekipman satırında `bakim`):** `sonBakim`, `sonrakiPlan`, `gecikmede`, `gecikmeGun`, `bakimdanBeriSaat` (son bakımın bitişinden şu ana kadar çalışılan saat, sayaç; süren bakım yapılmış sayılmaz; bakım sürerken `gecikmede` `false` olur). Son biten gerçek planlı bakım üreticininkinden yeniyse `sonBakim` odur, `sonrakiPlan` ondan bir periyot sonradır. `SENTETIK=false` iken bakım kaydı girilene kadar `sonBakim`, `sonrakiPlan` ve `bakimdanBeriSaat` `null` döner ve `periyotSaat` (bir takvim periyodunun ortalama çalışma saati). Sayaç alanları surum 4 ile geldi.

# Arıza Defteri: proje dokümanı

Bu doküman, kodu ben yazmamış olsam bile projeyi baştan sona anlatabilmem ve savunabilmem için tutulur. Ortak altyapı (GitHub, Cloudflare, VPS, Docker, Caddy, güvenlik temeli, lisans) burada tekrar anlatılmaz: [ysfdurak.com → docs/](https://github.com/ysfdurak/ysfdurak.com/tree/main/docs) ve [sunucu/README.md](https://github.com/ysfdurak/ysfdurak.com/blob/main/sunucu/README.md).

Son güncelleme: 24 Aralık 2026 (0.8.0).

---

## 1. Bir bakışta

| | |
| --- | --- |
| **Ne** | Depo ekipmanı için ortak arıza kayıt servisi ve hikâyeli sentetik veri üreticisi. Web panosu, `/v1` API'si ve MCP kapısı var. |
| **Kimin için** | İki uygulama bağlıdır: Nabız (TPM) arızayı buraya yazar, duruş ve kayıp analizini buradan okur; Nabız Analiz güvenilirlik hesabı için yalnız okur. İnsan olarak bakım şefi ve depo yöneticisi panoya bakar. Emanet ile Usta aynı kurgusal depoyu anlatır ama bu servise bağlı değildir (§8h). |
| **Canlı adres** | https://ariza.ysfdurak.com (doğrulandı 1 Aralık 2026; güncel durum: `DURUM.md`) |
| **Depo** | github.com/ysfdurak/ariza-defteri (doğrulandı 1 Aralık 2026; güncel durum: `DURUM.md`) |
| **Durum** | Yayında, sürüm 0.9.0. Kurum kendi ekipmanı, geçmiş arızası ve vardiya saatleriyle başlayabilir (§8h). Gerçek bir depoda pilot henüz yok. |
| **Kapsam dokümanı** | "Arıza Defteri + Nabız — Kapsam Dokümanı" (Claude Docs) |

## 2. Sorun ve verdiğim kararlar

**Sorun.** Başlarken portföydeki üç proje (Nabız, Usta, Emanet) aynı ham veriye ihtiyaç duyuyordu: hangi ekipman, ne zaman, neden durdu, kim çözdü. Her biri kendi sahte verisini üretseydi kişiler ve ekipmanlar birbirini tutmazdı. Elimde gerçek veri de yok.

| Karar | Neden | Bedeli |
| --- | --- | --- |
| Arıza kaydı **ayrı bir servis**; tasarımda üç okuyucu vardı, bugün Nabız ve Nabız Analiz bağlı | Tek kaynak: aynı ekipman ve arıza iki uygulamada da aynı kayıttır | Servis çökerse tüketiciler eski veriyle kalır. Bunun için her tüketici son veriyi önbellekte tutar. |
| Nabız, Yalın Araçlar'ın modülü değil **ayrı proje** | Kullanıcısı (sahadaki operatör) ve altyapısı (giriş, QR, kalıcı veri) farklı | İki depo, iki kurulum |
| Veri **her gün sentetik** üretilir, rastgele değil **hikâyeli** | Demo canlı görünsün, analizin bulacağı gerçek desenler olsun | Desenleri ben tasarladığım için "bulunan" şey önceden bilinen şey. Mülakatta açıkça söylenir. |
| **Gece toplu üretim, gün içinde canlı görünüm** | Arkada sürekli süreç olmasın ama pano canlı görünsün | Yarının kayıtları veritabanında hazır durur. Görünürlük kuralı tek yerde (store) uygulanmalı. |
| Ücretli API ve yapay zekâ yok | Maliyet sıfır, kural tabanlı analiz açıklanabilir | Bulgular yalnız tanımlı kurallar kadar akıllı |
| VPS'te çalışır | Kalıcı veri, saatlik iş, Nabız'dan yazma | Sunucu bakımı |

## 3. Mimari ve veri akışı

```mermaid
flowchart LR
  S[senaryo.json<br>desen ayarları] --> U[üretici<br>gunuUret gün]
  K[katalog<br>ekipman · kişi · tür] --> U
  U -->|saatlik: eksik günler<br>bugün + yarın| DB[(SQLite<br>ariza · uretim · aylik_ozet)]
  N[Nabız] -->|POST /v1/arizalar<br>yazma anahtarı| DB
  X[Excel / WMS<br>geçmiş kayıt, iş adedi] -->|toplu.js<br>önce dene, sonra yaz| DB
  DB -->|yalnız saati gelen kayıt| SV[servis.js<br>kurallar]
  SV --> W[/v1 + pano/]
  SV --> M[/mcp<br>salt okuma/]
  W --> N & NA[Nabız Analiz]
  M --> C[Claude]
```

**Görünürlük kuralı** projenin kalbidir:

```
üretici 25 Kasım'ı 24 Kasım'da yazar ──▶ veritabanında 12 kayıt hazır
API'ye 25 Kasım 10:20'de sorulur:
  başlangıcı 10:20'den sonra olan kayıt  → hiç dönmez
  başlamış, bitişi 10:20'den sonra olan  → "açık" döner; bitiş, süre, çözen, işlem gizli
  bitmiş                                  → olduğu gibi döner
```

## 4. Teknoloji seçimleri

| Seçim | Neden | Elenen alternatif |
| --- | --- | --- |
| Node 26 (LTS) + yerleşik `node:sqlite` | Pusula, Diyalog ve Destek ile aynı yığın. Güvenlik temeli, Dockerfile ve Caddy kalıpları birebir kullanılır. Ek veritabanı paketi yok. | Python/FastAPI. Kapsam dokümanında bunu yazmıştık. Diğer projelerle kalıp birliği bozulacağı için vazgeçtik. |
| Çerçevesiz HTTP (`node:http`) | Az bağımlılık, her satır okunur, CSP ve başlıklar elde | Express, Fastify |
| Saf fonksiyon üretici + tarihten türeyen tohum | Aynı gün hep aynı çıktıyı verir, testler tekrarlanabilir, geçmiş tek döngüyle dolar | Veritabanında "durum" tutan, adım adım ilerleyen simülasyon. Bir gün kaçarsa zincir bozulurdu. |
| Sunucu içi saatlik zamanlayıcı | Sunucu bir gece kapalı kalsa da açılınca eksikleri tamamlar. Host'ta cron ayarı gerekmez. | Host cron + `docker exec`. Kapsam dokümanında bu vardı. |
| Senaryo JSON | Ek paket gerekmez | YAML. Okunurluk biraz daha iyi ama paket ister. |
| Binom testiyle "tekrarlayan gün" bulgusu | Basit eşik (ör. "%35'ten fazlası aynı gün") 90 günlük veride 4 yanlış alarm verdi. Test yalnız gerçek deseni buluyor. | Sabit eşik, yapay zekâ |
| MCP stateless, salt okuma | Yazma yalnız anahtarlı API'den. MCP'den veri bozulamaz. | Yazma araçları |

## 5. Kod turu

| Dosya | Ne yapar | Dikkat |
| --- | --- | --- |
| `src/cekirdek/katalog.js` | 18 ekipman, 24 arıza türü, 23 kişi. `oran` vardiya başı olasılık, `mttr` medyan onarım süresi, `operator: true` basit duruşu operatörün kendisinin giderdiğini belirtir. | Kod silinmez, yeni kod eklenir (eski kayıtlar bağlı). |
| `src/cekirdek/rastgele.js` | FNV-1a özet + mulberry32 üreteci. Poisson, normal ve ağırlıklı seçim. | Kriptografik değil, yalnız simülasyon için. |
| `src/cekirdek/uretici.js` | `gunuUret(gun)` bir günün kayıtlarını, `vardiyaUretimi` vardiya üretimini üretir. `bakimDurumu`, `izinde`, `carpanlar`, `asinmaCarpani` hepsi tarihten hesaplanır. `bakimGorunumu` API'nin gösterdiği durumdur: saate bakar, bitmeyen bakımı yapılmış saymaz. | Döngü sırası sabit (vardiya → ekipman → tür). Sıra değişirse aynı tohum farklı veri üretir. |
| `src/cekirdek/analiz.js` | `ekipmanOzeti` (MTTR, MTBF, kullanılabilirlik), `pareto`, `kayipDagilimi`, `cozenDagilimi`, `bulgular` | Planlı bakım duruş sayılmaz ve çalışma süresinden düşülür. MTBF/MTTR yalnız arızadan; duruş = arıza, ayar, küçük duruş, başlangıç (docs/KIYAS.md). Dakikalar tek yerden dağıtılır (`dakikaSayaci`): süren arıza şu ana kadar, çakışan kayıt bir kez, döneme düşen kısım; tablo, Pareto ve kartlar bu yüzden tutar. Planlı süre `/v1/uretim` ile aynıdır. |
| `server/store.js` | SQLite. `gunuYaz` önce o günün sentetiklerini siler, sonra yazar (çift kayıt olmaz). `kayitlar` görünürlük kuralını uygular. | Bütün SQL parametreli. |
| `server/servis.js` | Web ve MCP'nin çağırdığı kurallar: girdi denetimi, dönem, pano önbelleği (dakikada bir), gerçek kayıt bildir ve kapat. | Kişi kodu, ekipman kodu ve tür-ekipman uyumu burada denetlenir. |
| `server/app.js` | Yollar, güvenlik başlıkları, CSP, hız sınırı, Origin ve Sec-Fetch-Site denetimi, gövde sınırı, anahtar karşılaştırması (sabit sürede). | Kural içermez. |
| `server/mcp.js` | 9 salt okuma aracı ("kim çözüyor" kapalıyken biri listelenmez) | Kural içermez. Tanınmayan alan sessizce atılmaz, geçerli alanlarla söylenir. |
| `server/toplu.js` | Geçmiş arıza ve vardiya üretimi: CSV'yi denetler, hepsi doğruysa yazar | Bir satır hatalıysa hiçbiri yazılmaz. |
| `src/cekirdek/vardiya.js` | Vardiya saatleri, çalışılan günler, tatiller | Nabız aynı dosyayı kullanır; biri değişirse öteki de değişir. |
| `src/cekirdek/tanimlar.js` | Kurumun ekipman, tür, kişi ve tipleri | Diziler yerinde değişir; kodun geri kalanı fark etmez (§8d). |
| `server/zamanlayici.js` | `uretimiTamamla`: eksik günler, bugün ve yarın; saklama süresini aşanı özetleyip siler. | `uretim` satırları silinmez, eski günler yeniden üretilmez. |
| `web/app.js` | Tek istek (`/v1/pano`), dakikada bir yenilenir. Her metin `textContent` ile yazılır. | Çubuk genişliği CSSOM ile verilir (CSP satır içi stile izin vermez). |

**Desenler nasıl veriye giriyor?** Bir arızanın beklenen sayısı (Poisson ortalaması) şu çarpımla bulunur:

```
kullanım(dk) = 480 × doluluk(0,75) × sezon(kasım 1,35 · aralık 1,25 …) × gün(pazar 0,5 · cumartesi 0,85) × gece(0,6) ± %10   (en çok 480)
ortalama     = tür.oran × yoğunluk(3) × yaş(1 + 0,08 × yıl) × aşınma(x) × kullanım / (480 × 0,75)
             × otonom bakım(forklift, 1 Eylül 2026'dan sonra 0,7)
aşınma(x)    = β · x^(β−1)    x = bakımdan beri ÇALIŞILAN süre / bir periyodun ortalama çalışma süresi
               β türün gizli "asinma" değeri (0 ≤ x ≤ 1 aralığında ortalaması 1: bakım gecikince x > 1, aşınan türde arıza hızla artar)
RT-03 + RT-HID + cuma (1. ve 2. vardiya): ayrıca %65 olasılıkla 1 arıza
Çözen: uzmanlık³ × (vardiyada 1 · vardiya dışı 0,5) ağırlıkla; izindeki seçilmez; uzmanlık < 0,5 ise süre × 2,2
```

**Gerçek sıklık (surum 6, 26.11.2026): veri sahadakinin 10-20 katıydı.** surum 5'e kadar forklift başına yılda ~160 kayıt vardı (sahada ~10), tek bir reach truckta (RT-03) yılda 68 cuma hidrolik arızası. İki neden: senaryoda bütün oranları 3'le çarpan `yogunluk: 3` ve tür oranlarının kendisi.

| Ekipman başına yılda | surum 5 | surum 6 | Sahada |
| --- | --- | --- | --- |
| Forklift: bütün kayıtlar | ~160 | ~9 | 5-15 |
| Forklift: teknisyen arızası | ~63 | ~4 | ayda birkaç değil, yılda birkaç |
| Forklift hidrolik kaçak | 32 | ~2 | 1-3 |
| Konveyör hattı | ~330 | ~32 | sıkışmaların yalnız kayda girenleri |
| RT-03 cuma hidrolik (kronik kusur) | ~68 | ~20 | ayda 1-2 |

- **Nasıl ayarlandı:** Her türe sahada kayda giren yıllık sıklık yazıldı (katalogda tür satırının üstünde `// yılda ~N / ekipman (gerekçe)`), oran buna göre hesaplandı, `yogunluk` 1 oldu. Test: `gerçek sıklık (surum 6)`.
- **Bu yapı uygun değil, şöyle uygulanır:** Sentetik veride desen görünsün diye sıklığı artırmak, bütün analizi geçersiz kılar. Analiz o veride çok başarılı görünüyordu (24/24 doğru, "forklift bakımı 30 → 13 gün"), ama gerçek sıklıkta öneri tersine döndü (30 gün yeterli). Desen görmek için gereken, daha çok arıza değil **daha uzun geçmiştir**.
- **Sonuçları:**
  - Geçmiş 1 yıldan **3 yıla** çıktı (`GECMIS_GUN=1095`, saklama 1100 gün). Bakım yazılımları gerçekte de yılları saklar. Ekipman devreye girmeden önce veri üretilmez (FL-08 2024'te, ST-02 2024 başında alındı).
  - Bulgular ve "kim çözüyor" **180 günle** hesaplanıyor (90 günde RT-03'ün cuma deseni bazen görünüyor, bazen görünmüyordu).
  - Testlerde iki senaryo var: üreticinin mantığı (aşınma, kullanım, izin) **15 kat yoğunlukla** denetlenir, çünkü gerçek sıklıkta bir yılda bu desenleri ayırt edecek olay yok; gerçekçilik ayrıca varsayılan senaryoyla denetlenir.
- **Burada bir test daha yapalım:** Sahadan bir bakım şefine katalogdaki "yılda ~N" tablosunu göster; hangi sayıyı yüksek ya da düşük bulduğunu sor.

**Akü şarjı arıza değildir (surum 5, 26.11.2026):** surum 4'e kadar forkliftte ve reach truckta en sık "arıza" türü "akü şarjı bitti" idi (forklift başına yılda ~96). Şarjın bitmesi şarj planının işidir, ekipman bozulmamıştır; arıza kaydına girerse Pareto'nun tepesine yerleşir ve asıl bozulmaları gizler. Bu yüzden çıkarıldı. `FL-AKU` ve `RT-AKU` kodları kaldı ama artık yalnız gerçek arızayı anlatıyor: **akü soketi ya da kablosu hasarlı** (oran 0,0015 ve 0,0012; teknisyen gerekir, MTTR 45 dk). Sonuç: forklift başına yılda ~163 kayıt (63'ü arıza).
- **Şöyle daha iyi olur:** Sahada bakım ekibi gerektiren forklift arızası ayda birkaç tanedir. Burada hidrolik kaçak tek başına yılda 32. Yoğunluğu düşürmek veriyi gerçekçi yapar, ama analizin aşınmayı görebilmesi için gereken arıza sayısı da azalır. Karar bekliyor.

**Kullanım (V3, surum 4):** Ekipman her vardiyanın tamamında çalışmaz; kullanılan süre sezona, haftanın gününe ve vardiyaya göre değişir (`kullanimDk`). Arıza olasılığı kullanılan süreyle orantılıdır ve aşınma, bakımdan beri geçen güne değil bakımdan beri çalışılan süreye göre ilerler (sayaç).
- **İçeride ne oluyor:** Forkliftte 30 günlük bakım periyodu ortalama 447 çalışma saati eder. Ama mayısta 30 gün ~383 saat, aralıkta ~536 saat (%40 fark). Takvime göre bakım, yoğun dönemde ekipmanı daha "yaşlı" yakalar.
- **API:** `bakimDurumu` artık `bakimdanBeriSaat` (sayaç) ve `periyotSaat` (bir takvim periyodunun ortalama çalışması) döndürür; `/v1/ozet` ve `/v1/ekipman` ekipman satırında görünür. Nabız'ın Bakım ekranı bunu gösterir.
- **Vardiya üretimi de değişti:** planlı süre = ekipmanın o vardiyada kullanıldığı süre (boşta beklediği süre OEE'ye girmez). Duruş, kullanılan süreyle sınırlıdır.
- **Bu yapı uygun değil, şöyle uygulanır:** İlk sürümde sezon arıza oranını doğrudan çarpıyordu ("kasımda her şey daha çok bozulur"). Gerçekte ekipman kasımda daha çok çalıştığı için daha çok bozulur. Etkiyi doğru yere (kullanıma) koymak, takvim-sayaç karşılaştırmasını mümkün kıldı.

**Gizli β (V2):** 10 türün aşınma davranışı var (ör. RT-MAS 2,5, ST-AYR 0,6). Değer API'den verilmez. Nabız Analiz onu kayıtlardan kör tahmin eder, kör deneme sonuçları onun dokümanında.

**Vardiya üretimi (V2, OEE girdisi):** `vardiyaUretimi(gun, kayitlar)` her ekipman ve vardiya için şunları üretir: planlı süre (kullanım − planlı bakım; V3'ten önce 480 dk − planlı bakım), duruş (o vardiyada başlayan arızalar), iş adedi (ideal hız × çalışma × %68–88 performans; hız kaybı varsa ×0,85) ve hatalı adet (binde 4 + kalite arızası başına %1). `/v1/uretim` yalnız bitmiş vardiyaları gösterir. Nabız OEE'yi bundan hesaplar.

**Sürüm:** `senaryo.json` → `surum` değişince saklanan günler yeni kurallarla kendiliğinden yeniden üretilir (gerçek kayıtlara dokunulmaz). V0 → 1, aşınma → 2, performans aralığı → 3, kullanım ve sayaç → 4.

## 6. Sunucu ve yayın

Ortak kalıp: [sunucu/README.md](https://github.com/ysfdurak/ysfdurak.com/blob/main/sunucu/README.md). Bu projeye özgü olanlar:

- Kurulum: `bash ~/ysfdurak.com/sunucu/kurulum-ariza.sh`. Kodu çeker, `.env`'i yazma ve MCP anahtarlarıyla üretir, konteyneri kurar, Caddy'yi yeniden başlatır.
- Önce Cloudflare'de `ariza` için A kaydı açılmalı (proxy açık).
- Konteyner: `ariza-defteri`, `web` ağında, port açmaz. Salt okunur kök, `cap_drop: ALL`, 256 MB bellek.
- İç erişim: Nabız ve Nabız Analiz aynı ağdan `http://ariza-defteri:8080/v1/...` ile internete çıkmadan okur.
- Güncelleme: birleşen ve testleri yeşil değişikliği sunucudaki `ysf-guncelle` 5 dakika içinde kendiliğinden kurar; kap sağlıksızsa eski imaja döner. Elle kurulum yalnız ilk seferdedir.
- Yedek: sunucunun gece yedeğine dahildir (`tools/yedek.mjs`, çalışırken tutarlı kopya). Sentetik kayıtlar ayrıca tarihten yeniden üretilebilir.
- Elle yeniden üretim: `sudo docker exec ariza-defteri node --disable-warning=ExperimentalWarning tools/uret.js --gun 30 --yeniden`

## 7. Testler

`npm test`: 136 test (24 Aralık 2026). Başlıca dosyalar:

| Dosya | Neyi kanıtlıyor |
| --- | --- |
| `uretici.test.js` | Aynı gün aynı çıktı. Kayıtlar tutarlı. RT-03 cuma payı %40'ın üstünde. Sorter'da Murat'ın payı %70'in üstünde, izindeyken ortalama onarım 1,4 katından uzun. Geciken bakımda arıza 1,4 katından sık. Otonom bakımdan sonra forklift arızası azalıyor. |
| `analiz.test.js` | MTTR, MTBF ve kullanılabilirlik elle hesaplananla aynı. Pareto sırası ve kümülatif doğru. Üç farklı 180 günlük dönemde bulgular **yalnız** RT-03 cuma ve sorter/Murat. |
| `karar.test.js` | 18 Aralık kararları: kim çözüyor yetkisi (API, pano, MCP), ayrılış tarihi, çift kayıt uyarısı ve tek sayım, istemci anahtarı/düzeltme/iptal/iz, eski tek anahtar ve Nabız istek biçimi, 0.2.0 veritabanı, demo MCP'de ziyaretçi adı. |
| `gosterge.test.js` | Sabit saatte: süren arıza, gece yarısını aşan arıza, çakışan kayıt, süren bakım, planlı sürenin `/v1/uretim` ile eşitliği, Pareto = tablo, kesilen liste, süzgeçler. |
| `kuruma-hazir.test.js` | Kurumun FL-01'i kaybolmuyor, 300 kişi tek dosyada alınıyor, geçmiş kayıt ikinci kez çift açılmıyor, 07-15-23 vardiyası, WMS iş adedi; 1.000 ekipman, 1.000 kişi, 20.000 geçmiş kayıt. |
| `denetim-24.test.js` | Hurdadaki ekipmanın bakım uyarısı, kurum panosunun başlığı, kılavuzdaki dosya adı. |
| `durum-belgesi.test.js` | `DURUM.md` geride kalmış bir sürümü "sonraki adım" diye göstermiyor. |
| `ekran/` | Sabit saatli sunucu (12.12.2026 00:30, RT-03 arızalı) üzerinde ekran testleri: aynı sayı her yerde aynı mı, TR/EN, telefon düzeni, CSV. Araç: ysfdurak.com/sablonlar/ekran-testleri. |
| `store.test.js` | Yeniden yazmada çift kayıt yok. Gelecek kayıt görünmüyor, açık arızanın sonucu gizli. Zamanlayıcı ikinci çalıştırmada bir şey yapmıyor, eski kayıt özetleniyor. |
| `api.test.js` | Güvenlik başlıkları, 400/404, gelecek kaydın 404 dönmesi, yazmada 401/403/413/409, hız sınırında 429, MCP anahtarsız 401, araçların salt okuma olması. |
| `gercek-ip.test.js` | Sahte `X-Forwarded-For` / `CF-Connecting-IP` ile hız sınırı atlatılamıyor. |
| `tarayici/duman_test.py` | Pano açık temada, koyu temada ve telefonda açılıyor, veri doluyor, konsolda hata ve CSP ihlali yok. |

Örneklem (24 Kasım 2026, yerel):

| Adım | Beklenen | Gözlenen | Durum |
| --- | --- | --- | --- |
| Panoyu aç | KPI, akış, Pareto, 18 ekipman | Hepsi dolu, açık arıza turuncu | ✓ |
| `/v1/arizalar/S-<yarın>-001` | 404 | 404 | ✓ |
| Anahtarsız POST | 401 | 401 | ✓ |
| Güvenlik taraması (`tara.py --audit`) | Temiz | Temiz | ✓ |
| Canlı adres | Açılır, başlıklar gelir | Açılıyor (1 Aralık 2026) | – |

Ekran görüntüleri: `docs/ekranlar/pano.png`, `pano-koyu.png`, `pano-telefon.png`.

## 7b. Pilot çıkışı denetimi (2 Aralık 2026)

Nabız ve Nabız Analiz ile birlikte çalıştırıldı; pano telefonda ve masaüstünde incelendi. TPM'in pilot bitiş ölçütleri Nabız deposunda (`docs/PROJE.md` §7e).

| Bulgu | Düzeltme | Test |
| --- | --- | --- |
| "Canlı akış"ta yalnız saat yazıyordu; kayıtlar günlere yayıldığı için sıra karışık görünüyordu ("09:18, 00:23, 10:29, 10:28, 04:04…") | "Bugün 09:18", "Dün 00:23", "01.12 10:29" | Tarayıcı duman testi |
| "Sentetik veri · canlı" işareti (4,47), uyarı rengi (4,45) ve "düşük risk" rozeti (3,89) AA altında | Renkler koyulaştırıldı | `tests/erisilebilirlik.test.js`, axe |
| Kaydırılan akış ve telefonda yana kayan ekipman tablosu klavyeyle odaklanamıyordu | Odaklanabilir, adlı bölgeler | Tarayıcı duman testi, axe |

Kapasite notu: hız sınırı (dakikada 60) iç ağdan gelen Nabız, Emanet ve Nabız Analiz isteklerine uygulanmıyor; değişiklik gerekmedi.

## 7c. Kıyas: standart tanımlar ve bakım yazılımları (2 Aralık 2026)

Ayrıntı: [KIYAS.md](KIYAS.md). İki tanım hatası bulundu ve düzeltildi:

```
Önce                                             Şimdi
MTBF paydası = planlı bakım dışı HER kayıt        yalnız arıza (EN 13306)
MTTR'ye 5-10 dk'lık küçük duruşlar giriyor         yalnız arızanın onarım süresi
Hız ve kalite kaydının süresi duruşa ekleniyor     duruş = arıza, ayar, küçük duruş, başlangıç
  (performans oranında da düşüyordu → iki kez)       (DURUS_KAYIPLARI, Nabız'la aynı tanım)
```

Üretici sürümü 6 → 7: sunucuda saklanan sentetik günler yeni kuralla kendiliğinden yeniden üretilir; gerçek kayıtlar
değişmez. Rakip bakım yazılımlarıyla özellik kıyası ve kararını bekleyen "operatör sorumlu seçebilsin mi?" sorusu
KIYAS.md §2'de.

## 8. Bilinen sınırlar ve sonraki adımlar

- Bulguları üreten desenler önceden bilinen desenler. Gerçek veride ayar gerekir (en az örnek sayısı, test eşiği).
- Kurumda iş adedi girilmediyse planlı süre varsayımdır: her vardiya, takvimdeki süresi kadar dolu sayılır. Ekipmanın gerçek kullanım saati (saat sayacı) yoktur; ekranda "varsayım" yazar.
- Kişi girişi yok, yetki anahtarla. "Gördüm" işareti yalnız o tarayıcıda durur.
- Tek depo varsayılır: iki depoda aynı FL-01 kodu çakışır.
- Pasife alınan ekipmanın eski kayıtlarından doğan bulgular (tekrarlayan arıza, tekrarlayan gün) dönem geçene kadar görünür; yalnız bakım uyarısı kalkar (§8h).
- Sırada: gerçek bir depoda pilot ve arıza kodlarına kök neden (ISO 14224).

## 8b. Kuruma hazır paket ve yük testi (0.3.0, Aralık 2026)

Ortak parçalar `ysfdurak.com/sablonlar/kurum-paketi`'den (README'si öğretici: OIDC akışı, CSV enjeksiyonu, VACUUM INTO, yük
testi tasarımı). Kurulum komutları: `docs/SUNUCU_KURULUMU.md` → "Kuruma hazır paket".

Excel'e aktarma (dönem özeti: arıza, duruş, MTTR, MTBF, kullanılabilirlik, bakım gecikmesi; `/v1/disa/ozet.csv`), yedek aracı
(`tools/yedek.mjs`), 0.2.0 → 0.3.0 sürüm geçişi testi, `/healthz` sürüm. Nabız'ın yük testinde birlikte çalıştı (500 kullanıcı,
en çok 136/256 MB). Nabız'da bulunan `Intl` bellek birikmesi burada da vardı (`istanbulGunu`, vardiya saati); düzeltildi ve
`tests/zaman.test.js` ile korunuyor.


**Burada bir test daha yapalım:** yük testi **demo kipinde** yapıldı (her sanal kullanıcı ayrı deneme alanı = en kötü bellek durumu).
Kurum kipinde (tek veritabanı, girişli oturumlar, eşzamanlı yazma) ölçülmedi: SQLite'ın tek yazar kilidi orada belirleyici olur.
Pilot verisiyle `DEMO_MODE=false` + oturum açan senaryoyla bir tur önerilir.
**Şöyle daha iyi olur:** web kancası kuyruğu bellekte; sunucu yeniden başlarsa bekleyen olay kaybolur. Kurum kayıp kabul etmiyorsa
veritabanında "giden kutusu" (outbox) tablosu + yeniden deneme. OIDC şu an sahte ve sertifikalı sağlayıcıyla denendi; gerçek Entra/Keycloak
ile CI testi (Docker'da Keycloak) bir sonraki adım.

**Mülakatta sorulabilir:**
- Arıza Defteri'nde neden OIDC yok? (kullanıcısı insanlar değil, sistemler: anahtarlı API)

## 8c. İngilizce sürüm: anahtar tabanlı çeviri (Aralık 2026)

İlk İngilizce sürüm ekrana giren metni sözlükten çeviren bir DOM çevirmeniydi. Aralık 2026'da portföyün altı projesi
anahtar tabanlı çeviriye geçti (gerekçe ve araçlar: ysfdurak.com `araclar/i18n/README.md`, WDL `docs/15`).

| Ne | Nasıl |
|---|---|
| Arayüz metni | `__('Türkçe metin', [değer])` (`web/i18n.js`), İngilizcesi `web/i18n-en.js` |
| Sunucu iletisi (bulgu, hata) | `server/i18n.js` aynı kataloğu yükler; istek dili `AsyncLocalStorage` ile isteğe bağlıdır (eşzamanlı isteklerin dili karışmaz). Arayüz `X-Dil: en` gönderir; Nabız gibi API okuyucuları göndermez, Türkçe alır |
| Ekipman, arıza türü, kayıp adı | `katalog.js`'te `__n('…')` ile işaretli: metni değiştirmez, katalogda yer alır. Modül başlangıçta bir kez yüklendiği için o an istek dili yoktur; çeviri gösterimde `__d()` ile yapılır (`el()` yardımcısı) |
| Yüzde | Türkçede `%36`, İngilizcede `36%` (`yuzde()`) |

**Tuzak:** Sunucu modüllerinin `__`/`__n` kullanabilmesi için çevirmen modülün gövdesinden önce kurulmalıdır; her modül
`server/i18n.js`'i içe aktarır (ESM içe aktarımları gövdeden önce çalışır). Sınıf adı (`'rozet risk-' + r`) ve SQL
parçası dönüştürücüde metin sanılmıştı; araç artık öznitelik nesnesindeki `class`, `id` gibi değerlere ve SQL'e dokunmaz.

**Mülakat:** "Aynı API hem arayüze hem başka servislere hizmet veriyorsa dil nasıl seçilir?" → İstek başlığıyla; başlık
yoksa varsayılan Türkçe, böylece makine okuyucuları değişmeyen bir sözleşme görür.

## 8d. Tanımlar ekranı: ana veriyi kod yazmadan değiştirmek (17 Aralık 2026)

**Sorun.** Ekipman, arıza türü ve kişi `src/cekirdek/katalog.js` dosyasında sabitti. Demo için yeterliydi ama bir kurum
kendi forkliftini ekleyemiyordu; Nabız'ın kör testinde de "tanım yapabilmek için ekran" istendi.

**Neden "katalogu veritabanına taşı" değil.** Katalog 4 dosyada, 48 yerde doğrudan dizi olarak okunuyor ve örnek veri
üreticisi aynı dizilerle her günü tohumdan yeniden üretiyor. Hepsini veritabanından okuyan bir yapıya geçmek büyük bir
yeniden yazımdı. Seçilen yol: diziler yerinde kalır, açılışta ve her değişiklikte yerleşik hâlden baştan kurulur ve
eklenenlerle doldurulur (`tanimlar.js → uygula`). Kodun geri kalanı hiçbir şey fark etmez.

**Üreticinin dokunulmazlığı.** `katalog.js` açılıştaki hâlin dondurulmuş kopyasını tutar (`YERLESIK`); üretici yalnız
onu okur. Sonuç: aynı gün hep aynı kayıtları üretir (test: `gunuUret` çıktısı tanım eklendikten sonra değişmez),
eklenen ekipmana uydurma arıza yazılmaz, demoda örnek ekipmanın adı değişse de geçmişi aynı kalır.

| Karar | Neden | Alternatif ve neden seçilmedi |
|---|---|---|
| Kod sonradan değişmez, kayıt silinmez (pasif) | Eski arıza kayıtları koda bağlı; silinen kod "tanınmayan ekipman" olurdu | Kod değiştirmeyi bütün kayıtlarda güncellemek: Nabız ve Nabız Analiz de kopyasını tutuyor, hepsine yayılmazdı |
| Ekipmanın tipi, türün tipi/kaybı değişmez | Geçmiş OEE (ideal hız tipe bağlı) ve kayıp dağılımı yanlış hesaplanırdı | Değişince geçmişi yeniden hesaplamak: hangi tarihte değiştiği bilinmeden yanlış olur |
| Demoda herkes değiştirir, gece silinir | Ziyaretçi özelliği deneyebilsin; ama Arıza Defteri'nde kişisel deneme alanı yok, eklenen herkese ve Nabız'a görünür | Salt okunur demo: özellik görülemezdi. Kişisel alan: tek ortak veri tabanı tasarımına aykırı |
| Demoda günlük sınır (ziyaretçi başına 100), liste başına en çok 60 eklenen | Kötüye kullanım ve yanlışlıkla toplu ekleme | Giriş zorunluluğu: demoda hesap yok |
| Ad: 2–60 karakter, harf/rakam ve birkaç işaret | Kaba ya da biçim taşıyan metin herkese görünür | Küfür süzgeci: hiçbir liste tam değil; gece silinme ana önlem |
| Kurumda yönetici anahtarı (`TANIM_ANAHTARLARI`), yoksa salt okunur | Kullanıcı hesabı yok; anahtar en sade yetki | Rol tabanlı giriş: ayrı bir proje kadar iş |
| `ORNEK_TANIMLAR=false` ile kurum boş liste başlar, tipler hazır gelir | Kurgusal ekipman kurumun listesine karışmasın; forklift, reach truck gibi tipler geneldir | Kurumda örnekleri tek tek pasife almak: 65 kayıt |
| Yeni tipin öneki (TP) planlı bakım kodunu verir (TP-PLN) | Planlı bakım kaydı tipe bağlı; önek değişirse kayıt bağı kopar, bu yüzden sabit | Önek yerine tip kodunu kullanmak: kayıt kodları biçimsizleşirdi |

**Excel.** Her liste `/v1/disa/tanimlar-{tur}.csv` ile iner; aynı dosya içe aktarmanın şablonudur. İçe aktarma iki
adımlıdır: önce `dene` (yazmadan denetler, satır numarasıyla hata verir), sonra uygula. Bir satır hatalıysa hiçbiri
yazılmaz (tek veri tabanı işlemi). Türkçe ve İngilizce başlık, `;` ve `,` ayraç, ondalık virgül (`mekanik:0,8`) okunur.

**Bu ekran şunu engeller:** biçimsiz kod, var olan kodu ikinci kez ekleme, tipi değiştirme, başka tipin arıza türünü
ekipmana bağlama, pasif ekipmana yeni arıza açma, kullanılan öneki tekrar alma. **Engellemez:** yanlış ad, yanlış bölge
(düzeltilebilir), aynı ekipmanı iki farklı kodla ekleme (insan kontrolü).

**Burada bir test daha yapalım.** Bir bakım şefine boş kurulumda "kendi 3 forkliftini, 5 arıza türünü ve ekibini Excel'le
yükle" görevi ver; nerede takıldığını not et (özellikle arıza türünün "kayıp" seçimi: 6 büyük kayıp sahada her zaman bilinmez).

**Şöyle daha iyi olur.** Nabız ana veriyi saatte bir alıyor; tanım değişince onlara haber veren bir uç
(webhook) eklenirse yeni ekipman anında görünür. Şimdilik "en geç bir saat" kuruluma yazıldı.

## 8e. İzleme yerinden göstergeye: süzgeçli pano (17 Aralık 2026)

**Soru.** Arıza Defteri'ne kayıt Nabız'dan ya da API'den girer; kendi kayıt ekranı yoktur (aynı arıza iki yerden girilmesin).
O hâlde buranın işi bakım şefinin ve yöneticinin bakacağı göstergedir. Eski pano sabit dönemlerle doluydu: kartlar 24 saat,
kullanılabilirlik 30 gün, Pareto 30 gün, bulgular 180 gün; tip ya da ekipmana göre süzülemiyordu.

| Karar | Neden | Alternatif ve neden seçilmedi |
|---|---|---|
| Tek süzgeç (dönem, tip, ekipman, vardiya), bütün sayılar aynı dönemi kullanır | Farklı pencereler yan yana çelişir: "dün 3 saat duruş, kullanılabilirlik %98" | Karta ayrı ayrı dönem: hata defterindeki "bir ekranda tek zaman penceresi" kuralına aykırı |
| Kullanılabilirlik kartı seçilen dönem + "kıyas: son 30 gün" | 24 saatte oran oynaktır; dayanak görünür kalır | Kartı 30 güne sabitlemek: süzgeçle uyuşmaz |
| Varsayılan son 24 saat (kullanıcı kararı), `PANO_DONEM` ile değişir, tarayıcı son seçimi hatırlar | Bakım şefinin sabah sorusu "dün ne oldu" | 7 gün: sakin günde daha dolu görünür ama sabah sorusunu cevaplamaz |
| Kullanılabilirlik planlı süreyle ağırlıklı | Kısa çalışan ekipmanın oranı depo toplamına ağır basmasın (eski kart ekipman ortalamasıydı) | Ortalama: Nabız OEE'sinin "oranların ortalaması alınmaz" kuralıyla çelişir |
| Süzgeç adres satırında | Bağlantıyla paylaşılır ("şu ekipmanın 30 günü") | Yalnız tarayıcı hafızası: paylaşılamaz |
| "Canlı akış" yerine "Açık işler + dönemin kayıtları", boşken "son kayıt şu" | Gerçek depoda günde birkaç kayıt olur; akış çoğu zaman boş ya da bayat görünür | Akışı tutmak: demoda dolu, kurumda boş bir ekran |
| Pareto: çubuk + kümülatif çizgi aynı 0–%100 ölçekte, %80 çizgisi; süre/adet | Klasik Pareto okuma biçimi; ilk çubuğun tepesi ile çizginin ilk noktası aynı yerde | Çubuğu kendi ölçeğine büyütmek: ilk denemede yapıldı, çizginin ilk noktası çubuğun altında kaldı, yanıltıcı |
| Dikkat çekenler: eylem bağlantısı ve "gördüm" | Bulgu söylüyordu ama ne yapılacağını söylemiyordu; her gün aynı bulgu yeni gibi geliyordu | Sunucuda onay kaydı: giriş yok, kişi başına tutulamaz |
| Yeni bulgu: tekrarlayan arıza | Onarımdan kısa süre sonra aynı arıza = onarım kalıcı olmadı; bakımda temel göstergelerden | Her 7 gün içi tekrarı bulgu saymak: sık türlerde (sıkışma) sürekli alarm. Türün sıklığıyla beklenenden fazlası aranır |
| Kim çözüyor: iş yükü dağılımı + düzenli çözen kişi sayısı, hız sıralaması yok | Zor arıza en deneyimliye gider; kişi başına süre "kim yavaş" listesine döner | Kişi başına MTTR: adil değil, sahada güveni bozar |

**Tekrarlayan arıza nasıl hesaplanır.** Son 30 günde aynı ekipman ve aynı tür için ardışık kayıtların arası (öncekinin
bitişinden sonrakinin başlangıcına) ölçülür. Türün 180 günlük sıklığı, aynı tipteki ekipman sayısına bölünerek ekipman
başına günlük sıklık λ bulunur. İki yol: (1) tek bir ara bile `1 − e^(−λ·ara) < 0,01` kadar kısaysa (onarımdan saatler
sonra), (2) 7 gün içi tekrar sayısı binom testiyle beklenenden anlamlı fazlaysa (p < 0,01, en az 2 tekrar). Operatörün
kendi giderdiği türler ve küçük duruşlar girmez. Örnek veride RT-03'ün hidroliği "onarımdan 8 saat sonra" diye çıkıyor.

**Düzenli çözen kişi.** Tipin onarımlarının en az %15'ini ve en az 3 onarımı yapan kişi. %89'a %11 dağılımda ikinci kişi
yedek sayılmaz; böylece "tek kişiye bağımlılık" bulgusu ile kartın söylediği aynı olur (ilk denemede eşik %10'du, kart
"2 kişi" derken bulgu "tek kişi" diyordu: alan uzmanı bakışıyla yakalandı).

**Burada bir test daha yapalım.** Bir bakım şefine "dünkü en büyük kaybı bul ve kimin üzerinde olduğunu söyle" görevi ver;
süzgeci kullanmadan mı, kullanarak mı çözüyor, kaç dokunuşta?

**Şöyle daha iyi olur.** "Gördüm" işareti tarayıcıda tutuluyor; ekip panosu olarak kullanılırsa kim neyi gördü bilinmez.
Kurum kurulumunda giriş gelirse sunucuda tutulmalı.

## 8f. Kim neyi görür, kim neyi düzeltir (0.5.0, 18 Aralık 2026)

Kör test ön testinden sonra Yusuf'un kararları. Arıza Defteri'nde kişi girişi yok; yetki **anahtarla** kurulur.

| Karar | Nasıl uygulandı | Neden böyle |
| --- | --- | --- |
| "Kim çözüyor" kişiyi değerlendirir | Kurumda `KIM_COZUYOR=kapali` varsayılan; `anahtar` ile `OKUMA_ANAHTARLARI`/`YONETICI_ANAHTARLARI` ister. Pano bölümü gizlenir ya da anahtar sorar; `/v1/cozenler` 404/401; MCP aracı listelenmez; "tek kişiye bağımlılık" bulgusu (ad ve pay) da yetkisize gitmez | Kişi bazlı ölçüyü yalnız yönetici ve ekibinin lideri görür (portföy kuralı). Ekranda gizlemek yetmez: veri API'den de gelmemeli |
| Ayrılan kişi | Kişiye `ayrilis` tarihi (Tanımlar ekranı, Excel sütunu). Sonraki günde başlayan kayıtta bildiren, sonraki günde biten kayıtta çözen olamaz | Sahada ayrılmış kişi arıza kapatamaz; ama geç girilen kayıt (önceki günler) meşrudur. Pasif ayrı kalır: pasif "yeni işlemde seçilmez" demektir, tarih vermez |
| Aynı arıza iki kez | Reddedilmez, `uyari` döner; panoda "Aynı arıza zaten açık" etiketi. Göstergeler `cakisanlariBirlestir` ile tek arıza sayar (ilk başlangıçtan son bitişe) | Nabız 4xx'i kalıcı hata sayar; reddetmek kapatma kuyruğunu takardı. Çift sayım MTBF'yi yarıya indiriyordu |
| Her istemciye ayrı anahtar | `ISTEMCI_ANAHTARLARI=nabiz:..,elle:..`; kayıtta `yazan`/`kapatan`; `ariza_iz` tablosu (ekle, kapat, düzelt eski/yeni, iptal). Düzeltme ve iptal yalnız `YONETICI_ANAHTARLARI`. Silme yok, `iptal` sütunu | Kim yazdı bilinmiyordu, yanlış kayıt göstergeyi kalıcı bozuyordu. Eski `YAZMA_ANAHTARLARI` çalışır (ad `yazma`): Nabız'ın kurulumu bozulmaz |
| Demo MCP | Demoda araçlar `yerlesikIle()` içinde çalışır: katalog bir anlığına hazır tanımlara döner, sonra geri yüklenir (eşzamanlı, araya istek giremez) | Ziyaretçinin ekipman adına yazdığı talimat Claude'a veri diye gidiyordu (istem enjeksiyonu) |

**Neden "iptal" ve "silme" değil?** Bakım verisi denetlenir: bir arıza kaydı kaybolursa MTBF düzelir ama kimse nedenini
bilemez. İptal, göstergeden düşürür ve izde kim, ne zaman, neden diye kalır. Alternatif (gerçek silme + ayrı arşiv) iki yerde
tutarlılık ister; tek sütun daha basit.

**Kendini sına:** İptal edilmiş açık kaydı Nabız kapatmaya çalışırsa ne olur, neden? (200 döner, kayıt iptal kalır:
Nabız 409'u kalıcı hata sayıp kuyruğunu hataya düşürürdü.)

## 8g. Kişi alanı, kapatma yetkisi, rol uyuşmazlığı (0.6.0, 19 Aralık 2026)

Tur 2 sorularına Yusuf'un kararları.

| Karar | Nasıl uygulandı | Neden böyle |
| --- | --- | --- |
| Anahtarsız okumada kişi alanları boş | `kisiGizle()`: kurumda (`KIM_COZUYOR` `acik` değil) `/v1/arizalar`, `/v1/arizalar/{id}`, `/iz` (düzeltmedeki eski/yeni kişi kodu dahil), `/v1/ekipman/{kod}` ve panodaki kayıtlarda `bildiren`/`cozen` `null`. Okuma ya da yönetici anahtarıyla tam. MCP, "kim çözüyor" kapalıyken kişi vermez. Demoda değişmez | "Kim çözüyor" kapatılmıştı ama aynı ölçü ham listeden (her kaydın çözeni ve süresi) yeniden hesaplanabiliyordu (defter #529). Nabız ve Nabız Analiz kişi alanını kullanmaz: kurumda ek kurulum adımı gerekmez (A seçeneği okuma API'sine anahtar şartı koyup iki uygulamanın kurulumunu değiştirirdi) |
| Kaydı yalnız açan istemci ya da yönetici kapatır | `arizaKapat`: `yazan` doluysa ve kapatan başka istemciyse `403 acan_degil`; yönetici her kaydı kapatır. Yazanı bilinmeyen 0.5.0 öncesi kayıt her yazma anahtarıyla kapanır | `elle` Nabız'ın açtığı kaydı kapatınca iki uygulamada farklı çözen ve saat kalıyordu. Denetim, "zaten kapalı" (409) denetiminden önce: yetkisiz istemci kaydın durumunu da öğrenmez |
| Çözen rolü uyuşmuyorsa uyarı | `rolUyusmuyorMu()` (analiz.js): çözen operatör ve tür `operator: false` ise kayıt kabul, `uyari.kod = rol_uyusmuyor`, kayıtta `rolUyusmuyor: true`, panoda "Rol uyuşmuyor" etiketi. `cozenDagilimi` bu kaydı teknisyen payına katmaz, `rolUyusmuyor` sayısında gösterir | Reddetmek Nabız'ın kapatma kuyruğunu kalıcı hataya düşürürdü (4xx); kabul edip saymak ise "kim çözüyor"u yanıltırdı |
| Demoda yerleşik tanımlar | Değişiklik yok: ziyaretçi adı ve pasifliği değiştirebilir | Kullanıcı kararı: gece sıfırlanır, sorun değil |

**Kendini sına:** Kurumda Nabız'ın ekipman geçmişi ekranında çözen adı neden görünmez ve bu bir hata mıdır? (Nabız `/v1/arizalar`'ı
anahtarsız okur; kişi alanı `null` gelir, ekran yalnız süreyi gösterir. Bu kararın beklenen sonucudur.)

## 8h. Kuruma hazırlık ve denetim düzeltmeleri (0.7.0, 0.7.1 ve 0.8.0, 24 Aralık 2026)

**Sorun.** Demo kusursuz çalışıyordu ama bir kurum kendi verisiyle başlamaya kalkınca takılıyordu. Denetimde boş kurulum
açılıp gerçek bir bakım şefinin ilk günü oynandı.

| Ne oluyordu | Şimdi | Neden böyle |
| --- | --- | --- |
| Kurumun FL-01'i "eklendi" denip listede görünmüyordu (örnek katalogla aynı kod) | Kurum kaydı kendi koduyla durur; eski sürümde kaybolan kayıt güncellemeyle geri gelir | FL-01 her depoda vardır; kod çakışması olağan durumdur |
| Liste başına 60 kayıt sınırı kurumda da geçerliydi | Kurumda 5.000 ekipman ve kişi; 60 sınırı yalnız demoda | Sınır, herkese açık demoyu korumak içindi |
| Geçmiş arıza alınamıyordu, en çok 7 gün geriye yazılıyordu | Tanımlar › "Geçmiş ve üretim": Excel'den eski arıza ve bakım | Bir yıllık geçmiş olmadan bakım aralığı ve tekrarlayan arıza hesaplanmaz |
| Vardiyalar kodda 08-16-24 idi | Tanımlar › Vardiya: saatler, kapalı günler, tatiller | 07-15-23 çalışan depoda arıza yanlış vardiyaya yazılıyordu |
| OEE'nin iş adedi girilemiyordu | CSV ya da `POST /v1/uretim` ile gün + vardiya + ekipman | Kurumda üretici kapalıdır; sayı WMS'ten gelmeli |
| Yalnız iş adedini düzelten üretim dosyası kayıtlı hatalı adedi 0'a, planlı süreyi takvime çekiyordu; "Hatalı" alanı düşen satırda planlı süre hatalı adet diye yazılıyordu | Dosyanın söylemediği alan kaydı değiştirmez; alanı düşmüş ya da satır yutmuş kısa satır onay ister, sağlam kısa satır uyarı vermez | "Yazmıyor" ile "boş" aynı şey değildir |
| Hurdaya ayrılan forkliftin "planlı bakım 30 gündür gecikmede" uyarısı hiç kapanmıyordu (0.7.1) | Pasif ekipmanın bakımı beklenmez; yeniden açılırsa uyarı döner | Kapanmayan uyarı bütün listeye güveni azaltır |
| Nabız'da reddedilen onarım ikinci arıza açıyordu, kapanış ile ret arasındaki 8 saat duruş sayılmıyordu (0.8.0) | Aynı kayıt yeniden açılır (`/yeniden-ac`), eski çözüm izde kalır; 7 günden önce kapanan kayıt açılmaz | Arıza bitmediyse yeni arıza yoktur. Haftalar sonra dönen arıza ise yenidir: aradaki çalışma duruş değildir |
| Kurum panosunun başlığında "Yıldız Ev & Yaşam deposu" yazıyordu (0.7.1) | `KURUM_ADI` ayarı; boşsa yalnız "Arıza Defteri" | Kurum kendi panosunda başka şirketin adını görmemeli |

**Gece yarısını aşan vardiya hangi güne yazılır?** 23:00–07:00 vardiyasının bir saati dünde, yedi saati bugündedir. Kural:
vardiya, saatlerinin **çoğunun düştüğü güne** yazılır. `src/cekirdek/vardiya.js`:

```js
export function aralikKur(bas, bit) {
  const b = bas === 24 ? 0 : bas, s = bit === 0 ? 24 : bit;
  if (s > b) return { basSaat: b, bitSaat: s };                    // 08-16: aynı gün
  return 24 - b >= s ? { basSaat: b, bitSaat: s + 24 }             // 16-02: başladığı gün (16..26)
                     : { basSaat: b - 24, bitSaat: s };            // 23-07: bittiği gün (-1..7)
}
```

- `basSaat: -1` "bir önceki günün 23:00'ü" demektir. Böylece gün başına eklenen tek bir sayı yeter, ayrı tarih alanı gerekmez.
- **Yanlış yol:** arızanın takvim gününe bakmak. 23:40'taki arıza dünün 3. vardiyasına yazılır, bugünkü vardiyanın duruşu eksik kalırdı.

**Toplu giriş neden "hep ya hiç"?** 4.000 satırlık dosyanın 12 satırı hatalıysa kalanını yazmak, kullanıcıyı hangi satırın
girdiğini aramaya zorlar. `toplu.js` önce bütün satırları çözer, hataları satır numarasıyla toplar (en çok 20'sini yazar), hata
varsa hiçbir şey yazmaz. Aynı dosya ikinci kez alınırsa ekipman + tür + başlangıcı aynı olan kayıt atlanır ve sayısı söylenir.

**Başlık sunucuda değişir, tarayıcıda değil.** `kurumBasligi()` sayfayı açılışta bir kez düzenler; ad HTML kaçışından geçer.
Tarayıcıda değiştirseydik başlık bir an kurgusal adla görünürdü.

**Belge de denetlenir.** README, Emanet ve Usta'nın bu servisten okuduğunu söylüyordu; Emanet'in kodunda böyle bir bağlantı
yok. Kılavuz veritabanına `ariza.db` diyordu, gerçek ad `ariza-defteri.db`. İkisi de artık testte: kılavuzdaki `.db` adı koddaki
adla karşılaştırılır.

**Kendini sına:** Tatil günü açılan arıza göstergeye girer mi? (Kayıt durur ve arıza sayılır; ama o günün planlı süresi sıfır
olduğu için duruş kullanılabilirliği düşürmez.)

## 8i. Kip açıkça yazılır: varsayılan yok (26 Aralık 2026)

**Sorun.** Arıza Defteri iki kipte çalışır: demo (örnek veri üretilir, okuma herkese açık, Tanımlar ekranı serbest) ve kurum (yalnız gerçek kayıt, yazma ve yönetim anahtarla). Hangisinde açılacağını `SENTETIK` söyler. Kod "`false` yazmıyorsa demo" diyordu. Kurum kiti `false` yazdığı için kitle kurulan yerde sorun yoktu; ama depoyu elle kuran biri ayarı unutursa uygulama kurumun **gerçek kayıtlarının arasına örnek arıza üretir**, Tanımlar ekranını ve kişi bazlı onarım payını herkese açardı. Hata vermediği için de fark edilmezdi.

**Karar.** Varsayılan kaldırıldı. `SENTETIK` `true` ya da `false` değilse sunucu başlamaz ve ne yazılacağını söyler.

| Seçenek | Ayar unutulursa | Neden seçilmedi / seçildi |
| --- | --- | --- |
| Varsayılan demo (eski) | Gerçek kayıtlara örnek veri karışır, ekranlar herkese açılır | Sessiz ve güvensiz |
| Varsayılan kurum | Kurum kipinde açılmaya çalışır; anahtarlar yoksa ekranlar kapalı ya da salt okunur kalır | Depoyu deneyen meraklı da "kurum" hatası görür, nedenini anlamaz |
| **Varsayılan yok (seçilen)** | Başlamaz, iki seçeneği de söyler | Hata o gün düzeltilir; hangi kipin istendiği hiç tahmin edilmez |

**Bedeli ve karşılığı.** `npm start` artık tek başına açılmaz. Depoyu indirip deneyen kişi için `npm run demo` eklendi (`node server/index.js --demo`). Bayrak yalnız `SENTETIK` hiç yazılmamışsa `true` sayar; yazılı bir değeri ezmez. Ortam değişkeni yerine bayrak seçildi çünkü `SENTETIK=true npm start` yazımı Windows komut satırında çalışmaz.

**Portföy sunucusu nasıl etkilenmedi.** Sunucudaki ayar dosyası (`.env`) elle tutulur ve güncelleme onu değiştirmez. Kip bu yüzden `deploy/docker-compose.ortak.yml` içine yazıldı. Docker Compose'ta `environment:` altındaki değer `env_file:` ile gelen değerin **üstüne geçer**; yani `.env` ne derse desin portföy sunucusu demo açılır ve bu satır kodla aynı commit'te gelir. Kurum kiti bu dosyadaki ortam ayarlarını almaz, kendi `.env`'i `SENTETIK=false` yazar.

**Nerede.** `server/config.js` (denetim), `server/index.js` (`--demo`), `deploy/docker-compose.ortak.yml`, `package.json` (`demo`, `start:dev`). Nabız’ın iş akışları da Arıza Defteri’ni `SENTETIK=true` ile başlatır.

**Test.** `tests/kip.test.js`: kip yokken ve tanınmayan değerlerde hata; sunucu gerçekten çıkış kodu 1 ile duruyor; dağıtım dosyası, demo komutu ve iş akışları kipi yazıyor. Denetim silinince test kırmızı oluyor (denendi).

- 🧪 **Burada bir test daha yapalım:** sunucuda güncelleme kurulduktan sonra `docker exec ariza-defteri printenv SENTETIK` → `true`. `.env`'de satır hiç olmasa da böyle çıkmalı.
- 💡 **Şöyle daha iyi olur:** yeni bir kip ya da "kapalıysa güvensiz" bir ayar eklenirken aynı soru sorulur: ayar unutulursa ne olur? Cevap "sessizce açık kalır" ise varsayılan konmaz.

## 8j. Telefonda açılış: sırayla inen betikler (1 Ocak 2027)

**Sorun.** Yavaş 4G'de (Lighthouse, gerçek kısıtlama) pano ve Tanımlar ilk boyamayı 4,4-4,8 sn'de yapıyordu. Sayfa bu sürede beyaz kalıyordu.

**Kök neden.** İki sayfanın `<head>`'indeki altı betik (İngilizce katalog `i18n-en.js`, `i18n.js`, dört ortak çatı dosyası) engelleyen betikti. Sayfadaki `<meta http-equiv="Content-Security-Policy">` Chrome'un önden tarayıcısını (preload scanner) kapatır; bu yüzden her betik bir öncekinin çalışması bitince isteniyordu, her biri bir gidiş-dönüş (~600 ms). İstek başlama zamanları: katalog 0,86 sn, `i18n.js` 1,60, … `ortak-metin.js` 4,06, `app.js` 4,67 sn. Türkçede hiç kullanılmayan katalog (sıkıştırılmış 16 KB) da her açılışta iniyordu.

**Karar.** Zimmet'te aynı gün ölçülüp seçilen yol: katalog yalnız İngilizce açılışta ve `defer` ile iner (`web/i18n-yukle.js`, engelleyen tek betik), öteki betikler `defer`, sıra korunur. CSP meta satırı bilerek duruyor (dosya başka yerden sunulursa korur). `<link rel="preload">` Zimmet'te ilk boyamayı geciktirdiği için denenmedi. Betikler `defer` altında sorunsuz: hiçbiri `document.write` ya da gövde öğesi okumaz; `i18n.js` hazır metinleri `readyState`'e bakarak çevirir, `saat-dilimi.js` yalnız `<html data-saat-dilimi>`'yi okur, `ortak-metin.js` yalnız işlev tanımlar.

İngilizce açılışta hazır metinler yükleyicideki küçük sözlükle ilk boyamadan önce çevrilir. Zimmet'teki gibi yalnız `readystatechange`'i beklemek yetmedi: Chrome gövdeyi ayrıştırma bitmeden boyayabildiği için 6 İngilizce açılışın 4'ünde ilk kare Türkçeydi (Playwright, kare başında `ResizeObserver` ile okundu). Çeviri bu yüzden her karenin başında da (`requestAnimationFrame`, ayrıştırma sürerken) yapılır; sonra 10 İngilizce açılışta ve 2 yavaş ağ açılışında ilk kare İngilizce.

| Sayfa, dil | Önce LCP / FCP (iki ölçüm) | Sonra LCP / FCP |
| --- | --- | --- |
| Pano, TR | 4799, 4797 ms | 1501, 1608 ms |
| Pano, EN | 4697, 4445 ms | 1585, 1531 ms |
| Tanımlar, TR | 4462, 4650 ms | 1688, 1407 ms |
| Tanımlar, EN | 4840, 4567 ms | 1516, 1412 ms |

(İki sayfada da LCP = FCP: en büyük öğe ilk boyamadaki başlık metni.) `app.js` / `tanimlar.js` 4,4-4,7 sn yerine 1,3-1,5 sn'de istenir; veri de o kadar erken gelir.

**Test.** `tests/acilis.test.js`, her iki sayfa için: `<head>`'de engelleyen tek betik `i18n-yukle.js` ve ilk o; katalog sayfada doğrudan istenmez; sözlük sayfanın her hazır metnini kapsar ve katalogla aynıdır. Eski sayfalarda yedi testten dördü kırmızı (denendi).

- 💡 **Şöyle daha iyi olur:** `<head>`'e yeni bir betik eklenirken `defer` yazılır. Sayfaya yeni hazır metin (`data-i18n`) eklenince sözlüğe de eklenir; test hangisinin eksik olduğunu söyler.

## 9. Mülakat soruları

1. **Neden ayrı bir servis?** Nabız ve Nabız Analiz aynı gerçeği görmeli. Teknisyen, ekipman ve arıza tek kaynakta durur. Tüketiciler gevşek bağlı: `/v1` sürümlü, servis düşerse son veriyle devam ederler.
2. **Sentetik veri nasıl "canlı" görünüyor?** Yarın önceden yazılıyor, API yalnız saati gelen kaydı gösteriyor. Başlamış ama bitmemiş arıza açık görünüyor. Sürekli çalışan süreç yok.
3. **Aynı gün iki kez üretilirse?** Tohum tarihten türüyor, çıktı birebir aynı. Yazmadan önce o günün sentetikleri siliniyor, gerçek kayıtlara dokunulmuyor.
4. **MTBF'yi nasıl hesapladın?** (Planlı çalışma − planlı bakım − duruş) / arıza sayısı. Planlı bakım arıza değildir, TPM'de çalışma süresinden düşülür. Arıza yalnız işlevin yitirildiği kayıttır (EN 13306): küçük duruş, ayar, hız ve kalite kaybı MTBF'nin paydasına girmez. Önceden giriyordu ve FL-03'ün MTBF'si 2.147 yerine 716 saat görünüyordu; standart tanımla yan yana koyunca bulundu (docs/KIYAS.md).
5. **"Cuma deseni"ni nasıl buldun, neden basit eşik değil?** Her ekipman-tür çifti için o günün payı, deponun genel gün dağılımıyla binom testinden geçiyor ve çoklu karşılaştırma için düzeltiliyor. Basit eşik 90 günde 4 yanlış alarm verdi, test yalnız gerçeğini buluyor.
6. **Tek kişiye bağımlılığı nasıl ölçüyorsun?** Ekipman tipi başına teknisyenlerin onarım payı. Operatörün kendi giderdiği basit duruşlar hariç. %70'in üstü yüksek risk.
7. **Güvenlik?** Okuma açık ama hız sınırlı. Yazma ve MCP için ayrı anahtarlar var, bellekte yalnız özetleri tutuluyor ve sabit sürede karşılaştırılıyor. Origin ve Sec-Fetch-Site denetimi, gövde sınırı, parametreli SQL, CSP `default-src 'self'`, konteyner salt okunur ve yetkisiz.
8. **Gerçek veriyle kullanılabilir mi?** `SENTETIK=false` ile üretici kapanır. Nabız gerçek kayıt yazar. Analiz kodu iki kaynakta aynıdır. Kurum ekipmanını, vardiya saatlerini ve Excel'deki eski arızalarını yükler. İş adedi WMS'ten girilmezse planlı süre varsayımdır (takvimdeki vardiya süresi) ve ekranda öyle yazar; bakım takvimi ilk gerçek bakım kaydından başlar.
9. **Neden yapay zekâ yok?** Kurallar açıklanabilir ve maliyeti sıfır. MCP ile Claude'a soru sorulabiliyor, yani yapay zekâ dışarıdan, veriye erişerek kullanılıyor.
10. **En zor kısım?** Bakım gecikmesini tarihten hesaplamak. Döngü planı, gecikme ve "bugün bakım günü mü" bilgisi bir önceki günün durumuna bakmadan bulunmalıydı.

- **Bir ayarın varsayılanını neden kaldırdınız?** Kip ayarı (`SENTETIK`) unutulunca uygulama örnek veri üreterek ve ekranları herkese açarak açılıyordu ve hata vermiyordu. "Güvenli varsayılan" (kurum) da yanlış kipte açılmaya çalışıp anlaşılmaz bir hata verirdi. Varsayılanı kaldırınca unutulan ayar o gün, ne yazılacağını söyleyen bir iletiyle ortaya çıkıyor; ilk kez deneyen için de `npm run demo` var (8i).

## 10. Kendini test et

<details><summary>Saat 10:20'de, 10:05'te başlayıp 10:40'ta bitecek bir arıza API'de nasıl görünür?</summary>Durumu "açık" görünür. Bitiş, süre, çözen ve işlem null döner.</details>

<details><summary>Planlı bakım MTTR'yi etkiler mi?</summary>Hayır. Arıza sayısına ve duruşa girmez, yalnız planlı çalışma süresinden düşülür.</details>

<details><summary>Döngü sırasını (vardiya → ekipman → tür) değiştirirsem ne olur?</summary>Aynı tohum farklı sırada tüketilir. O günden sonra üretilen veri değişir. Eski günler `--yeniden` ile baştan üretilmedikçe karışık kalır.</details>

<details><summary>MCP anahtarıyla arıza yazılabilir mi?</summary>Hayır. MCP araçları salt okumadır. Yazma yalnız `/v1` ve yazma anahtarıyla yapılır, test bunu kontrol eder.</details>

<details><summary>Sorter neden "yüksek risk" çıkıyor?</summary>Murat Kaya'nın sorter uzmanlığı 1, diğerlerinin 0,3 ve altında. Uzmanlık³ ağırlığıyla onarımların yaklaşık %86'sı ona düşüyor.</details>

## 11. Elle yapılacak alıştırma

**Değişiklik (10 dakika):** `src/cekirdek/senaryo.json` içindeki `tekrarlayan` listesine ikinci bir desen ekle: KV-02, `KV-BNT` (bant kayması), `haftaGunu: 1` (pazartesi), `vardiyalar: [1, 2]`, `olasilik: 0.8`. Sonra:

```bash
rm -rf tmp && npm run start:dev    # 180 gün yeniden üretilir
```

Panodaki "Dikkat çekenler"de KV-02 pazartesi bulgusu çıkmalı (90 günde yaklaşık 22/46). Önce `vardiyalar: [1]`, `olasilik: 0.6` ile dene: desen veride vardır ama test onu bulamaz, çünkü 90 günde tesadüften ayırmaya yetecek kadar güçlü değildir. Yanlış alarmı önleyen sıkı eşiğin bedeli budur, mülakatta anlatmaya değer. `tests/analiz.test.js` artık başarısız olur, çünkü beklenen bulgu listesi değişti. Testi de güncelle. Bu, testin "yalnız tasarlanan desenler" iddiasını nasıl koruduğunu gösterir.

**5 dakikalık demo:**
1. Panoyu aç. Sentetik veriyi, canlı görünümü ve turuncu "açık" arızayı göster.
2. "Dikkat çekenler"de RT-03 cuma bulgusunu oku, binom testini bir cümleyle anlat.
3. "Kim çözüyor"da sorter → Murat'ı göster: o izne çıkarsa sorter uzun durur. Bu bağımlılığı bütün depoya yayan proje Emanet'tir (kendi verisiyle çalışır).
4. Pareto'da ilk iki satırın (hidrolik) duruşun üçte birini aldığını göster.
5. `/v1/arizalar/S-<yarın>-001` adresini açıp 404'ü göster: "yarının kaydı hazır ama görünmüyor".
6. Claude'a MCP üzerinden "Bu ay en çok duran ekipman hangisi, neden?" diye sor.

## 12. Değişiklik günlüğü

| Tarih | Değişiklik |
| --- | --- |
| Yayınlanmadı | İptal edilen kayıt planlı süreyi, MTBF'yi ve ilk kayıt gününü etkilemez (yanlış yılla girilen tek kayıt bütün ekipmanın planlı süresini yıllarca geriye uzatıyordu). |
| Yayınlanmadı | Planlı bakım sürerken yazılan arızanın bakım içindeki dakikaları planlı süredeki duruşa sayılmaz; kullanılabilirlik ve MTBF buna göre hesaplanır (`/v1/ozet` ve `/v1/uretim` aynı kural). "Duruş (dk)" sütunu arızanın kendi süresidir, değişmedi. |
| Yayınlanmadı | Dönemde planlı süresi olmayan ekipmanda MTBF "0 sa" yerine "–". |
| Yayınlanmadı | Geçmiş dönem seçiliyken sonradan başlayıp süren arıza ve bakım ekipman tablosunda da açık görünür (kart 1, tablo 0 diyordu). |
| Yayınlanmadı | Dışa aktarılan kayıt dosyası aynı kuruluma geri alınınca saniyeli kayıtlar ikinci kez yazılmaz. |
| Yayınlanmadı | Tanımlar: düzenlemede yalnız değişen alan gönderilir, iki sekmede yapılan değişikliğin ikisi de durur; vardiya takviminde de öyle. Silinen ad, bölge gibi zorunlu alan "boş bırakılamaz" der. Araya ağın giriş sayfası girince "kaydedildi" görünmez. |
| Yayınlanmadı | Örnek veri (sürüm 8): vardiya sınırını aşan duruş iki vardiyaya paylaşılır, çakışan duruş bir kez sayılır. Kayıtlar değişmez; demo güncellenince vardiya üretimi yeniden hesaplanır. |
| 2027-01-01 | Yayınlanmadı: telefonda açılış 4,6 → 1,6 sn (yavaş 4G, iki sayfa): `<head>`'deki betikler `defer`, İngilizce katalog yalnız İngilizce açılışta (`web/i18n-yukle.js`, bkz. 8j). `tests/acilis.test.js` |
| Yayınlanmadı | Saati birkaç dakika ileri olan uygulamanın bildirdiği arıza "Kayıt bulunamadı" yanıtı almaz; başlangıç "şimdi" yazılır ve kayıt hemen listede görünür (önceden kayıt yazılıyor, yanıt 404 dönüyor, yeniden deneyince ikinci kayıt açılıyordu). |
| 2027-01-01 | Vardiya süzgeci duruşu paylaştırır: önceki vardiyada başlayan arızanın dakikaları sürdüğü vardiyalara yazılır, arıza başladığı vardiyada bir kez sayılır, süren arıza ise sürdüğü her vardiyanın açık işlerinde görünür (önceden bütün gün duran ekipman öteki vardiyalarda %100 görünüyordu). Pano Pareto'su süre ve adedi ayrı sıralar, payı bütün türlerin toplamına böler, 15'ten sonrası "Diğer (n tür)" satırıdır. |
| 2026-12-30 | `GECMIS_GUN` 0-1095 arası tam sayı değilse demo başlamaz ve nedenini yazar (önceden sessizce 1095 gün üretiliyordu); kurum kipinde kullanılmaz, açılışı durdurmaz. |
| 2026-12-28 | 0.9.0: kurumun saat dilimi ayarlanır: `ARIZA_SAAT_DILIMI` (ör. `Europe/London`; boşsa Türkiye). Gün, vardiya ve raporlar o dilimdedir, yaz saati kendiliğinden işler (geçiş gecesinin vardiyası 7 ya da 9 saat); tanınmayan ad yazılırsa sunucu başlamaz. Bilinçli sınırlar: `/v1/arizalar` 2.000, pano listesi 50, pano Pareto'su 15 tür (1 Ocak 2027'den beri kalanı "Diğer" satırında), ekipman kartı 20, MCP 200 kayıt, içe aktarma 20.000 satır; hepsinde toplam söylenir ya da aşılınca hata verilir. 0.8.1 veritabanı ek adım olmadan açılır, iki dizin eklenir, kayıt değişmez. |
| 2026-12-27 | 0.9.0: zor veri turu. Özet, Pareto, kayıp dağılımı ve pano bütün kayıttan hesaplanır (sessiz 100.000 sınırı kalktı); `arizalar.csv` akışla, üst sınırsız; bozuk CSV (kapanmayan tırnak, kayan sütun, çok uzun hücre) satır numarasıyla reddedilir; çok satırlı hücre geçerlidir ve dışa aktarılan dosya aynen geri alınır; vardiya sınırını aşan planlı bakım özet ve `/v1/uretim`de aynı işlevle (`bakimDakikasi`) düşülür: dönemden önce başlayan, başka vardiyada başlayan ve çakışan bakım dahil. Bu yüzden vardiyayı aşan ya da çakışan bakımı olan geçmiş dönemlerin planlı süresi, kullanılabilirliği ve MTBF'si önceki sürümde görülenden farklı çıkar (ör. 12:00-22:00 bakımlı gün: 960 yerine 840 dk). Göstergeler kayıtları tek tek okuyan toplayıcılardan çıkar (`store.kayitAkisi`, `gostergeToplayici`): 256 MB'lık kapta 100.000 kayıtta pano sunucuyu düşürüyordu. Özel dönemin etiketi gece 00:00-03:00 arasında bir gün geri değildir (`tests/zor-veri.test.js`) |
| 2026-12-26 | 0.8.1: kip açıkça yazılır: `SENTETIK` yoksa sunucu başlamaz (varsayılan demo kaldırıldı); `npm run demo`; portföy sunucusunun kipi dağıtım dosyasında (bkz. 8i). |
| 2026-12-24 | 0.8.0: Arayüz dosyaları (HTML, betik, stil) sunucudan sıkıştırılmış gider (95 → 31 KB) ve değişmediyse yeniden inmez (ETag, 304); kurumun ters vekilinde sıkıştırma kapalı olsa da telefonda ilk açılış uzamaz. API yanıtları bilerek sıkıştırılmaz (`server/statik.js`, `tests/statik.test.js`). |
| 2026-12-24 | DIY-02 türdeşi: istek ve giriş sınırı IPv6'da adres değil /64 bloğu başına sayılır; tek bağlantı adres değiştirerek sınırı aşamaz (`server/gercek-ip.js` → `sinirAnahtari`, `tests/gercek-ip.test.js`). |
| 2026-12-24 | 0.8.0: kayıt CSV'sinde arıza türü ve çözen adı da var; Emanet dosyayı olduğu gibi okur. |
| 2026-12-24 | 0.8.0 (NB-07): kapanmış kayıt `yeniden-ac` ile aynı kimlikle açılır, izde "yeniden_ac" ve eski çözüm kalır, panoda "Yeniden açıldı" etiketi; `ariza.yeniden` sütunu açılışta eklenir. AD-06: ekran testi Tanımlar'ın altı sekmesini API ile karşılaştırır, hata kutusu görünürse kırmızı olur. |
| 2026-12-24 | 0.7.1: pasif ekipmanda bakım uyarısı yok; `KURUM_ADI`; kılavuz ve README düzeltmeleri; `DURUM.md` eskime testi; bkz. 8h |
| 2026-12-24 | 0.7.0 kuruma hazırlık: kurum kodları kaybolmaz, 5.000 kayıt sınırı, geçmiş kayıt ve iş adedi alma, vardiya takvimi; bkz. 8h |
| 2026-12-22 | Ortak çatının tarih, arama, arayüz ve MCP parçaları bağlandı (kopya; elle değişmez). Tanımlar'da odaktaki sayı alanı fare tekerleğiyle değişmez, arama I/ı ve aksan farkına takılmaz, tarih üst sınırı Türkiye günüdür. |
| 2026-12-22 | Tanımlar CSV'si ortak çatının içe aktarma paketiyle okunur (`web/ice-aktarma.js`, elle değişmez): büyük harfli "INACTIVE"/"PASIF" ve "SHIFT" tanınır, hata Excel satır numarasını söyler, dışa aktarılan tip listesi geri alınır; .xlsx seçilirse ne yapılacağı yazılır. `tests/ortak-ice-aktarma.test.js` |
| 2026-12-19 | 0.6.0 kararlar: anahtarsız okumada kişi alanları boş (okuma anahtarıyla tam); kaydı yalnız açan istemci ya da yönetici kapatır; çözen rolü uyuşmuyorsa uyarıyla kabul, kim çözüyorda ayrı; bkz. 8g |
| 2026-12-18 | 0.5.0 kararlar: "Kim çözüyor" kurumda kapalı/okuma anahtarıyla; kişiye ayrılış tarihi; aynı türden ikinci açık arıza uyarıyla kabul, göstergeler çift saymaz; istemci başına anahtar, yazan/kapatan, yönetici düzeltmesi ve iptal (iz); demo MCP yalnız hazır tanımlar; bkz. 8f |
| 2026-12-17 | Süzgeçli pano: dönem/tip/ekipman/vardiya, açık işler + dönemin kayıtları, grafikli Pareto, sıralanan ekipman tablosu, bulgulara eylem ve "gördüm", tekrarlayan arıza bulgusu, kim çözüyor: düzenli çözen kişi sayısı; bkz. 8e |
| 2026-12-17 | Tanımlar ekranı: tip, ekipman, arıza türü, kişi ekle/düzelt/pasife al; Excel ile al ve ver; demoda gece silinir, kurumda yönetici anahtarı; üretici yalnız yerleşik kataloğu kullanır; bkz. 8d |
| 2026-12-17 | Çok gözlü tarama: süren arıza duruşa girer; planlı süre `/v1/uretim` ile aynı ve şu ana kadar; gün dönümünü aşan ve çakışan duruş; kesilen liste `toplam`/`devamiVar`; `ozet?tip=`; telefonda ekipman kartları; ekran testleri |
| 2026-12-02 | 0.3.0 · Excel'e aktarma, yedek, sürüm geçişi testi, /healthz sürüm; Intl bellek birikmesi düzeltildi (§8b) |
| 2026-12-02 | 0.1.1 · Pilot çıkışı denetimi (§7b): canlı akışta gün etiketi; kontrast; odaklanabilir akış ve tablo |
| 26.11.2026 | surum 6: gerçek sıklık. Veri sahadakinin 10-20 katıydı (`yogunluk: 3` + yüksek oranlar); tür başına gerekçeli yıllık sıklık, `yogunluk` 1, RT-03 deseni ayda 1-2. Geçmiş 3 yıl (`GECMIS_GUN=1095`), ekipman devreye girmeden veri yok; bulgular ve çözenler 180 gün. Desen testleri 15 kat yoğun senaryoyla, gerçekçilik ayrı testle. 24 test. |
| 26.11.2026 | surum 5: akü şarjının bitmesi arıza sayılmıyor; FL-AKU/RT-AKU artık "akü soketi / kablosu hasarlı" (seyrek, teknisyen). Veri açılışta yeniden üretilir. 23 test. |
| 26.11.2026 | V3 (surum 4): kullanım. Vardiyada kullanılan süre sezon, gün ve vardiyaya göre değişir; arıza olasılığı kullanımla orantılı, aşınma bakımdan beri çalışılan süreyle ilerler. Bakım durumuna sayaç (`bakimdanBeriSaat`, `periyotSaat`). Planlı süre = kullanım. 23 test (kullanım deseni eklendi; aşınma testi çalışma saatine göre). |
| 25.11.2026 | Ortak ölçüm ve geri bildirim (olcum.ysfdurak.com), yalnız ariza.ysfdurak.com'da; tek ekran "pano". Pano dakikada bir kendini yenilediği için süre yalnız sekme görünür ve kişi son 60 sn'de etkileşimdeyken sayılır: duvar ekranında açık kalan sekme süreyi şişirmez. CSP yalnız bu adres için genişletildi. Kurum kurulumunda betik yüklenmez. |
| 24.11.2026 | V2 için: türlere gizli aşınma β'sı (eski "gecikmede ×1,8 / bakım sonrası ×0,7" yerine sürekli Weibull yoğunluğu), vardiya üretimi ve `/v1/uretim` + MCP `vardiya_uretimi`, varsayılan geçmiş 360 gün (Nabız Analiz en az 180 ister), üretici sürümü değişince otomatik yeniden üretim, RT-03 cuma olasılığı %55 → %65 (aşınmayla birlikte deseni korumak için), sayfaya meta CSP. Bu turda fark edilen: güvenlik taraması `git ls-files` okuyor; dosyalar eklenmemiş yeni depoda boş tarayıp "temiz" demişti. Dosyalar eklenip yeniden tarandı, CSP bulgusu düzeltildi. |
| 24.11.2026 | Nabız için: `/v1/ana-veriler` artık ekipman tiplerinin çalıştığı vardiyaları (`tipler`) ve vardiya saatlerini (`vardiyalar`) da veriyor. Nabız kontrol uyumunu buradan hesaplar. |
| 24.11.2026 | V0: katalog, tohumlu hikâyeli üretici, analiz (MTTR, MTBF, Pareto, 6 büyük kayıp, kim çözüyor, binom testli bulgular), SQLite deposu ve görünürlük kuralı, `/v1` API (okuma açık, yazma anahtarlı), 8 araçlı salt okuma MCP, pano (açık/koyu/telefon), 21 test + tarayıcı duman testi, Docker/compose sertleştirmesi, ysfdurak.com kurulum betiği ve Caddy bloğu, güvenlik taraması temiz. Kapsamdan sapmalar: Python yerine Node, cron yerine iç zamanlayıcı, YAML yerine JSON. |
| 02.12.2026 | 0.2.0 · Kıyas: MTBF/MTTR yalnız arızadan (EN 13306), duruşta hız ve kalite çift sayımı kaldırıldı (`DURUS_KAYIPLARI`), üretici sürümü 7, ekipman tablosunda "küçük kayıp" sayısı; docs/KIYAS.md |
| 9 Aralık 2026 | İngilizce sürüm anahtar tabanlı çeviriye geçti (`__()` + katalog, sunucuda istek dili, veri adları `__n()`/`__d()`); bkz. 8c |

## Bozma testi (31 Aralık 2026)

Testlerin yeşil olması, kuralın korunduğunu göstermez. Bozma testi `tests/bozma.json`'daki 45 iş kuralını kodda tek tek bilerek bozar; testler
kırmızı olmazsa o kural korumasızdır. İlk koşuda 16 kural korumasız çıktı, testleri `tests/kural-sinirlari.test.js` dosyasında. Uygulama kodunda hata çıkmadı.

- Her hafta koşar (`.github/workflows/bozma.yml`); kural listesi değişince PR'da da koşar. Kod değişip listedeki satır uymaz olursa PR'da uyarır.
- Yeni bir iş kuralı eklenince listeye satırı da eklenir. Araç ve yazım: [araclar/bozma](https://github.com/ysfdurak/ysfdurak.com/blob/main/araclar/bozma/README.md).

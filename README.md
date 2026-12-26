# Arıza Defteri

Depo ekipmanı için **ortak arıza kayıt servisi**. Forklift, reach truck, konveyör, sorter ve streç makinesi arızaları tek yerde tutulur. Nabız (TPM) buraya yazar ve buradan okur, Nabız Analiz (güvenilirlik analizi) yalnız okur. Emanet ile Usta aynı kurgusal depoyu anlatır ama kendi verisini kullanır, bu servise bağlı değildir.

Veri **sentetiktir**. Kurgusal Yıldız Ev & Yaşam deposunda her gün kurallı ve hikâyeli desenlerle üretilir. Yaşlanan ekipman sık bozulur, bakımı geciken daha da sık bozulur. Reach truck 3 cuma günleri hidrolik sorunu çıkarır. Sorter'ı neredeyse yalnız Murat Kaya bilir, o izindeyken onarımlar uzar. Panonun ve API'nin işi bu desenleri bulmaktır.

Ticari olmayan bir portföy projesidir. Arayüz Türkçedir.

![Pano](docs/ekranlar/pano.png)

## Ne yapar

- **Canlı görünür, arkada sürekli süreç yoktur.** Üretici yarının kayıtlarını önceden yazar. API yalnız saati gelmiş kaydı gösterir. Başlamış ama bitmemiş arıza "açık" görünür, sonucu gizlidir.
- **Tekrarlanabilir.** Her günün tohumu tarihten türer. Aynı gün kaç kez üretilirse üretilsin aynı kayıtlar çıkar.
- **Excel'e aktarma (0.3.0):** Dönem özeti ekipman başına (arıza, duruş, MTTR, MTBF, bakım gecikmesi) Türkçe Excel'de doğrudan açılır. Yedek aracı (docs/SUNUCU_KURULUMU.md → Kuruma hazır paket).
- **Süzgeçli pano (0.4.0):** Dönem (son 24 saat, 7/30/90 gün ya da tarih aralığı), ekipman tipi, ekipman ve vardiya. Kartlar, açık işler, dönemin kayıtları, Pareto ve ekipman tablosu aynı dönemi kullanır; kullanılabilirlik kartı 30 günlük kıyası da yazar. Pareto grafiklidir (türün kendi payı ve kümülatif çizgi, süre ya da adet). Ekipman tablosu sütunlara göre sıralanır. Açılış dönemi `PANO_DONEM`.
- **TPM göstergeleri:** MTTR, MTBF, kullanılabilirlik, arıza Pareto'su, 6 büyük kayıp dağılımı ve planlı bakım durumu.
- **Kim çözüyor:** Ekipman tipine göre teknisyen payı gösterilir. Tek kişiye bağımlılık burada da görünür. Kişiyi değerlendirdiği için kurumda varsayılan kapalıdır; açılırsa okuma anahtarıyla görünür (`KIM_COZUYOR`, `OKUMA_ANAHTARLARI`).
- **Dikkat çekenler:** Veriden kurallarla çıkan bulgular. Bir güne yığılan arıza binom testiyle bulunur, tesadüfi dalgalanma elenir. Tek kişiye bağımlılık ve geciken bakım da listelenir.
- **Tanımlar (`/tanimlar.html`):** Ekipman tipi, ekipman, arıza türü ve kişi ekrandan ya da Excel'den (CSV) eklenir, adı düzeltilir, pasife alınır. Kod sonradan değişmez, kayıt silinmez (eski kayıtlar adını göstermeye devam eder). Örnek veri üreticisi yalnız yerleşik kataloğu kullanır: eklenen ekipmana sentetik kayıt yazılmaz. Demoda herkes değiştirir ve eklenenler her gece silinir; kurumda yönetici anahtarıyla (`TANIM_ANAHTARLARI`), `ORNEK_TANIMLAR=false` ile listeler boş başlar.
- **Gerçek kayıt:** Yazma anahtarı olan uygulama (Nabız) gerçek arıza bildirir ve kapatır. Her uygulamanın kendi anahtarı olur, kayıtta yazan ve kapatan uygulama görünür. Yanlış kaydı yalnız yönetici anahtarı düzeltir ya da iptal eder (silme yok; eski değer kaydın geçmişinde). Aynı arıza iki kez bildirilirse kabul edilir, uyarılır ve göstergeler tek sayar. Sentetik ve gerçek kayıt `kaynak` alanıyla ayrılır.

## Dil / Language
Arayüz Türkçe ve İngilizce: sağ üstteki düğme ya da adreste `?lang=en`. The board is available in English: use the
button at the top right or add `?lang=en` to the address.

Anahtar tabanlı çeviri (Aralık 2026; ortak kaynak ysfdurak.com/araclar/i18n): her arayüz metni kodda
`__('Türkçe metin', [değer])` çağrısıdır, İngilizcesi `web/i18n-en.js` kataloğundadır. Sunucu da aynı kataloğu kullanır
(`server/i18n.js`): arayüz İngilizce kipte `X-Dil: en` gönderir, bulgu cümleleri ve hata iletileri İngilizce üretilir;
API'yi okuyan servisler (Nabız, Nabız Analiz) başlık göndermez ve Türkçe alır. Ekipman, arıza türü ve kayıp adları
veri değeridir (`__n()` ile işaretli): katalogda karşılığı vardır, ekranda `__d()` ile çevrilir. Kişi adları ve kodlar
çevrilmez. `python3 tools/i18n/i18n_kontrol.py` (CI) katalogda olmayan iletiyi ve `__()` dışında kalan metni durdurur;
tarayıcı duman testi İngilizce ekranda Türkçe kalmadığını denetler. API alan adları ve CSV dışa aktarma Türkçe kalır.

## Yapı

```
src/evren/     ortak demo evreni (Yıldız Ev & Yaşam; kaynak ysfdurak.com/sablonlar/evren, elle değişmez)
src/cekirdek/  katalog (ekipman ve kişi evrenden; arıza türü, uzmanlık) · üretici (tohumlu, saf fonksiyon) · analiz (MTBF, Pareto, bulgular)
server/        servis (kurallar) ─┬─ web kapısı  /v1   ─▶ arayüz (web/), Nabız, Nabız Analiz
                                  └─ MCP kapısı  /mcp  ─▶ Claude ve diğer MCP istemcileri (salt okuma)
               store (SQLite) · zamanlayıcı (saatlik: eksik günleri tamamla, eskileri özetle)
```

## Kendi bilgisayarında dene

Node.js 22.13 ya da üstü gerekir.

```bash
npm install
npm run demo                            # örnek veriyle açar: http://localhost:8080 (ilk açılışta 3 yıllık geçmiş üretilir, ~10 sn)
npm run start:dev                       # geliştirirken: aynısı, veriyi ./tmp/data altında tutar (macOS/Linux)
npm test                                # üretici desenleri, analiz, depo, API ve MCP testleri
npm run uret -- --goster 2026-11-27     # bir günü yazmadan ekrana dök
```

`npm start` tek başına açılmaz: uygulama hangi kipte çalışacağının (`SENTETIK=true` demo, `SENTETIK=false` kurum) açıkça yazılmasını ister. Varsayılan yok; unutulan bir ayar uygulamayı örnek veri üreterek ve ekranları herkese açarak açmasın diye.

## API (özet)

| Yol | Ne döner |
| --- | --- |
| `GET /v1/durum` | Son üretim, kayıt sayısı, bugünün tarihi |
| `GET /v1/arizalar?gun=7&ekipman=RT-03&tur=RT-HID&acik=1&kaynak=sentetik&limit=200` | Kayıtlar (yeniden eskiye); `toplam` ve `devamiVar` listenin kesilip kesilmediğini söyler |
| `GET /v1/arizalar/{id}` | Tek kayıt |
| `GET /v1/ozet?gun=30&tip=forklift` | Ekipman başına MTTR/MTBF/kullanılabilirlik, Pareto, kayıplar (`donem=24s\|7g\|30g\|90g\|ozel&bas&bit&vardiya` ile panonun süzgeci) |
| `GET /v1/pano?donem=24s&tip&ekipman&vardiya` | Panonun tek isteği: kartlar, açık işler, dönemin kayıtları, Pareto, ekipman, bulgular, kim çözüyor |
| `GET /v1/ekipman`, `GET /v1/ekipman/{kod}` | Ekipman ve bakım durumu, tek ekipman detayı |
| `GET /v1/uretim?gun=30&ekipman=SR-01` | Biten vardiyalarda planlı süre, duruş, iş adedi, hatalı (OEE girdisi) |
| `GET /v1/cozenler?gun=180` | Kim çözüyor, tek kişiye bağımlılık riski |
| `GET /v1/bulgular?gun=180` | Dikkat çekenler |
| `GET /v1/ana-veriler` | Ekipman, arıza türü, kişi, kayıp kodları |
| `GET /v1/tanimlar` | Tanımlar ekranının listeleri, düzenleme kipi, son değişiklikler |
| `GET /v1/disa/tanimlar-{tip,ekipman,tur,kisi}.csv` | Tanım listesi Excel'de açılır (içe aktarmanın şablonu) |
| `POST /v1/tanimlar/{tur}` | `{ kayit }` ya da `{ kayitlar: [...] }`: ekle ya da düzelt (demoda açık, kurumda yönetici anahtarı) |
| `POST /v1/tanimlar/{tur}/ice` | `{ csv, dene }`: Excel'den al; `dene: true` yalnız denetler |
| `POST /v1/arizalar` (anahtar) | Gerçek arıza bildir |
| `POST /v1/arizalar/{id}/kapat` (anahtar) | Gerçek arızayı kapat |
| `POST /v1/arizalar/{id}/yeniden-ac` (anahtar) | Onarımı tutmayan arızayı aynı kayıtta yeniden aç (gerekçeyle) |
| `POST /v1/arizalar/{id}/duzelt`, `/iptal` (yönetici anahtarı) | Yanlış kaydı düzelt (gerekçeyle) ya da iptal et; `GET /v1/arizalar/{id}/iz` geçmişi verir |

Ayrıntı: [docs/API.md](docs/API.md). MCP: [docs/MCP.md](docs/MCP.md).

## Belgeler

- [Proje dokümanı](docs/PROJE.md): kararlar, mimari, kod turu, testler, mülakat soruları (yaşayan rehber)
- [Sunucu kurulumu](docs/SUNUCU_KURULUMU.md): ariza.ysfdurak.com adresinde yayın

## Lisans

Bu proje [PolyForm Shield 1.0.0](LICENSE.md) lisansıyla yayınlanır. Kaynak kodu açıktır, ancak resmi anlamda bir "açık kaynak" lisansı değildir. Senaryo dosyası (`src/cekirdek/senaryo.json`) ve katalog verisi de aynı lisansa tabidir.

- **Serbest:** Kişiler, okullar ve şirketler kendi işlerinde ücretsiz kullanabilir, değiştirebilir ve kendi bilgisayarlarına ya da sunucularına kurabilir. İzin almak gerekmez.
- **Yazılı izin gerekir:** Yazılımı satmak, adını değiştirip ürün gibi sunmak ya da bununla (ücretsiz olsa bile) rakip bir ürün veya hizmet sunmak.
- **Garanti yok:** Yazılım olduğu gibi sunulur. Bağlayıcı olan İngilizce lisans metnidir.
- Üçüncü taraf bileşenler kendi lisanslarına tabidir.

Kurumunuzda kullanıyorsanız haber verirseniz sevinirim: kurulumda yardımcı olabilir, kurumunuza özel ihtiyaçları birlikte değerlendirebiliriz. Kurum içi kurulum için [docs/SUNUCU_KURULUMU.md](docs/SUNUCU_KURULUMU.md) yeterlidir. Gerçek veriyle kullanırken `.env` içinde `SENTETIK=false` yapın, sentetik üretim tamamen kapanır. İletişim: iletisim@ysfdurak.com

### License (English)

Released under [PolyForm Shield 1.0.0](LICENSE.md). The source is available, but this is not an OSI "open source" licence. The scenario file and catalogue data are covered by the same licence.

- **Free:** individuals, schools and companies may use it in their own work, change it and run it on their own computers or servers. No permission needed.
- **Needs written permission:** selling it, rebranding it as a product, or providing a product or service that competes with it (even free of charge).
- **No warranty:** provided as is. The English licence text is binding.
- Third-party components keep their own licences.

Using it in your organisation? I'd be glad to hear from you: I can help with setup and look at your organisation's needs together. Contact: contact@ysfdurak.com

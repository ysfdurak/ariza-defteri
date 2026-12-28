# Kıyas: göstergeler standart tanımlarla, özellikler bakım yazılımlarıyla (Aralık 2026)

Sorgu Haritası'nda işe yarayan yöntem: kendi hesabını, ayrı yazılmış bir referansla karşılaştır. Arıza Defteri için
referans, bakım dünyasının ortak tanımlarıdır (MTBF, MTTR, kullanılabilirlik) ve rakip bakım yazılımlarıdır (CMMS).

## 1. Göstergeler: tanım kıyası

| Gösterge | Standart tanım | Arıza Defteri (önce) | Arıza Defteri (şimdi) |
|---|---|---|---|
| **Arıza** | EN 13306: gereken işlevi yerine getirme yeteneğinin sona ermesi | Planlı bakım dışındaki **her** kayıt (arıza, ayar, küçük duruş, hız, kalite, başlangıç) | Yalnız `kayip = 'ariza'` |
| **MTBF** | Çalışma süresi / arıza sayısı (IEC 60050-192 güvenilirlik terimleri; bakım göstergelerinde de aynı) | Payda: bütün kayıtlar | Payda: yalnız arıza; pay: planlı süre − duruş |
| **MTTR** | Arıza onarım süresi / arıza sayısı | Küçük duruşların (5-10 dk) süreleri de ortalamaya giriyordu | Yalnız arızaların onarım süresi |
| **Kullanılabilirlik (duruş)** | OEE'de kullanılabilirlik kaybı: arıza ve kurulum/ayar; hız ve kalite kaybı ayrı orandadır | Hız ve kalite kayıtlarının süresi de duruşa ekleniyordu; üretim satırında performans oranı ayrıca düşürüldüğü için **aynı kayıp iki kez** sayılıyordu | Duruş = arıza, ayar, küçük duruş, başlangıç (`DURUS_KAYIPLARI`) |

**İki yoldan aynı sayı (29 Aralık 2026).** Yalnız arıza varken kullanılabilirlik = MTBF / (MTBF + MTTR) olmalı (güvenilirlik kitaplarındaki
kararlı durum bağıntısı). Üç farklı arıza dizisinde tutuyor: `tests/analiz.test.js`. Küçük duruş ya da ayar varsa tutmaz ve tutmamalı: onlar
duruşa girer, MTTR'ye girmez.

Etkisi (90 günlük sentetik veri, 19 arıza ve 41 küçük duruş): FL-03'ün MTBF'si **716 saat** görünüyordu, doğrusu **2.147 saat**.
Bir bakım şefi bu tabloya bakıp "forkliftler üç kat sık bozuluyor" sonucunu çıkarırdı; oysa artan şey operatörün kendisinin
giderdiği küçük duruşlardı (TPM'de otonom bakımın konusu, bakım ekibinin değil).

**Tercih (yazılı):** Kayıt altına alınan küçük duruş, kullanılabilirlikte duruş sayılır. Nakajima'nın 6 büyük kaybında küçük
duruş hız (performans) kaybıdır; ama kayıt altına alındığında duruş sayan tesis de çoktur. Nabız'ın OEE tanımı da böyledir;
iki uygulama aynı tanımı kullanır (`src/cekirdek/katalog.js`, `DURUS_KAYIPLARI`).

Kanıt: `tests/analiz.test.js` → "MTBF ve MTTR yalnız arızadan hesaplanır …" (elle hesap) ve `tests/uretici.test.js` →
"vardiya üretimi tutarlı" (hız ve kalite süresi duruşa girmez). Üretici sürümü 7: sunucuda saklanan günler yeni kurallarla
kendiliğinden yeniden üretilir (`server/zamanlayici.js`); gerçek kayıtlara dokunulmaz.

## 2. Özellikler: bakım yazılımlarıyla kıyas

Kaynaklar: MaintainX ve UpKeep yardım sayfaları (iş talebi ve onay), Limble "Work Request Review and Approval".

| Özellik | Rakiplerde | Arıza Defteri / Nabız | Karar |
|---|---|---|---|
| QR ile ekipmandan talep | MaintainX ve UpKeep: hesapsız talep portalı, QR | Nabız: QR → ekipman kartı | Var |
| Talep → onay → iş emri | MaintainX: talep eden iş emri açamaz, yönetici onaylar ve atar; UpKeep: teknisyen onaylayamaz | Nabız: operatör kırmızı etiket açar; sorumlu ve hedefi kendisi de seçebiliyor | **Kullanıcının kararı** (aşağıda) |
| Arıza kodu: sorun / neden / yapılan iş (ISO 14224) | Çoğu CMMS'te üçlü kod | Tür (sorun) ve işlem (yapılan iş) var; **neden** yok | Sonraki adım: kök neden kodu (A3 taslağı şu an elle) |
| Çevrimdışı kullanım | MaintainX, UpKeep, SafetyCulture: çevrimdışı mod | Nabız 0.2.0: vardiya kontrolü bağlantısızken saklanır, sonra bir kez gönderilir | Eklendi (Nabız) |
| Yedek parça stoğu | Hepsinde | Yok | Kapsam dışı (depo ekipmanı parçası genelde servis firmasında) |
| Sayaç tabanlı bakım | Hepsinde | Nabız V3: bakımdan beri çalışma saati | Var |

### Kararını bekleyen konu: operatör sorumlu ve tarih seçebilmeli mi?

Rakiplerin ortak deseni: sahadaki kişi **talep** açar; işi kime vereceğine ve ne zamana yetişeceğine bakım tarafı karar
verir (MaintainX'te talep eden ancak bir **ekibe** yönlendirebilir, kişiye değil). Gerekçe: bakım şefi iş yükünü ve
önceliği görür; operatör görmez. Öte yandan sahada "Murat'ı çağırdım, geliyor" gerçeği vardır ve kayda geçmesi
yararlıdır. Önerim: operatör **"kimi çağırdım"** notu düşebilsin ama sorumlu ve hedef tarih bakım tarafında kalsın.
Kod değiştirilmedi; karar senin.

## 3. Bilerek yapılmayanlar

- Gerçek bir CMMS dökümüyle kıyas yapılmadı: arıza kodlu, açık lisanslı bir bakım kaydı bulunamadı (Emanet'te BT
  çağrıları için bulundu: UCI 498).
- EN 15341'in tam gösterge seti (bakım maliyeti / değer, planlı iş oranı …) eklenmedi: maliyet verisi yok.

## 4. Ders

Tanım hatası, hesap hatasından sinsidir: kod doğru çalışır, sayı tutarlıdır, test elle hesapla aynı çıkar; çünkü testi
yazan da aynı tanımı kullanmıştır. Bulmanın yolu, hesabı **standart tanımla** yan yana koymaktır.

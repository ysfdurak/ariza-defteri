# Durum

Bu tablo projenin şu anki gerçek durumudur; ayrıntı `docs/` altındaki proje rehberindedir.
Her sürümde ya da doğrulamada güncellenir; `tools/durum-kontrol.mjs` CI'da tutarlılığını denetler (şablon: ysfdurak.com/sablonlar/durum).

| Alan | Değer |
|---|---|
| **Sürüm** | 0.5.0 (canlıda 0.2.0; pilot bitince yayınlanır). 0.5.0: "Kim çözüyor" kurumda varsayılan kapalı (okuma anahtarıyla açılır), kişiye ayrılış tarihi, aynı türden ikinci açık arıza uyarıyla kabul ve göstergelerde tek sayım, istemci başına anahtar + yazan/kapatan + yönetici düzeltmesi ve iptal (iz; silme yok), demo MCP yalnız hazır tanımlar. 0.4.0: Tanımlar ekranı (ekipman, arıza türü, kişi, tip; Excel ile; demoda gece silinir). 0.3.1: kurum kurulumunda "Geri bildirim ver" (adres ve kapatma ortamdan), arayüz dosyaları genel istek sınırına girmez |
| **Son doğrulama** | 2026-12-18 · 0.5.0 kararları: npm test 100 (tests/karar.test.js 15: yetki API/pano/MCP, ayrılış, çift kayıt, anahtar/düzeltme/iptal/iz, eski YAZMA_ANAHTARLARI + Nabız istek biçimi, 0.2.0 veritabanı, demo MCP); Nabız'ın gerçek istemcisi (entegrasyon.js) eski tek anahtarla yerelde denendi; ekran testleri 0 bulgu; 390 ve 1280 px Chromium (kim çözüyor anahtar formu, çift kayıt etiketi, ayrılış alanı) · önceki: 2026-12-18 · Kör test ön testi: npm test 84 (tests/saha.test.js: kurum kurulumunda planlı süre kurulumdan ve devreye almadan, boşluklu zorunlu alan, takvimde olmayan gün, tanınmayan alan, MCP talimatı kipe göre; tests/tanimlar.test.js: "Yeni ekle" var olan kodu ezmez), ekran testleri 0 bulgu (Tanımlar ekranı da düzen denetiminde), Tanımlar'da Türkçe Excel CSV'si (Windows-1254) okunur · önceki: 2026-12-17 · Süzgeçli pano: npm test 75 (tests/pano.test.js: dönem, süzgeç, tarih aralığı, tekrarlayan arıza, düzenli çözen), ekran testleri 0 bulgu, 390 ve 1350 px TR/EN Chromium · Tanımlar ekranı: npm test 69 (tests/tanimlar.test.js: kurallar, yeni tip, Excel hep-ya-hiç, kurum anahtarı, gece temizliği, üretici çıktısı değişmez), ekran testleri 0 bulgu, 390 px TR/EN Chromium · önceki: 2026-12-15 · kurum kurulumunda "Geri bildirim ver" adresi ve kapatma ortamdan (ARIZA_GERI_BILDIRIM_ADRES / =kapali; hazır imajda index.html düzenlenemiyordu), arayüz dosyaları hız sınırına girmez; npm test (tests/geri-bildirim.test.js dahil) ve gerçek Chromium (TR/EN, kurum adresi, kapalı) · önceki: 2026-12-08 · üst kartlar 24 saatle birlikte son 7 günü de söylüyor (sakin bir günde '0 / 0 dk' yalnız kalmıyordu); 35 test; 0.3.0 ile birlikte yayınlanır (pilot 16 Aralık'tan sonra) |
| **Test** | `npm test` (API, depolama, idempotency anahtarı yeniden oynatma) |
| **Demo** | https://ariza.ysfdurak.com |
| **Yayın** | VPS, Docker Compose + Caddy (ters vekil); elle `docker compose up -d` |
| **Bilinen sınır** | Gerçek bir depoda pilot yok; Nabız ile entegrasyon örnek veriyle denendi. |
| **Sonraki adım** | 0.3.0'ı pilot bitince Nabız 0.3.0 ile birlikte yayına al. Arıza kodlarına kök neden (ISO 14224). |

Commit bilgisi bilerek bu tabloda yok: belge kendi commit'ini yazamaz; doğrulanan commit, CI çalıştırmasının özetinde görünür.

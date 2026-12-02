# Durum

Bu tablo projenin şu anki gerçek durumudur; ayrıntı `docs/` altındaki proje rehberindedir.
Her sürümde ya da doğrulamada güncellenir; `tools/durum-kontrol.mjs` CI'da tutarlılığını denetler (şablon: ysfdurak.com/sablonlar/durum).

| Alan | Değer |
|---|---|
| **Sürüm** | 0.2.0 |
| **Son doğrulama** | 2026-12-02 · kıyas: MTBF/MTTR standart tanımla (EN 13306), duruşta çift sayım kaldırıldı; 30 test (docs/KIYAS.md) |
| **Test** | `npm test` (API, depolama, idempotency anahtarı yeniden oynatma) |
| **Demo** | https://ariza.ysfdurak.com |
| **Yayın** | VPS, Docker Compose + Caddy (ters vekil); elle `docker compose up -d` |
| **Bilinen sınır** | Gerçek bir depoda pilot yok; Nabız ile entegrasyon örnek veriyle denendi. |
| **Sonraki adım** | VPS’te yeni sürümü çek (üretici sürümü 7: sentetik günler kendiliğinden yeniden üretilir). Arıza kodlarına kök neden (ISO 14224). |

Commit bilgisi bilerek bu tabloda yok: belge kendi commit'ini yazamaz; doğrulanan commit, CI çalıştırmasının özetinde görünür.

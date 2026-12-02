# Durum

Bu tablo projenin şu anki gerçek durumudur; ayrıntı `docs/` altındaki proje rehberindedir.
Her sürümde ya da doğrulamada güncellenir; `tools/durum-kontrol.mjs` CI'da tutarlılığını denetler (şablon: ysfdurak.com/sablonlar/durum).

| Alan | Değer |
|---|---|
| **Sürüm** | 0.1.1 |
| **Son doğrulama** | 2026-12-02 · pilot çıkışı denetimi: canlı akışta gün etiketi, kontrast, odaklanabilir akış ve tablo; axe 0 ihlal; 29 test + tarayıcı duman testi |
| **Test** | `npm test` (API, depolama, idempotency anahtarı yeniden oynatma) |
| **Demo** | https://ariza.ysfdurak.com |
| **Yayın** | VPS, Docker Compose + Caddy (ters vekil); elle `docker compose up -d` |
| **Bilinen sınır** | Gerçek bir depoda pilot yok; Nabız ile entegrasyon örnek veriyle denendi. |
| **Sonraki adım** | VPS’te yeni sürümü çek (idempotency tablosu kendiliğinden oluşur). |

Commit bilgisi bilerek bu tabloda yok: belge kendi commit'ini yazamaz; doğrulanan commit, CI çalıştırmasının özetinde görünür.

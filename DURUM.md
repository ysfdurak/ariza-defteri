# Durum

Bu tablo projenin şu anki gerçek durumudur; ayrıntı `docs/` altındaki proje rehberindedir.
Her sürümde ya da doğrulamada güncellenir; `tools/durum-kontrol.mjs` CI'da tutarlılığını denetler (şablon: ysfdurak.com/sablonlar/durum).

| Alan | Değer |
|---|---|
| **Sürüm** | 0.3.0 (canlıda 0.2.0; pilot bitince yayınlanır) |
| **Son doğrulama** | 2026-12-02 · kurum paketi: Excel'e aktarma (dönem özeti), yedek ve 0.2.0 → 0.3.0 geçiş testi, Intl bellek birikmesi düzeltildi; Nabız yük testinde 500 kullanıcı altında en çok 136/256 MB; 35 test |
| **Test** | `npm test` (API, depolama, idempotency anahtarı yeniden oynatma) |
| **Demo** | https://ariza.ysfdurak.com |
| **Yayın** | VPS, Docker Compose + Caddy (ters vekil); elle `docker compose up -d` |
| **Bilinen sınır** | Gerçek bir depoda pilot yok; Nabız ile entegrasyon örnek veriyle denendi. |
| **Sonraki adım** | 0.3.0'ı pilot bitince Nabız 0.3.0 ile birlikte yayına al. Arıza kodlarına kök neden (ISO 14224). |

Commit bilgisi bilerek bu tabloda yok: belge kendi commit'ini yazamaz; doğrulanan commit, CI çalıştırmasının özetinde görünür.

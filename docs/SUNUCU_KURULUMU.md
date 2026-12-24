# Sunucu kurulumu (ariza.ysfdurak.com)

Ortak altyapı (VPS, Docker, Caddy, `web` ağı) hazırsa kurulum tek komuttur. Ortak altyapının kendisi: [ysfdurak.com → sunucu/README.md](https://github.com/ysfdurak/ysfdurak.com/blob/main/sunucu/README.md).

1. **Cloudflare:** DNS'te `ariza` için A kaydı aç (sunucu IP'si, proxy açık).
2. **Sunucuda:**
   ```bash
   ssh yusuf@SUNUCU_IP
   bash ~/ysfdurak.com/sunucu/kurulum-ariza.sh
   ```
   Betik kodu çeker ve `.env`'i yazma ile MCP anahtarlarıyla üretir (yalnız sen okuyabilirsin). Ardından konteyneri kurar ve Caddy'yi yeniden başlatır. İlk açılışta 1.095 günlük (3 yıl) geçmiş üretilir (birkaç saniye sürer).
3. **Kontrol:** `https://ariza.ysfdurak.com` açılmalı. `curl -sI https://ariza.ysfdurak.com | grep -i content-security` CSP başlığını göstermeli.

## Güncelleme

Birleşen değişikliği sunucudaki `ysf-guncelle` 5 dakika içinde kendiliğinden kurar. Elle gerekirse aynı betik tekrar çalıştırılır: kodu çeker ve yeniden derler, `.env`'e ve veriye dokunmaz.

## Sık kullanılanlar

| İş | Komut |
| --- | --- |
| Kayıtlar | `sudo docker logs --tail 50 ariza-defteri` |
| Son 30 günü baştan üret (senaryo değiştiyse) | `sudo docker exec ariza-defteri node --disable-warning=ExperimentalWarning tools/uret.js --gun 30 --yeniden` |
| Anahtarları gör | `grep ANAHTAR ~/ariza-defteri/.env` |
| Nabız'ın iç adresi | `http://ariza-defteri:8080/v1/...` (aynı `web` ağı, internete çıkmaz) |

## Veri ve yedek

Veri `ariza-defteri_ariza-data` biriminde (`/data/ariza-defteri.db`) durur. Nabız'ın yazdığı kayıtlar burada durduğu için sunucunun gece yedeğine (`ysfdurak.com/sunucu/yedek.sh`) dahildir; sentetik kayıtlar ayrıca tarihten aynen yeniden üretilebilir.

## Kurum içi kurulum

Docker olan herhangi bir sunucuda `deploy/docker-compose.ortak.yml` kullanılabilir. `web` ağı yoksa `docker network create web` ile oluşturulur. Gerçek veriyle kullanırken `.env` içinde `SENTETIK=false` yap.

## Kuruma hazır paket (Aralık 2026)

Ortak parçalar `ysfdurak.com/sablonlar/kurum-paketi`'den kopyalandı; nasıl çalıştıkları ve neden böyle yapıldıkları oradaki
README'de (öğretici). Burada yalnız Arıza Defteri'a özgü olanlar.

### Kurum hesabıyla giriş (OIDC)

Yok: Arıza Defteri'ni insanlar değil sistemler (Nabız, Nabız Analiz, kurumun CMMS'i) API ile kullanır; pano salt okumadır.

### Excel'e aktarma

Dönem özeti, ekipman başına arıza sayısı, duruş, MTTR, MTBF, kullanılabilirlik, bakım gecikmesi (**Ekipman → Excel'e aktar**, `/v1/disa/ozet.csv?gun=30`). Dosya Türkçe Excel'de çift tıkla doğru açılır (UTF-8 BOM, noktalı virgül, ondalık virgül); `=`, `+`, `-`, `@` ile başlayan metin formül olarak çalışmaz.

### Yedek ve geri yükleme

```bash
docker exec ariza-defteri node tools/yedek.mjs al /data/yedek          # çalışırken alınır; en yeni 14 yedek kalır
docker exec ariza-defteri node tools/yedek.mjs dogrula /data/yedek/<dosya>
cd deploy && docker compose -f docker-compose.ortak.yml stop ariza-defteri
docker compose -f docker-compose.ortak.yml run --rm ariza-defteri node tools/yedek.mjs geri-yukle /data/yedek/<dosya>
docker compose -f docker-compose.ortak.yml start ariza-defteri
```

Geri yükleme mevcut veriyi silmez, `/data/ariza-defteri.db.eski-<zaman>` olarak saklar. Her gece için sunucunun cron'una:
`15 3 * * * docker exec ariza-defteri node tools/yedek.mjs al /data/yedek`. Yedek klasörünü sunucu dışına da kopyalayın.

### Sürüm yükseltme

`tests/surum-gecisi.test.js` canlıdaki sürümün kendi koduyla ürettiği veritabanını (`tests/veri/surum-0.2.0.db`) her commit'te
açar; göçlerin satır kaybettirmediğini ve yedek → geri yükleme döngüsünü denetler. Yükseltmeden önce yine de yedek alın.

### İzleme

`/healthz` → `{"ok":true,"surum":"0.3.0","calismaSn":…}`. Uptime Kuma'da "HTTP(s) - Anahtar kelime" izleyicisi, anahtar `"ok":true`.

### Kapasite

Nabız yük testinde birlikte ölçüldü (en çok 136 / 256 MB). Nabız'daki `Intl` bellek birikmesi burada da vardı (`istanbulGunu`, vardiya saati); düzeltildi.

## Yapay zekâ bağlantısı (MCP) ve dışarıya giden veri

MCP için ayrı bir "MCP'siz sürüm" yoktur: tek paket, bağlantı bir ayarla açılır. Kurum kurulumunda varsayılan **kapalıdır**;
açma kararı kurumun BT'sinindir (yapay zekâ kullanım politikasına bakın).

| Durum | Nasıl | Dışarıya ne gider |
|---|---|---|
| Kapalı (varsayılan) | Ayar yazılmaz | Hiçbir şey. `/mcp` 404 döner; yapay zekâ aracı sunucuya bağlanamaz. |
| Açık | `MCP_ENABLED=true` ve `MCP_ANAHTARLARI` (en az 32 karakter) | Yalnız kurumun bağladığı yapay zekâ istemcisi (ör. Claude) bir araç çağırdığında, o aracın döndürdüğü kayıtlar o istemciye gider. Sunucu kendiliğinden hiçbir yere veri göndermez. Araç listesi: README → MCP. |

Kapalı kipin testi CI'da koşar (`/mcp` → 404). Portföy demosu (ysfdurak.com) bağlantıyı açık çalıştırır.

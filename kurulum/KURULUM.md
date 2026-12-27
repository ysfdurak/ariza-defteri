# Arıza Defteri: kurumda kurulum (Docker)

Arıza Defteri kurumun kendi sunucusunda Docker ile çalışır; veri kurum ağında, `/data` biriminde kalır. Ortak arıza kaydı: uygulamalar API ile yazar, bakım ekibi panoyu izler.

> **Kısaca:** [Sürümler](https://github.com/ysfdurak/ariza-defteri/releases) sayfasından `ariza-defteri-<sürüm>-kurulum-kiti.zip`
> indirin → `.env.ornek`'i `.env` olarak kopyalayıp doldurun → `docker compose up -d` → önüne HTTPS veren ters vekil koyun.

## 1. Gerekenler

| Gereken | Not |
|---|---|
| Linux sunucu (ya da Windows Server + Docker) | 1 çekirdek, 512 MB bellek yeter |
| Docker Engine 24+ ve Compose | `docker compose version` |
| HTTPS veren ters vekil | Caddy, nginx ya da IIS (ARR). Uygulama yalnız `127.0.0.1:8080` dinler. |
| İnternet | **Gerekmez.** İnternetsiz sunucuda imaj arşivi kullanılır (aşağıda). |

## 2. Paketi indirip doğrulayın

```bash
sha256sum -c SHA256SUMS.txt --ignore-missing
unzip ariza-defteri-<sürüm>-kurulum-kiti.zip && cd ariza-defteri-<sürüm>-kurulum-kiti
```

**İnternetsiz sunucu:** imajı arşivden yükleyin; compose aynı adı bulur ve dışarıdan çekmez.

```bash
gunzip -c ariza-defteri-<sürüm>-docker-imaji.tar.gz | docker load
```

## 3. Ayarlar ve çalıştırma

```bash
cp .env.ornek .env
nano .env        # aşağıdaki tablodaki zorunlu alanlar
docker compose up -d
docker compose ps            # "healthy" görünmeli
curl -s http://127.0.0.1:8080/healthz
```

| Ayar | Ne yazılır |
|---|---|
| `APP_URL` | HTTPS adres |
| `ARIZA_SAAT_DILIMI` | Kurumun saat dilimi, ör. `Europe/London` (boşsa Türkiye). Gün, vardiya, gecikme ve raporlar buna göredir; yaz saati kendiliğinden işler / Time zone of the organisation (default Turkey) |
| `ISTEMCI_ANAHTARLARI` | Kayıt yazacak her uygulamaya ayrı anahtar, adıyla: `nabiz:<anahtar>,elle:<anahtar>` (`openssl rand -hex 32`). Kayda "yazan uygulama" olarak ad girer |
| `YONETICI_ANAHTARLARI` | Yanlış kaydı düzelten ve iptal eden yönetici anahtarı (eski değer kaydın geçmişinde kalır; silme yok) |
| `KIM_COZUYOR` | "Kim çözüyor" (kişi başına onarım payı): varsayılan `kapali`; açmak için `anahtar` ve `OKUMA_ANAHTARLARI` (yalnız yönetici ve ekip liderine verin) |
| `SENTETIK` | `false` (örnek veri üretilmez) |
| `TANIM_ANAHTARLARI` | Tanımlar ekranının yönetici anahtarı: `openssl rand -hex 32` (boşsa ekran salt okunur) |
| `ORNEK_TANIMLAR` | `false`: kurgusal örnek ekipman, tür ve kişiler yüklenmez; listeler boş başlar |
| `PANO_DONEM` | Panonun açılış dönemi: `24s` (varsayılan), `7g`, `30g`, `90g` |
| `KURUM_ADI` | Panonun başlığında görünecek kurum ya da depo adı (en çok 80 karakter); boşsa yalnız "Arıza Defteri" yazar |
| `NABIZ_URL` | Nabız da kuruluysa adresi: bulgulardaki A3 ve bakım bağlantıları |

**Kullanıcı hesabı yok:** pano iç ağda salt okunur; yazma yalnız anahtarla (API). Kişiyi değerlendiren "Kim çözüyor"
bölümü kurumda varsayılan kapalıdır; açılırsa panoda okuma anahtarıyla görünür.

**Kayıtlardaki kişi adları (0.6.0):** kurumda anahtarsız okumada (pano, `/v1/arizalar`) kayıtların `bildiren` ve `cozen`
alanı boş gelir; okuma ya da yönetici anahtarıyla tam. Nabız ve Nabız Analiz bu alanları kullanmaz, ek ayar gerekmez.
Kayıt listesinde kişiyi görmesi gereken başka bir uygulama `OKUMA_ANAHTARLARI`'ndan bir anahtarla okumalı.

**Kaydı kim kapatır (0.6.0):** yalnız kaydı açan uygulama ya da `YONETICI_ANAHTARLARI`. Nabız'ın açtığı kaydı `elle`
anahtarı kapatamaz (`403`); yanlış kalan kayıt yönetici anahtarıyla kapatılır ya da düzeltilir.

**Eski kurulumdan geçiş (0.5.0, tek `YAZMA_ANAHTARLARI`):** hiçbir şey yapmadan çalışmaya devam eder; Nabız'ın ayarı
(`ARIZA_YAZMA_ANAHTARI`) değişmez, yeni kayıtlarda yazan uygulama `yazma` görünür. Uygulamaları ayırmak için:
1. Her uygulamaya yeni anahtar üretin (`openssl rand -hex 32`) ve `ISTEMCI_ANAHTARLARI=nabiz:<yeni>,elle:<yeni>` yazın;
   eski anahtarı şimdilik `YAZMA_ANAHTARLARI`'nda bırakın, `docker compose up -d`.
2. Nabız'ın `.env`'inde `ARIZA_YAZMA_ANAHTARI`'nı yeni `nabiz` anahtarıyla değiştirip Nabız'ı yeniden başlatın.
3. Bütün uygulamalar yeni anahtara geçince `YAZMA_ANAHTARLARI`'nı boşaltın. Aynı anahtar iki listede olamaz (sunucu başlamaz).
Düzeltme ve iptal için `YONETICI_ANAHTARLARI` ekleyin. Eski kayıtların yazanı bilinmez (`null`).

**İlk iş: tanımlar.** `https://ariza.kurum.local/tanimlar.html` açılır, yönetici anahtarı girilir. Sıra:
vardiya saatleri ve kapalı günler → ekipman tipleri (forklift, reach truck… hazır gelir; eksikse eklenir) → ekipmanlar
→ arıza türleri → kişiler.
Her listede "Excel'e aktar" boş şablonu verir; doldurulup "Excel'den al" ile toplu yüklenir (önce denetlenir,
hatalı satır varsa hiçbiri yazılmaz). Kod sonradan değişmez, kayıt silinmez: kullanılmayan pasife alınır.
Nabız ve Nabız Analiz yeni tanımları en geç bir saatte alır (yeniden başlatınca hemen).

**İkinci iş: geçmiş kayıtlar.** Tanımlar › "Geçmiş ve üretim" sekmesinde Excel'deki eski arızalar ve bakımlar alınır
(`YONETICI_ANAHTARLARI` ile). Ekipmanın devreye alma tarihi ilk kayıttan eski olmalı. OEE isteniyorsa WMS'ten ekipman ve
vardiya başına iş adedi aynı sekmeden ya da `POST /v1/uretim` ile girer; girilmezse Nabız kullanılabilirlik gösterir.

## 4. HTTPS (ters vekil)

```caddy
# Caddyfile örneği
ariza.kurum.local {
    reverse_proxy 127.0.0.1:8080
}
```

nginx'te `proxy_pass http://127.0.0.1:8080;` ile `proxy_set_header Host $host; proxy_set_header X-Forwarded-Proto https;
proxy_set_header X-Forwarded-For $remote_addr;`
satırları yeter. `APP_URL` bu adresle aynı olmalı (çerezler buna göre `Secure` olur).

## 5. BT için: veri nerede, dışarıya ne gider?

| Soru | Cevap |
|---|---|
| Veri nerede? | `/data` Docker biriminde (`ariza-defteri.db`). |
| Yedek | `docker compose exec ariza-defteri node tools/yedek.mjs al /data/yedek` (çalışırken alınır, kendini denetler, son 14 yedek kalır), sonra sunucu dışına: `docker compose cp ariza-defteri:/data/yedek ./yedek`. Çalışan veritabanının dosyasını doğrudan kopyalamayın (`tar`, `cp`): kopya bozuk çıkabilir. |
| Geri yükleme | `docker compose stop ariza-defteri` → `docker compose run --rm ariza-defteri node tools/yedek.mjs geri-yukle /data/yedek/<dosya>` → `docker compose start ariza-defteri`. Eski veri silinmez, `.eski-<zaman>` adıyla saklanır. |
| Dışarıya ne gider? | Hiçbir şey. |
| Kap güvenliği | Kök dosya sistemi salt okunur, Linux yetkileri kapalı, yetki yükseltme yok, bellek ve süreç sınırlı (`compose.yml`). |
| Güncelleme | `.env`'de `SURUM`'u yeni sürüme yazın → `docker compose pull && docker compose up -d` (internetsiz: yeni imaj arşivini `docker load`). Veri birimi korunur. |
| Claude bağlantısı (MCP) | Varsayılan **kapalı** (`MCP_ENABLED=false`). Açılırsa erişim anahtarla; ayrıntı depodaki `docs/MCP.md`. |

Ayrıntılı sunucu notları ve kurum hesabıyla giriş (OIDC): depodaki [docs/SUNUCU_KURULUMU.md](https://github.com/ysfdurak/ariza-defteri/blob/main/docs/SUNUCU_KURULUMU.md).

## 6. Kullanıyorsanız haber verin (isteğe bağlı)

Uygulama kendiliğinden bildirim göndermez. Kurumunuzda kullanıyorsanız [bir e-posta](mailto:iletisim@ysfdurak.com?subject=Arıza%20Defteri%20kurumda%20kullan%C4%B1l%C4%B1yor)
bizi sevindirir ve güvenlik güncellemelerinden haberdar olmanızı sağlar.

## 7. Lisans

PolyForm Shield 1.0.0: kişisel, okul ve kurum içi kullanım ücretsizdir ve izin gerektirmez; satış ve rakip ürün yazılı
izne bağlıdır (`LICENSE.md`).

---

## English summary

Arıza Defteri runs on your own server with Docker; data stays in the `/data` volume on your network. Download the install kit
from [Releases](https://github.com/ysfdurak/ariza-defteri/releases), copy `.env.ornek` to `.env` and fill in the required
settings, then `docker compose up -d` and put an HTTPS reverse proxy in front (the app listens on `127.0.0.1:8080`).
No internet needed: load the image archive with `docker load`. Each release is smoke-tested in CI in a container with
no network, a read-only root and no Linux capabilities. MCP (Claude connection) is off by default. Nothing is sent out
unless you configure it. Licence: PolyForm Shield 1.0.0 (free for personal, school and internal use).

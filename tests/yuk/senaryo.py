"""Arıza Defteri yük ve ajan senaryosu: panoyu izleyenler.

Arıza Defteri'nin arayüzü salt okunur bir panodur; kayıtlar Nabız ve diğer uygulamalardan API ile gelir. Sahadaki
kullanım (alan uzmanı gözüyle): bakım şefi ve vardiya şefi panoyu masaüstünde açık tutar (dakikada bir kendini
yeniler), teknisyen telefondan "kim çözüyor" ve açık arızaya bakar, yönetici haftada birkaç kez ekipman tablosunu
Excel'e aktarır. Yükün asıl kaynağı açık duran panoların periyodik /v1/pano isteğidir.
Çalıştırma: python ../ysfdurak.com/sablonlar/kurum-paketi/yuk/tarayici.py --senaryo tests/yuk/senaryo.py ...
Ajan da aynı dosyayla girer (yuk/ajan.py), sonra uç durumları kendisi dener.

Kurum kipi (SENTETIK=false, KIM_COZUYOR=anahtar; 1 Ocak 2027, ysfdurak.com#887 karar 8): YUK_OKUMA_ANAHTARI verilirse şef
(ekip lideri) ve yönetici panoya girince "Kim çözüyor" bölümüne okuma anahtarını girer (kurumdaki tek giriş budur; anahtar
yalnız o sekmede tutulur). Teknisyenin anahtarı yoktur: kurumda kişi bazlı onarım payını göremez, bölümde anahtar formu
çıkar. Değişken verilmezse demo kipi: bölüm herkese açık.
"""
import os
import random

ROLLER = {"sef": 4, "teknisyen": 4, "yonetici": 1}
ROL_EKRAN = {"sef": 1280, "teknisyen": 390, "yonetici": 1280}
ADRES = {}
OKUMA_ANAHTARI = os.environ.get("YUK_OKUMA_ANAHTARI")
ANAHTARLI = {"sef", "yonetici"}   # kurumda okuma anahtarı yalnız yönetici ve ekip liderine verilir (.env.example)


def basla(sayfa, adres, rol):
    ADRES[id(sayfa)] = adres
    sayfa.goto(adres)
    sayfa.wait_for_selector("#ekipman tr")
    if OKUMA_ANAHTARI and rol in ANAHTARLI:
        sayfa.fill("#kim-girdi", OKUMA_ANAHTARI)
        sayfa.locator("#kim-form button[type=submit]").click()
        sayfa.wait_for_selector("#kim-unut")   # anahtar kabul edildi (geçersizse form "Anahtar geçersiz." ile kalır)


def pano(sayfa):
    # Açık duran pano: yeniden yükleme, 60 sn'lik yenilemenin yük karşılığı
    sayfa.reload()
    sayfa.wait_for_selector("#ekipman tr")
    sayfa.wait_for_function("document.getElementById('k-adet').textContent.trim() !== '–'")


def akis(sayfa):
    sayfa.locator("#akis").scroll_into_view_if_needed()
    sayfa.wait_for_selector("#akis li")


def kim_cozuyor(sayfa):
    sayfa.locator("#b-kim").scroll_into_view_if_needed()
    if OKUMA_ANAHTARI and not sayfa.locator("#kim-unut").count():
        # Kurumda anahtarsız rol: kişi bazlı pay görünmez, anahtar formu çıkar
        sayfa.wait_for_selector("#kim-form")
        assert not sayfa.locator("#kimler li").count(), "anahtarsız rol kişi bazlı onarım payını gördü"
        return
    sayfa.wait_for_selector("#kimler li")


def pareto(sayfa):
    sayfa.locator("#b-pareto").scroll_into_view_if_needed()
    # Pareto #38'den beri tablo (tbody#pareto > tr); eski "#pareto li" ajanı her gece 30 sn bekletti (18 Aralık 2026).
    # Varsayılan dönem son 24 saattir; o günlerde planlı bakım dışı kayıp yoksa tablo satırsız kalır ve grafiğin yerinde
    # "Bu dönemde kayıp kaydı yok." yazar. Yalnız satır beklenince gerçek saatte koşan gece testinde 24 Aralık 2026'da
    # 18 Pareto adımının hepsi 30 sn bekleyip düştü. İki durum da pareto bölümünün çizildiği anlamına gelir.
    sayfa.wait_for_selector("#pareto tr, #pareto-grafik .bos")


def ekipman(sayfa):
    sayfa.locator("#b-ekipman").scroll_into_view_if_needed()
    satir = sayfa.locator("#ekipman tr")
    satir.nth(random.randrange(satir.count())).scroll_into_view_if_needed()


def excel(sayfa):
    with sayfa.expect_download() as indirme:
        # Bağlantının yazısı süzgeçle değişir (#38: "bu süzgeçle"); kimliği değişmez.
        sayfa.locator("#csv-baglanti").click()
    assert indirme.value.suggested_filename.endswith(".csv")


ADIMLAR = {
    "sef": [("pano", pano), ("pano", pano), ("akis", akis), ("pareto", pareto)],
    "teknisyen": [("pano", pano), ("kim_cozuyor", kim_cozuyor), ("akis", akis)],
    "yonetici": [("pano", pano), ("ekipman", ekipman), ("excel", excel)],
}

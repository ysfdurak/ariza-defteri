"""Yük senaryosu duman testi: tests/yuk/senaryo.py'deki her rolün her adımı kısa zaman aşımıyla, iki veriyle denenir.

Neden? Gece yük testi ve kullanıcı gibi deneyen ajan bu senaryoyla girer. Arayüz değişip senaryo eski kalınca
(Pareto listesi tabloya döndü, CSV bağlantısının adı değişti: #38) adımlar her gece 30 sn bekleyip düşüyor, bulgu
"kapsam %78" diye ertesi sabah geliyordu (18 Aralık 2026). Bu test aynı kırılmayı PR'da yakalar.

İki geçiş:
- dolu: sunucunun verisi olduğu gibi (CI'da sabit saatli tests/ekran/sunucu.js; Pareto'da satır var).
- boş dönem: /v1/pano yanıtında seçilen dönemin kayıpları boşaltılır (pareto [], kayıp adetleri 0). Gece testi gerçek
  saatte koşar; son 24 saatte planlı bakım dışı kayıt yoksa Pareto tablosu satırsız kalır ve "Bu dönemde kayıp kaydı
  yok." yazar. Senaryo yalnız satır beklediği için 24 Aralık 2026 gecesi 18 Pareto adımının hepsi 30 sn bekleyip
  düştü; sabit saatli test hep dolu veri gördüğünden PR'da görünmedi. Bu geçiş boş durumun gerçekten çizildiğini de
  denetler (yönlendirme bozulursa test sessizce dolu veriyle geçmez).
Kullanım: python3 tests/yuk/senaryo_duman.py http://localhost:8080/
"""
import importlib.util
import json
import sys
from pathlib import Path

from playwright.sync_api import sync_playwright

ADRES = sys.argv[1] if len(sys.argv) > 1 else "http://localhost:8080/"
spec = importlib.util.spec_from_file_location("senaryo", Path(__file__).with_name("senaryo.py"))
sen = importlib.util.module_from_spec(spec)
spec.loader.exec_module(sen)


def bos_donem(route):
    """Sunucunun gerçek yanıtını alır, seçilen dönemin kayıplarını boşaltır (kayıpsız gün)."""
    yanit = route.fetch()
    veri = yanit.json()
    veri["pareto"] = []
    veri["paretoOlcu"] = {o: {"satirlar": [], "tur": 0, "toplam": 0} for o in ("sure", "adet")}
    for k in veri.get("kayiplar", []):
        k["adet"], k["durusDk"] = 0, 0
    route.fulfill(response=yanit, body=json.dumps(veri), headers={**yanit.headers, "content-type": "application/json"})


def pareto_durumu(sayfa):
    return sayfa.evaluate("""() => ({satir: document.querySelectorAll('#pareto tr').length,
        bos: !!document.querySelector('#pareto-grafik .bos')})""")


hatalar = []
with sync_playwright() as p:
    tarayici = p.chromium.launch()
    for gecis in ("dolu", "boş dönem"):
        pareto_goruldu = None
        for rol in sen.ROLLER:
            genislik = getattr(sen, "ROL_EKRAN", {}).get(rol, 1280)
            baglam = tarayici.new_context(viewport={"width": genislik, "height": 900}, accept_downloads=True)
            baglam.set_default_timeout(8000)
            if gecis == "boş dönem":
                baglam.route("**/v1/pano*", bos_donem)
            sayfa = baglam.new_page()
            try:
                sen.basla(sayfa, ADRES, rol)
            except Exception as e:  # noqa: BLE001 — hangi adımın düştüğünü yazmak için
                hatalar.append(f"{gecis} {rol}/basla: {type(e).__name__}: {str(e).splitlines()[0][:160]}")
                baglam.close()
                continue
            for ad, adim in dict(sen.ADIMLAR[rol]).items():   # tekrar yazılan adım bir kez denenir
                try:
                    adim(sayfa)
                    print(f"tamam  {gecis} {rol}/{ad}")
                    if ad == "pareto":
                        pareto_goruldu = pareto_durumu(sayfa)
                except Exception as e:  # noqa: BLE001
                    hatalar.append(f"{gecis} {rol}/{ad}: {type(e).__name__}: {str(e).splitlines()[0][:160]}")
            baglam.close()
        # Geçişin amacına ulaştığını denetle: dolu geçişte satır, boş geçişte boş durum metni görülmeli
        if pareto_goruldu is not None:
            if gecis == "dolu" and not pareto_goruldu["satir"]:
                hatalar.append("dolu: Pareto satırsız geldi; sunucunun verisi dolu değil (CI'da tests/ekran/sunucu.js ile koşun)")
            if gecis == "boş dönem" and (pareto_goruldu["satir"] or not pareto_goruldu["bos"]):
                hatalar.append(f"boş dönem: Pareto boş durumu çizilmedi ({pareto_goruldu}); /v1/pano yönlendirmesi işlemiyor")
    tarayici.close()

for h in hatalar:
    print(f"HATA   {h}")
print(f"{len(hatalar)} adım düştü" if hatalar else "Senaryonun bütün adımları iki veriyle de geçti.")
sys.exit(1 if hatalar else 0)

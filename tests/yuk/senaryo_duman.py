"""Yük senaryosu duman testi: tests/yuk/senaryo.py'deki her rolün her adımı bir kez, kısa zaman aşımıyla denenir.

Neden? Gece yük testi ve kullanıcı gibi deneyen ajan bu senaryoyla girer. Arayüz değişip senaryo eski kalınca
(Pareto listesi tabloya döndü, CSV bağlantısının adı değişti: #38) adımlar her gece 30 sn bekleyip düşüyor, bulgu
"kapsam %78" diye ertesi sabah geliyordu (18 Aralık 2026). Bu test aynı kırılmayı PR'da yakalar.
Kullanım: python3 tests/yuk/senaryo_duman.py http://localhost:8080/
"""
import importlib.util
import sys
from pathlib import Path

from playwright.sync_api import sync_playwright

ADRES = sys.argv[1] if len(sys.argv) > 1 else "http://localhost:8080/"
spec = importlib.util.spec_from_file_location("senaryo", Path(__file__).with_name("senaryo.py"))
sen = importlib.util.module_from_spec(spec)
spec.loader.exec_module(sen)

hatalar = []
with sync_playwright() as p:
    tarayici = p.chromium.launch()
    for rol in sen.ROLLER:
        genislik = getattr(sen, "ROL_EKRAN", {}).get(rol, 1280)
        baglam = tarayici.new_context(viewport={"width": genislik, "height": 900}, accept_downloads=True)
        baglam.set_default_timeout(8000)
        sayfa = baglam.new_page()
        try:
            sen.basla(sayfa, ADRES, rol)
        except Exception as e:  # noqa: BLE001 — hangi adımın düştüğünü yazmak için
            hatalar.append(f"{rol}/basla: {type(e).__name__}: {str(e).splitlines()[0][:160]}")
            baglam.close()
            continue
        for ad, adim in dict(sen.ADIMLAR[rol]).items():   # tekrar yazılan adım bir kez denenir
            try:
                adim(sayfa)
                print(f"tamam  {rol}/{ad}")
            except Exception as e:  # noqa: BLE001
                hatalar.append(f"{rol}/{ad}: {type(e).__name__}: {str(e).splitlines()[0][:160]}")
        baglam.close()
    tarayici.close()

for h in hatalar:
    print(f"HATA   {h}")
print(f"{len(hatalar)} adım düştü" if hatalar else "Senaryonun bütün adımları geçti.")
sys.exit(1 if hatalar else 0)

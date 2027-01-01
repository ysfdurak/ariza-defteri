"""Tanımlar iki sekmede açıkken (1 Ocak 2027): bayat sekmeden kaydetmek öteki sekmede değişen alanı geri almaz; silinen zorunlu alan
"kaydedildi" gibi kapanmaz; takvimde saat düzeltmek başka sekmede eklenen tatili silmez. Kurum kipinde kendi sunucusunu açar.
Kullanım: python3 tests/tarayici/tanim_sekme_test.py [chrome-yolu] [kapı]"""
import os
import subprocess
import sys
import tempfile
import time
import urllib.request
from pathlib import Path
from playwright.sync_api import sync_playwright

KOK = Path(__file__).resolve().parents[2]
chrome = sys.argv[1] if len(sys.argv) > 1 and sys.argv[1] else None
kapi = sys.argv[2] if len(sys.argv) > 2 else "8087"
ADRES = f"http://localhost:{kapi}/"
ANAHTAR = "tanim-testi-anahtari-123456789012345678"
ortam = {**os.environ, "PORT": kapi, "APP_URL": ADRES, "DATA_DIR": tempfile.mkdtemp(prefix="ariza-tanim-"), "SENTETIK": "false", "TANIM_DUZENLEME": "anahtar", "TANIM_ANAHTARLARI": ANAHTAR, "DAKIKALIK_ISTEK": "5000"}
sunucu = subprocess.Popen(["node", "--disable-warning=ExperimentalWarning", "server/index.js"], cwd=KOK, env=ortam, stdout=subprocess.DEVNULL)


def oku(s, yol):
    return s.evaluate("async (y) => (await fetch(y)).json()", yol)


def yaz(s, yol, govde):
    return s.evaluate("""async ([y, g, a]) => (await fetch(y, { method: 'POST', headers: { 'content-type': 'application/json', authorization: 'Bearer ' + a }, body: JSON.stringify(g) })).status""", [yol, govde, ANAHTAR])


def duzenle(s, kod):
    s.locator(".tanim-satir", has=s.locator(f"strong:text-is('{kod}')")).get_by_role("button").first.click()
    s.wait_for_selector("form.tanim-form input[name=ad]")


def ekipman(s):
    return next(x for x in oku(s, "/v1/tanimlar")["ekipmanlar"] if x["kod"] == "FL-02")


try:
    for _ in range(150):
        try:
            urllib.request.urlopen(ADRES + "healthz", timeout=2)
            break
        except OSError:
            time.sleep(0.1)
    with sync_playwright() as p:
        t = p.chromium.launch(args=["--no-proxy-server"], **({"executable_path": chrome} if chrome else {}))
        for dil, bos in [("tr", "Ad boş bırakılamaz."), ("en", "Name cannot be left empty.")]:
            b = t.new_context(viewport={"width": 1100, "height": 900})
            b.set_default_timeout(15000)
            b.add_init_script(f"sessionStorage.setItem('tanim-anahtari', '{ANAHTAR}')")
            A, B = b.new_page(), b.new_page()
            A.goto(f"{ADRES}tanimlar.html?lang={dil}")
            assert yaz(A, "/v1/tanimlar/ekipman", {"kayit": {"kod": "FL-02", "ad": "Forklift 2", "tip": "forklift", "bolge": "Sevkiyat", "devreye": "2025-01-01"}}) == 200
            for s in (A, B):
                s.goto(f"{ADRES}tanimlar.html?lang={dil}#ekipman")
                s.reload()
                s.wait_for_selector(".tanim-satir")
                duzenle(s, "FL-02")
            A.fill("form.tanim-form input[name=ad]", "Forklift İki")
            A.locator("form.tanim-form button[type=submit]").click()
            A.wait_for_selector("form.tanim-form", state="detached")
            B.fill("form.tanim-form input[name=bolge]", "Mal kabul rampası")
            B.locator("form.tanim-form button[type=submit]").click()
            B.wait_for_selector("form.tanim-form", state="detached")
            e = ekipman(A)
            assert (e["ad"], e["bolge"], e["devreye"]) == ("Forklift İki", "Mal kabul rampası", "2025-01-01"), e
            # Silinen ad: form açık kalır ve söyler
            duzenle(B, "FL-02")
            B.fill("form.tanim-form input[name=ad]", "  ")
            B.locator("form.tanim-form button[type=submit]").click()
            assert B.inner_text("form.tanim-form .form-ileti") == bos, B.inner_text("form.tanim-form .form-ileti")
            assert ekipman(A)["ad"] == "Forklift İki"
            # Takvim: A tatil ekler, B (bayat) yalnız pazarı kapatır
            assert yaz(A, "/v1/tanimlar/takvim", {"calismaGunleri": [0, 1, 2, 3, 4, 5, 6], "tatiller": []}) == 200
            for s in (A, B):
                s.goto(f"{ADRES}tanimlar.html?lang={dil}#takvim")
                s.reload()
                s.wait_for_selector("#t-tatil")
            for s, is_ in ((A, lambda: A.fill("#t-tatil", "01.01.2027")), (B, lambda: B.uncheck("input[name=g-0]"))):
                is_()
                s.locator("form:has(#t-tatil) button[type=submit]").click()
                s.wait_for_selector(".form-ileti.tamam")
            k = oku(A, "/v1/tanimlar")["takvim"]
            assert k["tatiller"] == ["2027-01-01"] and 0 not in k["calismaGunleri"] and len(k["vardiyalar"]) == 3, k
            b.close()
        t.close()
finally:
    sunucu.terminate()
    sunucu.wait()
print("Tanımlar iki sekme testi geçti.")

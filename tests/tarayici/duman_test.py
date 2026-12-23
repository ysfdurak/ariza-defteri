"""Tarayıcı duman testi: pano açılır, veri dolar, CSP ihlali ve konsol hatası yok. Ekran görüntüsü docs/ekranlar/'a.
Kullanım: python3 tests/tarayici/duman_test.py [chrome-yolu] [adres]
Sunucu önceden çalışıyor olmalı (npm run start:dev)."""
import json
import re
import sys
from pathlib import Path
from playwright.sync_api import sync_playwright

KOK = Path(__file__).resolve().parents[2]
_KAT = (KOK / "web" / "i18n-en.js").read_text(encoding="utf-8")
_KAT = json.loads(_KAT[_KAT.index("{"):_KAT.rindex("}") + 1])
_AD = r"[A-ZÇĞİÖŞÜ][a-zçğıöşü]+"
# İzinli: i18n.json turkce_izin (özel adlar) ve örnek verideki "Ad Soyad" değerlerinden katalogda karşılığı olmayanlar (kişi adları)
IZINLI = sorted(set(json.loads((KOK / "i18n.json").read_text(encoding="utf-8")).get("turkce_izin", []))
                | {x for tam in re.findall(rf"'({_AD} {_AD})'", (KOK / "src" / "cekirdek" / "katalog.js").read_text(encoding="utf-8"))
                   if tam not in _KAT for x in (tam, *tam.split())}, key=len, reverse=True)
# Örnek kişiler ortak evrenden gelir (sablonlar/evren): adları ve ad parçaları özel addır, çevrilmez.
IZINLI = sorted(set(IZINLI) | {x for k in json.loads((KOK / "src/evren/evren.json").read_text(encoding="utf-8"))["kisiler"]
                               for x in (k["ad"], *k["ad"].split())}, key=len, reverse=True)
GORUNEN_JS = """(izin) => { const out = []; const w = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  for (let n; (n = w.nextNode());) { if (n.parentElement.closest('[translate=no], script, style')) continue;
    let t = n.textContent; for (const k of izin) t = t.split(k).join(''); if (/[çğıöşüÇĞİÖŞÜ]/.test(t)) out.push(n.textContent.trim().slice(0, 120)); }
  return out; }"""

chrome = sys.argv[1] if len(sys.argv) > 1 else None
adres = sys.argv[2] if len(sys.argv) > 2 else "http://localhost:8080/"
cikti = Path(__file__).resolve().parents[2] / "docs" / "ekranlar"
cikti.mkdir(parents=True, exist_ok=True)

with sync_playwright() as p:
    tarayici = p.chromium.launch(executable_path=chrome) if chrome else p.chromium.launch()
    hatalar = []
    for ad, boyut, koyu in [("pano", {"width": 1280, "height": 900}, False), ("pano-koyu", {"width": 1280, "height": 900}, True), ("pano-telefon", {"width": 390, "height": 844}, False)]:
        sayfa = tarayici.new_page(viewport=boyut, color_scheme="dark" if koyu else "light")
        sayfa.on("console", lambda m: hatalar.append(f"{ad}: {m.text}") if m.type in ("error", "warning") else None)
        sayfa.on("pageerror", lambda e: hatalar.append(f"{ad}: {e}"))
        sayfa.goto(adres)
        sayfa.wait_for_selector("#akis li")
        sayfa.wait_for_selector("#ekipman tr")
        assert sayfa.locator("#k-adet").inner_text() != "–", "KPI dolmadı"
        assert sayfa.locator("#ekipman tr").count() == 18, "ekipman tablosu eksik"
        # Süzgeçli pano (17 Aralık 2026): son 24 saatte kayıp olmayabilir; grafik ya da "kayıt yok" iletisi görünmeli
        assert sayfa.locator("#pareto-grafik svg, #pareto-grafik .bos").count() > 0, "pareto bölümü boş"
        # Denetim 2026-12-02: akış günlere yayılıyor; bugün olmayan kayıtta gün de yazmalı (önce yalnız saat vardı, sıra karışık görünüyordu)
        etiketler = sayfa.eval_on_selector_all("#akis .akis-saat", "els => els.map(e => [e.getAttribute('datetime'), e.innerText])")
        bugun = sayfa.evaluate("new Date().toLocaleDateString('sv-SE', {timeZone: 'Europe/Istanbul'})")
        for iso, metin in etiketler:
            if not iso.startswith(bugun):
                assert not metin.strip().replace(':', '').isdigit(), f"{ad}: {iso} için yalnız saat yazıyor: {metin}"
        # Kaydırılabilir akış klavyeyle de kaydırılabilir; 'canlı' işareti okunur kontrastta (axe ile doğrulandı)
        assert sayfa.evaluate("document.getElementById('akis').tabIndex") == 0, "akış odaklanamıyor"
        sayfa.screenshot(path=str(cikti / f"{ad}.png"), full_page=True)
        sayfa.close()
    # Gece ajanı 8 Aralık 2026: bağlantı kopunca panoda ham "Failed to fetch" yazıyordu. İstek düşürülünce anlaşılır ileti olmalı.
    sayfa = tarayici.new_page(viewport={"width": 1280, "height": 900})
    sayfa.route("**/v1/pano**", lambda r: r.abort("internetdisconnected"))
    sayfa.goto(adres)
    sayfa.wait_for_function("document.getElementById('hata').textContent.trim().length > 0")
    ileti = sayfa.locator("#hata").inner_text()
    assert "Failed to fetch" not in ileti and "TypeError" not in ileti, f"ham ağ hatası görünüyor: {ileti}"
    assert "bağlantı" in ileti.lower(), f"kullanıcıya ne yapacağı söylenmiyor: {ileti}"
    sayfa.close()
    # İngilizce sürüm (anahtar tabanlı, Aralık 2026): katalogda olmayan ileti (i18nEksik) ve ekranda Türkçe harf kalmamalı
    # (kişi adları ve özel adlar hariç); kaynak denetimi tools/i18n/i18n_kontrol.py
    sayfa = tarayici.new_page(viewport={"width": 1280, "height": 900})
    sayfa.on("pageerror", lambda e: hatalar.append(f"en: {e}"))
    sayfa.goto(adres.rstrip("/") + "/?lang=en")
    sayfa.wait_for_selector("#ekipman tr")
    sayfa.wait_for_timeout(500)
    eksik = sayfa.evaluate("i18nEksik()") + sayfa.evaluate(GORUNEN_JS, IZINLI)
    assert not eksik, f"İngilizce ekranda çevrilmemiş metin: {eksik[:15]}"
    assert sayfa.locator("#dil").inner_text() == "Türkçe"
    sayfa.screenshot(path=str(cikti / "pano-en.png"), full_page=True)
    # Çevirmen Türkçe kipte hiçbir şeye dokunmamalı
    sayfa.goto(adres.rstrip("/") + "/?lang=tr")
    sayfa.wait_for_selector("#ekipman tr")
    assert sayfa.locator("#dil").inner_text() == "English" and "Dönemin kayıtları" in sayfa.inner_text("main")
    sayfa.close()
    # Tanımlar sayfası (23 Aralık 2026): liste API'deki kadar satırla dolar, arama süzer, sayfa hatası yok (iki dilde)
    for dil in ("tr", "en"):
        sayfa = tarayici.new_page(viewport={"width": 1280, "height": 900})
        sayfa.on("console", lambda m: hatalar.append(f"tanimlar {dil}: {m.text}") if m.type in ("error", "warning") else None)
        sayfa.on("pageerror", lambda e: hatalar.append(f"tanimlar {dil}: {e}"))
        sayfa.goto(adres.rstrip("/") + f"/tanimlar.html?lang={dil}")
        sayfa.wait_for_selector(".tanim-liste .tanim-satir", timeout=10000)
        beklenen = sayfa.evaluate("async () => (await (await fetch('/v1/tanimlar')).json()).ekipmanlar.filter(x => !x.pasif).length")
        assert sayfa.locator(".tanim-liste .tanim-satir").count() == beklenen > 0, "tanım listesi eksik"
        sayfa.fill("input.ara", "RT-03")
        assert sayfa.locator(".tanim-liste .tanim-satir").count() == 1, "tanım araması süzmüyor"
        assert sayfa.locator("#excel a").count() == 1
        sayfa.close()
    tarayici.close()
    if hatalar:
        print("\n".join(hatalar))
        sys.exit(1)
    print("Duman testi geçti; ekran görüntüleri:", cikti)

"""Hologram komutları: hologram ekranı (tek görünüm / piramit), içerik (NOVA çekirdeği, 3D model, saat)
ve JARVIS tarzı hologram arayüz teması. Çizimi arayüz (web/hologram.js) yapar."""

import re

_OFF_UI = re.compile(r"hologram (arayüz|tema|görünüm)\w* (kapat|kaldır)|(jarvis|hud) (modu|tema)\w* (kapat|kaldır)|normal (arayüz|tema)\w* (dön|geç|aç)")
_ON_UI = re.compile(r"hologram (arayüz|tema|görünüm)\w* (aç|aktif|başlat|geç|yap)|(jarvis|hud) (modu|tema)\w*(?: (aç|aktif|başlat)\w*)?$|arayüzü hologram yap")
_CLOSE = re.compile(r"hologram\w* (kapat|gizle|kaldır)|hologramdan çık")
_MODEL = re.compile(r"(model\w*|3 ?d\w*) .*hologram|hologram\w* .*(model|3 ?d)")
_CLOCK = re.compile(r"(saat\w*) .*hologram|hologram\w* .*saat")
_CORE = re.compile(r"(çekirdek|nova)\w* .*hologram|hologram\w* .*(çekirdek)")
_PYR = re.compile(r"piramit|4 yönlü|dört yönlü")
_OPEN = re.compile(r"hologram\w* (aç|başlat|göster|modu|moduna|ekranı)|^(nova )?hologram$|hologram (olarak )?göster")
_MIRROR = re.compile(r"hologram\w* .*(ayna|ters çevir)|(ayna|aynala)\w* .*hologram")


def command(n: str):
    """Arayüze gidecek olay sözlüğü ve söylenecek cümle; komut değilse None."""
    n = re.sub(r"\s+", " ", n or "").strip(" .!?")
    if "hologram" not in n and not re.search(r"jarvis|hud|piramit", n):
        return None
    if _OFF_UI.search(n):
        return {"action": "ui", "on": False}, "Normal arayüze döndüm."
    if _ON_UI.search(n):
        return {"action": "ui", "on": True}, "Hologram arayüzü açık."
    if _CLOSE.search(n):
        return {"action": "close"}, "Hologramı kapattım."
    if _MIRROR.search(n):
        return {"action": "mirror"}, "Görüntüyü aynaladım."
    ev = {"action": "open", "mode": "pyramid" if _PYR.search(n) else None}
    if _MODEL.search(n):
        ev["content"] = "model"
    elif _CLOCK.search(n):
        ev["content"] = "clock"
    elif _CORE.search(n):
        ev["content"] = "core"
    if not (_OPEN.search(n) or _PYR.search(n) or "content" in ev):
        return None
    if ev["mode"] == "pyramid":
        say = ("Piramit hologram modu açık. Telefonu ya da ekranı düz koy, şeffaf piramidi dar ucu aşağıda olacak "
               "şekilde tam ortaya yerleştir ve odayı karart.")
    elif ev.get("content") == "model":
        say = "Modeli hologram olarak gösteriyorum."
    elif ev.get("content") == "clock":
        say = "Saati hologram olarak gösteriyorum."
    else:
        say = "Hologram açık."
    return ev, say

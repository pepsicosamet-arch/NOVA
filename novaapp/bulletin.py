"""Günün haber bülteni: gündem, ekonomi, dünya ve spor başlıkları, hava durumu ve piyasalar
toplanır; yapay zekâ bunları radyo spikeri gibi akıcı, kısa bir bülten metnine çevirir."""

import datetime as dt
import logging
import re

from . import widgets

log = logging.getLogger("nova.bulletin")

SECTIONS = [("gundem", "Gündem", 4), ("ekonomi", "Ekonomi", 3), ("dunya", "Dünya", 3), ("spor", "Spor", 3)]

SYSTEM = (
    "Sen NOVA'nın haber spikerisin. Sana verilen başlık ve özetlerden, sesli okunacak akıcı bir Türkçe radyo "
    "haber bülteni yazarsın. Kurallar: Yalnızca verilen bilgileri kullan; hiçbir ayrıntı, sayı ya da yorum uydurma. "
    "Başlıkları kelimesi kelimesine kopyalama, kendi cümlelerinle kısaca anlat. Bir selamlama ile başla (saate göre "
    "günaydın / iyi günler / iyi akşamlar), sonra bölüm bölüm geç (gündem, ekonomi, dünya, spor), hava durumu ve "
    "piyasaları da kısaca söyle, kısa bir kapanışla bitir. Her habere bir iki cümle ayır. Toplam 180-260 kelime. "
    "Madde işareti, başlık, emoji ya da markdown kullanma; düz paragraflar yaz."
)


def _greeting(now):
    h = now.hour
    if h < 5:
        return "İyi geceler"
    return "Günaydın" if h < 12 else "İyi günler" if h < 18 else "İyi akşamlar"


def gather(city: str = "") -> dict:
    """Bülten için malzemeyi topla. Ağ hatalarında o bölüm atlanır."""
    out = {"sections": [], "weather": None, "rates": None}
    for cat, name, k in SECTIONS:
        try:
            items = widgets.news(cat)["items"][:k]
        except Exception as e:
            log.warning("Bülten: %s haberleri alınamadı: %s", cat, e)
            items = []
        if items:
            out["sections"].append({"cat": cat, "name": name, "items": items})
    if city:
        try:
            out["weather"] = widgets.weather(city)
        except Exception as e:
            log.info("Bülten: hava durumu alınamadı: %s", e)
    try:
        out["rates"] = widgets.rates()
    except Exception as e:
        log.info("Bülten: piyasalar alınamadı: %s", e)
    return out


def _weather_line(w):
    if not isinstance(w, dict) or not w.get("ok") or w.get("temp") is None:
        return ""
    line = f"{w.get('city', '')} hava durumu: {w.get('desc', '')}, {w['temp']} derece"
    days = w.get("days") or []
    if days:
        line += f", bugün en yüksek {days[0].get('max')} en düşük {days[0].get('min')} derece"
    return line + "."


def _tl(v):
    return f"{v:,.2f}".replace(",", "X").replace(".", ",").replace("X", ".") + " lira"


def _rates_line(r):
    if not isinstance(r, dict) or not r.get("ok"):
        return ""
    names = {"USD": "Dolar", "EUR": "Euro", "ALTIN": "Gram altın"}
    bits = [f"{names[k]} {_tl(v)}" for k, v in (r.get("rates") or {}).items() if k in names]
    return ("Piyasalar: " + ", ".join(bits) + ".") if bits else ""


def prompt(data: dict, now=None) -> str:
    now = now or dt.datetime.now()
    lines = [f"Tarih ve saat: {now:%d.%m.%Y %H:%M}. Selamlama: {_greeting(now)}.", ""]
    for sec in data["sections"]:
        lines.append(f"[{sec['name']}]")
        for it in sec["items"]:
            desc = re.sub(r"\s+", " ", it.get("desc") or "")[:240]
            lines.append(f"- {it['title']} ({it.get('source', '')}){': ' + desc if desc else ''}")
        lines.append("")
    w, r = _weather_line(data.get("weather")), _rates_line(data.get("rates"))
    if w:
        lines.append(w)
    if r:
        lines.append(r)
    lines.append("\nBu malzemeden bülteni yaz.")
    return "\n".join(lines)


def fallback_text(data: dict, now=None) -> str:
    """Yapay zekâ yoksa: başlıkları düz bir bülten olarak oku."""
    now = now or dt.datetime.now()
    out = [f"{_greeting(now)}, NOVA haber bülteni."]
    for sec in data["sections"]:
        out.append(f"{sec['name']}.")
        out += [it["title"].rstrip(".") + "." for it in sec["items"]]
    w, r = _weather_line(data.get("weather")), _rates_line(data.get("rates"))
    out += [x for x in (w, r) if x]
    out.append("Bülten bu kadar. İyi günler.")
    return " ".join(out)


# "haber bülteni", "günün bülteni", "bülteni oku", "bugün neler oldu", "gündem özeti"
_SHOW = re.compile(r"(haber bülten\w*|günün bülten\w*|sabah bülten\w*|akşam bülten\w*|bülten\w* (oku|ver|başlat|aç|dinlet|sun)|"
                   r"bugün neler oldu|dünyada neler oluyor|günün özeti|gündem özeti|haber özeti|haberleri özetle)")
_SCHED = re.compile(r"her (?:sabah|gün|akşam)(?: saat)? (\d{1,2})(?:[:.](\d{2}))?'?\w* (?:bana )?(?:haber )?bülten\w*")
_SCHED_OFF = re.compile(r"(sabah|günlük|otomatik|zamanlı)? ?bülten\w* (kapat|iptal|durdur|sil)|bülten\w* (okuma|istemiyorum)")


def command(n: str):
    """('play',) | ('schedule', 'HH:MM') | ('off',) | None"""
    if _SCHED_OFF.search(n):
        return ("off",)
    m = _SCHED.search(n)
    if m:
        h, mi = int(m.group(1)), int(m.group(2) or 0)
        if "akşam" in n and h < 12:
            h += 12
        if 0 <= h < 24 and 0 <= mi < 60:
            return ("schedule", f"{h:02d}:{mi:02d}")
    if _SHOW.search(n):
        return ("play",)
    return None

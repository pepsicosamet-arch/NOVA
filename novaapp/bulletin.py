"""Günün haber bülteni: gündem, ekonomi, dünya ve spor başlıkları, hava durumu ve piyasalar
toplanır; yapay zekâ bunları radyo spikeri gibi akıcı, kısa bir bülten metnine çevirir."""

import datetime as dt
import logging
import re

from . import widgets

log = logging.getLogger("nova.bulletin")

SECTIONS = [("gundem", "Gündem", 4), ("ekonomi", "Ekonomi", 3), ("dunya", "Dünya", 3), ("spor", "Spor", 3)]
CAT_NAMES = {"gundem": "Gündem", "sondakika": "Son dakika", "ekonomi": "Ekonomi", "dunya": "Dünya", "spor": "Spor",
             "teknoloji": "Teknoloji", "yerel": "Yerel"}
DEFAULT_SECTIONS = "gundem,yerel,ekonomi,dunya,spor"
# uzunluk: (haber sayısı / bölüm, kelime aralığı)
LENGTHS = {"kisa": (2, "90-130"), "orta": (3, "180-260"), "uzun": (5, "380-480")}

SYSTEM = (
    "Sen NOVA'nın haber spikerisin. Sana verilen başlık ve özetlerden, sesli okunacak akıcı bir Türkçe radyo "
    "haber bülteni yazarsın. Kurallar: Yalnızca verilen bilgileri kullan; hiçbir ayrıntı, sayı ya da yorum uydurma. "
    "Başlıkları kelimesi kelimesine kopyalama, kendi cümlelerinle anlat; yer yer kaynağı belirt (ör. 'NTV'nin "
    "aktardığına göre'). Verilen selamlamayla başla, bölüm bölüm geç ve bölümler arasında doğal geçiş cümleleri "
    "kullan; hava durumu ve piyasalar verildiyse kısaca söyle, kısa bir kapanışla bitir. Aynı olayı anlatan haberleri "
    "birleştir. Madde işareti, başlık, emoji ya da markdown kullanma; düz paragraflar yaz."
)


def _greeting(now):
    h = now.hour
    if h < 5:
        return "İyi geceler"
    return "Günaydın" if h < 12 else "İyi günler" if h < 18 else "İyi akşamlar"


def options(settings, override=None) -> dict:
    """Ayarlardan ve komuttan bülten seçenekleri: bölümler, uzunluk, konu."""
    o = {"sections": [x.strip() for x in (settings.get("bulletin_sections") or DEFAULT_SECTIONS).split(",") if x.strip()],
         "length": settings.get("bulletin_length") or "orta", "topic": "", "extras": True}
    o.update({k: v for k, v in (override or {}).items() if v})
    if o["length"] not in LENGTHS:
        o["length"] = "orta"
    return o


def gather(city: str = "", opts=None) -> dict:
    """Bülten için malzemeyi topla. Ağ hatalarında o bölüm atlanır."""
    opts = opts or {"sections": [s[0] for s in SECTIONS], "length": "orta", "topic": "", "extras": True}
    k = LENGTHS[opts.get("length", "orta")][0]
    out = {"sections": [], "weather": None, "rates": None, "opts": opts}
    if opts.get("topic"):
        try:
            items = widgets.news_search(opts["topic"])["items"][:max(k + 2, 5)]
        except Exception as e:
            log.warning("Bülten: konu haberleri alınamadı: %s", e)
            items = []
        if items:
            out["sections"].append({"cat": "konu", "name": opts["topic"].capitalize(), "items": items})
    else:
        for cat in opts.get("sections") or []:
            try:
                if cat == "yerel":
                    if not city:
                        continue
                    items = widgets.news_search(city, days=1)["items"][:k]
                    name = f"{city} ve çevresi"
                else:
                    items = widgets.news(cat)["items"][:k + (1 if cat == "gundem" else 0)]
                    name = CAT_NAMES.get(cat, cat)
            except Exception as e:
                log.warning("Bülten: %s haberleri alınamadı: %s", cat, e)
                items = []
            if items:
                out["sections"].append({"cat": cat, "name": name, "items": items})
    if opts.get("extras", True) and not opts.get("topic"):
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
    opts = data.get("opts") or {}
    words = LENGTHS[opts.get("length", "orta")][1]
    kind = f"'{opts['topic']}' konulu özel bülten" if opts.get("topic") else "günün bülteni"
    lines = [f"Tarih ve saat: {now:%d.%m.%Y %H:%M}. Selamlama: {_greeting(now)}. Bülten türü: {kind}. "
             f"Uzunluk: toplam {words} kelime.", ""]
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
                   r"bugün neler oldu|dünyada neler oluyor|günün özeti|gündem özeti|haber özeti|haberleri özetle|"
                   r"(kısa|uzun|detaylı|ayrıntılı) bülten)")
_SCHED = re.compile(r"her (?:sabah|gün|akşam)(?: saat)? (\d{1,2})(?:[:.](\d{2}))?'?\w* (?:bana )?(?:haber )?bülten\w*")
_SCHED_OFF = re.compile(r"(sabah|günlük|otomatik|zamanlı)? ?bülten\w* (kapat|iptal|durdur|sil)|bülten\w* (okuma|istemiyorum)")
_CATS = {"spor": "spor", "ekonomi": "ekonomi", "finans": "ekonomi", "dünya": "dunya", "teknoloji": "teknoloji",
         "bilim": "teknoloji", "gündem": "gundem", "son dakika": "sondakika", "yerel": "yerel", "şehir": "yerel"}
_CAT_RE = "|".join(sorted(map(re.escape, _CATS), key=len, reverse=True))
_TOPIC = [
    re.compile(r"^(?:bana )?(.+?)\s+(?:hakkında|ile ilgili|konulu|üzerine)\s+(?:bir\s+)?(?:haber\s+)?bülten\w*(?:\s+(?:oku|ver|hazırla|yap))?$"),
    re.compile(r"^(?:bana )?(.+?)\s+haberlerini\s+(?:özetle|bülten\w* yap)$"),
]
_EDIT_ADD = re.compile(rf"bülten\w* ({_CAT_RE})\w* (ekle|kat|koy)|({_CAT_RE})\w* bülten\w* ekle")
_EDIT_DEL = re.compile(rf"bülten\w* ({_CAT_RE})\w* (çıkar|kaldır|sil)|({_CAT_RE})\w* bülten\w*(den|dan) (çıkar|kaldır)")
_LEN_SET = re.compile(r"bülten\w* (hep |her zaman )?(kısa|orta|uzun|detaylı) (yap|olsun|tut)")


def _len_word(w):
    return {"kısa": "kisa", "orta": "orta", "uzun": "uzun", "detaylı": "uzun", "ayrıntılı": "uzun"}.get(w, "")


def command(n: str):
    """('play', {sections?, topic?, length?}) | ('schedule', 'HH:MM') | ('off',) |
    ('sections+', kat) | ('sections-', kat) | ('length', uzunluk) | None"""
    if _SCHED_OFF.search(n):
        return ("off",)
    m = _SCHED.search(n)
    if m:
        h, mi = int(m.group(1)), int(m.group(2) or 0)
        if "akşam" in n and h < 12:
            h += 12
        if 0 <= h < 24 and 0 <= mi < 60:
            return ("schedule", f"{h:02d}:{mi:02d}")
    m = _EDIT_ADD.search(n)
    if m:
        return ("sections+", _CATS[m.group(1) or m.group(3)])
    m = _EDIT_DEL.search(n)
    if m:
        return ("sections-", _CATS[m.group(1) or m.group(3)])
    m = _LEN_SET.search(n)
    if m:
        return ("length", _len_word(m.group(2)))
    length = ""
    lm = re.search(r"\b(kısa|uzun|detaylı|ayrıntılı)\b", n)
    if lm and "bülten" in n:
        length = _len_word(lm.group(1))
    m = re.search(rf"\b({_CAT_RE})\w* bülten\w*", n)
    if m:
        return ("play", {"sections": [_CATS[m.group(1)]], "length": length})
    for r in _TOPIC:
        m = r.match(n)
        if m and not re.fullmatch(r"(haber|günün|sabah|akşam|kısa|uzun|detaylı)", m.group(1)):
            return ("play", {"topic": m.group(1).strip(), "length": length})
    if _SHOW.search(n):
        return ("play", {"length": length})
    return None

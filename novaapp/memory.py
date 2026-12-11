"""Uzun süreli hafıza: kullanıcının NOVA'ya "hatırla" dediği bilgiler.

Bilgiler yalnızca bu bilgisayardaki ayar dosyasında saklanır ve her sohbette yapay zekâya
"kullanıcı hakkında bildiklerin" olarak verilir. Böylece NOVA zamanla seni tanır.
"""

import re

MAX_ITEMS = 60
MAX_LEN = 200

# "hatırla: ...", "bunu hatırla ...", "aklında tut: ...", "unutma, ..."
_SAVE_HEAD = re.compile(r"^(?:nova[ ,]*)?(?:bunu |şunu |şunu da |bunu da )?(?:hatırla|aklında tut|aklına yaz|hafızana (?:al|kaydet|ekle)|unutma)\b[\s:,]*(.+)$", re.I)
# "... bunu hatırla", "... unutma", "... aklında tut"
_SAVE_TAIL = re.compile(r"^(.+?)[\s,]*(?:bunu |bunu da )?(?:hatırla|aklında tut|aklına yaz|hafızana (?:al|kaydet|ekle)|unutma)$", re.I)
_LIST = re.compile(r"(neler(?:i)? hatırlıyorsun|ne(?:ler)? hatırlıyorsun|hafızanda ne(?:ler)? var|"
                   r"(?:benim )?hakkımda ne(?:ler)? biliyorsun|beni ne kadar tanıyorsun|hafızanı (?:oku|söyle|göster))", re.I)
_CLEAR = re.compile(r"^(?:nova[ ,]*)?(?:hafızanı (?:sil|temizle|sıfırla)|her şeyi unut|hatırladıklarını (?:sil|unut))$", re.I)
_FORGET = re.compile(r"^(?:nova[ ,]*)?(.+?)(?:'?[yn]?[ıiuü]|'?[yn]?[ae])? (?:bilgisini )?(?:unut|hafızandan sil|hafızadan sil)$", re.I)


def items(settings) -> list[str]:
    return [x.strip() for x in str(settings.get("memories") or "").split("\n") if x.strip()]


def _store(settings, lst):
    settings.update({"memories": "\n".join(lst[-MAX_ITEMS:])})


def _clean(fact: str) -> str:
    fact = re.sub(r"\s+", " ", fact).strip(" .,:;!?\"'")
    return fact[:1].upper() + fact[1:MAX_LEN] if fact else ""


def prompt_block(settings) -> str:
    lst = items(settings)
    if not lst:
        return ""
    return ("Kullanıcının sana hatırlamanı söylediği bilgiler (gerektiğinde doğal biçimde kullan, "
            "her yanıtta tekrar etme): " + " | ".join(lst) + ". ")


def command(settings, text: str):
    """Hafıza komutuysa söylenecek yanıtı döndürür; değilse None."""
    t = re.sub(r"\s+", " ", text or "").strip(" .!?")
    low = t.replace("İ", "i").lower()
    if _CLEAR.search(low):
        _store(settings, [])
        return "Tamam, hafızamı temizledim."
    if _LIST.search(low):
        lst = items(settings)
        if not lst:
            return "Henüz hatırlamamı istediğin bir şey yok. 'Hatırla' diyerek bana bir şey söyleyebilirsin."
        return "Bana hatırlamamı söylediklerin: " + ". ".join(lst) + "."
    m = _SAVE_HEAD.match(t) or _SAVE_TAIL.match(t)
    if m:
        fact = _clean(m.group(1))
        if len(fact) < 3 or re.fullmatch(r"(bunu|şunu|beni|bu|şu)", fact.lower()):
            return None
        lst = [x for x in items(settings) if x.lower() != fact.lower()]
        lst.append(fact)
        _store(settings, lst)
        return "Tamam, bunu hatırlayacağım."
    m = _FORGET.match(t)
    if m:
        key = m.group(1).replace("İ", "i").lower().strip()
        key = re.sub(r"^(benim |bunu |şunu )", "", key)
        lst = items(settings)
        words = [w for w in re.findall(r"\w{3,}", key)]
        if not words:
            return None
        keep = [x for x in lst if not all(w[:4] in x.replace("İ", "i").lower() for w in words)]
        if len(keep) == len(lst):
            return None                                     # eşleşen hafıza yok: normal komut olarak devam
        _store(settings, keep)
        return f"Tamam, {len(lst) - len(keep)} bilgiyi unuttum."
    return None


# ======================= eşya hafızası: "anahtarları çekmeceye koydum" / "anahtarlarım nerede" =======================
_VERBS = {"koydum": "koydun", "bıraktım": "bıraktın", "sakladım": "sakladın", "astım": "astın",
          "yerleştirdim": "yerleştirdin", "park ettim": "park ettin", "kaldırdım": "kaldırdın"}
_PUT = re.compile(r"^(?:nova[ ,]*)?(.+?)\s+(\S+(?:\s+\S+){0,3}?(?:[ya]|[ye]|n[ae]|[dt][ae]|nda|nde|içine|üstüne|altına|yanına))\s+"
                  r"(koydum|bıraktım|sakladım|astım|yerleştirdim|park ettim|kaldırdım)$", re.I)
_WHERE = re.compile(r"^(?:nova[ ,]*)?(.+?)\s+(?:nerede|nerde|nereye (?:koydum|bıraktım|sakladım|park ettim|kaldırdım))\??$", re.I)


def _stem(word: str) -> str:
    w = re.sub(r"['’].*$", "", word.replace("İ", "i").lower())
    return w[:4] if len(w) > 4 else w


def item_command(settings, text: str):
    t = re.sub(r"\s+", " ", text or "").strip(" .!?")
    m = None if _WHERE.match(t) else _PUT.match(t)
    if m:
        item, place, verb = m.group(1).strip(), m.group(2).strip(), m.group(3)
        if len(item) < 2 or re.fullmatch(r"(bunu|şunu|onu)", item.lower()):
            return None
        key = _stem(item.split()[-1])
        lst = [x for x in items(settings) if not (x.startswith("Eşya:") and _stem(x.split("|")[0][5:].split()[-1]) == key)]
        lst.append(f"Eşya: {item} | {place} | {verb} | {dt_today()}")
        _store(settings, lst)
        return f"Tamam, {item[:1].lower() + item[1:]} {place} {_VERBS.get(verb, verb)}. Sorduğunda söylerim."
    m = _WHERE.match(t)
    if m:
        words = [w for w in re.findall(r"\w+", m.group(1)) if w.lower() not in ("benim", "bizim", "acaba", "şimdi")]
        if not words:
            return None
        key = _stem(words[-1])
        for x in reversed(items(settings)):
            if not x.startswith("Eşya:"):
                continue
            parts = [p.strip() for p in x[5:].split("|")]
            if len(parts) >= 3 and any(_stem(w) == key for w in parts[0].split()):
                when = f" ({parts[3]})" if len(parts) > 3 else ""
                return f"{parts[0][:1].upper() + parts[0][1:]} {parts[1]} {_VERBS.get(parts[2], parts[2])}{when}."
        return None
    return None


def dt_today() -> str:
    import datetime as _dt
    d = _dt.date.today()
    months = ["Ocak", "Şubat", "Mart", "Nisan", "Mayıs", "Haziran", "Temmuz", "Ağustos", "Eylül", "Ekim", "Kasım", "Aralık"]
    return f"{d.day} {months[d.month - 1]}"

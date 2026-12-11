"""3D modelleme: yapay zekâ, istenen nesneyi basit geometrik parçalardan (kutu, küre, silindir…)
oluşan bir sahne tarifi olarak tasarlar; arayüz bunu three.js ile çizer ve GLB / OBJ / STL olarak kaydeder."""

import json
import re

SHAPES = ("box", "sphere", "ellipsoid", "cylinder", "cone", "torus", "capsule", "prism")
MAX_PARTS = 80

SYSTEM = (
    "Sen NOVA'nın 3D modelleme motorusun. İstenen nesneyi basit geometrik parçalardan oluşan bir 3D model "
    "olarak tasarlarsın. YALNIZCA geçerli JSON döndür; açıklama, markdown ya da kod bloğu yazma.\n"
    'Biçim: {"name": "kısa Türkçe ad", "parts": [{"shape": "box", "dims": [1, 1, 1], "pos": [0, 0.5, 0], '
    '"rot": [0, 0, 0], "color": "#rrggbb", "metal": 0.1, "rough": 0.6, "glow": false}]}\n'
    "Kurallar:\n"
    "- Ölçüler metre cinsinden, gerçekçi oranlarda. Y ekseni yukarı. Nesne zeminde durur (en alt nokta y=0), "
    "merkezi x=0, z=0 civarındadır. Önü +z yönüne bakar.\n"
    "- shape ve dims: box [genişlik, yükseklik, derinlik]; sphere [yarıçap]; ellipsoid [rx, ry, rz]; "
    "cylinder [üst yarıçap, alt yarıçap, yükseklik]; cone [taban yarıçapı, yükseklik]; "
    "torus [halka yarıçapı, boru yarıçapı]; capsule [yarıçap, gövde uzunluğu]; prism [yarıçap, yükseklik, kenar sayısı].\n"
    "- pos parçanın merkezidir. rot derece cinsinden [x, y, z]. Silindir, koni, kapsül ve prizma varsayılan olarak "
    "dikeydir (Y ekseni boyunca); yatay tekerlek için rot [0, 0, 90] ya da [90, 0, 0] kullan. Torus varsayılan olarak "
    "XY düzleminde durur.\n"
    "- metal ve rough 0 ile 1 arası. glow yalnızca ışık, ekran, alev gibi parlayan parçalar için true.\n"
    f"- 8 ile {MAX_PARTS - 20} arası parça kullan. Simetrik parçaları (tekerlek, bacak, kol, kanat, pencere) tek tek yaz. "
    "Nesneyi tanınır kılan ayırt edici ayrıntıları ekle. Parçalar birbirine değsin, havada kopuk durmasın.\n"
    "- Uyumlu, gerçekçi renkler kullan."
)


def prompt_new(description: str) -> str:
    return f"Şu nesnenin 3D modelini tasarla: {description}"


def prompt_edit(spec: dict, instruction: str) -> str:
    return ("Mevcut model:\n" + json.dumps(spec, ensure_ascii=False) +
            f"\n\nİstek: {instruction}\n\nGüncellenmiş modelin TAMAMINI aynı JSON biçiminde döndür.")


def _num(v, d=0.0, lo=-1000.0, hi=1000.0):
    try:
        v = float(v)
    except (TypeError, ValueError):
        return d
    if v != v:  # NaN
        return d
    return max(lo, min(hi, v))


def _vec(v, n, d):
    v = list(v) if isinstance(v, (list, tuple)) else []
    return [_num(v[i] if i < len(v) else d[i], d[i]) for i in range(n)]


def parse(text: str) -> dict:
    """Yapay zekânın yazdığı metinden model tarifini çıkarır ve güvenli hâle getirir."""
    t = (text or "").strip()
    t = re.sub(r"^```(?:json)?\s*|\s*```$", "", t)
    a, b = t.find("{"), t.rfind("}")
    if a < 0 or b <= a:
        raise ValueError("JSON bulunamadı")
    raw = json.loads(t[a:b + 1])
    parts = []
    for p in (raw.get("parts") or [])[:MAX_PARTS]:
        if not isinstance(p, dict):
            continue
        shape = str(p.get("shape", "box")).lower()
        if shape not in SHAPES:
            shape = "box"
        dims = [abs(_num(x, 0.5, 0, 500)) or 0.01 for x in (p.get("dims") or [])[:3]] or [0.5]
        color = str(p.get("color") or "#9aa4b8")
        if not re.fullmatch(r"#[0-9a-fA-F]{6}", color):
            color = "#9aa4b8"
        parts.append({
            "shape": shape, "dims": dims,
            "pos": _vec(p.get("pos"), 3, [0, 0, 0]),
            "rot": _vec(p.get("rot"), 3, [0, 0, 0]),
            "color": color,
            "metal": _num(p.get("metal"), 0.1, 0, 1),
            "rough": _num(p.get("rough"), 0.6, 0, 1),
            "glow": bool(p.get("glow")),
        })
    if not parts:
        raise ValueError("Modelde parça yok")
    name = re.sub(r"\s+", " ", str(raw.get("name") or "Model")).strip()[:60] or "Model"
    return {"name": name, "parts": parts}


# "3D araba modeli yap", "bana üç boyutlu bir ev tasarla", "uzay mekiği modeli oluştur"
_NEW = [
    re.compile(r"^(?:bana |bir )*(?:3 ?d|üç boyutlu)\s+(?:bir\s+)?(.+?)(?:\s+model(?:i|ini)?)?\s+(?:yap|oluştur|tasarla|çiz|modelle|üret|hazırla)\w*$"),
    re.compile(r"^(?:bana |bir )*(.+?)\s+(?:3 ?d\s+|üç boyutlu\s+)?model(?:i|ini)\s+(?:yap|oluştur|tasarla|çiz|üret|hazırla)\w*$"),
    re.compile(r"^(?:bana |bir )*(.+?)(?:'?[yn]?[ıiuü])?\s+(?:3 ?d|üç boyutlu)\s+(?:olarak\s+)?(?:modelle|tasarla|çiz)\w*$"),
    re.compile(r"^(?:3 ?d|üç boyutlu)\s+model(?:le)?\s*[:,]\s*(.+)$"),
]
_EDIT = re.compile(r"^(?:modeli|modelde|modele|modelin)\s+(.+)$")


def command(n: str):
    """('new', açıklama) | ('edit', istek) | None"""
    n = re.sub(r"\s+", " ", n or "").strip(" .!?")
    m = _EDIT.match(n)
    if m and not re.search(r"\b(kaydet|kapat|sil)\b", m.group(1)):
        return ("edit", m.group(1))
    for r in _NEW:
        m = r.match(n)
        if m:
            what = re.sub(r"^(bana|bir)\s+", "", m.group(1)).strip()
            if len(what) >= 2:
                return ("new", what)
    return None

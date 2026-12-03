"""Turns Pantan's product sheet into apps/mobile/src/api/catalogue.json (ADR-0010).

    python supabase/scripts/import_catalogue.py

The sheet lays products out in blocks three columns wide (NAME | MODEL NO. | DESCRIPTION),
each headed by a section title such as "SWITCH />/ REGULAR". Both the mock API's seed and the
database seed load the JSON this writes.

Corrections the owner approved on 2026-11-28 are applied below, each one listed explicitly so
they can be reviewed. Products with no name are left out; the report at the end lists them,
and the products that have no description.
"""

import json
import re
import sys
from pathlib import Path

import openpyxl

ROOT = Path(__file__).resolve().parents[2]
SHEET = ROOT / "apps" / "mobile" / "SUB-PRODUCTS Descriptions (1).xlsx"
OUT = ROOT / "apps" / "mobile" / "src" / "api" / "catalogue.json"

# Group order follows the sheet's PRODUCTS row. `kind` picks one of the app's six product
# illustrations (ADR-0010 §4).
GROUPS = [
    ("switches", "Switches", "switch"),
    ("sockets", "Sockets", "socket"),
    ("support-modules", "Support Modules", "acc"),
    ("dimmers-regulators", "Dimmers & Fan Regulators", "fan"),
    ("plates", "Plates", "switch"),
    ("non-modular", "Non-Modular Switches & Sockets", "switch"),
    ("silver-series", "Silver Series", "switch"),
    ("boxes", "Gang & Surface Boxes", "acc"),
    ("mcbs", "MCBs", "mcb"),
    ("accessories", "Other Accessories", "acc"),
]

# Section title in the sheet → (group id, series). None = the group has no series.
SECTIONS = {
    "SWITCH / REGULAR": ("switches", "Regular"),
    "SWITCH / FLAT": ("switches", "Flat"),
    "SWITCH / VIVO": ("switches", "Vivo"),
    "SWITCH / JUMBO": ("switches", "Jumbo"),
    "SOCKETS": ("sockets", None),
    "SUPPORTS MODULES": ("support-modules", None),
    "DIMMERS & FAN REGULATORS": ("dimmers-regulators", None),
    "PLATES / SILVERA": ("plates", "Silvera"),
    "PLATES / SLIMLUX / WHITE": ("plates", "Slimlux White"),
    "PLATES / SLIMLUX / SILVER": ("plates", "Slimlux Silver"),
    "PLATES / SLIMLUX / WOODEN": ("plates", "Slimlux Wooden"),
    "PLATES / PLATINA / CHERRY": ("plates", "Platina Cherry"),
    "PLATES / PLATINA / SILVER": ("plates", "Platina Silver"),
    "PLATES / PLATINA / MATT BLACK": ("plates", "Platina Matt Black"),
    "PLATES / CURVIA / WHITE": ("plates", "Curvia White"),
    "PLATES / CURVIA / CYAN-BLUE": ("plates", "Curvia Cyan-Blue"),
    "PLATES / SEMI-MODULAR": ("plates", "Semi-Modular"),
    "NON-MODULAR SWITCHES & SOCKETS / WHITE": ("non-modular", "White"),
    "NON-MODULAR SWITCHES & SOCKETS / BROWN": ("non-modular", "Brown"),
    "SILVER SERIES / SWITCHES": ("silver-series", "Switches"),
    "SILVER SERIES / SOCKET": ("silver-series", "Sockets"),
    "SILVER SERIES / DIMMER & REGULATORS": ("silver-series", "Dimmers & Regulators"),
    "SILVER SERIES / SP MCB & DP MCB": ("silver-series", "MCBs"),
    "GANG BOXES & SURFACE BOXES / GANG BOXES": ("boxes", "Gang Boxes"),
    "GANG BOXES & SURFACE BOXES / SURFACE BOXES": ("boxes", "Surface Boxes"),
    "MCB & RCCB / SP MCB": ("mcbs", "SP MCB"),
    "MCB & RCCB / DP MCB": ("mcbs", "DP MCB"),
    "OTHER ACCESSORIES": ("accessories", None),
}
SKIP_SECTIONS = {"SILVER SERIES"}  # an empty heading above its four sub-sections

# ---------------------------------------------------------------- corrections (owner-approved)

# Misspellings and shorthand in names.
NAME_FIXES = [
    (r"\bCELLING\b", "CEILING"),
    (r"\bROZEY\b", "ROZY"),
    (r"\bBUTTEN\b", "BATTEN"),
    (r"\bANGEL\b", "ANGLE"),
    (r"\bYEARD\b", "YARD"),
    (r"Porcelain Silv$", "Porcelain Silver"),
    (r"\(WH\)", "(White)"),
]

# Descriptions that describe another product (literal replacements, per model number).
DESCRIPTION_FIXES = {
    # Listed under Regular; the text said Flat.
    "P-102": [("Pantan Flat Series", "Pantan Regular Series"), ("this Flat Series switch", "this Regular Series switch")],
    # A copy of P-203's 1-module text on a 2-module bell push.
    "P-205": [("Bell Push 1M", "Bell Push 2M"), ("1-module", "2-module")],
    # The name says 6A; the text said 10A. Assumed 6A (listed for Pantan to confirm).
    "P-206": [("10A Bell Push", "6A Bell Push"), ("heavy-duty 10A", "6A")],
    # The text named the wrong model.
    "P-515": [("PANTAN P-518", "PANTAN P-515")],
    # A doubled word, and no break between the title and the text.
    "P-721": [("Metallic Metallic", "Metallic"), ("Finish)Designed", "Finish)\n\nDesigned")],
}

# Text pasted in after the description proper (P-721 has a whole spec table).
CUT_AT = ["SpecificationDetails"]

# Words that stay upper-case when names are title-cased.
KEEP_CASE = {"SP", "DP", "TV", "USB", "MCB", "ABS", "SS", "SQ", "AC", "WI", "S/L", "B/L", "D/L", "K"}


def title_name(raw: str) -> str:
    """'6A 1 way switch' -> '6A 1-Way Switch'; 'ROZY ANGLE HOLDER' -> 'Rozy Angle Holder'."""
    s = re.sub(r"\s+", " ", raw.strip())
    for pat, rep in NAME_FIXES:
        s = re.sub(pat, rep, s, flags=re.IGNORECASE)
    s = re.sub(r"\b(\d) way\b", r"\1-Way", s, flags=re.IGNORECASE)
    s = re.sub(r"\b(\d) in (\d)\b", r"\1-in-\2", s, flags=re.IGNORECASE)
    s = re.sub(r"(\d)a\b", r"\1A", s)
    words = []
    for w in s.split(" "):
        core = w.strip("()[]")
        if core.upper() in KEEP_CASE:
            words.append(w.upper())
        elif core.upper() == "HZ":
            words.append(w.replace(core, "Hz"))
        elif re.search(r"\d", w) or not (w.isupper() or w.islower()):
            words.append(w)
        elif w[0].isalpha():
            words.append(w.capitalize())
        else:
            words.append(w[0] + w[1:].capitalize())
    return " ".join(words)


def clean_description(model: str, raw):
    """Splits the sheet's description into (title line, body), with corrections applied."""
    if not raw or not str(raw).strip():
        return None, ""
    text = str(raw).replace("\r", "")
    for marker in CUT_AT:
        if marker in text:
            text = text[: text.index(marker)]
    for old, new in DESCRIPTION_FIXES.get(model, []):
        text = text.replace(old, new)
    text = text.replace(" ", " ").strip()
    parts = [p.strip() for p in re.split(r"\n\s*\n", text) if p.strip()]
    if len(parts) >= 2:
        return parts[0], re.sub(r"\s+", " ", " ".join(parts[1:]))
    one = re.sub(r"\s+", " ", parts[0]) if parts else ""
    # Other Accessories: "PANTAN P-503 Ceiling Rose A reliable surface-mount ceiling rose ..."
    m = re.match(r"^PANTAN P-\w+\s+(.+?)\s+((?:A|An)\s+[a-z].*)$", one)
    if m:
        return "Pantan " + m.group(1), m.group(2)
    return None, one


def section_key(title: str) -> str:
    return re.sub(r"\s+", " ", title.replace("/>/", "/").replace("\n", " ")).strip().upper()


def main() -> int:
    wb = openpyxl.load_workbook(SHEET, data_only=True)
    ws = wb.worksheets[0]
    products, excluded, no_description, unknown_sections = [], [], [], []
    for name_col in (2, 6, 10):
        group, series = None, None
        for r in range(10, ws.max_row + 1):
            name = ws.cell(r, name_col).value
            model = ws.cell(r, name_col + 1).value
            desc = ws.cell(r, name_col + 2).value
            name_s = str(name).strip() if name is not None else ""
            if name_s and model is None and desc is None and name_s.upper() != "NAME":
                key = section_key(name_s)
                if key in SKIP_SECTIONS:
                    group = None
                    continue
                if key not in SECTIONS:
                    unknown_sections.append(key)
                    group = None
                    continue
                group, series = SECTIONS[key]
                continue
            if name_s.upper() == "NAME" or group is None or model is None:
                continue
            model_s = str(model).strip().replace(" ", "")
            if not name_s:
                excluded.append(model_s)
                continue
            title, body = clean_description(model_s, desc)
            nice = title_name(name_s)
            if not body:
                no_description.append(model_s)
            products.append({
                "id": model_s,
                "group": group,
                "series": series,
                "name": nice,
                "fullName": title or f"Pantan {nice}",
                "description": body,
            })

    if unknown_sections:
        print("Unknown sections (add them to SECTIONS):", unknown_sections, file=sys.stderr)
        return 1
    ids = [p["id"] for p in products]
    dupes = sorted({i for i in ids if ids.count(i) > 1})
    if dupes:
        print("Duplicate model numbers:", dupes, file=sys.stderr)
        return 1

    counts = {g: 0 for g, _, _ in GROUPS}
    for i, p in enumerate(products):
        counts[p["group"]] += 1
        p["order"] = counts[p["group"]]
    groups = []
    for order, (gid, gname, kind) in enumerate(GROUPS, start=1):
        series = []
        for p in products:
            if p["group"] == gid and p["series"] and p["series"] not in series:
                series.append(p["series"])
        groups.append({"id": gid, "name": gname, "kind": kind, "order": order, "series": series})

    OUT.write_text(json.dumps({
        "source": SHEET.name,
        "note": "Generated by supabase/scripts/import_catalogue.py (ADR-0010). Don't edit by hand.",
        "groups": groups,
        "products": products,
        "excluded": excluded,
        "missingDescriptions": no_description,
    }, ensure_ascii=False, indent=1) + "\n", encoding="utf-8")
    print(f"{len(products)} products in {len(groups)} groups -> {OUT.relative_to(ROOT)}")
    print(f"Left out (no name): {', '.join(excluded)}")
    print(f"No description: {', '.join(no_description)}")
    return 0


if __name__ == "__main__":
    sys.exit(main())

"""Agrega <link rel="modulepreload"> en cada pagina para que el navegador baje
todos los modulos JS de una sola vez (sin cascada de import -> import -> import).

Correr despues de agregar o quitar imports:   python tools/preload.py
"""
import re, pathlib

ROOT = pathlib.Path(__file__).resolve().parent.parent
JS = ROOT / "js"
PAGES = {"home": "home", "catalog": "catalog", "product": "product", "brands": "brands",
         "rewards": "rewards", "account": "account", "about": "about"}
# Solo imports estaticos (no import("...") dinamico, que se carga cuando hace falta)
IMP = re.compile(r'^\s*(?:import|export)\s+(?:[^"\'();]*?\sfrom\s+)?["\']([^"\']+)["\']', re.M)
START, END = "<!-- modulepreload:start -->", "<!-- modulepreload:end -->"


def graph(entry, seen):
    if entry in seen or "vendor" in entry.parts:
        return
    seen.append(entry)
    for spec in IMP.findall(entry.read_text(encoding="utf-8")):
        if spec.startswith("."):
            graph((entry.parent / spec).resolve(), seen)
        elif spec.startswith("/"):
            graph((ROOT / spec.lstrip("/")).resolve(), seen)


for html in sorted(ROOT.glob("*.html")):
    raw = html.read_bytes().decode("utf-8")
    nl = "\r\n" if "\r\n" in raw else "\n"
    m = re.search(r'data-page="([a-z]+)"', raw)
    if not m or m.group(1) not in PAGES:
        continue
    mods = []
    graph(JS / "main.js", mods)
    graph(JS / "pages" / f"{PAGES[m.group(1)]}.js", mods)
    links = [f'  <link rel="modulepreload" href="/{p.relative_to(ROOT).as_posix()}">' for p in mods]
    block = START + nl + nl.join(links) + nl + "  " + END
    if START in raw:
        raw = re.sub(re.escape(START) + r".*?" + re.escape(END), lambda _: block, raw, flags=re.S)
    else:
        raw = raw.replace("</head>", "  " + block + nl + "</head>", 1)
    html.write_bytes(raw.encode("utf-8"))
    print(f"{html.name}: {len(mods)} modulos")

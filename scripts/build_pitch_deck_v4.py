"""Construye `docs/proyecto/pitch/Remus PITCH.pptx` (Impeccable Polish + contraste WCAG).

    uv run --with python-pptx --with pillow python scripts/build_pitch_deck_v4.py

Preserva portada (01) y contraportada (10) de `remus-pitch-3min-v2.pptx`.
Usa renders 3D Three.js solo como gráficos puntuales en las láminas 02, 04 y 05.
"""
from __future__ import annotations

import json
import tempfile
import zipfile
from pathlib import Path

from lxml import etree
from pptx import Presentation
from pptx.dml.color import RGBColor
from pptx.enum.shapes import MSO_CONNECTOR, MSO_SHAPE
from pptx.enum.text import MSO_ANCHOR, PP_ALIGN
from pptx.oxml.ns import qn
from pptx.util import Inches, Pt

ROOT = Path(__file__).resolve().parents[1]
PITCH = ROOT / "docs/proyecto/pitch"
RENDER = PITCH / "render"
SRC = PITCH / "remus-pitch-3min-v2.pptx"
OUT = PITCH / "Remus PITCH.pptx"
FIG = json.loads((PITCH / "figuras-motor.json").read_text(encoding="utf-8"))
ANCH = json.loads((RENDER / "anchors.json").read_text(encoding="utf-8"))
FRAMES = json.loads((RENDER / "frames.json").read_text(encoding="utf-8"))

# --- Paleta verificada WCAG AA/AAA sobre fondo oscuro ---
BG = "09090B"
PANEL = "12141A"
BORDER = "323642"
INK = "F8FAFC"
BODY = "E2E8F0"
MUTED = "B4C0D0"
ACC = "2DD4BF"
SPILL = "F87171"
SPILL_BG = "241215"
SPILL_INK = "FECACA"
AMBER = "FBBF24"
SKY = "38BDF8"

DISPLAY, SANS, MONO = "Outfit", "IBM Plex Sans", "IBM Plex Mono"
W, H, M = 13.333, 7.5, 0.7
TOTAL = 10

# --- Cifras del motor ---
TAJ = FIG["costanera_nueva_tajamar"]
HOL = FIG["costanera_holanda_hospital"]
fx = lambda n: f"{n:,.0f}".replace(",", ".")  # noqa: E731
base_d, karp_d = TAJ["karp"]["base"]["total_delay_veh_min"], TAJ["karp"]["proposal"]["total_delay_veh_min"]
req = TAJ["karp"]["base"]["requested"]
k_ok, k_pend = TAJ["karp"]["proposal"]["completed"], TAJ["karp"]["proposal"]["pending"]
b_ok, b_pend = TAJ["karp"]["base"]["completed"], TAJ["karp"]["base"]["pending"]
pct = f"{TAJ['karp']['delay_reduction_pct']:.1f}".replace(".", ",")


def lmax(case, scen, which, lid):
    return next(l for l in case[scen][which]["links"] if l["id"] == lid)


taj_base_t = lmax(TAJ, "fixed_proposal", "base", "lk_tajamar_south_in")
taj_fix_t = lmax(TAJ, "fixed_proposal", "proposal", "lk_tajamar_south_in")
taj_karp_t = lmax(TAJ, "karp", "proposal", "lk_tajamar_south_in")
hol_base = lmax(HOL, "fixed_proposal", "base", "lk_holanda_south_in")
hol_fix = lmax(HOL, "fixed_proposal", "proposal", "lk_holanda_south_in")
assert (taj_base_t["max_queue_veh"], taj_fix_t["max_queue_veh"], taj_karp_t["max_queue_veh"], taj_fix_t["capacity_veh"]) == (20, 22, 20, 22)
assert (hol_base["max_queue_veh"], hol_fix["max_queue_veh"], hol_fix["capacity_veh"]) == (8, 24, 24)
assert (fx(base_d), fx(karp_d), pct, req, k_ok, k_pend) == ("5.275", "2.831", "46,3", 1680, 1469, 211)
EXT = {s: FRAMES["costanera_nueva_tajamar"]["scenarios"][s]["max_external_by_link"]["lk_ab_west_in"] for s in ("base", "karp")}

rgb = lambda h: RGBColor.from_string(h)  # noqa: E731


def clear(slide, keep_title=False):
    title = None
    for sh in list(slide.shapes):
        if keep_title and sh.is_placeholder and sh.placeholder_format.type in (1, 3) and title is None:
            title = sh
            continue
        sh._element.getparent().remove(sh._element)
    return title


def set_bg(slide, hexc):
    f = slide.background.fill
    f.solid()
    f.fore_color.rgb = rgb(hexc)


def set_notes(slide, content):
    slide.notes_slide.notes_text_frame.text = content


def _runs(par, runs, size, font, color, bold, spc):
    if isinstance(runs, str):
        runs = [(runs, {})]
    for txt, o in runs:
        r = par.add_run()
        r.text = txt
        f = r.font
        f.size = Pt(o.get("size", size))
        f.name = o.get("font", font)
        f.bold = o.get("bold", bold)
        f.color.rgb = rgb(o.get("color", color))
        s = o.get("spc", spc)
        if s:
            r._r.get_or_add_rPr().set("spc", str(s))


def text(
    slide,
    x,
    y,
    w,
    h,
    content,
    size=18,
    font=SANS,
    color=INK,
    bold=False,
    align="l",
    anchor="t",
    spc=0,
    line=None,
    fill=None,
    border=None,
    bw=1.0,
    pad=(0, 0, 0, 0),
    name=None,
    shape=MSO_SHAPE.RECTANGLE,
    radius=None,
):
    sh = slide.shapes.add_shape(shape, Inches(x), Inches(y), Inches(w), Inches(h))
    if radius is not None and shape == MSO_SHAPE.ROUNDED_RECTANGLE:
        sh.adjustments[0] = radius
    if name:
        sh.name = name
    if fill:
        sh.fill.solid()
        sh.fill.fore_color.rgb = rgb(fill)
    else:
        sh.fill.background()
    if border:
        sh.line.color.rgb = rgb(border)
        sh.line.width = Pt(bw)
    else:
        sh.line.fill.background()
    sh.shadow.inherit = False
    tf = sh.text_frame
    tf.word_wrap = True
    tf.margin_left, tf.margin_top, tf.margin_right, tf.margin_bottom = (Inches(v) for v in pad)
    tf.vertical_anchor = {"t": MSO_ANCHOR.TOP, "m": MSO_ANCHOR.MIDDLE, "b": MSO_ANCHOR.BOTTOM}[anchor]
    paras = content if isinstance(content, list) and content and isinstance(content[0], (list, str, dict)) else [content]
    for i, pc in enumerate(paras):
        par = tf.paragraphs[0] if i == 0 else tf.add_paragraph()
        par.alignment = {"l": PP_ALIGN.LEFT, "c": PP_ALIGN.CENTER, "r": PP_ALIGN.RIGHT}[align]
        if line:
            par.line_spacing = line
        opts = {}
        if isinstance(pc, dict):
            opts = pc
            pc = pc["t"]
        if opts.get("before"):
            par.space_before = Pt(opts["before"])
        _runs(par, pc, opts.get("size", size), opts.get("font", font), opts.get("color", color), opts.get("bold", bold), opts.get("spc", spc))
    return sh


def rect(slide, x, y, w, h, fill=None, border=None, bw=1.0, shape=MSO_SHAPE.RECTANGLE, name=None):
    sh = slide.shapes.add_shape(shape, Inches(x), Inches(y), Inches(w), Inches(h))
    if name:
        sh.name = name
    if fill:
        sh.fill.solid()
        sh.fill.fore_color.rgb = rgb(fill)
    else:
        sh.fill.background()
    if border:
        sh.line.color.rgb = rgb(border)
        sh.line.width = Pt(bw)
    else:
        sh.line.fill.background()
    sh.shadow.inherit = False
    return sh


def round_card(slide, x, y, w, h, fill=PANEL, border=BORDER, bw=1.0, radius=0.05, name=None):
    sh = slide.shapes.add_shape(MSO_SHAPE.ROUNDED_RECTANGLE, Inches(x), Inches(y), Inches(w), Inches(h))
    sh.adjustments[0] = radius
    if name:
        sh.name = name
    if fill:
        sh.fill.solid()
        sh.fill.fore_color.rgb = rgb(fill)
    else:
        sh.fill.background()
    if border:
        sh.line.color.rgb = rgb(border)
        sh.line.width = Pt(bw)
    else:
        sh.line.fill.background()
    sh.shadow.inherit = False
    return sh


def hline(slide, x, y, w, color=BORDER, weight=1.0):
    c = slide.shapes.add_connector(MSO_CONNECTOR.STRAIGHT, Inches(x), Inches(y), Inches(x + w), Inches(y))
    c.line.color.rgb = rgb(color)
    c.line.width = Pt(weight)
    return c


def seg(slide, x1, y1, x2, y2, color, weight=1.5):
    c = slide.shapes.add_connector(MSO_CONNECTOR.STRAIGHT, Inches(x1), Inches(y1), Inches(x2), Inches(y2))
    c.line.color.rgb = rgb(color)
    c.line.width = Pt(weight)
    return c


def picture(slide, path, x, y, w, h, crop=None, alt="", oval=False):
    pic = slide.shapes.add_picture(str(path), Inches(x), Inches(y), Inches(w), Inches(h))
    if crop:
        pic.crop_left, pic.crop_top, pic.crop_right, pic.crop_bottom = crop[0], crop[1], 1 - crop[2], 1 - crop[3]
    pic._element.nvPicPr.cNvPr.set("descr", alt)
    if oval:
        pic.auto_shape_type = MSO_SHAPE.OVAL
    return pic


def set_title(slide, title_ph, content, x, y, w, h, size=40, color=INK, align="l", anchor="t"):
    if title_ph is None:
        return text(slide, x, y, w, h, content, size=size, font=DISPLAY, bold=True, color=color, align=align, anchor=anchor, line=0.98, name="Título")
    title_ph.left, title_ph.top, title_ph.width, title_ph.height = Inches(x), Inches(y), Inches(w), Inches(h)
    tf = title_ph.text_frame
    tf.clear()
    tf.word_wrap = True
    tf.margin_left = tf.margin_top = tf.margin_right = tf.margin_bottom = 0
    tf.vertical_anchor = {"t": MSO_ANCHOR.TOP, "m": MSO_ANCHOR.MIDDLE, "b": MSO_ANCHOR.BOTTOM}[anchor]
    paras = content if isinstance(content, list) else [content]
    for i, pc in enumerate(paras):
        par = tf.paragraphs[0] if i == 0 else tf.add_paragraph()
        par.alignment = {"l": PP_ALIGN.LEFT, "c": PP_ALIGN.CENTER}[align]
        par.line_spacing = 0.98
        _runs(par, pc, size, DISPLAY, color, True, 0)
    return title_ph


def footer(slide, n, label):
    icon = RENDER / "_isotipo.png"
    picture(slide, icon, M, 7.0, 0.27, 0.2, alt="Isotipo REMUS")
    text(slide, M + 0.38, 6.97, 1.0, 0.28, "REMUS", size=14, font=DISPLAY, bold=True, color=INK, anchor="m")
    text(slide, 2.2, 6.97, 8.6, 0.28, label, size=13, font=MONO, color=MUTED, anchor="m", spc=30)
    text(slide, W - M - 1.4, 6.97, 1.4, 0.28, f"{n:02d} / {TOTAL}", size=13, font=MONO, color=MUTED, align="r", anchor="m")


def header(slide, label):
    text(slide, M, 0.28, 10.5, 0.28, label, size=13, font=MONO, color=ACC, bold=True, align="l", anchor="m", spc=60, name="Sección")


def tag(color, label):
    return [(label, {"color": color, "font": MONO, "bold": True, "size": 13, "spc": 40})]


def anchor_xy(shot, key, px, py, pw, ph, crop):
    a = ANCH[shot]["anchors"][key]
    cx0, cy0, cx1, cy1 = crop
    return px + ((a["x"] - cx0) / (cx1 - cx0)) * pw, py + ((a["y"] - cy0) / (cy1 - cy0)) * ph


def crop_for(aspect, cx_center, cy_center=0.5):
    cw = min(1.0, aspect / (16 / 9))
    ch = 1.0 if cw < 1 else (16 / 9) / aspect
    x0 = min(max(cx_center - cw / 2, 0), 1 - cw)
    y0 = min(max(cy_center - ch / 2, 0), 1 - ch)
    return (x0, y0, x0 + cw, y0 + ch)


def callout(slide, x, y, w, h, border_col, fill_col, label_col, val_col, note_col, label, value, note, anchor_pt, side="l"):
    ax, ay = anchor_pt
    ex = x if side == "l" else x + w
    ey = y + h / 2
    seg(slide, ax, ay, ex, ey, border_col, 1.5)
    dot = rect(slide, ax - 0.06, ay - 0.06, 0.12, 0.12, fill=border_col, shape=MSO_SHAPE.OVAL)
    dot.name = "Ancla"
    text(
        slide,
        x,
        y,
        w,
        h,
        [
            {"t": label, "font": MONO, "size": 12, "color": label_col, "bold": True, "spc": 40},
            {"t": value, "font": DISPLAY, "size": 24, "bold": True, "color": val_col, "before": 0},
            {"t": note, "size": 12, "color": note_col, "before": 0, "font": MONO, "bold": True, "spc": 20},
        ],
        fill=fill_col,
        border=border_col,
        bw=1.25,
        pad=(0.14, 0.06, 0.1, 0.06),
        anchor="m",
        shape=MSO_SHAPE.ROUNDED_RECTANGLE,
        radius=0.08,
        name=f"Etiqueta {label.title()}",
    )


def make_isotipo() -> Path:
    from PIL import Image

    im = Image.open(MEDIA / "image-1-2.png").convert("RGBA")
    im = im.crop(im.getchannel("A").getbbox())
    p = Path(tempfile.gettempdir()) / "remus_isotipo.png"
    im.save(p)
    return p


MEDIA = Path(tempfile.mkdtemp(prefix="remus_v4_media_"))
with zipfile.ZipFile(SRC) as z:
    for n in z.namelist():
        if n.startswith("ppt/media/"):
            (MEDIA / Path(n).name).write_bytes(z.read(n))
(RENDER / "_isotipo.png").write_bytes(make_isotipo().read_bytes())

prs = Presentation(SRC)
S = list(prs.slides)
assert prs.slide_width == Inches(W) or abs(prs.slide_width / 914400 - W) < 0.01

# ===== 1 · Portada antigua (v2 intacta) =====
set_notes(S[0], "Telón inicial: esperar 2 s en silencio mirando al jurado o a la sala. Pasar a lámina 2.")

# ===== 2 · Hook con QUIÉN (Camila vecina del barrio + gráfico 3D puntual · CERO mención a REMUS) =====
s = S[1]; clear(s); set_bg(s, BG)
header(s, "01 · CONOZCAN A CAMILA")
text(
    s,
    M,
    0.82,
    4.3,
    0.38,
    "CAMILA · VECINA DEL BARRIO",
    size=13,
    font=MONO,
    bold=True,
    color=ACC,
    fill=PANEL,
    border=ACC,
    bw=1.0,
    pad=(0.14, 0, 0.14, 0),
    anchor="m",
    spc=40,
    shape=MSO_SHAPE.ROUNDED_RECTANGLE,
    radius=0.35,
    name="Badge Camila",
)
set_title(s, None, ["Abren un edificio nuevo.", "Cambia todo su barrio."], M, 1.4, 5.75, 2.25, size=36, anchor="t")
text(s, M, 3.88, 5.65, 1.35, "Su paradero, el almacén, el colegio y el hospital a dos cuadras dependen de esa misma esquina.", size=19, color=BODY, line=1.25, name="Bajada")
hline(s, M, 5.45, 2.2, ACC, 2.0)

gx, gy, gw, gh = 6.65, 0.7, 5.98, 5.85
gcrop = crop_for(gw / gh, 0.62, 0.48)
picture(s, RENDER / "hook.jpg", gx, gy, gw, gh, gcrop, alt="Gráfico 3D del cruce Andrés Bello con Nueva Tajamar: cuadra llena y calle de al lado.")
rect(s, gx, gy, gw, gh, border=BORDER, bw=1.25, name="Marco gráfico 3D")
ax, ay = anchor_xy("hook", "tajamar", gx, gy, gw, gh, gcrop)
callout(s, gx + 3.25, gy + 0.28, 2.45, 1.22, ACC, BG, MUTED, INK, ACC, "CALLE DE AL LADO", f"{taj_base_t['max_queue_veh']} / {taj_base_t['capacity_veh']} autos", "HORA PUNTA · ESTIMADO", (ax, ay), side="l")
mx, my = anchor_xy("hook", "mid", gx, gy, gw, gh, gcrop)
callout(s, gx + 0.25, gy + 4.35, 2.55, 1.22, SPILL, SPILL_BG, SPILL_INK, INK, SPILL, "CUADRA LLENA", "32 / 32 autos", "HORA PUNTA · ESTIMADO", (mx, my), side="r")
footer(s, 2, "SIMULACIÓN ESTIMADA · DEMANDA SUPUESTA")
set_notes(s, "Punteo: Presentar a Camila y su barrio como un pequeño ecosistema (paradero, almacén, colegio, hospital) que se rompe cuando abren una obra nueva. NO nombrar el producto todavía.")

# ===== 3 · Problema conectado a barrios enteros (layout lista vertical · CERO mención a REMUS) =====
s = S[2]; clear(s); set_bg(s, BG)
header(s, "02 · EL PROBLEMA · PASA EN TODO CHILE")
set_title(s, None, "Nadie mide el microecosistema del barrio", M, 0.60, 11.9, 0.65, size=34)

rows_p = [
    (tag(SKY, "PUBLICADO"), "58.000 UF", "Golpe directo al barrio", "En Costanera Center hubo que desviar 5 líneas de buses y rehacer la salida frente al Hospital Metropolitano."),
    (tag(AMBER, "EST. PUBLICADO"), "US$ 35M", "Arreglar después sale carísimo", "Cambiar calles y semáforos cuando el edificio ya está construido termina costando decenas de millones."),
    (tag(SKY, "PUBLICADO · MTT"), "49,9 %", "La mitad de los permisos se atrasa (~85 días promedio)", "Como nadie puede demostrar antes que la obra no va a tapar la calle vecina, las autoridades frenan los trámites por meses."),
]
row_w = W - 2 * M
for i, (pill, big, sub, desc) in enumerate(rows_p):
    ry = 1.40 + i * 1.46
    rh = 1.28
    round_card(s, M, ry, row_w, rh, fill=PANEL, border=BORDER, bw=1.0, radius=0.06, name=f"Fila problema {i + 1}")
    text(s, M + 0.25, ry + 0.16, 2.45, 0.30, pill, size=12, fill=BG, border=BORDER, bw=0.75, pad=(0.12, 0, 0.1, 0), anchor="m", shape=MSO_SHAPE.ROUNDED_RECTANGLE, radius=0.35, name=f"Pill {i + 1}")
    text(s, M + 0.25, ry + 0.54, 2.50, 0.62, big, size=34, font=DISPLAY, bold=True, color=INK, anchor="m", name=f"Cifra {i + 1}")
    seg(s, M + 2.92, ry + 0.20, M + 2.92, ry + rh - 0.20, BORDER, 1.0)
    text(s, M + 3.15, ry + 0.16, row_w - 3.40, 0.36, sub, size=18, font=DISPLAY, bold=True, color=INK, name=f"Subtítulo {i + 1}")
    text(s, M + 3.15, ry + 0.54, row_w - 3.40, 0.66, desc, size=15, color=BODY, line=1.16, name=f"Detalle {i + 1}")

round_card(s, M, 5.80, row_w, 0.90, fill=SPILL_BG, border=SPILL, bw=1.25, radius=0.06, name="Alerta problema")
text(
    s,
    M + 0.32,
    5.80,
    row_w - 0.64,
    0.90,
    [[("Hoy las obras se aprueban mirando la avenida y los promedios. ", {"bold": True, "color": INK}), ("La esquina, la micro y el hospital quedan fuera.", {"color": SPILL_INK})]],
    size=18,
    line=1.18,
    anchor="m",
    name="Texto alerta problema",
)
footer(s, 3, "FUENTES: MTT · PROVIDENCIA · RED MOVILIDAD")
set_notes(s, "Punteo improvisable: Nadie mide cómo la obra afecta al microecosistema del barrio. En Costanera Center desviaron 5 buses junto al hospital (58.000 UF) y arreglar después costó US$35M. Y como nadie puede demostrar antes que no va a tapar la calle vecina, las autoridades frenan los permisos: solo 49,9 % sale a tiempo (~85 días). NO nombrar el producto todavía.")

# ===== 4 · La solución: AQUÍ aparece REMUS por primera vez =====
s = S[3]; clear(s); set_bg(s, BG)
header(s, "03 · LA SOLUCIÓN: REMUS")
set_title(s, None, "Ver el barrio completo antes de construir", M, 0.62, 6.8, 1.15, size=34)

steps = [
    ("01", "Los mismos autos", "Ningún auto desaparece al comparar.", False),
    ("02", "Cabe lo que cabe", "Si la fila tapa al vecino, se descarta.", False),
    ("03", "Optimiza los semáforos (Karp)", "Simula cientos de combinaciones en <1 s y elige la mejor sin tapar al vecino.", True),
]
for i, (num, ttl, desc, hi) in enumerate(steps):
    sy = 1.92 + i * 1.22
    round_card(s, M, sy, 6.65, 1.08, fill=PANEL, border=ACC if hi else BORDER, bw=1.5 if hi else 1.0, radius=0.06, name=f"Tarjeta paso {num}")
    text(s, M + 0.24, sy + 0.14, 0.58, 0.4, num, size=18, font=MONO, bold=True, color=ACC, name=f"Num {num}")
    text(s, M + 0.85, sy + 0.12, 5.55, 0.36, ttl, size=20, font=DISPLAY, bold=True, color=INK, name=f"Título {num}")
    text(s, M + 0.85, sy + 0.50, 5.55, 0.50, desc, size=15, color=BODY, line=1.10, name=f"Detalle {num}")

px, py, pw, ph = 7.7, 0.62, 4.93, 4.95
crop = crop_for(pw / ph, 0.55, 0.52)
picture(s, RENDER / "holanda-fixed.jpg", px, py, pw, ph, crop, alt="Acceso al Hospital Metropolitano lleno al 100% con propuesta descartada.")
rect(s, px, py, pw, ph, border=BORDER, bw=1.25, name="Marco Holanda")
hx, hy = anchor_xy("holanda-fixed", "access", px, py, pw, ph, crop)
callout(s, px + 0.2, py + 0.2, 2.75, 1.22, SPILL, SPILL_BG, SPILL_INK, INK, SPILL, "HOSPITAL", f"{hol_base['max_queue_veh']} → {hol_fix['max_queue_veh']} autos", "DESCARTADA", (hx, hy), side="l")

round_card(s, M, 5.82, W - 2 * M, 0.92, fill=PANEL, border=BORDER, bw=1.0, radius=0.06, name="Banner valor solución")
text(s, M + 0.28, 5.82, 3.6, 0.92, "US$ 37M a 102M", size=30, font=DISPLAY, bold=True, color=ACC, anchor="m", name="Valor cifra")
text(s, M + 3.95, 5.82, 8.0, 0.92, "Lo que se pierde en atrasos si no se prueba antes (estimado)", size=17, color=BODY, anchor="m", name="Valor etiqueta")
footer(s, 4, "RESULTADOS EN MENOS DE 1 SEGUNDO")
set_notes(s, "AQUÍ aparece REMUS por primera vez: hicimos REMUS para que quien construye pueda ver cómo su obra afecta el microecosistema del barrio antes de poner un ladrillo, sin tapar la calle de vecinos como Camila ni gastar millones en arreglos después. Por dentro, nuestro motor Karp combina simulación y optimización: prueba cientos de combinaciones de tiempos de semáforo en menos de un segundo, descarta las que tapan el hospital (8->24) y elige la mejor sin empeorar al vecino.")

# ===== 5 · Así cambia la esquina de Camila =====
s = S[4]; clear(s); set_bg(s, BG)
header(s, "04 · ASÍ CAMBIA LA ESQUINA DE CAMILA")
set_title(s, None, f"{pct[:2]} % menos espera, sin mover el taco", M, 0.58, 11.5, 0.65, size=36)

# Barra visual resumida de cómo optimiza (3 pasos en 1 fila)
bar_y, bar_h = 1.34, 0.42
text(s, M, bar_y, 2.95, bar_h, f"1. Simula {fx(req)} autos", size=12, font=MONO, bold=True, color=INK, fill=PANEL, border=BORDER, bw=1.0, align="c", anchor="m", shape=MSO_SHAPE.ROUNDED_RECTANGLE, radius=0.25, name="Paso flujo 1")
text(s, M + 2.97, bar_y, 0.30, bar_h, "→", size=16, font=DISPLAY, bold=True, color=ACC, align="c", anchor="m", name="Flecha 1")
text(s, M + 3.29, bar_y, 3.55, bar_h, "2. Prueba tiempos de semáforo", size=12, font=MONO, bold=True, color=INK, fill=PANEL, border=BORDER, bw=1.0, align="c", anchor="m", shape=MSO_SHAPE.ROUNDED_RECTANGLE, radius=0.25, name="Paso flujo 2")
text(s, M + 6.86, bar_y, 0.30, bar_h, "→", size=16, font=DISPLAY, bold=True, color=ACC, align="c", anchor="m", name="Flecha 2")
text(s, M + 7.18, bar_y, W - 2 * M - 7.18, bar_h, "3. Elige el mejor sin tapar al vecino (<1 s)", size=12, font=MONO, bold=True, color=ACC, fill=PANEL, border=ACC, bw=1.25, align="c", anchor="m", shape=MSO_SHAPE.ROUNDED_RECTANGLE, radius=0.25, name="Paso flujo 3")

pw, ph, py = 5.9, 3.45, 1.92
crop = crop_for(pw / ph, 0.42)
lx, rx = M, W - M - pw
picture(s, RENDER / "compare-base.jpg", lx, py, pw, ph, crop, alt="Escenario antes: cuadra llena (32/32).")
picture(s, RENDER / "compare-karp.jpg", rx, py, pw, ph, crop, alt="Escenario con REMUS: cuadra libre (10/32) y calle de al lado igual.")
rect(s, lx, py, pw, ph, border=SPILL, bw=1.25, name="Marco antes")
rect(s, rx, py, pw, ph, border=ACC, bw=1.5, name="Marco REMUS")

text(s, lx + 0.16, py + 0.16, 2.75, 0.44, [[("ANTES · supuesto", {"font": MONO, "bold": True, "size": 13, "color": SPILL_INK, "spc": 40})]], fill=SPILL_BG, border=SPILL, bw=1.25, pad=(0.48, 0, 0.1, 0), anchor="m", shape=MSO_SHAPE.ROUNDED_RECTANGLE, radius=0.25, name="Rótulo antes")
rect(s, lx + 0.3, py + 0.28, 0.18, 0.18, fill=SPILL, shape=MSO_SHAPE.ISOSCELES_TRIANGLE, name="Forma antes")
text(s, rx + 0.16, py + 0.16, 3.1, 0.44, [[("CON REMUS · estimado", {"font": MONO, "bold": True, "size": 13, "color": INK, "spc": 40})]], fill=BG, border=ACC, bw=1.25, pad=(0.48, 0, 0.1, 0), anchor="m", shape=MSO_SHAPE.ROUNDED_RECTANGLE, radius=0.25, name="Rótulo REMUS")
rect(s, rx + 0.3, py + 0.28, 0.18, 0.18, border=ACC, bw=2.25, shape=MSO_SHAPE.OVAL, name="Forma REMUS")

text(s, lx + 0.16, py + ph - 0.58, pw - 0.32, 0.44, [[(f"32/32 llena · {EXT['base']} autos fuera", {"font": MONO, "size": 13, "color": INK, "bold": True})]], fill=BG, border=BORDER, bw=0.75, pad=(0.14, 0, 0.1, 0), anchor="m", shape=MSO_SHAPE.ROUNDED_RECTANGLE, radius=0.2, name="Pie antes")
text(s, rx + 0.16, py + ph - 0.58, pw - 0.32, 0.44, [[(f"10/32 libre · {EXT['karp']} autos fuera", {"font": MONO, "size": 13, "color": INK, "bold": True})]], fill=BG, border=BORDER, bw=0.75, pad=(0.14, 0, 0.1, 0), anchor="m", shape=MSO_SHAPE.ROUNDED_RECTANGLE, radius=0.2, name="Pie REMUS")

text(s, W / 2 - 1.0, py + ph / 2 - 0.55, 2.0, 1.1, [[(f"−{pct} %", {"font": DISPLAY, "size": 36, "bold": True, "color": BG})], [("ESPERA", {"font": MONO, "size": 13, "bold": True, "color": BG, "spc": 60})]], fill=ACC, align="c", anchor="m", line=0.95, shape=MSO_SHAPE.ROUNDED_RECTANGLE, radius=0.14, name="Delta de espera")

ym = py + ph + 0.18
round_card(s, lx, ym, pw, 1.08, fill=PANEL, border=BORDER, bw=1.0, radius=0.06, name="Resumen antes")
text(s, lx + 0.25, ym + 0.12, pw - 0.5, 0.46, f"{fx(b_ok)} autos pasan", size=24, font=DISPLAY, bold=True, color=INK, name="Completados antes")
text(s, lx + 0.25, ym + 0.58, pw - 0.5, 0.36, f"{fx(b_pend)} esperando · {fx(req)} en total", size=16, color=MUTED, name="Pendientes antes")

round_card(s, rx, ym, pw, 1.08, fill=PANEL, border=ACC, bw=1.25, radius=0.06, name="Resumen REMUS")
text(s, rx + 0.25, ym + 0.12, pw - 0.5, 0.46, f"{fx(k_ok)} autos pasan", size=24, font=DISPLAY, bold=True, color=ACC, name="Completados REMUS")
text(s, rx + 0.25, ym + 0.58, pw - 0.5, 0.36, f"Calle de al lado igual: {taj_karp_t['max_queue_veh']}/{taj_karp_t['capacity_veh']}", size=16, color=BODY, name="Pendientes REMUS")
footer(s, 5, f"MISMOS {fx(req)} VIAJES · SIN MOVER EL TACO")
set_notes(s, "DEMO EN VIVO (1:00 min): 1) 1.680 viajes antes (32/32, 288 fuera) -> 2) propuesta fija rechazada (hospital 8->24) -> 3) correr Karp <1 s (-46 %, 1.469 pasan, calle igual 20/22) -> 4) costo de atraso + reporte. Plan B si falla la app: señalar los 3 pasos arriba y estos números sin pedir perdón.")

# ===== 6 · Cuántos barrios cambian al año y quién paga =====
s = S[5]; clear(s); set_bg(s, BG)
header(s, "05 · CUÁNTOS BARRIOS CAMBIAN AL AÑO")
set_title(s, None, "1.780 obras al año cambian barrios en Chile", M, 0.62, 11.9, 0.75, size=34)

picture(s, MEDIA / "image-6-1.png", M, 1.75, 3.9, 3.9, alt="Círculos de tamaño de mercado en Chile")
text(s, M + 0.5, 1.95, 2.9, 0.6, [[("TODO CHILE", {"font": MONO, "size": 13, "color": MUTED, "bold": True, "spc": 40})], [("US$ 5,3M a 8,9M", {"font": DISPLAY, "size": 18, "bold": True, "color": INK})]], align="c", line=0.95, name="Todo Chile círculo")
text(s, M + 0.5, 3.15, 2.9, 0.58, [[("OBRAS GRANDES", {"font": MONO, "size": 12, "color": MUTED, "bold": True, "spc": 30})], [("US$ 3,2M a 5,2M", {"font": DISPLAY, "size": 16, "bold": True, "color": INK})]], align="c", line=0.95, name="Grandes círculo")
text(s, M + 0.5, 4.42, 2.9, 0.58, [[("PRIMER AÑO", {"font": MONO, "size": 13, "color": ACC, "bold": True, "spc": 40})], [("US$ 40K a 90K", {"font": DISPLAY, "size": 17, "bold": True, "color": INK})]], align="c", line=0.95, name="Año 1 círculo")

rows = [
    ("CHILE", "1.780 / año", "Proyectos que piden permiso de tránsito"),
    ("GRANDES", "730 / año", "Obras con mayor impacto en el barrio"),
    ("AÑO 1", "10 a 15 pilotos", "Santiago y Concepción"),
]
rx0 = 5.2
for i, (k, big, desc) in enumerate(rows):
    y = 1.72 + i * 1.04
    text(s, rx0, y + 0.12, 1.15, 0.4, k, size=14, font=MONO, bold=True, color=ACC if k == "AÑO 1" else MUTED, spc=40, name=f"{k} etiqueta")
    text(s, rx0 + 1.2, y, 2.75, 0.6, big, size=28, font=DISPLAY, bold=True, color=ACC if k == "AÑO 1" else INK, anchor="m", name=f"{k} cifra")
    text(s, rx0 + 4.05, y + 0.12, 3.38, 0.65, desc, size=15, color=BODY, line=1.15, name=f"{k} detalle")
    hline(s, rx0, y + 0.92, W - M - rx0)

for i, (ttl, desc) in enumerate([
    ("QUIÉN PAGA", "Inmobiliarias y consultoras. Piloto pagado y luego plan mensual."),
    ("AUTORIDAD", "Cuida al barrio con datos claros y toma la decisión final."),
]):
    bx = rx0 + i * 3.85
    round_card(s, bx, 5.05, 3.6, 1.55, fill=PANEL, border=BORDER, bw=1.0, radius=0.06, name=f"Tarjeta {ttl}")
    text(s, bx + 0.24, 5.25, 3.12, 0.3, ttl, size=13, font=MONO, bold=True, color=ACC, spc=60, name=f"{ttl} etiqueta")
    text(s, bx + 0.24, 5.65, 3.12, 0.8, desc, size=15, color=BODY, line=1.2, name=f"{ttl} detalle")
footer(s, 6, "FUENTES: MTT 2025 · SEA CHILE 2025 · TICKETS SUPUESTOS")
set_notes(s, "Punteo: Quién paga = inmobiliarias, malls y consultoras (piloto pagado y luego plan mensual). La autoridad cuida al barrio con datos claros y decide. 1.780 obras al año en Chile, 730 grandes, meta 10 a 15 pilotos Año 1.")

# ===== 7 · Hoy y qué sigue =====
s = S[6]; clear(s); set_bg(s, BG)
header(s, "06 · HOY Y QUÉ SIGUE")
set_title(s, None, "Ya corre en 3 cruces reales. Ahora vamos a la calle.", M, 0.62, 11.9, 0.8, size=36)


def card_bullets(x, y, w, h, head, items, border_col, name):
    round_card(s, x, y, w, h, fill=PANEL, border=border_col, bw=1.25 if border_col == ACC else 1.0, radius=0.05, name=f"Tarjeta {name}")
    text(s, x + 0.28, y + 0.22, w - 0.56, 0.3, head, size=13, font=MONO, bold=True, color=ACC if border_col == ACC else MUTED, spc=60, name=f"{name} etiqueta")
    for i, it in enumerate(items):
        yy = y + 0.72 + i * 0.58
        rect(s, x + 0.28, yy + 0.14, 0.1, 0.1, fill=ACC, shape=MSO_SHAPE.OVAL, name=f"{name} viñeta")
        text(s, x + 0.52, yy, w - 0.76, 0.45, it, size=18, color=INK, name=f"{name} ítem {i + 1}")


card_bullets(M, 1.65, 5.82, 2.55, "HOY FUNCIONA", ["3 cruces reales", "Respuesta en <1 s", "Reporte listo para entregar"], ACC, "Hoy")
card_bullets(6.81, 1.65, 5.82, 2.55, "QUÉ SIGUE", ["Pilotos en El Cortijo y Ñuñoa", "Funciona en cualquier esquina", "Pasar a plan mensual"], BORDER, "Siguiente")

round_card(s, M, 4.45, W - 2 * M, 2.25, fill=PANEL, border=BORDER, bw=1.0, radius=0.05, name="Tarjeta premio")
text(s, M + 0.28, 4.65, 8.0, 0.3, "PREMIO US$ 12.000 EN 6 MESES", size=13, font=MONO, bold=True, color=ACC, spc=60, name="Premio etiqueta")
parts = [
    (37.5, "US$ 4.500", "Terreno y pilotos", ACC),
    (33.3, "US$ 4.000", "Varias cuadras", "1FA899"),
    (16.7, "US$ 2.000", "Datos", "187A70"),
    (12.5, "US$ 1.500", "Ventas", "94A3B8"),
]
tw = W - 2 * M - 0.56 - 0.09 * 3
x = M + 0.28
for pc, a, b, col in parts:
    wseg = tw * pc / 100
    sh = rect(s, x, 5.08, wseg, 0.2, fill=col, shape=MSO_SHAPE.ROUNDED_RECTANGLE, name=f"Tramo {a}")
    sh.adjustments[0] = 0.5
    x += wseg + 0.09
col_widths = [3.55, 3.25, 2.35, 2.22]
x = M + 0.28
for (pc, a, b, col), bw_col in zip(parts, col_widths):
    rect(s, x, 5.55, 0.12, 0.12, fill=col, shape=MSO_SHAPE.OVAL, name=f"Dot {a}")
    text(s, x + 0.2, 5.45, bw_col - 0.25, 0.36, a, size=18, font=DISPLAY, bold=True, color=INK, name=f"{a} cifra")
    text(s, x + 0.2, 5.84, bw_col - 0.25, 0.5, b, size=15, color=BODY, line=1.1, name=f"{a} detalle")
    x += bw_col
footer(s, 7, "PILOTOS EN TERRENO · EL CORTIJO · ÑUÑOA")
set_notes(s, "Punteo: Ya corre en 3 cruces reales, responde en <1 s y entrega reporte listo. Sigue: El Cortijo y Ñuñoa. Con US$12.000 pagamos mediciones en la calle para cerrar 2 a 3 pilotos.")

# ===== 8 · Equipo (al final, roles simples) =====
s = S[7]; clear(s); set_bg(s, BG)
header(s, "07 · EQUIPO")
set_title(s, None, "Quién está detrás de REMUS", M, 0.62, 11.5, 0.8, size=40)
team = [
    ("image-8-1.jpeg", "Juan Ignacio Rodríguez", "Números y costos"),
    ("image-8-2.jpeg", "Diego Muñoz", "Simulación de tráfico"),
    ("image-8-3.jpeg", "Rodolfo Hidalgo", "Producto y clientes"),
]
cw = (W - 2 * M - 0.5) / 3
for i, (img, name, role) in enumerate(team):
    x = M + i * (cw + 0.25)
    round_card(s, x, 1.75, cw, 4.45, fill=PANEL, border=BORDER, bw=1.0, radius=0.05, name=f"Tarjeta {name}")
    picture(s, MEDIA / img, x + 0.35, 2.15, 1.65, 1.65, alt=f"Retrato de {name}", oval=True)
    rect(s, x + 0.33, 2.13, 1.69, 1.69, border=ACC, bw=1.5, shape=MSO_SHAPE.OVAL, name=f"Aro {name}")
    text(s, x + 0.35, 4.12, cw - 0.7, 0.48, name, size=21, font=DISPLAY, bold=True, color=INK, name=f"{name}")
    text(s, x + 0.35, 4.72, cw - 0.7, 0.45, role, size=15, font=MONO, bold=True, color=ACC, line=1.05, name=f"{name} rol")
footer(s, 8, "UDD SANTIAGO · HACK INFRA FUTURO")
set_notes(s, "Punteo rápido (7 s): Juan Ignacio ve números y costos, Diego hace la simulación de tráfico, y yo veo producto y clientes.")

# ===== 9 · Cierre en eco con el barrio de Camila =====
s = S[8]; clear(s); set_bg(s, BG)
header(s, "08 · CIERRE")
text(
    s,
    M,
    2.1,
    W - 2 * M,
    1.65,
    "Hoy podemos ver cómo una obra cambia el barrio de Camila antes de construir.",
    size=38,
    font=DISPLAY,
    bold=True,
    color=INK,
    align="c",
    anchor="m",
    line=1.12,
    name="Cierre eco",
)
text(
    s,
    M,
    4.0,
    W - 2 * M,
    1.05,
    "¿Por qué seguir decidiendo a ciegas?",
    size=36,
    font=DISPLAY,
    bold=True,
    color=ACC,
    align="c",
    anchor="m",
    name="Pregunta cierre",
)
footer(s, 9, "NO PLANIFIQUES A CIEGAS · PRUEBA REMUS")
set_notes(s, "Pausa de 1 segundo antes de la pregunta final. Mirar al jurado y cerrar firme.")

# ===== 10 · Contraportada antigua (v2 intacta) =====
set_notes(S[9], "Contraportada fija para Q&A. Responder con datos y detalle técnico solo si un juez lo pregunta.")

prs.save(OUT)
print("escrito", OUT.relative_to(ROOT))

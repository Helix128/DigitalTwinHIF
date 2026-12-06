"""Construye `docs/proyecto/pitch/remus-pitch-3min-v4.pptx` (Impeccable Polish + contraste WCAG).

    uv run --with python-pptx --with pillow python scripts/build_pitch_deck_v4.py

Preserva portada (01), cierre/CTA (09) y contraportada (10) de `remus-pitch-3min-v2.pptx`.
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
OUT = PITCH / "remus-pitch-3min-v4.pptx"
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
set_notes(S[0], "Telón inicial: esperar 2 s con REMUS en pantalla. Pasar a lámina 2 y partir con Camila (jefa de proyecto) + two-sentence pitch.")

# ===== 2 · Hook con QUIÉN (layout 2 columnas + gráfico 3D puntual) =====
s = S[1]; clear(s); set_bg(s, BG)
header(s, "01 · EL HOOK")
set_title(s, None, ["Arreglas una esquina.", "Colapsas la de al lado."], M, 1.35, 5.75, 2.35, size=38, anchor="t")
text(s, M, 3.95, 5.65, 1.15, "Un proyecto trabado meses en permisos. Una ambulancia frenada frente al hospital.", size=20, color=BODY, line=1.25, name="Bajada")
hline(s, M, 5.4, 2.2, ACC, 2.0)

gx, gy, gw, gh = 6.65, 0.7, 5.98, 5.85
gcrop = crop_for(gw / gh, 0.62, 0.48)
picture(s, RENDER / "hook.jpg", gx, gy, gw, gh, gcrop, alt="Gráfico 3D del cruce Andrés Bello con Nueva Tajamar: tramo lleno y calle vecina.")
rect(s, gx, gy, gw, gh, border=BORDER, bw=1.25, name="Marco gráfico 3D")
ax, ay = anchor_xy("hook", "tajamar", gx, gy, gw, gh, gcrop)
callout(s, gx + 3.25, gy + 0.28, 2.45, 1.22, ACC, BG, MUTED, INK, ACC, "CALLE VECINA", f"{taj_base_t['max_queue_veh']} / {taj_base_t['capacity_veh']} autos", "PICO · ESTIMADO", (ax, ay), side="l")
mx, my = anchor_xy("hook", "mid", gx, gy, gw, gh, gcrop)
callout(s, gx + 0.25, gy + 4.35, 2.55, 1.22, SPILL, SPILL_BG, SPILL_INK, INK, SPILL, "TRAMO LLENO", "32 / 32 autos", "PICO · ESTIMADO", (mx, my), side="r")
footer(s, 2, "SIMULACIÓN ESTIMADA · DEMANDA SUPUESTA")
set_notes(s, "Punteo: Historia de Camila (jefa de proyecto). Two-sentence pitch: hicimos REMUS para que Camila pueda probar cómo su obra afecta el tránsito y los permisos antes de construir, sin gastar millones ni colapsar calles vecinas.")

# ===== 3 · Problema (tarjetas redondeadas estilo v2 + contraste WCAG) =====
s = S[2]; clear(s); set_bg(s, BG)
header(s, "02 · EL PROBLEMA · COSTANERA CENTER Y PERMISOS VIALES")
set_title(s, None, "Millones en juego, decisiones a ciegas", M, 0.62, 11.5, 0.8, size=40)

cards_p = [
    (tag(AMBER, "ESTIMADO") + [(" · ", {"color": MUTED, "font": MONO, "size": 13})] + tag(SKY, "PUBLICADO"), "US$ 35M", "Rediseños viales en Costanera Center (sobre >US$50M preliminares)."),
    (tag(AMBER, "ESTIMADO") + [(" · ", {"color": MUTED, "font": MONO, "size": 13})] + tag(SKY, "PUBLICADO"), "58.000 UF", "Salida frente al Hospital Metropolitano y 5 recorridos de bus desviados."),
    (tag(SKY, "PUBLICADO · MTT"), "49,9 %", "Solo la mitad de los permisos viales cumple plazo (~85 días promedio)."),
]
cw = (W - 2 * M - 0.5) / 3
for i, (pill, big, desc) in enumerate(cards_p):
    cx = M + i * (cw + 0.25)
    round_card(s, cx, 1.65, cw, 3.45, fill=PANEL, border=BORDER, bw=1.0, radius=0.05, name=f"Tarjeta problema {i + 1}")
    text(s, cx + 0.28, 1.95, cw - 0.56, 0.34, pill, size=13, fill=BG, border=BORDER, bw=0.75, pad=(0.12, 0, 0.1, 0), anchor="m", shape=MSO_SHAPE.ROUNDED_RECTANGLE, radius=0.35, name=f"Pill {i + 1}")
    text(s, cx + 0.28, 2.52, cw - 0.56, 0.85, big, size=44, font=DISPLAY, bold=True, color=INK, name=f"Cifra {i + 1}")
    text(s, cx + 0.28, 3.55, cw - 0.56, 1.25, desc, size=17, color=BODY, line=1.22, name=f"Detalle {i + 1}")

round_card(s, M, 5.4, W - 2 * M, 1.2, fill=SPILL_BG, border=SPILL, bw=1.25, radius=0.06, name="Alerta problema")
text(
    s,
    M + 0.35,
    5.4,
    W - 2 * M - 0.7,
    1.2,
    [[("El error que resuelve REMUS: ", {"bold": True, "color": INK}), ("mirar promedios oculta cuándo el taco simplemente se muda a la calle vecina.", {"color": SPILL_INK})]],
    size=19,
    line=1.18,
    anchor="m",
    name="Texto alerta problema",
)
footer(s, 3, "FUENTES: MTT · PROVIDENCIA · RED MOVILIDAD")
set_notes(s, "Punteo: Costanera Center = US$35M en rediseños (sobre >US$50M), 58.000 UF frente al Hospital Metropolitano, 5 recorridos de bus desviados. Solo 49,9% de los permisos cumple plazo (~85 días). El fallo: evaluar con promedios.")

# ===== 4 · Solución y por qué no es trivial (3D puntual + tarjetas + CTA) =====
s = S[3]; clear(s); set_bg(s, BG)
header(s, "03 · LA SOLUCIÓN · POR QUÉ NO ES TRIVIAL")
set_title(s, None, "El túnel de viento del tránsito urbano", M, 0.62, 6.8, 1.15, size=38)

steps = [
    ("01", "Mismo tráfico exacto", "Cero autos “desaparecidos” al comparar antes y después.", False),
    ("02", "Física real de cada cuadra", "Si una fila desborda y tapa el cruce anterior, la rechazamos.", False),
    ("03", "Ajuste sin trampa (Karp)", "Reduce la espera sin empeorar calles vecinas — o avisa si es imposible.", True),
]
for i, (num, ttl, desc, hi) in enumerate(steps):
    sy = 1.92 + i * 1.22
    round_card(s, M, sy, 6.65, 1.08, fill=PANEL, border=ACC if hi else BORDER, bw=1.5 if hi else 1.0, radius=0.06, name=f"Tarjeta paso {num}")
    text(s, M + 0.24, sy + 0.14, 0.58, 0.4, num, size=18, font=MONO, bold=True, color=ACC, name=f"Num {num}")
    text(s, M + 0.85, sy + 0.12, 5.55, 0.36, ttl, size=20, font=DISPLAY, bold=True, color=INK, name=f"Título {num}")
    text(s, M + 0.85, sy + 0.5, 5.55, 0.5, desc, size=15, color=BODY, line=1.12, name=f"Detalle {num}")

px, py, pw, ph = 7.7, 0.62, 4.93, 4.95
crop = crop_for(pw / ph, 0.55, 0.52)
picture(s, RENDER / "holanda-fixed.jpg", px, py, pw, ph, crop, alt="Acceso al Hospital Metropolitano saturado al 100% con propuesta rechazada.")
rect(s, px, py, pw, ph, border=BORDER, bw=1.25, name="Marco Holanda")
hx, hy = anchor_xy("holanda-fixed", "access", px, py, pw, ph, crop)
callout(s, px + 0.2, py + 0.2, 2.75, 1.22, SPILL, SPILL_BG, SPILL_INK, INK, SPILL, "ACCESO HOSPITAL", f"{hol_base['max_queue_veh']} → {hol_fix['max_queue_veh']} autos", "RECHAZADA · ESTIMADO", (hx, hy), side="l")

round_card(s, M, 5.82, W - 2 * M, 0.92, fill=PANEL, border=BORDER, bw=1.0, radius=0.06, name="Banner CTA solución")
text(s, M + 0.28, 5.82, 3.6, 0.92, "US$ 37M a 102M", size=30, font=DISPLAY, bold=True, color=ACC, anchor="m", name="VPN cifra")
text(s, M + 3.95, 5.82, 5.2, 0.92, "COSTO DE ATRASO Y REDISEÑO ESTIMADO EN JUEGO", size=13, font=MONO, bold=True, color=AMBER, anchor="m", spc=40, name="VPN etiqueta")
text(s, W - M - 2.6, 6.02, 2.35, 0.52, "VER RESULTADO →", size=14, font=MONO, bold=True, color=BG, fill=ACC, align="c", anchor="m", spc=40, shape=MSO_SHAPE.ROUNDED_RECTANGLE, radius=0.5, name="CTA solución")
footer(s, 4, "RESULTADOS EN MENOS DE 1 SEGUNDO")
set_notes(s, "Punteo: Por qué no es trivial: muchas herramientas promedian o hacen desaparecer autos cuando se satura. REMUS mantiene exactamente el mismo tráfico, respeta la física de cada cuadra y optimiza sin trasladar la cola (o dice si es físicamente imposible, como Holanda en hora punta).")

# ===== 5 · Prueba visual Base vs Karp (gráfico 3D comparativo puntual) =====
s = S[4]; clear(s); set_bg(s, BG)
header(s, "04 · COSTANERA CENTER · ANDRÉS BELLO / NUEVA TAJAMAR")
set_title(s, None, f"−{pct[:2]} % menos espera, sin mover el taco", M, 0.62, 11.5, 0.8, size=40)

pw, ph, py = 5.9, 3.72, 1.5
crop = crop_for(pw / ph, 0.42)
lx, rx = M, W - M - pw
picture(s, RENDER / "compare-base.jpg", lx, py, pw, ph, crop, alt="Escenario antes: tramo lleno (32/32).")
picture(s, RENDER / "compare-karp.jpg", rx, py, pw, ph, crop, alt="Escenario con REMUS: tramo despejado (10/32) y calle vecina intacta.")
rect(s, lx, py, pw, ph, border=SPILL, bw=1.25, name="Marco antes")
rect(s, rx, py, pw, ph, border=ACC, bw=1.5, name="Marco REMUS")

text(s, lx + 0.16, py + 0.16, 2.75, 0.44, [[("ANTES · supuesto", {"font": MONO, "bold": True, "size": 13, "color": SPILL_INK, "spc": 40})]], fill=SPILL_BG, border=SPILL, bw=1.25, pad=(0.48, 0, 0.1, 0), anchor="m", shape=MSO_SHAPE.ROUNDED_RECTANGLE, radius=0.25, name="Rótulo antes")
rect(s, lx + 0.3, py + 0.28, 0.18, 0.18, fill=SPILL, shape=MSO_SHAPE.ISOSCELES_TRIANGLE, name="Forma antes")
text(s, rx + 0.16, py + 0.16, 3.1, 0.44, [[("CON REMUS · estimado", {"font": MONO, "bold": True, "size": 13, "color": INK, "spc": 40})]], fill=BG, border=ACC, bw=1.25, pad=(0.48, 0, 0.1, 0), anchor="m", shape=MSO_SHAPE.ROUNDED_RECTANGLE, radius=0.25, name="Rótulo REMUS")
rect(s, rx + 0.3, py + 0.28, 0.18, 0.18, border=ACC, bw=2.25, shape=MSO_SHAPE.OVAL, name="Forma REMUS")

text(s, lx + 0.16, py + ph - 0.58, pw - 0.32, 0.44, [[(f"Tramo saturado (32/32) · {EXT['base']} autos fuera", {"font": MONO, "size": 13, "color": INK, "bold": True})]], fill=BG, border=BORDER, bw=0.75, pad=(0.14, 0, 0.1, 0), anchor="m", shape=MSO_SHAPE.ROUNDED_RECTANGLE, radius=0.2, name="Pie antes")
text(s, rx + 0.16, py + ph - 0.58, pw - 0.32, 0.44, [[(f"Tramo libre (10/32) · {EXT['karp']} autos fuera", {"font": MONO, "size": 13, "color": INK, "bold": True})]], fill=BG, border=BORDER, bw=0.75, pad=(0.14, 0, 0.1, 0), anchor="m", shape=MSO_SHAPE.ROUNDED_RECTANGLE, radius=0.2, name="Pie REMUS")

text(s, W / 2 - 1.0, py + ph / 2 - 0.55, 2.0, 1.1, [[(f"−{pct} %", {"font": DISPLAY, "size": 36, "bold": True, "color": BG})], [("ESPERA", {"font": MONO, "size": 13, "bold": True, "color": BG, "spc": 60})]], fill=ACC, align="c", anchor="m", line=0.95, shape=MSO_SHAPE.ROUNDED_RECTANGLE, radius=0.14, name="Delta de espera")

ym = py + ph + 0.22
round_card(s, lx, ym, pw, 1.12, fill=PANEL, border=BORDER, bw=1.0, radius=0.06, name="Resumen antes")
text(s, lx + 0.25, ym + 0.14, pw - 0.5, 0.46, f"{fx(b_ok)} viajes completados", size=24, font=DISPLAY, bold=True, color=INK, name="Completados antes")
text(s, lx + 0.25, ym + 0.62, pw - 0.5, 0.36, f"{fx(b_pend)} pendientes ({fx(req)} totales)", size=16, color=MUTED, name="Pendientes antes")

round_card(s, rx, ym, pw, 1.12, fill=PANEL, border=ACC, bw=1.25, radius=0.06, name="Resumen REMUS")
text(s, rx + 0.25, ym + 0.14, pw - 0.5, 0.46, f"{fx(k_ok)} viajes completados", size=24, font=DISPLAY, bold=True, color=ACC, name="Completados REMUS")
text(s, rx + 0.25, ym + 0.62, pw - 0.5, 0.36, f"Calle vecina intacta ({taj_karp_t['max_queue_veh']}/{taj_karp_t['capacity_veh']}) · {fx(req)} totales", size=16, color=BODY, name="Pendientes REMUS")
footer(s, 5, f"MISMA CÁMARA · MISMOS {fx(req)} VIAJES · SIN TRASLADAR LA COLA")
set_notes(s, "Punteo: En mesa se puede mostrar en vivo o apoyar directo acá. Mismos 1.680 viajes: -46,3% espera y la calle vecina queda intacta (20/22). Si falla el PC, seguir aquí sin pedir perdón.")

# ===== 6 · Mercado (sin 3D, círculos corregidos + tarjetas estilo v2) =====
s = S[5]; clear(s); set_bg(s, BG)
header(s, "05 · MERCADO Y MODELO DE NEGOCIO")
set_title(s, None, "1.780 proyectos al año necesitan permiso vial en Chile", M, 0.62, 11.9, 0.75, size=34)

picture(s, MEDIA / "image-6-1.png", M, 1.75, 3.9, 3.9, alt="Círculos concéntricos TAM, SAM y SOM de Chile")
text(s, M + 0.5, 1.95, 2.9, 0.6, [[("TAM · CHILE", {"font": MONO, "size": 13, "color": MUTED, "bold": True, "spc": 40})], [("US$ 5,3M – 8,9M", {"font": DISPLAY, "size": 18, "bold": True, "color": INK})]], align="c", line=0.95, name="TAM círculo")
text(s, M + 0.5, 3.15, 2.9, 0.58, [[("SAM · MEDIO/ALTO", {"font": MONO, "size": 12, "color": MUTED, "bold": True, "spc": 30})], [("US$ 3,2M – 5,2M", {"font": DISPLAY, "size": 16, "bold": True, "color": INK})]], align="c", line=0.95, name="SAM círculo")
text(s, M + 0.5, 4.42, 2.9, 0.58, [[("SOM · AÑO 1", {"font": MONO, "size": 13, "color": ACC, "bold": True, "spc": 40})], [("US$ 40K – 90K", {"font": DISPLAY, "size": 17, "bold": True, "color": INK})]], align="c", line=0.95, name="SOM círculo")

rows = [
    ("TAM", "~1.780 proy./año", "Permisos viales urbanos en Chile (US$ 5,3M–8,9M est.)"),
    ("SAM", "~730 proy./año", "Proyectos de impacto medio y alto (US$ 3,2M–5,2M est.)"),
    ("SOM", "10–15 pilotos", "Año 1 en RM y Concepción (US$ 40K–90K est.)"),
]
rx0 = 5.2
for i, (k, big, desc) in enumerate(rows):
    y = 1.72 + i * 1.04
    text(s, rx0, y + 0.12, 0.8, 0.4, k, size=14, font=MONO, bold=True, color=ACC if k == "SOM" else MUTED, spc=60, name=f"{k} etiqueta")
    text(s, rx0 + 0.85, y, 3.3, 0.6, big, size=28, font=DISPLAY, bold=True, color=ACC if k == "SOM" else INK, anchor="m", name=f"{k} cifra")
    text(s, rx0 + 4.25, y + 0.05, 3.18, 0.85, desc, size=14, color=BODY, line=1.15, name=f"{k} detalle")
    hline(s, rx0, y + 0.92, W - M - rx0)

for i, (ttl, desc) in enumerate([
    ("QUIÉN PAGA", "Inmobiliarias, operadores y consultoras. Piloto pagado → suscripción."),
    ("AUTORIDAD", "Recibe evidencia clara y trazable, y conserva la decisión."),
]):
    bx = rx0 + i * 3.85
    round_card(s, bx, 5.05, 3.6, 1.55, fill=PANEL, border=BORDER, bw=1.0, radius=0.06, name=f"Tarjeta {ttl}")
    text(s, bx + 0.24, 5.25, 3.12, 0.3, ttl, size=13, font=MONO, bold=True, color=ACC, spc=60, name=f"{ttl} etiqueta")
    text(s, bx + 0.24, 5.62, 3.12, 0.85, desc, size=15, color=BODY, line=1.18, name=f"{ttl} detalle")
footer(s, 6, "FUENTES: MTT 2025 · SEA CHILE 2025 · TICKETS SUPUESTOS")
set_notes(s, "Punteo: Quién paga = inmobiliarias, operadores y consultoras (piloto pagado -> suscripción). La autoridad recibe el informe trazable y conserva la decisión. ~1.780 proyectos al año en Chile.")

# ===== 7 · Tracción y Plan (3 tarjetas redondeadas estilo v2 + contraste) =====
s = S[6]; clear(s); set_bg(s, BG)
header(s, "06 · TRACCIÓN Y PLAN")
set_title(s, None, "Construido en menos de 20 horas", M, 0.62, 11.5, 0.8, size=40)


def card_bullets(x, y, w, h, head, items, border_col, name):
    round_card(s, x, y, w, h, fill=PANEL, border=border_col, bw=1.25 if border_col == ACC else 1.0, radius=0.05, name=f"Tarjeta {name}")
    text(s, x + 0.28, y + 0.22, w - 0.56, 0.3, head, size=13, font=MONO, bold=True, color=ACC if border_col == ACC else MUTED, spc=60, name=f"{name} etiqueta")
    for i, it in enumerate(items):
        yy = y + 0.72 + i * 0.58
        rect(s, x + 0.28, yy + 0.14, 0.1, 0.1, fill=ACC, shape=MSO_SHAPE.OVAL, name=f"{name} viñeta")
        text(s, x + 0.52, yy, w - 0.76, 0.45, it, size=18, color=INK, name=f"{name} ítem {i + 1}")


card_bullets(M, 1.65, 5.82, 2.55, "FUNCIONA HOY", ["3 escenarios reales cargados", "Optimización en menos de 1 segundo", "Informe ejecutivo descargable"], ACC, "Hoy")
card_bullets(6.81, 1.65, 5.82, 2.55, "PRÓXIMOS PASOS", ["Pilotos pagados (El Cortijo y Ñuñoa)", "Adaptable a cualquier esquina", "Escala a suscripción recurrente"], BORDER, "Siguiente")

round_card(s, M, 4.45, W - 2 * M, 2.25, fill=PANEL, border=BORDER, bw=1.0, radius=0.05, name="Tarjeta premio")
text(s, M + 0.28, 4.65, 8.0, 0.3, "USO DEL PREMIO · US$ 12.000 · 6 MESES", size=13, font=MONO, bold=True, color=ACC, spc=60, name="Premio etiqueta")
parts = [
    (37.5, "US$ 4.500 (37,5 %)", "Terreno y 2–3 pilotos", ACC),
    (33.3, "US$ 4.000 (33,3 %)", "Producto multi-cruce", "1FA899"),
    (16.7, "US$ 2.000 (16,7 %)", "Operación y datos", "187A70"),
    (12.5, "US$ 1.500 (12,5 %)", "Salida comercial", "94A3B8"),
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
    text(s, x + 0.2, 5.45, bw_col - 0.25, 0.36, a, size=16 if pc > 20 else 15, font=DISPLAY, bold=True, color=INK, name=f"{a} cifra")
    text(s, x + 0.2, 5.84, bw_col - 0.25, 0.6, b, size=14, color=BODY, line=1.1, name=f"{a} detalle")
    x += bw_col
footer(s, 7, "PILOTOS EN TERRENO · EL CORTIJO · ÑUÑOA")
set_notes(s, "Punteo: Construido en <20 h: 3 casos reales, optimización <1 s e informe ejecutivo. Próximo: pilotos pagados (El Cortijo y Ñuñoa). Con US$12.000 financiamos mediciones en terreno para los primeros 2–3 pilotos.")

# ===== 8 · Equipo (3 tarjetas redondeadas estilo v2 + contraste) =====
s = S[7]; clear(s); set_bg(s, BG)
header(s, "07 · EQUIPO")
set_title(s, None, "Tres ingenieros complementarios", M, 0.62, 11.5, 0.8, size=40)
team = [
    ("image-8-1.jpeg", "Juan Ignacio Rodríguez", "Finanzas y riesgo regulatorio", "Traduce el atraso de permisos en impacto financiero real."),
    ("image-8-2.jpeg", "Diego Muñoz", "Simulación y datos urbanos", "Construyó el motor que modela la ciudad calle por calle."),
    ("image-8-3.jpeg", "Rodolfo Hidalgo", "Producto y negocio", "Diseñó la optimización y la estrategia comercial."),
]
cw = (W - 2 * M - 0.5) / 3
for i, (img, name, role, desc) in enumerate(team):
    x = M + i * (cw + 0.25)
    round_card(s, x, 1.65, cw, 4.95, fill=PANEL, border=BORDER, bw=1.0, radius=0.05, name=f"Tarjeta {name}")
    picture(s, MEDIA / img, x + 0.32, 1.95, 1.45, 1.45, alt=f"Retrato de {name}", oval=True)
    rect(s, x + 0.3, 1.93, 1.49, 1.49, border=ACC, bw=1.5, shape=MSO_SHAPE.OVAL, name=f"Aro {name}")
    text(s, x + 0.32, 3.65, cw - 0.64, 0.42, name, size=19, font=DISPLAY, bold=True, color=INK, name=f"{name}")
    text(s, x + 0.32, 4.18, cw - 0.64, 0.45, role, size=14, font=MONO, bold=True, color=ACC, line=1.05, name=f"{name} rol")
    text(s, x + 0.32, 4.78, cw - 0.64, 1.4, desc, size=17, color=BODY, line=1.22, name=f"{name} detalle")
footer(s, 8, "UDD SANTIAGO · HACK INFRA FUTURO")
set_notes(s, "Punteo rápido (7 s): Juan Ignacio en finanzas y riesgo, Diego en simulación y datos urbanos, y yo en producto y negocio.")

# ===== 9 · Cierre / CTA antiguo (v2 intacto) =====
set_notes(S[8], "Pausa de 1 segundo antes de la pregunta final.")

# ===== 10 · Contraportada antigua (v2 intacta) =====
set_notes(S[9], "Contraportada fija para Q&A. Aquí sí responder con detalles técnicos si el jurado pregunta.")

prs.save(OUT)
print("escrito", OUT.relative_to(ROOT))

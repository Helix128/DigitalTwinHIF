"""Genera `docs/proyecto/pitch/Remus GUION.docx` a partir del guion y pauteo v4.

    uv run --with python-docx python scripts/build_pitch_guion_docx.py
"""
from __future__ import annotations

from pathlib import Path

from docx import Document
from docx.enum.table import WD_TABLE_ALIGNMENT, WD_ALIGN_VERTICAL
from docx.enum.text import WD_ALIGN_PARAGRAPH
from docx.oxml import OxmlElement, parse_xml
from docx.oxml.ns import nsdecls, qn
from docx.shared import Inches, Pt, RGBColor

ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / "docs/proyecto/pitch/Remus GUION.docx"

INK = RGBColor(0x0F, 0x17, 0x2A)
MUTED = RGBColor(0x47, 0x55, 0x69)
ACCENT = RGBColor(0x0D, 0x94, 0x88)
DANGER = RGBColor(0xB9, 0x1C, 0x1C)
WHITE = RGBColor(0xFF, 0xFF, 0xFF)


def set_cell_shading(cell, hex_color: str) -> None:
    shading = parse_xml(f'<w:shd {nsdecls("w")} w:fill="{hex_color}"/>')
    cell._tc.get_or_add_tcPr().append(shading)


def set_cell_margins(cell, top=100, bottom=100, left=140, right=140) -> None:
    tc_pr = cell._tc.get_or_add_tcPr()
    tc_mar = OxmlElement("w:tcMar")
    for side, val in (("top", top), ("bottom", bottom), ("left", left), ("right", right)):
        node = OxmlElement(f"w:{side}")
        node.set(qn("w:w"), str(val))
        node.set(qn("w:type"), "dxa")
        tc_mar.append(node)
    tc_pr.append(tc_mar)


def set_table_borders(table, border_color="CBD5E1") -> None:
    tbl_pr = table._tbl.tblPr
    borders = parse_xml(
        f'<w:tblBorders {nsdecls("w")}>'
        f'<w:top w:val="single" w:sz="6" w:space="0" w:color="{border_color}"/>'
        f'<w:bottom w:val="single" w:sz="6" w:space="0" w:color="{border_color}"/>'
        f'<w:insideH w:val="single" w:sz="4" w:space="0" w:color="{border_color}"/>'
        f'<w:left w:val="none"/><w:right w:val="none"/><w:insideV w:val="none"/>'
        f"</w:tblBorders>"
    )
    tbl_pr.append(borders)


def prevent_row_split(row) -> None:
    tr_pr = row._tr.get_or_add_trPr()
    tr_pr.append(OxmlElement("w:cantSplit"))


def repeat_header_row(row) -> None:
    tr_pr = row._tr.get_or_add_trPr()
    tr_pr.append(OxmlElement("w:tblHeader"))


def add_callout(doc: Document, title: str, lines: list[str], fill_hex: str, border_hex: str, title_color: RGBColor) -> None:
    tbl = doc.add_table(rows=1, cols=1)
    tbl.alignment = WD_TABLE_ALIGNMENT.CENTER
    tbl.autofit = False
    cell = tbl.cell(0, 0)
    cell.width = Inches(7.0)
    set_cell_shading(cell, fill_hex)
    set_cell_margins(cell, top=140, bottom=140, left=200, right=180)
    tc_pr = cell._tc.get_or_add_tcPr()
    borders = parse_xml(
        f'<w:tcBorders {nsdecls("w")}>'
        f'<w:left w:val="single" w:sz="24" w:space="0" w:color="{border_hex}"/>'
        f'<w:top w:val="none"/><w:right w:val="none"/><w:bottom w:val="none"/>'
        f"</w:tcBorders>"
    )
    tc_pr.append(borders)
    prevent_row_split(tbl.rows[0])

    p0 = cell.paragraphs[0]
    p0.paragraph_format.space_before = Pt(0)
    p0.paragraph_format.space_after = Pt(4)
    r_title = p0.add_run(title)
    r_title.bold = True
    r_title.font.size = Pt(10.5)
    r_title.font.color.rgb = title_color

    for idx, line in enumerate(lines):
        p = cell.add_paragraph()
        p.paragraph_format.space_before = Pt(2)
        p.paragraph_format.space_after = Pt(0 if idx == len(lines) - 1 else 4)
        p.paragraph_format.line_spacing = 1.18
        r = p.add_run(line)
        r.font.size = Pt(10.5)
        r.font.color.rgb = INK

    spacer = doc.add_paragraph()
    spacer.paragraph_format.space_before = Pt(0)
    spacer.paragraph_format.space_after = Pt(6)


def add_heading(doc: Document, text: str, subtitle: str | None = None) -> None:
    p = doc.add_paragraph()
    p.paragraph_format.space_before = Pt(12)
    p.paragraph_format.space_after = Pt(2 if subtitle else 6)
    p.paragraph_format.keep_with_next = True
    r = p.add_run(text)
    r.bold = True
    r.font.size = Pt(13.5)
    r.font.color.rgb = INK

    if subtitle:
        ps = doc.add_paragraph()
        ps.paragraph_format.space_before = Pt(0)
        ps.paragraph_format.space_after = Pt(6)
        ps.paragraph_format.keep_with_next = True
        rs = ps.add_run(subtitle)
        rs.italic = True
        rs.font.size = Pt(9.5)
        rs.font.color.rgb = MUTED


def add_styled_table(doc: Document, headers: list[str], rows: list[list[str]], col_widths_in: list[float], bold_cols: tuple[int, ...] = ()) -> None:
    tbl = doc.add_table(rows=len(rows) + 1, cols=len(headers))
    tbl.alignment = WD_TABLE_ALIGNMENT.CENTER
    tbl.autofit = False
    set_table_borders(tbl)

    hdr_row = tbl.rows[0]
    repeat_header_row(hdr_row)
    prevent_row_split(hdr_row)
    for j, h_text in enumerate(headers):
        cell = hdr_row.cells[j]
        cell.width = Inches(col_widths_in[j])
        cell.vertical_alignment = WD_ALIGN_VERTICAL.CENTER
        set_cell_shading(cell, "09090B")
        set_cell_margins(cell, top=100, bottom=100, left=110, right=110)
        p = cell.paragraphs[0]
        p.paragraph_format.space_before = Pt(0)
        p.paragraph_format.space_after = Pt(0)
        r = p.add_run(h_text)
        r.bold = True
        r.font.size = Pt(9.5)
        r.font.color.rgb = WHITE

    for i, row_data in enumerate(rows):
        row = tbl.rows[i + 1]
        prevent_row_split(row)
        bg = "F8FAFC" if i % 2 == 1 else "FFFFFF"
        for j, val in enumerate(row_data):
            cell = row.cells[j]
            cell.width = Inches(col_widths_in[j])
            cell.vertical_alignment = WD_ALIGN_VERTICAL.TOP
            set_cell_shading(cell, bg)
            set_cell_margins(cell, top=85, bottom=85, left=110, right=110)
            p = cell.paragraphs[0]
            p.paragraph_format.space_before = Pt(0)
            p.paragraph_format.space_after = Pt(0)
            p.paragraph_format.line_spacing = 1.15
            r = p.add_run(val)
            r.bold = j in bold_cols
            r.font.size = Pt(9.5)
            r.font.color.rgb = INK

    spacer = doc.add_paragraph()
    spacer.paragraph_format.space_before = Pt(0)
    spacer.paragraph_format.space_after = Pt(6)


def main() -> None:
    doc = Document()

    sec = doc.sections[0]
    sec.page_width = Inches(8.5)
    sec.page_height = Inches(11.0)
    sec.top_margin = Inches(0.7)
    sec.bottom_margin = Inches(0.7)
    sec.left_margin = Inches(0.75)
    sec.right_margin = Inches(0.75)

    normal = doc.styles["Normal"]
    normal.font.name = "Calibri"
    normal.font.size = Pt(10.5)
    normal.font.color.rgb = INK

    # Título principal
    p_title = doc.add_paragraph()
    p_title.paragraph_format.space_before = Pt(0)
    p_title.paragraph_format.space_after = Pt(2)
    rt = p_title.add_run("REMUS · Guion y Pauteo de Pitch")
    rt.bold = True
    rt.font.size = Pt(20)
    rt.font.color.rgb = INK

    p_sub = doc.add_paragraph()
    p_sub.paragraph_format.space_before = Pt(0)
    p_sub.paragraph_format.space_after = Pt(10)
    rs = p_sub.add_run("Acompaña a: Remus PITCH.pptx (10 láminas) · Problema: el microecosistema del barrio en Chile. REMUS aparece recién en la lámina 04.")
    rs.font.size = Pt(10)
    rs.font.color.rgb = MUTED

    # 1. Dos frases
    add_heading(doc, "1. Descripción en dos frases", "Para decir en la lámina 04 (solución) o responder «¿qué hacen?» en 10 segundos.")
    add_callout(
        doc,
        "TWO-SENTENCE DESCRIPTION",
        [
            "«Hicimos REMUS para que quien construye pueda ver cómo su obra afecta el microecosistema del barrio antes de poner un ladrillo, sin tapar la calle de vecinos como Camila ni gastar millones en arreglos después.»",
            "«En menos de un segundo probamos la esquina con los mismos autos, avisamos si el taco se corre a un hospital o a la calle de al lado y damos el ajuste que funciona.»",
        ],
        fill_hex="F0FDFA",
        border_hex="0D9488",
        title_color=ACCENT,
    )

    # 2. Pauteo visual por lámina
    add_heading(doc, "2. Pauteo visual por lámina", "Chuleta rápida para guiar la historia sin leer las láminas.")
    pauteo_rows = [
        ["01", "Portada", "Logo REMUS", "Esperar 2 s en silencio mirando al jurado o a la sala.", "Click a la 02 al empezar a hablar."],
        ["02", "Conozcan a Camila", "Badge CAMILA · VECINA DEL BARRIO, «Abren un edificio nuevo. Cambia todo su barrio.», 3D 32/32 vs 20/22", "Contar el barrio de Camila como un pequeño ecosistema: paradero, almacén, colegio y hospital dependen de la misma esquina. NO nombrar el producto todavía.", "Señalar cuadra roja en la imagen."],
        ["03", "El problema pasa en todo Chile", "Lista vertical: 58.000 UF, US$ 35M y 49,9 % (permisos frenados por falta de prueba)", "Cada fila da la frase lista para improvisar: nadie mide el microecosistema del barrio y, como nadie puede demostrar antes que no va a tapar la calle vecina, los permisos se frenan por meses. NO nombrar el producto todavía.", "Pausa corta antes de pasar."],
        ["04", "La solución: REMUS", "01 Mismos autos, 02 Cabe lo que cabe, 03 Optimiza los semáforos (Karp), Hospital 8 → 24, US$ 37M a 102M", "Aquí aparece REMUS por primera vez + las dos frases. Cómo funciona Karp: simula cientos de combinaciones de semáforos en <1 s, descarta si tapa el hospital y elige la mejor sin empeorar al vecino.", "Señalar etiqueta roja del hospital."],
        ["05", "La esquina de Camila", "Barra 3 pasos (Simula → Prueba semáforos → Elige el mejor <1 s) + Antes (32/32, 288 fuera) vs REMUS (10/32, 138 fuera), −46,3 % espera, 20/22", "Mesa: app en vivo o esta lámina. Escenario: esta lámina. Señalar la barra de arriba para resumir la optimización; mismos 1.680 autos y calle igual.", "Comparar izquierda vs derecha."],
        ["06", "Cuántos barrios cambian", "Círculos US$, 1.780 / año, 730 / año, 10 a 15 pilotos, Quién paga / Autoridad", "Inmobiliarias y consultoras pagan piloto y luego plan mensual para no atrasarse; la autoridad cuida al barrio con datos claros y decide.", "Mirar a los jueces de negocio."],
        ["07", "Hoy y qué sigue", "3 cruces reales, <1 s, Reporte listo, El Cortijo y Ñuñoa, US$ 12.000", "Ya corre en 3 cruces reales. Con el premio pagamos mediciones en terreno para cerrar 2 a 3 pilotos pagados.", "Tono directo."],
        ["08", "Equipo", "Fotos + 3 nombres + rol corto", "Juan Ignacio ve números y costos, Diego hace la simulación de tráfico, y yo veo producto y clientes.", "Paso rápido (7 s), sin frenar."],
        ["09", "Cierre", "«Hoy podemos ver cómo una obra cambia el barrio de Camila antes de construir. ¿Por qué seguir decidiendo a ciegas?»", "Bajar un tono, mirar al jurado o a la sala, pausa de 1 s antes de la pregunta final.", "Pasar a la 10 para preguntas."],
        ["10", "Preguntas", "Logo REMUS y «¿Preguntas?»", "Queda fija durante Q&A. Dar detalle técnico solo si alguien pregunta.", "Escuchar y responder directo."],
    ]
    add_styled_table(
        doc,
        ["#", "Lámina", "Qué se ve en pantalla", "Qué cuentas tú (sin leer)", "Gesto / paso"],
        pauteo_rows,
        [0.45, 1.25, 1.85, 2.15, 1.3],
        bold_cols=(0, 1),
    )

    # 3. Guion A Mesa
    add_heading(doc, "3. Guion A · Evaluación en Mesa (3:00 min)", "Habla 1 sola persona con la pantalla hacia el jurado (~370 palabras).")
    mesa_rows = [
        ["0:00–0:20\n(20 s)", "01 (2 s)\n→ 02", "(Esperar 2 s en portada, pasar a 02). «Esta es Camila. Vive en un barrio de Santiago: toma la micro en la misma esquina todos los días, compra en el almacén de la cuadra y a dos cuadras está el hospital. Todo eso funciona como un pequeño ecosistema. Un día abren un edificio nuevo a la vuelta y ese ecosistema se rompe: la micro se desvía, la calle queda tapada y las ambulancias quedan atrapadas en el taco.»"],
        ["0:20–0:45\n(25 s)", "03", "«Esto pasa en barrios de todo Chile, y el problema es simple: cuando se aprueba una obra se mira la avenida principal y los promedios, pero nadie mide cómo afecta al microecosistema del barrio. Pasó en Costanera Center: cinco líneas de buses desviadas junto al Hospital Metropolitano (58.000 UF) y 35 millones de dólares estimados en arreglar calles después. Y como nadie puede demostrar antes que la obra no va a tapar la calle vecina, las autoridades frenan los trámites: en Chile solo la mitad de los permisos sale a tiempo, el 49,9 %, con unos 85 días de espera promedio.»"],
        ["0:45–1:18\n(33 s)", "04", "«Para eso hicimos REMUS: para que quien construye pueda ver cómo su obra afecta el microecosistema del barrio antes de poner un ladrillo, sin tapar la calle de vecinos como Camila ni gastar millones en arreglos después. Las herramientas simples hacen desaparecer autos cuando la cuadra se llena; nosotros mantenemos los mismos autos y respetamos lo que cabe. Para lograrlo, nuestro motor Karp aplica simulación y optimización: prueba cientos de combinaciones de tiempos de semáforo en menos de un segundo, descarta al tiro cualquier opción que tape el hospital (como ese 8 a 24 en rojo) y se queda con el mejor ajuste sin empeorar al vecino, evitando entre 37 y 102 millones de dólares estimados en atrasos.»"],
        ["1:18–1:55\n(37 s)", "05\n(o app)", "«Así cambia esa esquina en Andrés Bello con Nueva Tajamar usando los mismos 1.680 viajes. Antes, a la izquierda: la cuadra se llena y quedan 288 autos esperando afuera. Con REMUS: bajamos la espera en 46 %, pasan 1.469 autos y la calle de al lado queda igual, en 20 de 22.»"],
        ["1:55–2:25\n(30 s)", "06", "«¿Cuántos barrios pasan por esto? Cada año 1.780 obras cambian barrios en Chile, y 730 son proyectos grandes. Pagan las inmobiliarias, malls y consultoras para no quedarse meses frenados: parten con un piloto pagado y siguen con un plan mensual. La autoridad cuida al barrio con datos claros y toma la decisión final. Partimos con 10 a 15 pilotos el primer año.»"],
        ["2:25–2:45\n(20 s)", "07", "«En menos de 20 horas ya corre en tres cruces reales y entrega un reporte listo en menos de un segundo. Ya tenemos en carpeta pilotos en El Cortijo y Ñuñoa, y con los 12.000 dólares pagamos las mediciones en terreno para cerrar los primeros 2 a 3.»"],
        ["2:45–2:52\n(7 s)", "08", "«Somos tres ingenieros: Juan Ignacio ve números y costos, Diego hace la simulación de tráfico, y yo veo producto y clientes.»"],
        ["2:52–3:00\n(8 s)", "09 → 10", "«Hoy podemos ver cómo una obra cambia el barrio de Camila antes de construir. (Pausa de 1 s). ¿Por qué seguir decidiendo a ciegas? No planifiques a ciegas. Prueba Remus.»"],
    ]
    add_styled_table(doc, ["Tiempo", "Lámina", "Qué dices"], mesa_rows, [0.95, 0.8, 5.25], bold_cols=(0, 1))
    add_callout(
        doc,
        "CONTINGENCIA EN MESA (SI ALGO FALLA EN VIVO)",
        ["Si muestras la app en 1:18–1:55 y algo demora o falla, vuelve con calma a la lámina 05 y sigue hablando sin mencionarlo, sin pedir perdón y sin decir «funcionaba hace 5 minutos»."],
        fill_hex="FEF2F2",
        border_hex="DC2626",
        title_color=DANGER,
    )

    # 4. Guion B Escenario
    add_heading(doc, "4. Guion B · Escenario (4:00 min)", "Sin computador, solo láminas y puesta en escena para toda la sala (~480 palabras).")
    esc_rows = [
        ["0:00–0:28\n(28 s)", "01 (2 s)\n→ 02", "(Pausa inicial mirando a toda la sala, pasar a 02). «Esta es Camila. Vive en un barrio cualquiera de Santiago: toma la micro en la misma esquina todos los días para ir a trabajar, compra en el almacén de la cuadra y a dos cuadras tiene el hospital. Todo eso funciona como un pequeño ecosistema. Un día abren un edificio nuevo a la vuelta y ese ecosistema se rompe: desvían la micro, su calle queda tapada y las ambulancias quedan atrapadas en el taco.»"],
        ["0:28–1:02\n(34 s)", "03", "«Esto pasa en comunidades de todo Chile, y el problema es simple: cuando se aprueba una obra se mira la avenida principal y los promedios, pero nadie mide cómo afecta al microecosistema del barrio. Pasó en Costanera Center: cinco líneas de buses desviadas junto al Hospital Metropolitano (58.000 UF en esa salida) y 35 millones de dólares estimados en arreglar calles después. (Pausa corta). Y como nadie puede demostrar antes que la obra no va a tapar la calle vecina, las autoridades frenan los trámites por meses: en Chile solo la mitad de los permisos sale a tiempo, el 49,9 %, con unos 85 días de espera promedio.»"],
        ["1:02–1:46\n(44 s)", "04", "«Para eso hicimos REMUS: para que quien construye pueda ver cómo su obra afecta el microecosistema del barrio antes de poner un ladrillo, sin tapar la calle de vecinos como Camila ni gastar millones en arreglos después. La mayoría de las herramientas simples promedian o hacen desaparecer los autos cuando la cuadra se llena. Nosotros mantenemos exactamente los mismos autos y respetamos lo que cabe en cada cuadra. ¿Cómo lo resuelve? Nuestro motor Karp aplica modelos de simulación y optimización: prueba cientos de combinaciones de tiempos de semáforo en menos de un segundo, descarta al instante cualquier opción que tape el hospital (miren a la derecha, de 8 a 24 autos) y elige el mejor ajuste sin empeorar la calle de al lado, o avisa si la calle no da, evitando entre 37 y 102 millones de dólares estimados en atrasos.»"],
        ["1:46–2:30\n(44 s)", "05", "«Así cambia la esquina de Camila en Andrés Bello con Nueva Tajamar usando exactamente los mismos 1.680 viajes. (Señalar izquierda). Antes, a la izquierda: la cuadra se llena por completo y quedan 288 autos esperando afuera. (Señalar derecha). A la derecha, con REMUS: bajamos la espera en 46 %, pasan 1.469 autos, despejamos la cuadra central y la calle de al lado queda igual, en 20 de 22. Todo en menos de un segundo.»"],
        ["2:30–3:10\n(40 s)", "06", "«¿Cuántos barrios pasan por esto al año? Cada año 1.780 obras cambian barrios en Chile, y 730 son proyectos grandes que alteran un sector completo. Quienes pagan son inmobiliarias, dueños de malls y consultoras que hoy deciden a ciegas y pierden meses en trámites. Parten con un piloto pagado por proyecto y pasan a un plan mensual. Y la autoridad cuida al barrio con datos claros para revisar, pero toma la decisión final. Nuestra meta del primer año es cerrar 10 a 15 pilotos pagados en Santiago y Concepción.»"],
        ["3:10–3:40\n(30 s)", "07", "«En menos de 20 horas ya lo tenemos corriendo en tres cruces reales, dando respuestas en menos de un segundo y con reporte listo para entregar. Ya tenemos en carpeta pilotos en terreno, como El Cortijo y Ñuñoa. Con el premio de 12.000 dólares pagamos las mediciones en la calle para cerrar los primeros 2 a 3 pilotos y llevarlo a varias cuadras seguidas.»"],
        ["3:40–3:50\n(10 s)", "08", "«Detrás de REMUS somos tres ingenieros: Juan Ignacio ve números y costos, Diego hace la simulación de tráfico, y yo veo producto y clientes.»"],
        ["3:50–4:00\n(10 s)", "09 → 10", "(Bajar un tono, mirar a toda la sala). «Hoy podemos ver cómo una obra cambia el barrio de Camila antes de construir. (Pausa de 1 s). ¿Por qué seguir decidiendo a ciegas? No planifiques a ciegas. Prueba Remus. Muchas gracias.»"],
    ]
    add_styled_table(doc, ["Tiempo", "Lámina", "Puesta en escena y qué dices"], esc_rows, [0.95, 0.8, 5.25], bold_cols=(0, 1))

    # 5. Qué NO hacer
    add_heading(doc, "5. Qué NO hacer (reglas estrictas)")
    rules = [
        ("NO partir presentando al team:", " el equipo va al final (lámina 08, 7 a 10 s)."),
        ("NO hablar del tech stack:", " cero mención a herramientas de código, mapas, IA, bases de datos o arquitecturas. Hay jueces técnicos y no técnicos."),
        ("NO leer las slides:", " las láminas son solo punteo corto; tú cuentas la historia."),
        ("NO pedir perdón:", " si algo se traba o te saltas algo, sigue natural."),
        ("NO decir «funcionaba hace 5 minutos»:", " si en mesa la app falla, vuelve a la lámina 05 y sigue con gracia."),
        ("NO pasarse del tiempo:", " ensayar con reloj para cerrar en 2:55 (mesa) o 3:55 (escenario)."),
        ("NO mostrar nervios:", " pasar cualquier error con gracia."),
        ("Contextualizar sin exagerar:", " los jueces son inteligentes, pero no son expertos en tránsito; habla simple y guarda las siglas técnicas solo si preguntan en Q&A."),
    ]
    for head, rest in rules:
        p = doc.add_paragraph(style="List Bullet")
        p.paragraph_format.space_before = Pt(1)
        p.paragraph_format.space_after = Pt(3)
        p.paragraph_format.line_spacing = 1.15
        rh = p.add_run(head)
        rh.bold = True
        rh.font.size = Pt(10)
        rh.font.color.rgb = INK
        rr = p.add_run(rest)
        rr.font.size = Pt(10)
        rr.font.color.rgb = INK

    doc.save(OUT)
    print("escrito", OUT.relative_to(ROOT))


if __name__ == "__main__":
    main()

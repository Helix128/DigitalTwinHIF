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
    rs = p_sub.add_run("Acompaña a: Remus PITCH.pptx (10 láminas) · Mesa = 1:56 de slides + 1:00 de demo en vivo en lámina 05.")
    rs.font.size = Pt(10)
    rs.font.color.rgb = MUTED

    # 1. Dos frases
    add_heading(doc, "1. Descripción en dos frases", "Para decir en la lámina 04 (solución) o responder «¿qué hacen?» en 10 segundos.")
    add_callout(
        doc,
        "TWO-SENTENCE DESCRIPTION",
        [
            "«Hicimos REMUS para que una constructora pueda demostrar cómo su obra afecta el microecosistema del barrio antes de construir, sin frenar permisos ni gastar millones en arreglos después.»",
            "«Nuestro motor Karp simula cientos de combinaciones de semáforos en menos de un segundo, descarta al tiro si tapa un hospital o al vecino y elige el mejor ajuste.»",
        ],
        fill_hex="F0FDFA",
        border_hex="0D9488",
        title_color=ACCENT,
    )

    # 2. Pauteo visual por lámina
    add_heading(doc, "2. Pauteo visual por lámina", "Chuleta rápida para guiar la historia sin leer las láminas.")
    pauteo_rows = [
        ["01", "Portada", "Logo REMUS", "Esperar 2 s en silencio mirando al jurado o a la sala.", "Click a la 02 al empezar a hablar."],
        ["02", "Conozcan a Camila", "Badge CAMILA · JEFA DE PROYECTO EN CONSTRUCTORA, «Tiene todo listo para construir. Lleva meses frenada en permisos.», 3D 32/32 vs 20/22", "Presentar a Camila en la constructora: tiene todo listo, pero lleva meses frenada porque no puede demostrar cómo su obra afecta al paradero, el barrio y el hospital de al lado. NO nombrar el producto todavía.", "Señalar cuadra roja en la imagen."],
        ["03", "El dolor de la constructora", "Lista vertical: 58.000 UF, US$ 35M y 49,9 % (permisos frenados ~85 días)", "Ese es el dolor de la constructora: sin medir el microecosistema del barrio, les frenan los permisos o pagan millones en arreglos después. NO nombrar el producto todavía.", "Pausa corta antes de pasar."],
        ["04", "La solución: REMUS", "01 Mismos autos, 02 Cabe lo que cabe, 03 Optimiza los semáforos (Karp), Hospital 8 → 24, US$ 37M a 102M", "Aquí aparecen REMUS y Karp por primera vez + las dos frases. Simula combinaciones en <1 s, descarta si tapa el hospital y elige la mejor sin empeorar al vecino.", "Señalar etiqueta roja del hospital."],
        ["05", "DEMO 1:00 MIN (Lo que ve la constructora)", "Barra 3 pasos (Simula → Prueba semáforos → Elige el mejor <1 s) + Antes vs REMUS (−46,3 %, 20/22)", "DEMO EN VIVO (1:00 min): 1) 1.680 viajes base (32/32, 288 fuera) · 2) propuesta fija rechazada · 3) Karp <1 s (−46 %, 20/22) · 4) atraso + reporte.", "4 bloques de 15 s."],
        ["06", "Cuántos clientes hay en Chile", "Círculos US$, 1.780 / año, 730 / año, 10 a 15 pilotos, Quién paga / Autoridad", "1.780 proyectos al año necesitan este permiso. Pagan constructoras, inmobiliarias y consultoras (piloto pagado y plan mensual).", "Mirar a los jueces de negocio."],
        ["07", "Hoy y qué sigue", "3 cruces reales, <1 s, Reporte listo, El Cortijo y Ñuñoa, US$ 12.000", "Ya corre en 3 cruces reales. Con el premio pagamos mediciones en terreno para 2 a 3 pilotos pagados.", "Tono directo."],
        ["08", "Equipo", "Fotos + 3 nombres + rol corto", "Juan Ignacio ve números y costos, Diego hace la simulación de tráfico y yo veo producto y clientes.", "Paso rápido (8 s), sin frenar."],
        ["09", "Cierre", "«Camila ya puede probar cómo su obra cambia el barrio antes de construir. ¿Por qué seguir decidiendo a ciegas?»", "Bajar un tono, mirar al jurado o a la sala, pausa de 1 s antes de la pregunta final.", "Pasar a la 10 para preguntas."],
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
    add_heading(doc, "3. Guion A · Evaluación en Mesa (2:56 min)", "1:56 de slides (~245 palabras) + 1:00 min de demo en vivo en la lámina 05.")
    mesa_rows = [
        ["0:00–0:15\n(15 s)", "01 (2 s)\n→ 02", "(2 s en portada → 02). «Esta es Camila, jefa de proyecto en una constructora. Tiene financiamiento y planos listos, pero lleva meses frenada porque no puede demostrar cómo su obra afecta al paradero, el barrio y el hospital de al lado.»"],
        ["0:15–0:35\n(20 s)", "03", "«Ese es el dolor de toda constructora: aprueban mirando la avenida, sin medir el microecosistema del barrio. En Costanera Center desviaron 5 buses junto al hospital (58.000 UF) y arreglar después costó US$ 35M. Sin probar que no tapa al vecino, solo 49,9 % de los permisos sale a tiempo (~85 días).»"],
        ["0:35–1:00\n(25 s)", "04", "«Por eso hicimos REMUS: para que una constructora demuestre cómo su obra afecta el microecosistema del barrio antes de construir, sin frenar permisos ni gastar millones después. Nuestro motor Karp prueba cientos de combinaciones de semáforos en <1 s, descarta si tapa el hospital (8 a 24) y elige la mejor, evitando US$ 37M a 102M estimados en atrasos.»"],
        ["1:00–2:00\n(60 s)", "05 · DEMO\n(en vivo)", "Demo guiada en 4 pasos de 15 s:\n1. (15 s) Mostrar cruce real (Andrés Bello / Nueva Tajamar) con 1.680 viajes exactos: cuadra llena (32/32) y 288 autos fuera.\n2. (15 s) Probar propuesta fija: despeja un poco, pero empeora la calle vecina o tapa el hospital (8 → 24) y se descarta.\n3. (15 s) Correr Karp en vivo (<1 s): espera baja 46 %, pasan 1.469 autos y calle de al lado igual (20/22).\n4. (15 s) Mostrar costo estimado del atraso y reporte ejecutivo listo para entregar."],
        ["2:00–2:25\n(25 s)", "06", "«Cada año 1.780 proyectos necesitan este permiso en Chile, 730 grandes. Pagan constructoras, inmobiliarias y consultoras (piloto pagado y plan mensual). La autoridad cuida al barrio con datos claros y decide. Meta Año 1: 10 a 15 pilotos.»"],
        ["2:25–2:40\n(15 s)", "07", "«En <20 horas ya corre en 3 cruces reales. Siguen pilotos en El Cortijo y Ñuñoa; con los US$ 12.000 pagamos mediciones en terreno para los primeros 2 a 3.»"],
        ["2:40–2:48\n(8 s)", "08", "«Somos tres ingenieros: Juan Ignacio en números y costos, Diego en simulación de tráfico y yo en producto y clientes.»"],
        ["2:48–2:56\n(8 s)", "09 → 10", "«Camila ya puede probar cómo su obra cambia el barrio antes de construir. (Pausa 1 s). ¿Por qué decidir a ciegas? No planifiques a ciegas. Prueba Remus.»"],
    ]
    add_styled_table(doc, ["Tiempo", "Lámina", "Qué dices"], mesa_rows, [0.95, 0.8, 5.25], bold_cols=(0, 1))
    add_callout(
        doc,
        "CONTINGENCIA EN MESA (SI ALGO FALLA EN VIVO)",
        ["Si muestras la app en 1:00–2:00 y algo demora o falla, vuelve con calma a la lámina 05 y recorre esos mismos 4 números sobre la imagen sin pedir perdón y sin decir «funcionaba hace 5 minutos»."],
        fill_hex="FEF2F2",
        border_hex="DC2626",
        title_color=DANGER,
    )

    # 4. Guion B Escenario
    add_heading(doc, "4. Guion B · Escenario (3:45 min)", "2:45 de slides + 1:00 min recorriendo la lámina 05 (sin computador, mirando a toda la sala).")
    esc_rows = [
        ["0:00–0:20\n(20 s)", "01 (2 s)\n→ 02", "(Mirar a la sala, pasar a 02). «Esta es Camila, jefa de proyecto en una constructora. Tiene el edificio vendido, el financiamiento listo y el equipo esperando, pero lleva meses frenada porque no logra demostrar cómo su obra afecta al paradero, el barrio y el hospital a dos cuadras.»"],
        ["0:20–0:48\n(28 s)", "03", "«Ese es el dolor de toda constructora en Chile: se aprueba mirando la avenida y los promedios, sin medir el microecosistema del barrio. En Costanera Center desviaron 5 líneas de buses junto al Hospital Metropolitano (58.000 UF) y costó US$ 35M estimados arreglar calles después. (Pausa corta). Y como la constructora no puede probar antes que no tapa la calle vecina, solo el 49,9 % de los permisos sale a tiempo (~85 días), con capital parado.»"],
        ["0:48–1:22\n(34 s)", "04", "«Para eso hicimos REMUS: para que una constructora demuestre cómo su obra afecta el microecosistema del barrio antes de construir, sin frenar permisos ni gastar millones en arreglos después. A diferencia de herramientas que hacen desaparecer autos cuando la calle se llena, nosotros respetamos lo que cabe en cada cuadra. Nuestro motor Karp simula cientos de combinaciones de semáforos en menos de un segundo, descarta al instante si tapa el hospital (de 8 a 24 autos) y elige el mejor ajuste sin empeorar al vecino, evitando US$ 37M a 102M estimados en atrasos.»"],
        ["1:22–2:22\n(60 s)", "05 · DEMO\n(visual)", "(Señalar barra superior). «Miren lo que ve la constructora en Andrés Bello con Nueva Tajamar: simula los 1.680 viajes, prueba tiempos de semáforo y elige el mejor en menos de un segundo. (Señalar izquierda). Antes: la cuadra se llena (32/32) y 288 autos quedan esperando afuera. (Señalar derecha). Con REMUS: la espera baja 46 %, pasan 1.469 autos y la calle de al lado queda igual, en 20/22.» (Si en escenario usan video corto de la demo, correrlo en este minuto)."],
        ["2:22–2:55\n(33 s)", "06", "«Cada año 1.780 proyectos necesitan este permiso en Chile, y 730 son obras grandes. Quienes pagan son constructoras, inmobiliarias y consultoras que pierden meses y caja en trámites: parten con un piloto pagado y siguen con un plan mensual. La autoridad cuida al barrio con datos claros y toma la decisión final. Meta Año 1: 10 a 15 pilotos pagados.»"],
        ["2:55–3:22\n(27 s)", "07", "«En menos de 20 horas ya corre en 3 cruces reales y entrega un reporte listo en menos de un segundo. Siguen pilotos en El Cortijo y Ñuñoa; con los US$ 12.000 pagamos mediciones en la calle para cerrar los primeros 2 a 3 y llevarlo a varias cuadras seguidas.»"],
        ["3:22–3:32\n(10 s)", "08", "«Detrás de REMUS somos tres ingenieros: Juan Ignacio ve números y costos, Diego hace la simulación de tráfico y yo veo producto y clientes.»"],
        ["3:32–3:45\n(13 s)", "09 → 10", "(Bajar un tono, mirar a toda la sala). «Camila ya puede probar cómo su obra cambia el barrio antes de construir. (Pausa de 1 s). ¿Por qué seguir decidiendo a ciegas? No planifiques a ciegas. Prueba Remus. Muchas gracias.»"],
    ]
    add_styled_table(doc, ["Tiempo", "Lámina", "Puesta en escena y qué dices"], esc_rows, [0.95, 0.8, 5.25], bold_cols=(0, 1))

    # 5. Qué NO hacer
    add_heading(doc, "5. Qué NO hacer (reglas estrictas)")
    rules = [
        ("NO partir presentando al team:", " el equipo va al final (lámina 08, 8 a 10 s)."),
        ("NO hablar del tech stack:", " cero mención a herramientas de código, mapas, IA, bases de datos o arquitecturas. Hay jueces técnicos y no técnicos."),
        ("NO leer las slides:", " las láminas son solo punteo corto; tú cuentas la historia."),
        ("NO pedir perdón:", " si algo se traba o te saltas algo, sigue natural."),
        ("NO decir «funcionaba hace 5 minutos»:", " si en mesa la app falla, vuelve a la lámina 05 y sigue con gracia."),
        ("NO pasarse del tiempo:", " respetar el minuto de demo y cerrar en 2:56 (mesa) o 3:45 (escenario)."),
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

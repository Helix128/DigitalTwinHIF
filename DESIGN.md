---
name: Remus
description: "Gemelo digital de movilidad: escenarios comparables con la misma demanda, impulsado por Karp."
colors:
  surface: "#09090B"
  surface-elevated: "#141418"
  surface-sunken: "#0F0F13"
  surface-hover: "#1B1B21"
  ink: "#F7F4EF"
  ink-muted: "#94A3B8"
  ink-subtle: "#8B99AE"
  border: "#27272A"
  border-strong: "#3F3F46"
  accent: "#2DD4BF"
  accent-hover: "#14B8A6"
  accent-ink: "#09090B"
  accent-soft: "rgba(45, 212, 191, 0.14)"
  positive: "#10B981"
  positive-soft: "rgba(16, 185, 129, 0.14)"
  negative: "#EF4444"
  negative-soft: "rgba(239, 68, 68, 0.14)"
  warning: "#F59E0B"
  warning-soft: "rgba(245, 158, 11, 0.14)"
  contour: "#52525B"
  status-observado: "#10B981"
  status-publicado: "#38BDF8"
  status-estimado: "#F59E0B"
  status-supuesto: "#C084FC"
  chart-base: "#94A3B8"
  chart-grid: "#27272A"
typography:
  display:
    fontFamily: "Outfit, ui-sans-serif, system-ui, Segoe UI, Roboto, Arial, sans-serif"
    fontSize: "1.375rem"
    fontWeight: 700
    lineHeight: 1.375
    fontFeature: "tnum"
  headline:
    fontFamily: "Outfit, ui-sans-serif, system-ui, Segoe UI, Roboto, Arial, sans-serif"
    fontSize: "1.25rem"
    fontWeight: 700
    lineHeight: 1.2
    letterSpacing: "-0.012em"
  title:
    fontFamily: "IBM Plex Sans, ui-sans-serif, system-ui, Segoe UI, Roboto, Arial, sans-serif"
    fontSize: "1.0625rem"
    fontWeight: 600
    lineHeight: 1.375
    fontFeature: "tnum"
  body:
    fontFamily: "IBM Plex Sans, ui-sans-serif, system-ui, Segoe UI, Roboto, Arial, sans-serif"
    fontSize: "0.9375rem"
    fontWeight: 400
    lineHeight: 1.5
    fontFeature: "tnum"
  body-sm:
    fontFamily: "IBM Plex Sans, ui-sans-serif, system-ui, Segoe UI, Roboto, Arial, sans-serif"
    fontSize: "0.8125rem"
    fontWeight: 400
    lineHeight: 1.375
    fontFeature: "tnum"
  label:
    fontFamily: "IBM Plex Sans, ui-sans-serif, system-ui, Segoe UI, Roboto, Arial, sans-serif"
    fontSize: "0.75rem"
    fontWeight: 600
    lineHeight: 1.25
    letterSpacing: "0.005em"
  label-2xs:
    fontFamily: "IBM Plex Sans, ui-sans-serif, system-ui, Segoe UI, Roboto, Arial, sans-serif"
    fontSize: "0.6875rem"
    fontWeight: 600
    lineHeight: 1
    letterSpacing: "0.005em"
rounded:
  hairline: "2px"
  chip: "4px"
  control: "6px"
  panel: "12px"
  pill: "9999px"
spacing:
  px: "1px"
  xs: "4px"
  sm: "8px"
  md: "12px"
  lg: "16px"
  xl: "20px"
components:
  button-primary:
    backgroundColor: "{colors.accent}"
    textColor: "{colors.accent-ink}"
    typography: "{typography.title}"
    rounded: "{rounded.control}"
    padding: "0.4rem 0.85rem"
    height: "2.25rem"
  button-primary-hover:
    backgroundColor: "{colors.accent-hover}"
  button-secondary:
    backgroundColor: "{colors.surface-elevated}"
    textColor: "{colors.ink}"
    rounded: "{rounded.control}"
    padding: "0.4rem 0.85rem"
    height: "2.25rem"
  button-secondary-hover:
    backgroundColor: "{colors.surface-hover}"
  button-ghost:
    backgroundColor: "transparent"
    textColor: "{colors.ink-muted}"
    rounded: "{rounded.control}"
  button-ghost-hover:
    backgroundColor: "{colors.surface-hover}"
    textColor: "{colors.ink}"
  button-sm:
    padding: "0.2rem 0.6rem"
    height: "1.75rem"
  field:
    backgroundColor: "{colors.surface-elevated}"
    textColor: "{colors.ink}"
    rounded: "{rounded.control}"
    height: "2.25rem"
  seg:
    backgroundColor: "{colors.surface-sunken}"
    rounded: "{rounded.control}"
    padding: "2px"
  seg-option:
    textColor: "{colors.ink-muted}"
    rounded: "{rounded.chip}"
    padding: "0.15rem 0.7rem"
    height: "1.75rem"
  seg-option-selected:
    backgroundColor: "{colors.surface-elevated}"
    textColor: "{colors.ink}"
  sheet:
    backgroundColor: "{colors.surface-elevated}"
    rounded: "{rounded.panel}"
  sheet-body:
    padding: "20px"
  title-block-cell:
    backgroundColor: "{colors.surface-elevated}"
    textColor: "{colors.ink}"
    padding: "8px 12px"
  delta-rail-cell:
    backgroundColor: "{colors.surface-elevated}"
    typography: "{typography.title}"
    padding: "8px 10px"
  legend:
    backgroundColor: "{colors.surface-sunken}"
    textColor: "{colors.ink-muted}"
    typography: "{typography.body-sm}"
    rounded: "{rounded.control}"
    padding: "8px 12px"
  recorrido-step-active:
    backgroundColor: "{colors.accent-soft}"
    rounded: "{rounded.control}"
    padding: "12px"
  badge-publicado:
    textColor: "{colors.status-publicado}"
    typography: "{typography.label-2xs}"
    rounded: "{rounded.pill}"
    padding: "0 6px"
---

# Design System: Remus

## Overview

**Creative North Star: "Remus, impulsado por Karp"**

REMUS es la plataforma visible y Karp su motor interno de optimización y simulación. El Acueducto Gemelo es el isotipo aprobado; se usa desde `RemusMark` y `RemusLockup`, sin reconstruir ni alterar su geometría. El tema oscuro D5 es el preset de producto; el claro es un preset alternativo. `frontend/src/index.css` es la fuente de tokens de marca, que los componentes consumen por utilidades semánticas o `var(--…)`; los gráficos SVG los leen con `token()` de `presentation/ui/token.ts`.

La mesa de trabajo expresa el sistema como herramienta de movilidad: el mapa Base/Propuesta lleva la atención; controles, respuesta y evidencia quedan legibles y secundarios. Mantiene la tinta sobria de Remus, usa el verdigrís Karp para acciones y foco, y reserva las tintas de tráfico y procedencia a sus significados. Las cifras tabulares y los nombres de tramo facilitan comparar la misma demanda y detectar una fila trasladada.

**Key Characteristics:**
- Remus es la marca de producto; Karp firma el motor y sus acciones de optimización.
- IBM Plex Sans para interfaz, Outfit para títulos de marca e IBM Plex Mono para valores técnicos.
- Verdigrís identifica acción y foco; los estados viales y la procedencia conservan códigos propios.
- El mapa de la comparación domina la mesa; la evidencia conserva fecha, alcance y enlace de origen.
- Respeta los radios, contraste, foco y movimiento reducido establecidos en el manual de marca.

## Colors

La paleta normativa es Basalto, Travertino y Verdigrís. Los colores de tráfico describen estados de la red y no son colores de marca.

### Primary
- **Verdigrís Karp** (`accent`): acciones primarias, selección y foco; su hover usa `accent-hover`. El texto y controles sobre el acento usan `accent-ink`. El símbolo de Remus conserva el color Karp del manual.

### Secondary
- **Rojo de cota** (`negative`, fondo `negative-soft`): derrame, traslado de fila, propuesta rechazada, «no cuadra», deltas desfavorables y el titular del veredicto cuando es malo.
- **Verde de conforme** (`positive`, fondo `positive-soft`): pasos hechos, «cuadra», deltas favorables.
- **Ocre de advertencia** (`warning`, fondo `warning-soft`): avisos no bloqueantes (p. ej. carga sin línea de tiempo) y serie de referencia en gráficos.

### Tertiary
- **Curva de nivel** (`contour`): textura secundaria de las superficies operativas donde aparece; la portada emplea un plano de red con su propia geometría.
- **Procedencia del dato** (`status-observado` verde, `status-publicado` azul, `status-estimado` ocre, `status-supuesto` violeta): exclusivamente para las etiquetas de procedencia. Su significado es fijo; solo puede cambiar el color.
- **Series de gráfico**: `chart-base` (gris azulado, escenario Base), `--chart-proposal` = accent, `--chart-delta` = negative, `--chart-reference` = warning, `chart-grid` para la retícula.

### Neutral
- **Mesa de dibujo** (`surface`): fondo de página.
- **Film de la lámina** (`surface-elevated`): láminas, header, celdas de viñeta y riel Δ, campos.
- **Margen hundido** (`surface-sunken`): fondo de mapas, leyenda, control segmentado, fichas.
- **Hover de papel** (`surface-hover`).
- **Grafito** (`ink`), **Grafito medio** (`ink-muted`), **Grafito tenue** (`ink-subtle`): texto principal, secundario y rótulos de clave.
- **Filete de plóter** (`border`) y **Filete marcado** (`border-strong`): divisiones, bordes de controles, encabezados de tabla.

### Named Rules
**The One Root Rule.** Los tokens de marca viven en `:root` (tema D5, oscuro) y `:root[data-theme="light"]` (preset claro) de `frontend/src/index.css`. Los componentes consumen esos tokens; no definen colores de marca propios.

**The Survey Red Rule.** El rojo de cota significa derrame, traslado de fila o rechazo. No se usa para énfasis, decoración ni CTA.

**The State Paint Rule.** Los colores pintados dentro de MapLibre y sus muestras en «Convenciones» (ocupación, derrame, cola exterior, cruces, paraderos, recorridos Red, censo y fondo offline) son **codificaciones de estado vial, no tokens de marca**. No se re-tematizan con la marca y deben coincidir siempre con la leyenda.

## Typography

**Display Font:** Outfit (fallback ui-sans-serif, system-ui, Segoe UI, Roboto, Arial)
**Body Font:** IBM Plex Sans
**Data Font:** IBM Plex Mono

Outfit (500/700) da carácter a los títulos y al wordmark; IBM Plex Sans (400/600) resuelve lectura y controles; IBM Plex Mono (500/600) distingue cifras técnicas e identificadores. Las fuentes se autoalojan con `@fontsource`; los valores numéricos usan cifras tabulares.

### Hierarchy
- **Display** (600, 1.375rem, leading-snug): titular del veredicto (Lámina 3) y rango VPN (Lámina 4). Ink si es favorable, negative si no.
- **Headline** (Outfit, 1.25rem, 1.2): títulos de página y secciones; la jerarquía viene de escala y peso, no de condensar rótulos.
- **Title** (IBM Plex Sans, 1.0625rem): controles y valores destacados del panel de respuesta.
- **Body** (400, 0.9375rem, 1.5): texto base; 0.875rem en tablas; 0.8125rem para leyenda, resúmenes de paso, tooltips, fichas.
- **Data** (IBM Plex Mono, 0.875rem): métricas, identificadores y cifras tabulares.
- **Label** (IBM Plex Sans, 0.75rem): claves, encabezados de tabla y procedencia; conservar su texto legible además del color.

### Named Rules
**The Operational Scale Rule.** En mesa, administración y proyectos, la escala responde a lectura y densidad de tarea; se permiten tamaños responsivos de portada y títulos editoriales cuando conservan legibilidad, zoom y jerarquía.

**The No Caps Rule.** Los rótulos funcionales usan caja oración y IBM Plex Sans; las mayúsculas sostenidas se reservan al wordmark REMUS.

## Layout

La navegación pública usa una cabecera compacta con el lockup Remus y rutas de Proyectos/Administración. Proyectos presenta estudios y acciones de crear, abrir, editar o eliminar; conserva el mismo shell y una salida clara cuando no hay proyectos o falla la conexión. Administración organiza tareas operativas por secciones. El contenido principal tiene un destino de salto accesible por teclado.

La portada presenta el flujo con un plano de red interactivo. El titular «No planifiques a ciegas. Prueba Remus.» y la acción «Validar un proyecto» abren el recorrido. La misma red conecta cuatro pasos: Definir la intervención, Comparar bajo la misma demanda, Rastrear posibles efectos en otros tramos y Decidir con el costo del atraso y evidencia. La geometría es esquemática. Toda cifra del estudio conserva su procedencia y el plano de portada carece de métricas. Los pilotos aparecen al final como enlaces a estudios completos.

El plano usa Three.js para representar una red esquemática en perspectiva. Se carga de forma diferida y actualiza la escena al elegir un paso o al cambiar sus dimensiones. [Three.js, renderizado bajo demanda](https://threejs.org/manual/pages/rendering-on-demand.html). La versión SVG mantiene disponible el esquema cuando WebGL no está disponible. Conservar texto legible, acciones accesibles por teclado y estados comprensibles con el color desactivado. Desactivar las transiciones no esenciales cuando la persona pide movimiento reducido. [W3C, técnica C39](https://www.w3.org/WAI/WCAG22/Techniques/css/C39).

La mesa ocupa el viewport: barra superior con marca, nombre de proyecto, navegación y menú de exportación de informe HTML/Markdown; panel de intervención, escenario de mapas y panel de respuesta. En pantallas estrechas, el mapa permanece primero y la hoja de tarea/respuesta cambia mediante pestañas Probar/Resultado. Los paneles admiten redimensionado y scroll interno para mantener disponibles comparación, reproducción y evidencia. Mantener visibles las leyendas y procedencias junto a sus datos (`frontend/src/presentation/workspace/Workspace.tsx`).

## Mesa de trabajo

La distribución operativa vigente es mapa al centro, intervención a la izquierda y respuesta a la derecha; la portada y la lista de proyectos usan el shell público.

- **Una sola superficie, 100dvh, sin scroll de página.** Barra superior con marca, proyecto seleccionado, enlaces de navegación y menú Exportar informe (HTML/MD). Desde 1024px: Intervención (izq.) · Escenario (centro, mapas Base | Propuesta + reproductor) · Resultados (der.). Los paneles hacen scroll interno y pueden redimensionarse.
- **Bajo 1024px:** mapa arriba (58dvh) y hoja con pestañas «Probar» | «Resultado» (no modal). Al llegar la respuesta se muestra «Resultado». Barra superior en dos filas (caso con nombre visible; exportar abajo).
- **Panel Tarea:** «¿Qué quieres probar?» (texto IA primero, sugerencias, adjuntar PDF, borrador «Borrador, no aprobado» con procedencia y confirmación humana) y luego «o usa la propuesta del caso». Un solo botón primario por estado.
- **Panel Respuesta, en orden de recorrido:** veredicto en una frase (1rem/600, color de alerta si no es favorable; no es hero), cifras clave, balance de viajes (2 `role=status`), dónde se forma la fila, horas-persona y pestañas Detalle · Costo del atraso · Fuentes públicas.
- **Cromo del escenario:** título y controles de comparación/layers, mapas al máximo alto, reproductor inferior y leyenda; las fuentes permanecen disponibles con su procedencia y vínculo.
- **Reglas nuevas:** divisiones por filetes de 1px, sin tarjetas anidadas, sin títulos grandes por sección (etiquetas de 0.9375rem/600), un badge de procedencia por grupo de cifras (no por fila), lenguaje simple (Sin cambio / Con cambio, «minutos extra en total», «pérdida estimada hoy»; HelpTip solo para horas-persona y balance).
- Carpeta de código: `frontend/src/presentation/workspace/`.

## Elevation & Depth

Sistema plano: la profundidad se dibuja con filetes, no con sombras. La lámina es el único nivel (filete `border` de 1px); los mapas llevan marco de tinta `ink/70` y la viñeta `ink/60`. Las sombras aparecen solo en lo que flota o en el estado seleccionado.

### Shadow Vocabulary
- **Pestaña presionada** (`box-shadow: 0 1px 2px rgba(0, 0, 0, 0.35)`): opción activa del control segmentado.
- **Flotante** (`box-shadow: 0 8px 24px rgba(0, 0, 0, 0.48)`): popups de MapLibre.

### Named Rules
**The Single Sheet Rule.** Un solo nivel de elevación: la lámina. Nunca tarjetas dentro de tarjetas; dentro de la lámina se separa con filetes, fondos hundidos o bordes punteados.

## Shapes

Paneles con radio 12px y controles con 6px; chips conservan esquinas menores y badges de procedencia usan píldora. Los íconos funcionales mantienen una línea consistente. El isotipo es el Acueducto Gemelo: usar `RemusMark`/`RemusLockup` sin alterar su geometría ni sustituirlo por otro símbolo.

## Components

### Buttons
Una sola forma de botón en toda la app, firme y sobria.
- **Shape:** esquinas de control (6px), alto mínimo 2.25rem, IBM Plex Sans 600 a 0.9375rem.
- **Primary:** verdigrís Karp con tinta de alto contraste; una sola por zona: la acción principal de esa tarea.
- **Secondary:** film con filete marcado; hover a `surface-hover` y borde `ink-subtle`.
- **Ghost:** transparente, `ink-muted`; para cerrar avisos y acciones terciarias.
- **Small:** 1.75rem, 0.8125rem; acciones de pasos no activos.
- **Hover / Focus:** transiciones desde `--motion-fast` y `--ease-standard`; anillo de foco visible de 2px en el acento. Deshabilitado a opacidad 0.45; `aria-busy` muestra cursor de progreso. La exportación ofrece HTML o Markdown en un menú.

### Chips (control segmentado y capas)
- **Segmentado:** canal hundido con filete y padding 2px; opciones `ink-muted` en 500; la seleccionada (`aria-pressed`/`aria-selected`) sube a film, `ink`, 600 y sombra de pestaña. Usado para vista, escenario visible y carga.
- **Toggles de capa:** etiquetas-checkbox de 4px; encendida `accent-soft` con borde `accent/50`; no disponible con texto `ink-subtle` y motivo en línea (en rojo si es error).

### Cards / Containers (la lámina)
- **Corner Style:** 6px.
- **Background:** `surface-elevated` con filete `border` de 1px.
- **Encabezado:** «Lámina n» en `ink-subtle` + título en headline; pista a la derecha; banda de curvas de nivel sepia (al 50 %, desvanecida hacia la izquierda) detrás de la mitad derecha.
- **Internal Padding:** 16px / 20px.

### Inputs / Fields
- **Style:** `.field`: film, filete marcado, 4px; hover a borde `ink-subtle`. Range y checkbox toman `accent-color`.
- **Focus:** anillo global de 2px en verdigrís Karp.

### Navigation (recorrido)
Stepper vertical de 5 láminas en una lámina sticky. Cada paso: círculo numerado de 28px (pendiente: filete marcado y `ink-muted`; activo: borde y número en azul; hecho: relleno verde con check), título, estado «pendiente / siguiente / hecho» en label 2xs, resumen de 0.8125rem y su acción: primaria a ancho completo en el paso activo, secundaria pequeña en el resto. El paso activo lleva fondo `accent-soft` y `aria-current="step"`. Un filete vertical de 1px une los círculos en escritorio. No bloquea: todas las láminas quedan accesibles.

### Riel Δ (signature)
Columna entre los mapas gemelos con las diferencias Propuesta − Base: carga, demora total, horas-persona, viajes completados, colas trasladadas y «mismos viajes». Celdas de film separadas por `gap-px` sobre filete; clave en label 0.75rem `ink-subtle`, valor en title 1.0625rem, verde si favorece y rojo si no. Sin simulación: caja punteada con «Δ».

### Marco de coordenadas (signature)
Cada mapa tiene una regla superior de 16px con marcas de longitud (DMS) y marcas de latitud en el borde exterior (izquierda en Base, derecha en Propuesta), recalculadas en cada `move`/`resize` de MapLibre. Marca: label 0.6875rem; tic de 1px × 5–6px en tinta `ink`; las de latitud llevan fondo film al 84 % y radio 2px para leerse sobre el mapa.

### Convenciones (leyenda)
Cuadro permanente bajo los mapas (nunca encima: no tapa el mapa a 1280×720), fondo hundido, filete, 4px, texto 0.8125rem. Rótulo «Convenciones» en label 600 y muestras de cada marca del mapa con los mismos colores de estado del mapa; la muestra de derrame pulsa con el mapa.

### Viñeta (cajetín)
`<dl>` en grilla de celdas `gap-px` sobre `border-strong`, borde `ink/60`, 4px: Caso, Carga, Propuesta, Mismos viajes (verde/rojo), Procedencia de las cifras (los cuatro badges, enfocables) y fecha + «Sigue: lámina n de 5». Clave label 0.75rem `ink-subtle`; valor label 600 truncado.

### Badges de procedencia
Píldora con borde y texto del color de procedencia, IBM Plex Sans y rótulo visible: observado, publicado, estimado o supuesto. Un marcador acompaña el texto; el estado nunca depende solo del color.

### Tablas técnicas
`.data-table`: 0.875rem, celdas 8px 12px; encabezado IBM Plex Sans 600 a 0.8125rem `ink-muted` sobre filete marcado; filas separadas por filete `border`; cifras a la derecha sin corte (`.num`). La tabla de colas comparte códigos T1…Tn y el resaltado de tramo gemelo con ambos mapas.

### Tramo gemelo (interacción)
Al pasar el cursor por un tramo (en cualquiera de los mapas o en la tabla), ese tramo queda a plena tinta con casing `#1f2937` ensanchado y el resto baja a opacidad 0.3 en ambos mapas.

### Estados vacíos
Lámina 1 sin caso: relieve isométrico pre-renderizado (`assets/relief.svg`, three.js con semilla, genérico, no específico del caso) usado como máscara en `ink-subtle`; pulsa mientras carga. Notas vacías: caja punteada con campo de curvas de nivel al 55 % y el texto sobre film al 92 %. Los SVG se regeneran con `node frontend/scripts/render-relief.mjs` (semillas 20240611 / 770213).

### Movimiento
- **Motion:** `--motion-fast/base/slow` y `--ease-standard` gobiernan cambios de estado y paneles. El movimiento no comunica un estado vial por sí solo.
- **Reduced motion:** `prefers-reduced-motion: reduce` lleva los tres tiempos a `0ms`; conservar el contenido y resultado de cada interacción. [MDN documenta la media feature y la preferencia del sistema](https://developer.mozilla.org/en-US/docs/Web/CSS/Reference/At-rules/@media/prefers-reduced-motion); [Apple HIG pide adaptar la interfaz a las preferencias de accesibilidad](https://developer.apple.com/design/human-interface-guidelines/accessibility).

## Do's and Don'ts

### Do:
- **Do** cambiar la marca editando solo los tokens de `:root` D5 y `:root[data-theme="light"]` en `frontend/src/index.css`; seguir [el manual de marca Remus](docs/decisiones/manual-marca.md).
- **Do** leer colores de gráficos SVG con `token("--…", fallback)` para que sigan a la marca.
- **Do** mantener una sola acción primaria por zona: la de la lámina activa.
- **Do** separar dentro de la lámina con filetes de 1px, fondos hundidos o bordes punteados.
- **Do** etiquetar toda cifra con su badge de procedencia (observado / publicado / estimado / supuesto).
- **Do** mantener cifras tabulares y alineadas a la derecha en tablas.
- **Do** actualizar mapa y «Convenciones» juntos cuando cambie una codificación de estado.

### Don't:
- **Don't** convertir la app en una grilla de tarjetas KPI ni en una sala de control oscura por defecto.
- **Don't** anidar tarjetas ni agregar sombras a superficies en reposo.
- **Don't** usar el rojo de cota para énfasis o decoración: es derrame y alerta.
- **Don't** re-tematizar los colores de pintura del mapa con la marca: son codificaciones de estado, no tokens.
- **Don't** cambiar el significado de los colores de procedencia; solo su tono.
- **Don't** poner rótulos funcionales en mayúsculas sostenidas ni bloquear escalas responsivas de portada. En la portada, medir LCP antes de agregar recursos críticos ([web.dev: Optimize LCP](https://web.dev/articles/optimize-lcp)).
- **Don't** aplicar curvas de nivel a la portada ni atribuir al plano ilustrativo resultados de un estudio.
- **Don't** colocar la leyenda encima del mapa.

---
name: DigitalTwinHIF
description: Gemelo digital Base vs Propuesta con los mismos viajes, dibujado como una lámina de levantamiento.
colors:
  surface: "oklch(0.975 0.005 220)"
  surface-elevated: "oklch(0.995 0.002 220)"
  surface-sunken: "oklch(0.952 0.008 222)"
  surface-hover: "oklch(0.93 0.012 225)"
  ink: "oklch(0.25 0.03 258)"
  ink-muted: "oklch(0.41 0.028 258)"
  ink-subtle: "oklch(0.49 0.022 258)"
  border: "oklch(0.87 0.012 235)"
  border-strong: "oklch(0.73 0.02 245)"
  accent: "oklch(0.47 0.15 260)"
  accent-hover: "oklch(0.41 0.15 260)"
  accent-ink: "oklch(0.99 0 0)"
  accent-soft: "oklch(0.94 0.03 258)"
  positive: "oklch(0.47 0.11 155)"
  positive-soft: "oklch(0.955 0.035 155)"
  negative: "oklch(0.51 0.19 27)"
  negative-soft: "oklch(0.955 0.03 25)"
  warning: "oklch(0.5 0.11 70)"
  warning-soft: "oklch(0.955 0.045 85)"
  contour: "oklch(0.62 0.07 62)"
  status-observado: "oklch(0.46 0.11 155)"
  status-publicado: "oklch(0.47 0.13 250)"
  status-estimado: "oklch(0.5 0.11 70)"
  status-supuesto: "oklch(0.49 0.15 310)"
  chart-base: "oklch(0.62 0.02 250)"
  chart-grid: "oklch(0.9 0.01 235)"
typography:
  display:
    fontFamily: "Barlow, ui-sans-serif, system-ui, Segoe UI, Roboto, Arial, sans-serif"
    fontSize: "1.375rem"
    fontWeight: 600
    lineHeight: 1.375
    fontFeature: "tnum"
  headline:
    fontFamily: "Barlow Semi Condensed, Barlow, ui-sans-serif, system-ui, sans-serif"
    fontSize: "1.25rem"
    fontWeight: 600
    lineHeight: 1.2
    letterSpacing: "-0.012em"
  title:
    fontFamily: "Barlow Semi Condensed, Barlow, ui-sans-serif, system-ui, sans-serif"
    fontSize: "1.0625rem"
    fontWeight: 600
    lineHeight: 1.375
    fontFeature: "tnum"
  body:
    fontFamily: "Barlow, ui-sans-serif, system-ui, Segoe UI, Roboto, Arial, sans-serif"
    fontSize: "0.9375rem"
    fontWeight: 400
    lineHeight: 1.5
    fontFeature: "tnum"
  body-sm:
    fontFamily: "Barlow, ui-sans-serif, system-ui, Segoe UI, Roboto, Arial, sans-serif"
    fontSize: "0.8125rem"
    fontWeight: 400
    lineHeight: 1.375
    fontFeature: "tnum"
  label:
    fontFamily: "Barlow Semi Condensed, Barlow, ui-sans-serif, system-ui, sans-serif"
    fontSize: "0.75rem"
    fontWeight: 500
    lineHeight: 1.25
    letterSpacing: "0.005em"
  label-2xs:
    fontFamily: "Barlow Semi Condensed, Barlow, ui-sans-serif, system-ui, sans-serif"
    fontSize: "0.6875rem"
    fontWeight: 500
    lineHeight: 1
    letterSpacing: "0.005em"
rounded:
  hairline: "2px"
  chip: "3px"
  control: "4px"
  panel: "6px"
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

# Design System: DigitalTwinHIF

## Overview

**Creative North Star: "Lámina de levantamiento"**

La app es una lámina de levantamiento topográfico, no una grilla de tarjetas SaaS ni una sala de control oscura. Los mapas gemelos (Base | Propuesta) son el dibujo; todo lo demás es el aparato de la lámina: marco con marcas de coordenadas, cuadro de convenciones, viñeta (cajetín) y numeración «Lámina n» que sigue la secuencia real del recorrido (Caso → Propuesta → Veredicto → Costo del atraso → Evidencia y brief). El mapa domina el campo; el aparato queda quieto, en filetes de 1px y tinta grafito.

El material es film de dibujo frío (no crema), tinta grafito, un único azul de plano para acción y selección, rojo de cota reservado a derrame y alerta, y curvas de nivel sepia como única textura. La densidad es de herramienta de operación: escala tipográfica fija, cifras tabulares, tablas con filetes horizontales. Tema claro por defecto (oficina con luz de día, a veces proyector 1280×720); existe un preset oscuro de ejemplo activable con `data-theme="dark"`.

La marca está pendiente: el manual de marca de Rodolfo aún no llega. Toda la identidad cromática y tipográfica vive en el bloque `:root` (y su preset oscuro) de `frontend/src/index.css`; los componentes leen esas variables vía utilidades Tailwind (`bg-surface`, `text-ink`, `border-line`…) o `var(--…)`, y los gráficos SVG vía `token()` de `presentation/ui/token.ts`.

**Key Characteristics:**
- Mapas gemelos con riel Δ central; el resto es aparato de lámina.
- Un solo nivel de elevación: la lámina con filete de 1px, nunca tarjetas anidadas.
- Barlow + Barlow Semi Condensed (linaje de señalética vial), cifras tabulares en todo el cuerpo.
- Azul de plano como única voz de acción; rojo solo para derrame/alerta.
- Curvas de nivel pre-renderizadas (three.js, con semilla) como única textura.
- Movimiento autoral único: la línea de plóter mientras se simula.

## Colors

Papel frío casi acromático, tinta grafito azulada y un azul de plano saturado; los colores semánticos son tintas de cota, no decoración.

### Primary
- **Azul de plano** (`accent`): botón primario, paso activo del recorrido, capas encendidas, foco (`--focus`), enlaces, caret, `accent-color` de range/checkbox y punto de estación de la marca. Hover baja a **Azul de plano profundo** (`accent-hover`). **Velo azul** (`accent-soft`) marca la selección suave: paso activo, capa encendida, `::selection`. Texto sobre azul: **Blanco de film** (`accent-ink`).

### Secondary
- **Rojo de cota** (`negative`, fondo `negative-soft`): derrame, traslado de fila, propuesta rechazada, «no cuadra», deltas desfavorables y el titular del veredicto cuando es malo.
- **Verde de conforme** (`positive`, fondo `positive-soft`): pasos hechos, «cuadra», deltas favorables.
- **Ocre de advertencia** (`warning`, fondo `warning-soft`): avisos no bloqueantes (p. ej. carga sin línea de tiempo) y serie de referencia en gráficos.

### Tertiary
- **Sepia de curva de nivel** (`contour`): única textura; se aplica como color de fondo enmascarado por `assets/contours.svg` (banda en el encabezado de cada lámina, campo en notas vacías) y nada más.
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
**The One Root Rule.** Los cambios de marca se hacen SOLO en el bloque `:root` (o el preset oscuro) de `frontend/src/index.css`. Ningún componente define colores de marca propios.

**The Survey Red Rule.** El rojo de cota significa derrame, traslado de fila o rechazo. No se usa para énfasis, decoración ni CTA.

**The State Paint Rule.** Los colores pintados dentro de MapLibre y sus muestras en «Convenciones» (verde→ámbar→rojo de ocupación `#22c55e/#f59e0b/#dc2626`, halo de derrame `#ef4444`, cola exterior `#a855f7/#7e22ce`, cruce blanco con trazo `#1f2937`, PC207 `#f97316`, paraderos `#2563eb`, recorrido Red con su color oficial o `#ca8a04`, censo `#0369a1`, edificios/vías slate, fondo offline `#eceff2`) son **codificaciones de estado vial, no tokens de marca**. No se re-tematizan con la marca y deben coincidir siempre con la leyenda.

## Typography

**Display Font:** Barlow (fallback ui-sans-serif, system-ui, Segoe UI, Roboto, Arial)
**Body Font:** Barlow
**Label Font:** Barlow Semi Condensed (fallback Barlow)

**Character:** Tipografía de señalética vial: Barlow para texto y cifras, su corte semicondensado para rótulos técnicos. Autoalojadas con `@fontsource` (400/500/600 y 500/600) para funcionar offline. `font-variant-numeric: tabular-nums` en todo el `body`: cifras alineadas en tablas, deltas y coordenadas.

### Hierarchy
- **Display** (600, 1.375rem, leading-snug): titular del veredicto (Lámina 3) y rango VPN (Lámina 4). Ink si es favorable, negative si no.
- **Headline** (Semi Condensed 600, 1.25rem, 1.2): título de lámina «Lámina n · Título»; el número va en 500 y `ink-subtle`.
- **Title** (Semi Condensed 600, 1.0625rem): marca en el header, valores del riel Δ; 0.9375rem para títulos de mapa y «Recorrido».
- **Body** (400, 0.9375rem, 1.5): texto base; 0.875rem en tablas; 0.8125rem para leyenda, resúmenes de paso, tooltips, fichas.
- **Label** (Semi Condensed 500, 0.75rem): claves de viñeta y riel Δ, encabezados de tabla (0.8125rem).
- **Label 2xs** (Semi Condensed 500–600, 0.6875rem, line-height 1): marcas de coordenadas, badges de procedencia, estado de paso. 0.625rem solo para la escala 0/50/100 % de la leyenda.

### Named Rules
**The Fixed Scale Rule.** Escala fija de pasos ~1.15–1.2 (operar ≠ persuadir); sin `clamp()` fluido ni tamaños héroe.

**The No Caps Rule.** Los rótulos (`.label`) nunca van en mayúsculas sostenidas; el rótulo técnico se marca con el corte semicondensado, no con versalitas ni tracking.

## Layout

Contenedor centrado de `max-width: 110rem` con padding 16px (24px desde `sm`). Desde `lg` (1024px): grilla `minmax(0,1fr) 18.5rem`; las láminas a la izquierda y el recorrido en columna derecha sticky bajo el header (`top: header-h + 1rem`, `--header-h: 3.5rem`). Bajo `lg` el recorrido pasa arriba como fila horizontal con scroll-snap que centra el paso activo. Separación entre láminas 20px; cuerpo de lámina 16px / 20px desde `sm`.

En la Lámina 1 los mapas van `Base | riel Δ (7.5rem) | Propuesta` desde `sm`; en modo «Alternar» o pantalla angosta todo va en una columna y el riel Δ se acuesta. Bajo los mapas: línea de tiempo, convenciones, viñeta y ficha de paraderos, en ese orden (nunca encima del mapa). La viñeta y el riel Δ usan container queries (`@[14rem]`, `@[36rem]`, `@[40rem]`, `@[62rem]`) para pasar de 1–2 a 3 y 6 columnas. Grillas de celdas con `gap-px` sobre fondo de filete simulan el cajetín dibujado. Prosa limitada a 46–78ch.

## Mesa de trabajo (v3, vigente)

Reemplaza el layout de «láminas apiladas + recorrido». Donde las secciones antiguas mencionen láminas, riel Δ, viñeta o stepper, rige esto.

- **Una sola superficie, 100dvh, sin scroll de página.** Barra superior de 3rem (marca, único `<select>` de caso, Exportar Executive Brief | .md). Desde 1024px: Tarea (izq., 20rem; 22rem desde 1440) · Escenario (centro, mapas Base | Propuesta + reproductor) · Respuesta (der., 22rem; 24rem desde 1440). Los paneles hacen scroll interno.
- **Bajo 1024px:** mapa arriba (58dvh) y hoja con pestañas «Probar» | «Resultado» (no modal). Al llegar la respuesta se muestra «Resultado». Barra superior en dos filas (caso con nombre visible; exportar abajo).
- **Panel Tarea:** «¿Qué quieres probar?» (texto IA primero, sugerencias, adjuntar PDF, borrador «Borrador, no aprobado» con procedencia y confirmación humana) y luego «o usa la propuesta del caso». Un solo botón primario por estado.
- **Panel Respuesta, en orden de recorrido:** veredicto en una frase (1rem/600, color de alerta si no es favorable; no es hero), cifras clave, balance de viajes (2 `role=status`), dónde se forma la fila, horas-persona y pestañas Detalle · Costo del atraso · Fuentes públicas.
- **Cromo del escenario mínimo:** título de una línea, una fila con Lado a lado/Alternar y «Capas» (popover cerrado), mapas al máximo alto, reproductor inferior, leyenda y fuentes plegadas. La nota «Proyección del modelo (supuesto)» aparece una vez, no por mapa.
- **Reglas nuevas:** divisiones por filetes de 1px, sin tarjetas anidadas, sin títulos grandes por sección (etiquetas de 0.9375rem/600), un badge de procedencia por grupo de cifras (no por fila), lenguaje simple (Sin cambio / Con cambio, «minutos extra en total», «pérdida estimada hoy»; HelpTip solo para horas-persona y balance).
- Carpeta de código: `frontend/src/presentation/workspace/`.

## Elevation & Depth

Sistema plano: la profundidad se dibuja con filetes, no con sombras. La lámina es el único nivel (filete `border` de 1px); los mapas llevan marco de tinta `ink/70` y la viñeta `ink/60`. Las sombras aparecen solo en lo que flota o en el estado seleccionado.

### Shadow Vocabulary
- **Pestaña presionada** (`box-shadow: 0 1px 2px oklch(0.25 0.03 258 / 0.14)`): opción activa del control segmentado.
- **Flotante** (`box-shadow: 0 6px 18px oklch(0.25 0.03 258 / 0.18)`): tooltips (`HelpTip`) y popups de MapLibre.

### Named Rules
**The Single Sheet Rule.** Un solo nivel de elevación: la lámina. Nunca tarjetas dentro de tarjetas; dentro de la lámina se separa con filetes, fondos hundidos o bordes punteados.

## Shapes

Esquinas casi rectas de lámina: 6px para láminas (`--radius`), 4px para controles, leyenda, viñeta y avisos (`--radius-sm`), 3px para opciones del segmentado y chips de recorrido, 2px para marcas de coordenadas y el anillo de foco. Píldora completa solo para badges de procedencia, círculos numerados del recorrido y botones de ayuda. Filetes de 1px como de plóter; borde punteado (`border-dashed border-line-strong`) para estados vacíos y el riel Δ sin simular. Íconos dibujados a mano en un solo trazo de 1.6px con puntas redondeadas; la marca es un vértice geodésico (triángulo con punto de estación en azul de plano).

## Components

### Buttons
Una sola forma de botón en toda la app, firme y sobria.
- **Shape:** esquinas de control (4px), alto mínimo 2.25rem, Semi Condensed 600 a 0.9375rem.
- **Primary:** azul de plano con texto blanco de film; una sola por zona: la acción de la lámina activa del recorrido.
- **Secondary:** film con filete marcado; hover a `surface-hover` y borde `ink-subtle`.
- **Ghost:** transparente, `ink-muted`; para cerrar avisos y acciones terciarias.
- **Small:** 1.75rem, 0.8125rem; acciones de pasos no activos.
- **Hover / Focus:** transición 160ms `cubic-bezier(0.2, 0.8, 0.2, 1)` de fondo, borde y color; foco global `2px solid accent` con offset 2px. Deshabilitado a opacidad 0.45; `aria-busy` muestra cursor de progreso. El export del brief es un botón partido (HTML | .md) con esquinas internas a 0.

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
- **Focus:** anillo global de 2px en azul de plano.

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
Píldora con borde del color de estado al 40 %, fondo al 8 %, texto del color de estado, Semi Condensed 600 a 0.6875rem y punto de 6px en `currentColor`. Valores: observado, publicado, estimado, supuesto. Tooltip explicativo; enfocables en la viñeta.

### Tablas técnicas
`.data-table`: 0.875rem, celdas 8px 12px; encabezado Semi Condensed 500 a 0.8125rem `ink-muted` sobre filete marcado; filas separadas por filete `border`; cifras a la derecha sin corte (`.num`). La tabla de colas comparte códigos T1…Tn y el resaltado de tramo gemelo con ambos mapas.

### Tramo gemelo (interacción)
Al pasar el cursor por un tramo (en cualquiera de los mapas o en la tabla), ese tramo queda a plena tinta con casing `#1f2937` ensanchado y el resto baja a opacidad 0.3 en ambos mapas.

### Estados vacíos
Lámina 1 sin caso: relieve isométrico pre-renderizado (`assets/relief.svg`, three.js con semilla, genérico, no específico del caso) usado como máscara en `ink-subtle`; pulsa mientras carga. Notas vacías: caja punteada con campo de curvas de nivel al 55 % y el texto sobre film al 92 %. Los SVG se regeneran con `node frontend/scripts/render-relief.mjs` (semillas 20240611 / 770213).

### Movimiento
- **Línea de plóter:** mientras se simula, un barrido lineal de azul de plano (35 % de ancho, 1.1s `cubic-bezier(0.45, 0, 0.2, 1)`, infinito) recorre el riel Δ. Es el único movimiento autoral.
- **Pulso de leyenda:** la muestra de derrame alterna opacidad 1→0.3 en 1s con `steps(2)`, imitando el halo del mapa.
- **Reduced motion:** con `prefers-reduced-motion: reduce` todas las transiciones y animaciones se reducen a 0.01ms y una iteración; la leyenda queda quieta.

## Do's and Don'ts

### Do:
- **Do** cambiar la marca editando solo `:root` (y el preset oscuro) de `frontend/src/index.css`; el manual de Rodolfo está pendiente.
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
- **Don't** poner rótulos en mayúsculas sostenidas ni usar tamaños fluidos de héroe.
- **Don't** añadir texturas distintas de las curvas de nivel ni animaciones decorativas además de la línea de plóter.
- **Don't** colocar la leyenda encima del mapa.

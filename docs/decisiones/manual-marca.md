# Manual de marca Remus

Versión 1.0 · Basado en los activos del branch `rodoxio` (`995533c`, isotipo Acueducto Gemelo y tokens D5). Este documento describe la identidad digital del producto; no equivale a una búsqueda de disponibilidad ni a un registro marcario.

## Esencia

**Remus, impulsado por Karp** es un gemelo digital de movilidad que ayuda a comparar intervenciones con la misma demanda y a entender sus efectos sobre toda la red. Remus es la plataforma y la marca visible; **Karp** es el motor interno de optimización/simulación. La marca debe transmitir rigor, claridad operacional y visión de red, sin prometer resultados no medidos.

### Mensaje

- **Nombre:** REMUS (wordmark en mayúsculas en la interfaz).
- **Descriptor:** Gemelo digital de movilidad.
- **Firma:** Remus, impulsado por Karp. En contextos compactos: **REMUS · Powered by Karp**.
- **Promesa:** comparar escenarios de movilidad con demanda equivalente y mostrar demoras, colas, viajes completados y pendientes.
- **Tono:** preciso, sobrio, directo y transparente sobre evidencia e incertidumbre.

Evitar superlativos, afirmar que una propuesta está aprobada o presentar estimaciones como observaciones. Distinguir siempre **observado, publicado, estimado y supuesto**.

## Símbolo y firma

El isotipo **Acueducto Gemelo** representa dos arcos/canales paralelos que se cruzan: infraestructura conectada y alternativas comparables. El arco en color de acento identifica a Karp dentro del símbolo. No separar los trazos ni reconstruirlos manualmente: usar `RemusMark` y `KarpArch` de `frontend/src/components/brand/RemusMark.tsx`.

- `RemusMark`: símbolo independiente. `tone="dark"` para fondo oscuro, `tone="light"` para fondo claro y `tone="mono"` para reproducción monocroma.
- `RemusLockup`: símbolo más wordmark REMUS; uso preferido en la barra de navegación.
- `KarpArch`: sello de apoyo para la acción de optimización o la firma Powered by Karp.
- Conservar proporciones y espacio de seguridad mínimo igual al grosor visual de un arco alrededor del conjunto.
- No estirar, rotar, añadir sombras/contornos, cambiar el cruce, recolorear cada arco arbitrariamente ni colocar sobre fondos que impidan distinguirlo.
- En tamaños pequeños priorizar el isotipo; no usar la firma completa si REMUS deja de ser legible.

## Color

Tokens canónicos en `frontend/src/index.css`; los componentes deben consumir tokens semánticos, no duplicar hexadecimales.

| Uso | Token | Oscuro D5 | Claro |
|---|---|---:|---:|
| Fondo | `--surface` / `--remus-bg` | `#09090B` | `#FFFFFF` |
| Panel | `--surface-elevated` | `#141418` | `#F7F4EF` |
| Texto principal | `--ink` / `--remus-text` | `#F7F4EF` | `#09090B` |
| Texto secundario | `--ink-muted` | `#94A3B8` | `#475569` |
| Acento Karp | `--accent` / `--karp-accent` | `#2DD4BF` | `#0F766E` |
| Borde | `--border` | `#27272A` | `#E2E8F0` |

El tema oscuro es el preset de producto. El tema claro es un preset documentado, activable con `data-theme="light"`. El turquesa señala acción, selección o foco; no sustituye los colores de estado. En gráficas, acompañar el color con etiquetas, leyendas y unidades.

### Procedencia y estado

Los colores no cambian el significado editorial: observado (`--status-observado`), publicado (`--status-publicado`), estimado (`--status-estimado`) y supuesto (`--status-supuesto`). Mantener texto visible junto al color para que el dato no dependa solo de percepción cromática.

### Tráfico

Usar los tokens de tráfico existentes: libre, medio, derrame, externo y detención. Mantenerlos diferenciables del acento Karp; mostrar leyenda y no inferir que un color significa una medición real si la capa es simulada.

## Tipografía y composición

- **Outfit 500/700:** wordmark y títulos de marca.
- **IBM Plex Sans 400/600:** interfaz, lectura y controles.
- **IBM Plex Mono 500/600:** cifras técnicas, identificadores y datos tabulares.
- Alternativas de sistema ya declaradas en CSS para disponibilidad sin red.
- Usar cifras tabulares para comparar métricas; conservar unidades, signo y contexto de cada delta.
- Paneles con radio `12px`, controles `6px`; bordes discretos y jerarquía por espacio, peso y contraste.

### Escala tipográfica de interfaz

Aprobada el 2026-12-06 (auditoría del panel lateral). Cuatro roles, como utilidades en `frontend/src/index.css`; no usar tamaños arbitrarios (`text-[…]`) en `presentation/`.

| Utilidad | Tamaño / peso | Uso |
|---|---|---|
| `text-title` | 15 px · 600 · Plex Sans | título de sección o tarjeta |
| `text-body` | 13 px · 400 | texto de lectura, campos, botones |
| `text-meta` | 12 px · 400 | ayuda, procedencia, unidades, metadatos |
| `text-micro` | 11 px · 600 | solo insignias y etiquetas de estado |

Títulos de página y marca usan Outfit (`font-display`) fuera de esta escala. Las cifras técnicas usan Plex Mono con el tamaño del rol que acompañan.
- Un botón primario por contexto; secundario y fantasma para acciones de menor énfasis. El acento se reserva para acciones importantes.

## Voz y contenidos

Escribir en español claro y orientado a decisiones. Preferir verbos concretos: comparar, medir, revisar, consultar. Nombrar periodo, ámbito, unidad y procedencia cuando se presente una cifra. En interfaz, distinguir los datos de entrada, los resultados simulados y la evidencia publicada. Para IA, hablar de **borrador** hasta que exista validación humana.

Ejemplos:

- Correcto: «En esta simulación, la demora estimada baja 8 %; se mantienen los mismos viajes solicitados».
- Incorrecto: «La intervención reduce la congestión 8 %» (si solo se ejecutó una simulación).
- Correcto: «Propuesta generada como borrador; revisa y valida antes de aplicarla».

## Iconografía, mapas y movimiento

Usar iconos funcionales, consistentes y acompañados de texto cuando la acción o el estado no sea obvio. En mapas, preservar contraste entre red, propuesta y derrame; incluir leyenda, escala/unidades pertinentes y procedencia de capas. Las animaciones deben comunicar cambio o foco, ser breves y respetar `prefers-reduced-motion`; nunca codificar información solo con pulso o movimiento.

### Tokens de movimiento

Aprobados el 2026-12-06 (auditoría REMUS, hallazgo 12). Definidos en `frontend/src/index.css`:

| Token | Valor | Uso |
|---|---:|---|
| `--motion-fast` | `120ms` | hover, foco, cambios de estado de un control |
| `--motion-base` | `200ms` | apertura/colapso de paneles, aparición de fichas |
| `--motion-slow` | `320ms` | cambios de vista y transiciones de selección entre mapas y detalle |
| `--ease-standard` | `cubic-bezier(0.2, 0, 0, 1)` | curva única para entradas y cambios |

Animar solo `transform` y `opacity`; nunca `width`, `height` ni posición. Con `prefers-reduced-motion: reduce`, los tres tokens valen `0ms` y los pulsos (incluidos los efectos WebGL del mapa) se desactivan.

## Accesibilidad y control de calidad

- Mantener contraste legible en ambos temas y foco visible de teclado.
- No comunicar estados solo por color: añadir etiqueta, forma o patrón.
- Revisar legibilidad del wordmark y del favicon en tamaños reales; los iconos de app deben conservar margen y fondo coherentes.
- Comprobar componentes en tema oscuro y claro antes de incorporar nuevos tokens.
- Si se modifica identidad, actualizar este manual y los tokens/activos en el mismo cambio.

## Activos fuente

- Isotipo y lockup: `frontend/src/components/brand/RemusMark.tsx`.
- Paleta, tipografía y componentes base: `frontend/src/index.css`.
- Favicon, iconos instalables y color de navegador: `frontend/public/favicon.svg`, `frontend/public/favicon.ico`, `frontend/public/apple-touch-icon.png`, `frontend/public/icon-192.png`, `frontend/public/icon-512.png`, `frontend/index.html`.
- Nombre y decisión de marca: [Remus y Karp](nombre-marca.md).

## Excepciones declaradas

Excepciones aceptadas a la regla de tokens semánticos. Cada una debe revisarse si cambian los tokens de `index.css`.

- **Informe HTML exportado** (`frontend/src/application/executiveBrief.ts`): usa hexadecimales fijos porque el archivo es autónomo y debe abrirse sin la hoja de estilos de la app. Los valores deben coincidir con los tokens del tema claro (tabla de color).
- **Colores de mapa** (MapLibre y canvas): MapLibre necesita literales, así que `frontend/src/presentation/map/palette.ts` es el único módulo de `map/` con colores fijos. Los semánticos de tránsito (`--traffic-*`) se leen de las variables CSS con `getComputedStyle`; los tonos de superposición (Basalto, Travertino, paraderos, PC207, cobertura) quedan fijos porque se dibujan sobre teselas OSM y no deben invertirse con el tema.
- **Logotipo «sobre papel»** (`RemusMark` `tone="light"`): Basalto y Verdigris Profundo fijos, independientes del tema.
- **Cifra destacada** (tarjetas de administración, `text-2xl`): único tamaño fuera de los 4 roles, para cifras KPI.
- **Bucles de carga** (`plotter`, `legend-pulse`, `remus-indeterminate`, `remus-shimmer` en `frontend/src/index.css`): usan duraciones propias (1 s a 1,4 s) fuera de la escala de movimiento, por ser animaciones de bucle. Se anulan con `prefers-reduced-motion: reduce`.

# REMUS · Kit de logo para Claude Code + Figma

**Decisión cerrada (6 dic 2026, 03:50):** el símbolo oficial de REMUS es el **Acueducto Gemelo** (concepto 01). No se exploran más conceptos. Esta carpeta tiene todo lo necesario para aplicarlo en el frontend y armar la librería en Figma.

> Hackathon Hack Infra Futuro: la entrega cierra el **domingo 6 dic a las 13:00**. Prioridad 1 = frontend de la demo. Prioridad 2 = Figma. Respeta `REGLAS_AGENTE.md`: avisa antes de tocar `DigitalTwinHIF/`, trabaja en la rama `rodoxio`, coordina con Diego el header y el botón del optimizador, y actualiza `ESTADO.md` al terminar.

---

## 1. Qué es el símbolo

Dos arcos romanos idénticos. Cada arco nace en el centro del otro (radio 12, separación 12): Rómulo y Remo, la ciudad real y su gemelo digital. También se lee como acueducto, paso a desnivel y la **M** central de ReMuS.

- **Arco izquierdo (ciudad real):** Travertino `#F7F4EF` sobre oscuro / Basalto `#09090B` sobre papel.
- **Arco derecho (gemelo digital = Karp):** Verdigris `#2DD4BF` sobre oscuro / Verdigris Profundo `#0F766E` sobre papel.
- El arco gemelo pasa **por encima** del real, con 3 unidades de aire en el cruce.
- El Verdigris toca **solo** el arco gemelo: así se cumple la regla 60/30/10.

### Geometría exacta (grilla 48 × 48, paths rellenos, sin máscaras)

```
ARCO REAL (izq.)  M3.5 40V24A14.5 14.5 0 0 1 20 9.6386A17.5 17.5 0 0 0 15 14.9861A9.5 9.5 0 0 0 8.5 24V40Z
ARCO REAL (der.)  M31 17.5774A14.5 14.5 0 0 1 32.5 24V40H27.5V24A9.5 9.5 0 0 0 26 18.8765A6.5 6.5 0 0 1 31 17.5774Z
ARCO GEMELO       M15.5 40V24A14.5 14.5 0 0 1 44.5 24V40H39.5V24A9.5 9.5 0 0 0 20.5 24V40Z
Caja ajustada     viewBox="3.5 9.5 41 30.5"
Sello Karp        M9.5 40V24A14.5 14.5 0 0 1 38.5 24V40H33.5V24A9.5 9.5 0 0 0 14.5 24V40Z
```

Construcción: centros en (18, 24) y (30, 24), radio 12, trazo 5. Ver `png/construccion/`.
**Favicon de 16 px** se dibuja aparte: trazo 6 y cruce cerrado (el aire de 3 u no sobrevive a ese tamaño). Ya viene listo en `svg/app/remus-favicon-16.svg`.

---

## 2. Contenido del zip

```
REMUS_brand_kit/
├── REMUS_LOGO_HANDOFF.md        ← este archivo
├── preview.png                  ← hoja de contacto con todo
├── svg/
│   ├── isotipo/                 ← 48×48 (con aire) y tight/ (caja exacta)
│   │   remus-isotipo-d5-on-dark · on-light · negro · blanco · travertino
│   ├── lockups/                 ← texto YA convertido a trazos (no dependen de fuentes)
│   │   remus-{horizontal|compacto|divisor|wordmark}-{on-dark|on-light|mono-black|mono-white}.svg
│   ├── karp/                    ← sello Karp (arco gemelo solo)
│   ├── app/                     ← app icon y favicon 16
│   └── construccion/
├── png/                         ← los mismos en PNG (isotipo 512, lockups @2x, app icon 1024/512/192/180, favicons 16/32/48)
├── web/                         ← copiar tal cual a frontend/public/
│   favicon.ico · favicon.svg · apple-touch-icon.png · icon-192.png · icon-512.png
├── code/
│   ├── RemusMark.tsx            ← <RemusMark/>, <RemusLockup/>, <KarpArch/>
│   └── remus-tokens.css         ← tokens D5 + fuentes
├── tokens/remus-tokens.json     ← para Figma Variables
└── fonts/                       ← Outfit Bold, IBM Plex Mono (OFL)
```

---

## 3. Qué lockup va dónde

| Lockup | Archivo | Dónde | Texto del botón del optimizador |
|---|---|---|---|
| **Horizontal** (isotipo + REMUS + POWERED BY KARP) | `remus-horizontal-*` | Portada del pitch, portada del Executive Brief, README | — |
| **Compacto** (isotipo + REMUS) · L6 | `remus-compacto-*` o `<RemusLockup/>` | **Barra superior de la app** | **"Optimizar con Karp"** |
| **Divisor** (REMUS \| POWERED BY / KARP) · L3 | `remus-divisor-*` | Documentos B2B2G, pie del Brief, diapositiva de cierre | "Optimizar cruce" / "Optimizar sin trasladar cola" |
| **Wordmark** (solo REMUS) | `remus-wordmark-*` | Cuando el isotipo ya aparece cerca | — |
| **Isotipo solo** | `remus-isotipo-*` | Favicon, app icon, avatar, loader | — |

**Regla de "Karp" (ya acordada):** nunca repetir "Powered by Karp" y "Optimizar con Karp" en la misma vista. Si el lockup dice *Powered by Karp*, el botón dice *"Optimizar cruce"* o *"Optimizar sin trasladar cola"*.

### Reglas de uso
- **Área de respeto:** alrededor del isotipo, como mínimo el ancho de una pata (1/8 de su alto).
- **Tamaño mínimo:** isotipo 16 px (usar el favicon-16), lockup horizontal 140 px de ancho, lockup compacto 96 px.
- **Fondos:** `on-dark` solo sobre Basalto/Grafito; `on-light` sobre blanco o Travertino; sobre fotos o colores, usar `mono-white` o `mono-black`.
- **No hacer:** cambiar los colores de los arcos entre sí, usar Verdigris en los dos arcos, rotar, deformar, agregar sombras o degradados, ni pintar los arcos con los colores semánticos del mapa (`#10B981`, `#F59E0B`, `#EF4444`, `#A855F7`).

---

## 4. Tarea A · Frontend (PRIORIDAD, ~30 min)

Repo `DigitalTwinHIF/frontend` (React + Vite + TS + MapLibre). Rama `rodoxio`. Avisar a Diego antes de tocar el header.

1. Copiar `web/*` a `frontend/public/`.
2. En `frontend/index.html`, dentro de `<head>`:
   ```html
   <link rel="icon" href="/favicon.ico" sizes="any">
   <link rel="icon" href="/favicon.svg" type="image/svg+xml">
   <link rel="apple-touch-icon" href="/apple-touch-icon.png">
   <meta name="theme-color" content="#09090B">
   <title>REMUS · Powered by Karp</title>
   ```
3. Pegar `code/remus-tokens.css` al inicio de `frontend/src/index.css`. Si ya existen tokens con otros nombres, mapearlos a estos; no duplicar.
4. Copiar `code/RemusMark.tsx` a `frontend/src/components/brand/RemusMark.tsx`.
5. Reemplazar el logo actual del header por `<RemusLockup height={26} />` y usar el botón primario **"Optimizar con Karp"** (máximo 1 botón sólido Verdigris por vista). Opcional: `<KarpArch size={14} />` como ícono del botón o del badge.
6. Verificar a 1280×720 y 1440×900: el isotipo se ve nítido, el header no salta de línea y el contraste del texto es correcto.
7. Commit: `feat(brand): isotipo Acueducto Gemelo + favicon + tokens D5`.

No tocar `backend/`. Correr `pnpm build` para confirmar que compila.

---

## 5. Tarea B · Figma (con el MCP de Figma, ~30–45 min)

Objetivo: un archivo **"REMUS · Brand"** que sirva de librería para el pitch y la ficha.

1. Crear el archivo con 3 páginas: `01 Isotipo`, `02 Lockups`, `03 Aplicaciones`.
2. **Variables / estilos de color** desde `tokens/remus-tokens.json`: colección `REMUS` con modos `Dark` y `Light` (bg, surface, surface-elevated, border, text, muted, karp-accent) y una colección aparte `Traffic` (solo datos).
3. **Estilos de texto:** `Wordmark` (Outfit 700, tracking 4%), `UI/Body` (IBM Plex Sans 400), `UI/Strong` (IBM Plex Sans 600), `Data` (IBM Plex Mono 500, números tabulares).
4. **Componentes** (importar los SVG de `svg/`, no redibujar):
   - `Isotipo` con propiedad `Tone = Dark | Light | Black | White` (desde `svg/isotipo/tight/`).
   - `Lockup` con propiedades `Type = Horizontal | Compacto | Divisor | Wordmark` y `Tone = Dark | Light | Black | White` (desde `svg/lockups/`).
   - `Karp/Sello` y `App icon`.
   - Si al importar los SVG quedan como grupos, aplanar cada arco (Flatten) y nombrar las capas `arco-real` y `arco-gemelo`, para que el color se cambie con variables.
5. Página `01 Isotipo`: frame con la construcción (`svg/construccion/`), zona de respeto y tamaños mínimos (16, 32, 64, 128 px).
6. Página `03 Aplicaciones`: portada del pitch 1920×1080 (fondo Basalto, lockup horizontal, gancho *"No planifiques a ciegas. Prueba Remus."*), header de la app 1280×64 y portada del Executive Brief A4 en modo claro.
7. Devolver el link del archivo y actualizar `ESTADO.md`.

---

## 6. Prompt para pegar en Claude Code

```
Lee REMUS_brand_kit/REMUS_LOGO_HANDOFF.md completo. El logo de REMUS ya está decidido (Acueducto Gemelo);
no propongas otros conceptos ni cambies la geometría ni los colores.
1) Tarea A (frontend) primero, en la rama rodoxio, siguiendo la sección 4 al pie de la letra. Muéstrame el
   diff del header antes de commitear, porque Diego también trabaja ahí.
2) Después, Tarea B (Figma) con el MCP de Figma, siguiendo la sección 5. Importa los SVG del kit, no los redibujes.
Al terminar, actualiza ESTADO.md con lo hecho y lo pendiente. Tenemos menos de 9 horas: prioriza que la demo
se vea bien a 1280×720.
```

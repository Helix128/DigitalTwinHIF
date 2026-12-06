# REMUS · Powered by Karp — Guion Final 3:00, Mercado (TAM/SAM/SOM), Ñuñoa y Apoyo Visual

> Documento maestro de Rodolfo Hidalgo · Track 02 (*Digital Twins para la Movilidad Urbana*, auspiciado por Patagónica) · Hack Infra Futuro (UDD Santiago).
> Regla de rigor: cada cifra distingue si es **observado**, **publicado**, **estimado** o **supuesto**, con fecha, unidad y fuente.

---

## 1. Arquitectura Narrativa (10 láminas · demo como lámina propia · 3:00 min)

| Lámina | Bloque | Tiempo | Objetivo exacto |
|---|---|---|---|
| **01** | **Portada** | `0 s` *(telón)* | Fondo Basalt `#09090B` + isotipo/lockup **REMUS** (Acueducto Gemelo). |
| **02** | **Hook** | `0:00–0:15` | Arreglar una esquina y colapsar la de al lado. Cifras visibles: **50 problemáticas · 20 casos · 3 modelados**. |
| **03** | **Problema (2 caras) + Datos duros** | `0:15–0:40` | **Ciudad:** Hospital Metropolitano + 5 recorridos Red desviados (*publicado*).<br>**Capital/Permisos:** hasta US$35M / >US$50M (*estimado publicado*), 58.000 UF Holanda, y en el SEIM solo **49,9%** cumple plazos (~**85 días** promedio). |
| **04** | **Solución** | `0:40–0:55` | *"El túnel de viento digital del tránsito urbano: certeza antes de construir."* Misma demanda, detección de traslado, **Karp** optimiza sin empeorar calles vecinas. |
| **05** | **Demo en vivo (REMUS · Powered by Karp)** | `0:55–1:55` | **Diego (`25 s`):** misma demanda (`1.680 = 1.680`), capas reales (Censo, OSM, `PC207`) + IA con confirmación.<br>**Rodolfo (`35 s`):** traslado (`20 → 22` / `8 → 24`) → **Karp** (`5.275 → 2.831 veh·min`, `20/22`; Holanda en carga alta `feasible=False`) + VPN (`−102,21` a `−37,16` M USD *estimado*). |
| **06** | **Mercado (`TAM/SAM/SOM`) + Modelo B2B/B2B2G** | `1:55–2:25` | Comprador ampliado: inmobiliarias, consultoras IMIV/EISTU, concesionarias, puertos y desarrolladores de centros comerciales. Tamaño de mercado en Chile (MTT/SEIM, SEA) y cobro (**Piloto pagado** → **SaaS**). |
| **07** | **Construido hoy + Próximos pasos + Plan US$12.000** | `2:25–2:45` | Qué funciona hoy; próximos pasos con salidas de autopista, puertos, puentes, centros comerciales (**El Cortijo**, única mención) y el cruce que Ñuñoa priorizó (`MOV-Dcs-04`); uso de los **US$12.000**. |
| **08** | **Equipo** | `2:45–2:52` | Juan Ignacio Rodríguez · Diego Muñoz · Rodolfo Hidalgo (orden de la lámina, izquierda a derecha). |
| **09** | **Cierre en eco** | `2:52–3:00` | Pregunta retórica conectada al hook. |
| **10** | **Preguntas (Q&A)** | `0 s` *(fija)* | Logo **REMUS** + *"No planifiques a ciegas. Prueba Remus."* + *"¿Preguntas?"* |

> El Lean Canvas **ya no es lámina** del pitch; queda como respaldo de Q&A en la sección 4.

---

## 2. Datos Verificados: Mercado (TAM / SAM / SOM), Ñuñoa y Plan US$12.000

### A. TAM / SAM / SOM · Chile (fuentes públicas + tickets *supuestos*)
*Nota de fuente: `croma:web_search` devolvió error interno en la consulta de hoy; las cifras se verificaron directamente contra reportes de MTT/SEIM (`seim.mtt.gob.cl`, `chileatiende.gob.cl/fichas/100450`, balance SEIM/SOCHITRAN 2° sem. 2025) y SEA (`sea.gob.cl`, cierre 2025).*

- **Base publicada:** en el 2° semestre de 2025 ingresaron **890 proyectos** urbanos al SEIM (**~1.780 proyectos/año** anualizado), ~**63%** IMIV Básicos y ~**37% (~650/año)** IMIV Intermedios/Mayores. Solo **49,9%** cumple los plazos legales (~**85 días** promedio de tramitación). En paralelo, el **SEA 2025** aprobó **79 proyectos inmobiliarios** de gran escala por **US$3.524 millones** (*publicado*).
- **TAM · Chile (universo IMIV / SEIM):** ~**1.780** proyectos urbanos/año × ticket *supuesto* `US$3.000–5.000` → **`US$5,3M – 8,9M / año`** *(estimado)*.
- **SAM · Impacto Medio/Alto (IMIV Intermedios/Mayores + SEIA Inmobiliario):** ~**650** proyectos/año × ticket *supuesto* `US$5.000–8.000` → **`US$3,2M – 5,2M / año`** *(estimado)*.
- **SOM · Año 1 (RM y Gran Concepción):** **10–15** pilotos pagados con inmobiliarias, operadores y consultoras viales × ticket *supuesto* `US$4.000–6.000` → **`US$40.000 – 90.000 Año 1`**, validando el salto a **SaaS recurrente**.

### B. Evidencia verificada de Ñuñoa y Patagónica (`DigitalTwinHIF/docs/evidencia/actores.md`)
- **Ñuñoa — Brecha real de mercado:**
  - El alcalde Sichel declaró interés público en simular cambios de movilidad y espacio público antes de ejecutarlos.
  - La licitación **`5482-101-LR26`** (Acta Concejo 07-10-2026) cubre un gemelo de **seguridad y analítica de video (cámaras/drones)**, **NO** simulación de flujo ni traslado de colas.
  - El **PIIMEP 2025–2035 (Decreto 3033)** prioriza el cruce **`MOV-Dcs-04` (San Eugenio–Grecia–José Domingo Cañas–Matta)** como punto concreto para proponer un piloto de Tránsito/SECPLA con REMUS.
- **Patagónica / El Cortijo (Conchalí):** proyecto reportado de mall abierto (~US$25M, *publicado en Radio Polar*); ya precargado como **Escenario 3** reutilizable.

### C. Plan de uso del premio US$12.000 (horizonte 6 meses)
1. **`US$4.500` (37,5%) · Aforos de terreno y 2–3 pilotos pagados:** levantamiento de giros y programación real con inmobiliarias/consultoras o Ñuñoa (`MOV-Dcs-04`).
2. **`US$4.000` (33,3%) · Producto y calibración:** soporte multi-corredor, ajuste automático con datos observados y reportes B2B2G.
3. **`US$2.000` (16,7%) · Infraestructura y APIs:** hosting productivo, Croma, capas GIS y OCR documental.
4. **`US$1.500` (12,5%) · Salida comercial y licitaciones:** prospección B2B directa en RM/Biobío y preparación de postulación a licitaciones municipales/fondos.

---

## 3. Guion Completo Listo para Ensayar (3:00 min · 180 s · ~155 ppm)

| Tiempo | Lámina | Quién | Guion hablado exacto |
|---|---|---|---|
| `0:00–0:15` *(15 s)* | **01** *(telón)* → **02** | **Rodolfo** | «Arreglan el semáforo de una esquina… y el taco aparece al doble en la calle de al lado. No es llegar tarde: es frenar una ambulancia y gastar millones en obras que solo mueven el problema.» |
| `0:15–0:40` *(25 s)* | **03** | **Rodolfo** | «Miren Costanera Center: **54 medidas** con costo *estimado publicado* de hasta **35 millones de dólares** —y más de **50 millones** en valorización preliminar—, **58.000 UF** en la salida por Holanda frente al Hospital Metropolitano y **cinco recorridos de Red** desviados. ¿Por qué cuesta tanto destrabar esto? En el **SEIM** solo el **49,9%** de los proyectos cumple plazos y demoran **85 días** en promedio, porque aprobar mirando solo promedios oculta si el taco se va a la calle vecina.» |
| `0:40–0:55` *(15 s)* | **04** | **Rodolfo** | «**REMUS es el túnel de viento digital del tránsito urbano.** Simulamos la propuesta con la misma demanda, detectamos si la fila se traslada, y **Karp** optimiza sin empeorar las calles vecinas. Diego se los muestra en vivo.» |
| `0:55–1:20` *(25 s)* | **05** *(demo)* | **Diego** | «Cargamos **Nueva Tajamar** con capas reales: OSM, Censo 2024 y el paradero **PC207** vía Croma. Simulamos Base y Propuesta con exactamente **1.680 viajes** en ambos, cero perdidos. Si llega un PDF normativo, la IA propone cambios validados contra el grafo, con **confirmación humana** antes de simular.» *(Decir la frase del PDF solo si el flujo PDF → IA funciona de punta a punta en vivo; si no, omitirla.)* |
| `1:20–1:55` *(35 s)* | **05** *(demo)* | **Rodolfo** | «La propuesta fija baja la demora, pero REMUS la **rechaza**: la cola de salida sube de **20 a 22**, y en Holanda, hacia el hospital, de **8 a 24**. Apretamos **Karp**: en menos de un segundo la demora *estimada* baja de **5.275 a 2.831 veh·min** sin pasar de **20 de 22**. Con más demanda, en Holanda, si la física no da, lo dice: **infactible**. Con 18 meses de atraso, el VPN *estimado* cae entre **−102 y −37 millones de dólares**. El mismo motor ya corre en otros accesos.» |
| `1:55–2:25` *(30 s)* | **06** | **Rodolfo** | «¿Quién paga? Modelo **B2B y B2B2G**: inmobiliarias, consultoras **IMIV/EISTU**, concesionarias, puertos y desarrolladores de centros comerciales, que llevan nuestro **Executive Brief** trazable a la autoridad, quien conserva la decisión. En Chile ingresan ~**1.780 proyectos/año** al SEIM (**TAM US$5,3M–8,9M** *estimado*), ~**650** de impacto medio/alto (**SAM US$3,2M–5,2M**). Partimos con **10–15 pilotos pagados** (**SOM US$40K–90K Año 1**) antes de escalar a **SaaS**.» |
| `2:25–2:45` *(20 s)* | **07** | **Rodolfo** | «Hoy ya funciona el motor completo: Karp, tres escenarios y exportación offline. El mismo motor ya tiene en carpeta salidas de autopista, puertos, puentes, nuevos centros comerciales —como **El Cortijo**— y un cruce que **Ñuñoa ya priorizó**. Con los **US$12.000** financiamos aforos para 2–3 pilotos pagados.» |
| `2:45–2:52` *(7 s)* | **08** | **Rodolfo** | «Tres ingenieros: **Juan Ignacio Rodríguez** en finanzas y evidencia regulatoria, **Diego Muñoz** en arquitectura, simulación e integración, y yo en producto y optimización.» |
| `2:52–3:00` *(8 s)* | **09** → **10** | **Rodolfo** | «Si hoy puedes probar tu decisión en la ciudad antes de invertir, arrendar o construir… ¿por qué seguir decidiendo a ciegas? **No planifiques a ciegas. Prueba Remus.**» |

> «Infactible» corresponde solo a **Holanda con carga alta** (cola 34/34 > límite 85 %). Nueva Tajamar es factible en las tres cargas (largos OSM, *estimado*).
> El Cortijo se nombra **una sola vez** (lámina 07); en la demo se dice «otros accesos».

---

## 4. Lean Canvas (respaldo de Q&A, fuera del pitch)

| Bloque | Contenido REMUS · Powered by Karp |
|---|---|
| **1. Problema** | Evaluar cruces aislados traslada la congestión a calles vecinas, buses y hospitales; solo **49,9%** cumple plazos SEIM (~85 días promedio) y los rediseños cuestan decenas de millones de dólares. |
| **2. Segmentos de clientes** | **B2B:** Desarrolladores inmobiliarios, operadores de centros/infraestructura y consultoras IMIV/EISTU.<br>**B2B2G:** Pilotos con datos trazables para **MTT / UOCT / Seremitt / Municipios (DOM)** (ej. Ñuñoa `MOV-Dcs-04`). |
| **3. Propuesta Única de Valor** | *"El túnel de viento digital del tránsito urbano: certeza antes de construir."* Base vs Propuesta con **misma demanda exacta**, alerta de traslado de colas y puente directo a **VPN**. |
| **4. Solución** | Simulador discreto con *spillback* + **Optimizador Karp** sin empeorar transversales + capas reales (OSM, Censo 2024, Croma) + IA asistente con confirmación humana. |
| **5. Canales** | Venta directa B2B a desarrolladores/operadores, alianzas con consultoras de transporte y licitaciones municipales de movilidad. |
| **6. Flujos de ingreso** | **Pilotos pagados por proyecto** (`US$4.000–6.000` *supuesto*) para validar calibración y luego **SaaS recurrente** para consultoras y operadores multi-activo. |
| **7. Estructura de costos** | Aforos en terreno para calibración, ingeniería, hosting/cómputo y APIs (Croma / GIS / OCR). |
| **8. Métricas clave** | `%` de propuestas rechazadas por traslado antes de obra, `delta veh·min`, `horas-persona`, balance `0` de viajes perdidos, conversión piloto → SaaS. |
| **9. Ventaja injusta** | Motor determinista `< 300 ms` con restricción explícita de no traslado de colas, etiquetado estricto (*observado / publicado / estimado / supuesto*) y traducción directa a **VPN**. |

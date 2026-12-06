# REMUS · Guion Dual v4 (Mesa 3:00 min + Escenario 4:00 min)

> Basado en `docs/proyecto/pitch/remus-pitch-3min-v4.pptx`.
> Regla de oro: **cero tech stack, cero siglas sin traducir, cero excusas**. Los detalles técnicos quedan guardados solo para Q&A si un juez técnico pregunta.

---

## 1. Two-Sentence Description (para abrir o responder *"¿qué hacen?"* en 10 segundos)

> **«Hicimos REMUS para que Camila, jefa de proyecto de una inmobiliaria, pueda probar cómo su obra afecta el tránsito y los permisos viales antes de construir, sin gastar millones en rediseños ni colapsar las calles vecinas. En menos de un segundo simulamos la esquina real con exactamente el mismo tráfico, detectamos si el taco se traslada a un hospital o paradero y proponemos el ajuste óptimo.»**

---

## 2. Por qué no es trivial (sin jargon ni librerías)

Para decir en voz alta (2 frases, ~15 segundos):

> **«Simular un cruce aislado es fácil; el problema es que las herramientas tradicionales promedian el tráfico o hacen desaparecer los autos que no caben en la cuadra. En REMUS conservamos exactamente cada vehículo y modelamos el efecto dominó físico entre calles: nuestro optimizador solo aprueba una mejora si no empeora la calle vecina — y si la física de la calle no da, te lo dice antes de poner un solo ladrillo.»**

*Solo si preguntan en Q&A:* motor discreto determinista con conservación exacta de viajes (`completados + pendientes == solicitados`), *spillback* explícito por capacidad física de cada tramo, optimizador Karp con restricción de saturación transversal y cálculo financiero de atraso regulatorio (VPN).

---

## 3. Guion A · Evaluación en Mesa (3:00 min · 1 sola persona habla · pantalla hacia el jurado)

*Ritmo objetivo: ~130 palabras por minuto (390 palabras totales). Si hay otra persona del equipo, opera el computador en silencio en la lámina 5 o responde en Q&A.*

| Tiempo | Lámina | Guion hablado |
|---|---|---|
| `0:00–0:20` *(20 s)* | **01** *(2 s)* → **02** | «Conozcan a Camila: lidera un proyecto inmobiliario listo para construir, pero lleva meses trabado en permisos viales porque nadie sabe si su acceso va a colapsar el barrio. **Hicimos REMUS para que Camila pueda probar cómo su obra afecta el tránsito antes de construir, sin gastar millones en rediseños ni colapsar las calles vecinas.** Porque cuando arreglas una esquina a ciegas, el taco no desaparece: se mueve a una ambulancia frente al hospital.» |
| `0:20–0:45` *(25 s)* | **03** | «Esto ya pasó en Costanera Center: **35 millones de dólares** *estimados* en rediseños viales sobre más de 50 millones preliminares, **58.000 UF** en la salida frente al Hospital Metropolitano y **cinco recorridos de buses** desviados. ¿Por qué ocurre? Porque en Chile solo el **49,9 %** de los permisos viales cumple los plazos legales —demoran **85 días** en promedio— y aprobar mirando promedios oculta cuándo el taco se muda a la calle de al lado.» |
| `0:45–1:15` *(30 s)* | **04** | «**REMUS es el túnel de viento del tránsito urbano.** Y esto no es trivial: las herramientas simples promedian o hacen desaparecer los autos que no caben. Nosotros conservamos exactamente el mismo tráfico antes y después, respetamos la física real de cada cuadra —si la fila tapa el cruce anterior o el hospital, como ven en rojo, la rechazamos— y nuestro optimizador **Karp** busca un ajuste sin empeorar las calles vecinas, o avisa si es físicamente imposible.» |
| `1:15–1:55` *(40 s)* | **05** *(o app en vivo)* | «Véanlo en Andrés Bello con Nueva Tajamar con exactamente **1.680 viajes** en ambos escenarios. Antes: el tramo se satura por completo y 288 autos quedan esperando afuera. Con REMUS: bajamos la espera en **46 %**, completamos más viajes y dejamos la calle vecina intacta, en 20 de 22. Todo en menos de un segundo, evitando entre **37 y 102 millones de dólares** *estimados* en costo de atraso y rediseño.» |
| `1:55–2:25` *(30 s)* | **06** | «¿Quién paga por esto? Inmobiliarias, operadores de centros comerciales y consultoras viales que necesitan certeza antes de ingresar su permiso; parten con un piloto pagado y pasan a suscripción. La autoridad recibe un informe claro y trazable, pero conserva la decisión. En Chile entran **1.780 proyectos al año** a permiso vial, unos **730** de impacto medio o alto, y partimos con **10 a 15 pilotos pagados** el primer año.» |
| `2:25–2:45` *(20 s)* | **07** | «En menos de 20 horas ya construimos el motor funcionando en **tres escenarios reales**, con optimización en menos de un segundo e informe ejecutivo descargable. Ahora vamos por pilotos pagados en terreno —como El Cortijo y un cruce ya priorizado en Ñuñoa— y con el premio de **12.000 dólares** financiamos las mediciones de terreno para cerrar los primeros 2 a 3 pilotos.» |
| `2:45–2:52` *(7 s)* | **08** | «Somos tres ingenieros complementarios: Juan Ignacio en finanzas y riesgo regulatorio, Diego en simulación y datos urbanos, y yo en producto y negocio.» |
| `2:52–3:00` *(8 s)* | **09** → **10** | «Si hoy puedes probar tu decisión en la ciudad antes de invertir o construir… ¿por qué seguir decidiendo a ciegas? **No planifiques a ciegas. Prueba Remus.**» |

> **Regla de contingencia en mesa:** si decides mostrar la app en `1:15–1:55` y algo falla o demora, haz clic de vuelta a la **lámina 05** y sigue hablando sin mencionar el fallo ni pedir perdón.

---

## 4. Guion B · Escenario (4:00 min · sin computador · solo slides)

*Ritmo objetivo: ~125 palabras por minuto (~500 palabras totales). Diseñado para proyectar voz, mirar a toda la sala y usar pausas.*

| Tiempo | Lámina | Puesta en escena y guion hablado |
|---|---|---|
| `0:00–0:25` *(25 s)* | **01** *(2 s)* → **02** | *(Pausa inicial mirando a la sala).* «Imaginen a Camila. Es jefa de proyecto en una inmobiliaria. Tiene el terreno, el financiamiento y los planos listos para construir. Pero su proyecto lleva meses frenado en permisos viales porque nadie puede garantizar que la salida de autos no va a colapsar el barrio. **Hicimos REMUS para que Camila pueda probar cómo su obra afecta el tránsito antes de construir, sin gastar millones en rediseños ni colapsar las calles vecinas.** Porque cuando arreglas una esquina a ciegas, el taco no desaparece: se mueve a una ambulancia frenada frente al hospital.» |
| `0:25–1:00` *(35 s)* | **03** | «Esto no es teoría: pasó en Costanera Center. **35 millones de dólares** *estimados* en rediseños viales, sobre más de 50 millones preliminares. **58.000 UF** en una salida frente al Hospital Metropolitano y **cinco recorridos de buses** desviados. *(Pausa corta).* ¿Por qué pasa esto en una ciudad entera? Porque en Chile solo el **49,9 %** de los permisos viales cumple los plazos legales y tramitarlos toma **85 días** en promedio. Cuando evalúas un proyecto mirando solo promedios, queda oculto lo más grave: que despejaste la avenida principal a costa de ahogar la calle de al lado.» |
| `1:00–1:45` *(45 s)* | **04** | «Por eso construimos **REMUS: el túnel de viento del tránsito urbano.** *(Señalar los 3 pasos).* Hacer esto bien no es trivial. La mayoría de las herramientas simples promedian el flujo o hacen desaparecer los autos cuando la calle se llena. En REMUS no hacemos trampa: conservamos exactamente el mismo tráfico antes y después, y respetamos la física real de cada cuadra. Miren esa imagen a la derecha: si una propuesta despeja una avenida, pero hace que la fila desborde hacia el acceso del hospital —de 8 a 24 autos— nuestro sistema la rechaza de inmediato. Y nuestro optimizador, **Karp**, busca un ajuste que reduzca la espera sin empeorar ninguna calle vecina — y si la física de la calle no da, te lo dice antes de poner un ladrillo.» |
| `1:45–2:30` *(45 s)* | **05** | «Este es el resultado real en Andrés Bello con Nueva Tajamar, comparando exactamente los mismos **1.680 viajes**. *(Señalar izquierda).* Arriba a la izquierda, la situación actual: la cuadra se llena por completo y quedan **288 autos** atrapados afuera. *(Señalar derecha).* A la derecha, la misma hora y los mismos autos, con el ajuste de REMUS: reducimos la espera en **46 %**, completamos más viajes, despejamos el tramo central y dejamos la calle vecina intacta, en 20 de 22. Todo calculado en menos de un segundo, poniendo sobre la mesa entre **37 y 102 millones de dólares** *estimados* en costo de atraso y rediseño.» |
| `2:30–3:10` *(40 s)* | **06** | «¿Quién compra REMUS? Inmobiliarias, operadores de centros comerciales y consultoras viales que hoy apuestan millones a ciegas antes de pedir un permiso. Parten con un piloto pagado por proyecto y escalan a suscripción. ¿Y la autoridad? Recibe un informe claro y trazable con toda la evidencia, pero conserva la decisión final. Solo en Chile entran **1.780 proyectos al año** a evaluación vial; cerca de **730** son de impacto medio o alto. Nuestra meta del primer año es cerrar **10 a 15 pilotos pagados** en Santiago y Concepción antes de escalar.» |
| `3:10–3:40` *(30 s)* | **07** | «En menos de 20 horas construimos el motor completo funcionando en **tres escenarios reales**, con optimización en menos de un segundo e informe ejecutivo listo para entregar. Ya tenemos en carpeta pilotos en terreno como El Cortijo y un cruce priorizado en Ñuñoa. Con el premio de **12.000 dólares** financiamos las mediciones en terreno para cerrar los primeros 2 a 3 pilotos pagados y expandir el producto a corredores completos.» |
| `3:40–3:50` *(10 s)* | **08** | «Detrás de REMUS somos tres ingenieros complementarios: Juan Ignacio en finanzas y riesgo regulatorio, Diego en simulación y datos urbanos, y yo en producto y negocio.» |
| `3:50–4:00` *(10 s)* | **09** → **10** | *(Bajar un tono, mirar al jurado).* «Si hoy puedes probar tu decisión en la ciudad antes de invertir, arrendar o construir… ¿por qué seguir decidiendo a ciegas? **No planifiques a ciegas. Prueba Remus.** Muchas gracias.» |

---

## 5. Checklist «Qué NO hacer» antes de pasar

- **NO partir presentando al equipo** (el equipo va al final, en 7–10 segundos).
- **NO nombrar el tech stack** (ni Clean Architecture, ni MapLibre, ni OCR, ni GIS, ni OSM, ni librerías).
- **NO leer las láminas** (las láminas son punteo visual; tú cuentas la historia).
- **NO pedir perdón** ni decir *"funcionaba hace 5 minutos"* si algo falla: sigue en la lámina 5 con naturalidad.
- **NO pasarse del tiempo**: ensayar con cronómetro para cerrar en **2:55** (mesa) o **3:55** (escenario).

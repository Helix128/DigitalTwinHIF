# Principios de UX/UI: «No me hagas pensar»

Aprobado el 2026-12-06. Base: Steve Krug, *Don't Make Me Think* (*No me hagas pensar*). Obligatorio para todo cambio de interfaz en `frontend/src/presentation/`; complementa el [manual de marca](manual-marca.md).

## La regla

Cada pantalla debe ser **evidente por sí misma**: una persona que llega por primera vez entiende qué es, qué puede hacer y qué hacer a continuación sin detenerse a pensar. Si algo exige pensar, el costo es nuestro, no del usuario.

## Principios

1. **Evidente antes que explicable.** Si un control necesita instrucciones, primero rediseña el control. Las ayudas (`HelpTip`, «¿Qué significa?») son para el detalle, no para entender lo básico.
2. **La gente escanea, no lee.** Diseñar para un vistazo: títulos cortos, una idea por bloque, cifras con unidad, lo importante arriba a la izquierda. Nada de párrafos donde basta una línea.
3. **Satisfacer, no optimizar.** El usuario elige la primera opción razonable. Por eso: **una acción primaria por contexto**, visible y con verbo concreto («Simular propuesta», no «Continuar»).
4. **Elecciones sin ambigüedad.** Muchos clics fáciles valen más que uno que obliga a dudar. Cada botón dice exactamente qué pasa al pulsarlo.
5. **Omitir palabras innecesarias.** Quitar la mitad del texto y luego la mitad de lo que queda. Sin bienvenidas, sin instrucciones que nadie lee, sin repetir el mismo dato en dos sitios (un título, un veredicto, una vez).
6. **Convenciones antes que originalidad.** Pestañas que parecen pestañas, enlaces que parecen enlaces, campos obligatorios marcados como tales. Innovar solo cuando lo nuevo es claramente mejor y se entiende al instante.
7. **Jerarquía visual clara.** Lo más importante destaca más; lo relacionado se agrupa; lo anidado se ve anidado. Escala tipográfica de 4 roles y espaciado, no colores extra.
8. **Ruido fuera.** Cada elemento visible compite por atención. Lo secundario va plegado (`<details>`, «Más acciones»); lo que no ayuda a decidir, se quita. Contar elementos interactivos antes y después de un cambio.
9. **Siempre saber dónde estoy.** Nombre del proyecto una vez, pestaña activa evidente, paso actual del asistente visible, ruta para volver.
10. **Nunca un bloqueo mudo.** Un botón deshabilitado siempre explica por qué y qué falta, junto al botón (`aria-describedby`). Campos obligatorios marcados «(obligatorio)», opcionales «(opcional)» cuando haya duda.
11. **Errores en lenguaje humano.** Qué pasó y qué hacer, sin URL internas, códigos HTTP ni nombres de proveedor. El detalle técnico va a consola.
12. **La buena voluntad se gasta.** Cada obstáculo (texto oculto, foco perdido, formato exigido sin aviso, salto de layout) resta paciencia. Preservar foco, no mover la pantalla con avisos, aceptar formatos razonables.
13. **Accesible = usable.** Teclado completo, foco visible, Escape cierra y devuelve el foco, estados con texto además de color.
14. **Probar con personas.** Una prueba pequeña y frecuente vale más que ninguna: observar a alguien usar el flujo (o un recorrido E2E) y corregir lo que lo hizo dudar.

## Aplicación en REMUS

- La evidencia (`observado`, `publicado`, `estimado`, `supuesto`) se muestra con una insignia breve; su explicación va plegada, nunca en cada tarjeta.
- Cifras: valor, unidad y signo en una línea; la etiqueta no se parte en tres.
- La IA se nombra como «IA» o «asistente», nunca por proveedor, y siempre como **borrador**.
- Revisión de cada cambio de UI: ¿se entiende en 5 segundos?, ¿hay una sola acción primaria?, ¿algo está repetido?, ¿algún bloqueo sin explicación?, ¿se puede plegar o quitar algo?

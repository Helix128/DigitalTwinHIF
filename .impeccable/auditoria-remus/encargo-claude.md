# Traspaso para corregir el frontend de REMUS

El diagnóstico completo, con 22 hallazgos P0/P1/P2, archivos, capturas, criterios y limitaciones, está en [informe.md](informe.md). Las capturas están en [antes](antes/). El diagnóstico se efectuó sobre `da7dfb4` y se guardó en `8ea68f1`. Hay cambios locales preexistentes, incluido el manual de marca sin seguimiento por Git. El ejecutor debe preservar esos cambios y comprobar el estado actual antes de actuar.

## Modelos y ejecución

Los identificadores oficiales son `claude-sonnet-5-5` y `claude-haiku-5-5`. En Claude Code, los alias pueden resolver a otras versiones según el proveedor. Las definiciones de subagente admiten un ID completo en `model`, mientras que el parámetro de invocación acepta alias y tiene precedencia. La documentación indica Claude Code 2.1.284 o posterior para Sonnet 5.5 y 2.1.293 o posterior para Haiku 5.5. Comprueba los modelos efectivos con `/tasks` y la disponibilidad de la cuenta. [Modelos de Anthropic](https://platform.claude.com/docs/en/models/overview), [configuración de modelos](https://code.claude.com/docs/en/model-config), [subagentes](https://code.claude.com/docs/en/sub-agents).

## Prompt para Claude Code

```text
Trabaja en /home/usuario/Proyectos/Otros/DigitalTwinHIF. Implementa y verifica las mejoras del frontend REMUS a partir de .impeccable/auditoria-remus/informe.md y sus 22 hallazgos. Lee AGENTS.md, README.md, docs/decisiones/alcance.md y docs/decisiones/manual-marca.md. Usa las capturas de .impeccable/auditoria-remus/antes/ como referencia inicial. Al recibir este encargo tienes autorización para iniciar la implementación de las fases 2, 3, 5 y 6.

Coordina con Hypercoop, usa Hypercompact y aplica Impeccable. Cada invocación del launcher debe usar sh /home/usuario/.claude/skills/impeccable/scripts/impeccable <comando>. Transmite esta regla y todas las restricciones a los subagentes.

Coordina subagentes en paralelo con los modelos exactos claude-sonnet-5-5 para implementación, arquitectura y revisión crítica, y claude-haiku-5-5 para inventario, comprobaciones acotadas y apoyo de QA. Comprueba disponibilidad, versión efectiva y capacidad de aislamiento antes de delegar. Usa definiciones con model fijado al ID completo y evita sobreescribirlo con un alias al invocar. Informa cualquier sustitución o limitación y no afirmes que un modelo se usó si no puedes comprobarlo.

Antes de modificar nada, examina git status y preserva todos los cambios existentes. El manual de marca está sin seguimiento en el estado de la auditoría. Los worktrees deben partir de la revisión correcta y disponer explícitamente del manual y de cualquier contexto local pertinente sin incluir cambios ajenos en commits. Los subagentes de escritura trabajan en áreas sin solapamiento y, cuando sea posible, en worktrees aislados. Ten en cuenta que el worktree automático de Claude puede partir de la rama predeterminada. Asigna un único propietario a contratos y archivos compartidos, integra de forma serial y comprueba conflictos y regresiones.

Asigna estas líneas de trabajo y ejecuta en paralelo las que sean independientes.

1. Integridad y arquitectura, Sonnet. Reproduce los dos P0 y la carrera de cambio de proyecto. Impide conclusiones y exportación con demanda o balance inválidos. Separa los estados del instante de las alertas del horizonte. Protege operaciones asíncronas con la identidad del expediente y respeta domain/application/infrastructure/presentation.
2. Timeline y mapas, Sonnet, coordinado con el propietario de contratos. Scrub continuo, preview, play/pause, velocidad, eventos verificables, comparación al mismo instante y teclado. Muestra marcadores legibles y distingue muestra, horizonte y valores finales. Si el modelo no permite fechar un evento, declara la limitación. El mapa y las métricas instantáneas deben responder al mismo reloj.
3. Sidebars y flujo, Sonnet. Orden contexto → escenario → resultados → evidencia → propuesta, sin controles repetidos, con acción primaria visible, colapso, redimensionamiento accesible y estado persistente. Recupera foco y disposición anterior. Facilita primer resultado para una persona nueva.
4. Marca, accesibilidad y componentes, Sonnet. Ajusta tipografía, radios, colores y componentes al manual. Resuelve contraste y navegación por teclado, estados completos y movimiento reducido, incluidos efectos del mapa. Mantén las cuatro etiquetas de procedencia explícitas y conserva las unidades.
5. QA e inventario, Haiku. Revisa cobertura de los 22 hallazgos, rutas, estados vacíos y de error, componentes duplicados, cumplimiento del manual y capturas. Entrega referencias de archivo y pruebas reproducibles. No modifiques archivos compartidos.
6. Revisión independiente, Sonnet. Revisa el resultado integrado contra los criterios, los dos P0, la carrera, accesibilidad, evidencia y arquitectura. Documenta defectos y repite la revisión después de corregirlos.

El manual manda sobre PRODUCT.md, DESIGN.md y tokens existentes cuando discrepen. Si falta una regla de marca, identifica PROPUESTA y consulta antes de aplicarla. La fase 4 de Impeccable Overdrive exige proponer dos o tres direcciones y recibir una elección antes de implementarla. Continúa mientras tanto con las demás fases independientes.

Solo escritorio. Optimiza para 1440×900 a 1920×1080 sin romper 1280×800. Incluye hover, teclado, scroll preciso y paneles redimensionables cuando ayuden a decidir. Una acción primaria por contexto. Toda transición debe comunicar cambio o foco, respetar prefers-reduced-motion y usar transform/opacity con duraciones y easing autorizados.

Cumple AGENTS.md sobre igualdad de demanda, balance de viajes, colas y traslados. Etiqueta observado, publicado, estimado y supuesto. Mistral genera borradores validados por humano y no calcula métricas. Croma no sustituye aforos no confirmados. Evita llamadas pagadas o modificaciones de expedientes reales durante pruebas, usando datos y servicios aislados.

Termina con capturas después frente al antes, recorrido manual íntegro por teclado, revisión de contraste y ambos temas, errores y cargas, reduced motion, y mediciones reproducibles en build de producción de tiempo de interacción, CLS y fluidez de timeline/mapa. Documenta hardware, escenario y método. No presentes una muestra de laboratorio como INP o CLS de campo ni afirmes 60 fps o WCAG AA sin evidencia suficiente. Comprueba el objetivo de primer resultado en menos de 60 s con usuarios nuevos cuando exista acceso a ellos y señala cualquier límite.

Ejecuta npm run build y los comandos de lint y tests existentes. Si no existen, indícalo y usa las comprobaciones disponibles. Ejecuta uv run pytest en backend si tocas componentes compartidos. Añade pruebas específicas para regresiones de integridad y concurrencia. Revisa el diff integrado y utiliza commits pequeños por fase o subárea con la identidad Git existente, sin trailers de coautoría de IA.

Entrega por fase un resumen breve, capturas, pruebas y pendientes. La entrega final debe relacionar los 22 hallazgos con su corrección o bloqueo, justificar cada elemento de interfaz que permanezca y reportar discrepancias respecto del manual. No consideres terminado un criterio sin verificación.
```

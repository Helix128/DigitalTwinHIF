# Defensa ante el jurado · Track 02

Leer únicamente la respuesta en negrita y el texto que la sigue. Las referencias quedan para repreguntas. Tiempo estimado a 100 palabras por minuto.

### 1. ¿De dónde sacaron los aforos UOCT?

**Supuesto.** La carga media en Nueva Tajamar tiene 1.680 viajes. Faltan aforos por giro, fases vigentes y conteos peatonales. UOCT ofrece conteos y programación mediante solicitud. Con esos datos ajustaríamos el modelo y contrastaríamos colas y tiempos en una ventana independiente. [Caso versionado](../../cases/costanera_nueva_tajamar.json) · [UOCT / ChileAtiende](https://www.chileatiende.gob.cl/fichas/23628/1/pdf#page=1).

### 2. ¿Por qué un motor propio si existen SUMO y Aimsun?

**Supuesto.** Para el piloto usamos un motor de colas con paso de 5 segundos, fases y almacenamiento finito. Podemos inspeccionar cuándo se llena un tramo. La equivalencia con SUMO o Aimsun queda pendiente. La contrastaríamos con geometría, demanda y fases comunes y mediciones de terreno. [Alcance técnico](../decisiones/alcance.md) · [Guion de demo](guion-demo.md) · [SUMO](https://eclipse.dev/sumo/docs/Simulation/Meso.html) · [Aimsun](https://docs.aimsun.com/next/26.0.0/UsersManual/MesoTrafficModelling.html).

### 3. ¿Cómo saben que el escenario propuesto recibe los mismos viajes?

**Estimado.** Coincide la huella de demanda. En carga media de Nueva Tajamar, el base completa 1.246 viajes, deja 73 en red y 361 afuera. La propuesta completa 1.605, deja 75 en red y cero afuera. Ambas sumas dan 1.680. [Guion de demo](guion-demo.md) · [Caso versionado](../../cases/costanera_nueva_tajamar.json).

### 4. ¿Por qué rechazar un ajuste que reduce la demora total?

**Estimado.** En Nueva Tajamar, carga media, la salida Costanera pasa de 20 a 22 vehículos en cola máxima y activa la alerta. El ajuste pasa en carga baja y queda rechazado en media y alta. La decisión depende de la calle que recibe la fila. [Guion de demo](guion-demo.md) · [Rúbrica](../fundamentos/track.md).

### 5. ¿REM-20 demuestra que la obra causó la reducción de camas UCI?

**Observado.** REM-20 registra 2.330 días-cama UCI adulto disponibles en septiembre de 2021, un promedio de 77,7 camas diarias. El promedio ya venía cayendo antes de septiembre. Para atribuir un efecto a la obra faltan fechas efectivas, cierres diarios y evidencia de exposición hospitalaria. [REM-20 / DEIS](https://datos.gob.cl/dataset/indicadores-hospitalarios-rem20/resource/657cc933-eac8-4bfc-b004-c4d6dcd988a8) · [Filtro y cálculo](../evidencia/costanera-center.md#hospital-metropolitano--motivo-sanitario-y-capacidad-observada).

### 6. ¿Qué trae Croma realmente y qué pasa si queda sin conexión?

**Publicado.** La caché registra 284 expediciones programadas en día hábil para el 405, con vigencia del 16 de noviembre de 2026. La API integra Red y LeyChile. CMF y búsqueda web respaldan el expediente documental. En contingencia mostramos fuente, vigencia y marca de caché. Los aforos siguen pendientes. [Red Movilidad](https://www.red.cl/) · [Ficha de terreno](ficha-terreno.md#evidencia-croma-y-brechas-de-terreno) · [Registro de caché](../../cases/cache/costanera_nueva_tajamar_croma.json).

### 7. ¿Cómo evitan que Mistral alucine una intervención o una cifra?

**Supuesto.** El PDF de ensayo pide verdes de 48 y 32 segundos en fases existentes. El servidor valida el borrador contra el grafo. Una persona debe cotejar segundos y página 2 y confirmar antes de simular. El motor y la calculadora producen las cifras. [PDF de ensayo](../../cases/samples/costanera_eistu_extracto.pdf#page=2) · [Diseño de integración](../diseno/consulta-y-simulacion.md).

### 8. ¿De dónde sale el rango de VPN y qué tendría que cambiar para aplicarlo?

**Supuesto.** Simulamos 18 meses de atraso y US$35 millones de rediseño. **Estimado.** El delta VPN ilustrativo va de −US$102,21 millones a −US$37,16 millones. Para aplicarlo, el mandante debe aportar flujos netos, calendario, tasa de descuento y costos incrementales propios. [Caso versionado](../../cases/costanera_nueva_tajamar.json) · [Rango de demo](guion-demo.md) · [Precedentes y metodología](../evidencia/mentor-2-riesgo-regulatorio.md).

### 9. ¿Quién paga y cómo saben que está dispuesto a pagar?

**Supuesto.** El mandante privado pagaría un piloto para comparar etapas antes de comprometer capital y presentar antecedentes a la autoridad. La disposición a pagar sigue abierta. La probaríamos con un piloto cotizado y una contraparte con presupuesto y decisión identificados. [Ficha de terreno](ficha-terreno.md#quién-pagaría-y-referencias-de-costo) · [Precedentes](../evidencia/mentor-2-riesgo-regulatorio.md).

### 10. ¿Qué tiene de real el expediente si la propuesta es hipotética?

**Publicado.** El ORD. 2732 del 18 de marzo de 2019 aprobó la readecuación del EISTU. La cobertura reportó 54 medidas en cuatro subetapas. **Supuesto.** Los verdes del piloto son parámetros de simulación. Transportes y Providencia tendrían que revisar la intervención concreta. [Providencia](https://www.providencia.cl/provi/noticias/municipalidad/ministerio-de-transportes-aprueba-modificaciones-a-eistu-que-permiten) · [Economía y Negocios](https://www.economiaynegocios.cl/noticias/noticias.asp?id=555069) · [Ficha de permisos](ficha-terreno.md#autoridad-permisos-y-operación).

### 11. ¿Cómo demostrarían que una configuración de obra preserva el acceso al hospital?

**Estimado.** En carga media de Holanda, la propuesta eleva de 6 a 24 vehículos la cola hacia el hospital y bloquea la descarga anterior. Para decidir en terreno mediríamos minutos de bloqueo y percentil 95 de llegada, con el cronograma ejecutado y las rutas efectivas. [Guion de demo](guion-demo.md) · [Providencia, obra de Holanda](https://www.providencia.cl/provi/explora/noticias/municipalidad/esta-semana-parten-obras-para-descongestionar-el-entorno-del-costanera).

### 12. ¿Pueden recuperar el flujo si falla internet durante la demo?

**Observado.** La verificación local cubre dos casos con tres cargas por comparación y conserva los viajes. Sin conexión, la demo usa la propuesta versionada y la evidencia en caché. El equipo debe ensayar también la caída del mapa remoto y el respaldo del borrador. [Verificador](../../scripts/verify_e2e.sh) · [Contingencia de demo](guion-demo.md#contingencia-sin-internet).

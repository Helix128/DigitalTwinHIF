# DigitalTwinHIF

Gemelo digital para el track de movilidad urbana de Hack Infra Futuro. El desafío, la rúbrica y las ideas del equipo están en [CONTEXTO.md](CONTEXTO.md).

La [matriz de impacto y esfuerzo](MATRIZ.md) compara intervenciones candidatas para la demo.

Abre `matriz.html` en el navegador para explorar los casos por impacto social, impacto industrial y esfuerzo de demo.

La [documentación del proyecto](docs/README.md) reúne requisitos, evidencia, decisiones y diseño de la demo.

## Organización

El proyecto todavía no tiene código implementado. La decisión de alcance recomienda Chacabuco como caso por defecto y documenta cuándo cambiar a ASAT. Al implementar, mantendremos una separación simple:

- `domain/`: conceptos y reglas de movilidad, independientes de la interfaz y de herramientas externas.
- `simulation/`: ejecución de escenarios y cálculo de métricas usando el dominio.
- `app/`: interfaz y puntos de entrada que llaman a la simulación.
- `data/`: datos y escenarios de entrada, con su fuente y supuestos.
- `ctx/`: imágenes de referencia del track y la rúbrica.

La interfaz depende de la simulación, y la simulación del dominio. Las carpetas de código se crearán al añadir su primera implementación. Si una herramienta externa necesita adaptación, se ubicará cerca de donde se use.

/**
 * Guardia de operaciones asíncronas. Puro (sin React ni red).
 * Cada operación captura al despacharse el destino (caso, proyecto, época) y un número de secuencia por grupo.
 * Una respuesta solo se aplica o persiste si el destino vigente sigue siendo el capturado y ninguna
 * operación posterior del mismo grupo la reemplazó. Evita mezclar proyectos aislados del mismo caso.
 */
export interface OpTarget {
  caseId: string | null;
  projectId: string | null;
  /** Se incrementa cada vez que se reinicia el estado por cambio de caso/proyecto (incluso A→B→A). */
  epoch: number;
}

export interface OpToken { group: string; seq: number; target: OpTarget }

export const sameTarget = (a: OpTarget | null, b: OpTarget | null): boolean =>
  !!a && !!b && a.caseId === b.caseId && a.projectId === b.projectId && a.epoch === b.epoch;

export interface OperationGuard {
  begin(group: string, target: OpTarget): OpToken;
  /** ¿Sigue vigente? `current` es el destino actual (null = sin destino). */
  isCurrent(token: OpToken, current: OpTarget | null): boolean;
}

export function createOperationGuard(): OperationGuard {
  const latest = new Map<string, number>();
  let counter = 0;
  return {
    begin(group, target) {
      const seq = ++counter;
      latest.set(group, seq);
      return { group, seq, target: { ...target } };
    },
    isCurrent(token, current) {
      return latest.get(token.group) === token.seq && sameTarget(token.target, current);
    },
  };
}

export interface GuardedResult<T> { stale: boolean; value?: T }

/** Ejecuta `work` y marca el resultado como obsoleto si el destino cambió mientras tanto. */
export async function dispatchGuarded<T>(
  guard: OperationGuard, readCurrent: () => OpTarget | null, group: string, target: OpTarget, work: () => Promise<T | undefined>,
): Promise<GuardedResult<T>> {
  const token = guard.begin(group, target);
  const value = await work();
  if (value === undefined || !guard.isCurrent(token, readCurrent())) return { stale: value !== undefined };
  return { stale: false, value };
}

export interface PersistableProject { id: string; editable: boolean; base_case_id: string }

/** Persistir solo en el proyecto capturado al despachar, editable, del mismo caso, y con el destino aún vigente. */
export function canPersist(token: OpToken, current: OpTarget | null, guard: OperationGuard, project: PersistableProject | null): boolean {
  return !!project && project.editable && project.base_case_id === token.target.caseId
    && project.id === token.target.projectId && guard.isCurrent(token, current);
}

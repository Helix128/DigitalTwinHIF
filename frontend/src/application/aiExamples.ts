import type { CaseDetail } from "../domain/types";

const short = (n: string) => n.split("(")[0].trim();
const uniq = (xs: string[]) => [...new Set(xs)];

export interface AiExamples { prompt: string; refine: string }

/**
 * Ejemplos y placeholders de los campos de IA, armados solo con nombres reales de la red cargada
 * (calles principales, transversales e intersecciones). Sin red, ejemplos genéricos sin nombres de caso.
 */
export function aiExamples(d: CaseDetail | null): AiExamples {
  if (!d) return { prompt: "más verde a la calle principal en hora punta", refine: "menos verde a la calle transversal" };
  const links = d.network.links;
  const main = uniq(links.filter((l) => !l.is_transversal && !l.is_external_entry).map((l) => short(l.name)));
  const mainAny = main[0] ?? uniq(links.filter((l) => !l.is_transversal).map((l) => short(l.name)))[0];
  const cross = uniq(links.filter((l) => l.is_transversal).map((l) => short(l.name)))[0];
  const node = uniq(d.network.intersections.map((i) => short(i.name)))[0];
  const prompt = mainAny && cross ? `más verde para ${mainAny} y despejar ${cross} en hora punta`
    : mainAny ? `más verde para ${mainAny} en hora punta`
    : node ? `ajustar el desfase de los semáforos en ${node}`
    : "más verde a la calle principal en hora punta";
  const refine = cross ? `menos verde a ${cross}` : mainAny ? `una pista menos en ${mainAny}` : "menos verde a la calle transversal";
  return { prompt, refine };
}

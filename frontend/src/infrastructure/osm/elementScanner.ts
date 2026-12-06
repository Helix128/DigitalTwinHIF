/**
 * Escáner JSON incremental (puro): recibe texto en trozos arbitrarios y emite cada objeto del arreglo
 * de primer nivel `elements` apenas se cierra, sin esperar la respuesta completa. Maneja cortes en mitad de
 * cadenas, escapes (`\"`, `\\`, `\uXXXX`) y claves. El decodificador UTF-8 en streaming vive fuera (TextDecoder).
 */
export interface ElementScanner {
  push(chunk: string): void;
  /** Termina la lectura: `complete` = arreglo cerrado; `remark` = aviso de Overpass (p. ej. «runtime error»). */
  end(): { complete: boolean; remark: string | null; count: number };
}

export function createElementScanner(onElement: (el: unknown) => void): ElementScanner {
  let depth = 0, inStr = false, esc = false;
  let str = "";            // contenido de la cadena en curso (solo claves de primer nivel)
  let strDepth = 0;
  let sawElementsKey = false, inArray = false, arrayDone = false;
  let obj = "", inObj = false;
  let tail = "", count = 0;

  const emitObject = () => {
    try { onElement(JSON.parse(obj)); count++; } catch { /* objeto corrupto: se omite */ }
    obj = ""; inObj = false;
  };

  return {
    push(chunk) {
      let start = inObj ? 0 : -1; // índice desde el cual el trozo pertenece al objeto en curso
      for (let i = 0; i < chunk.length; i++) {
        const c = chunk.charCodeAt(i);
        if (arrayDone) { tail += chunk[i]; if (tail.length > 4096) tail = tail.slice(-2048); }
        if (inStr) {
          if (esc) esc = false;
          else if (c === 92) esc = true;
          else if (c === 34) {
            inStr = false;
            if (strDepth === 1 && !inArray) sawElementsKey = str === "elements";
          } else if (strDepth === 1 && !inArray && str.length < 16) str += chunk[i];
          continue;
        }
        if (c === 34) { inStr = true; strDepth = depth; str = ""; continue; }
        if (c === 123 || c === 91) { // { [
          depth++;
          if (c === 91 && depth === 2 && sawElementsKey && !inArray && !arrayDone) { inArray = true; sawElementsKey = false; }
          else if (c === 123 && inArray && depth === 3) { inObj = true; start = i; }
        } else if (c === 125 || c === 93) { // } ]
          if (c === 125 && inObj && depth === 3) {
            obj += chunk.slice(start, i + 1); start = -1; emitObject();
          } else if (c === 93 && inArray && depth === 2) { inArray = false; arrayDone = true; tail = ""; }
          depth--;
        }
      }
      if (inObj && start >= 0) { obj += chunk.slice(start); }
    },
    end() {
      const m = /"remark"\s*:\s*"((?:[^"\\]|\\.)*)"/.exec(tail);
      return { complete: arrayDone, remark: m ? m[1] : null, count };
    },
  };
}

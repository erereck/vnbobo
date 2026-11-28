/**
 * As globais que o núcleo do importador (`src/core.ts`, `src/worker.ts`) pode usar além do ES2023: existem no
 * Node ≥ 19 E no Worker do navegador. Só para o `tsconfig.src.json` (pureza, sem `@types/node` nem DOM) — fica na
 * RAIZ do pacote porque em `src/` ou `test/` colidiria com o `@types/node` do `tsconfig.json` (pedido 1b da I1, W14).
 * Mesmo texto da constante `GLOBALS` de `test/core-pure.test.ts`.
 */
declare class TextDecoder {
  constructor(label?: string, options?: { fatal?: boolean; ignoreBOM?: boolean });
  readonly encoding: string;
  decode(input?: ArrayBufferView | ArrayBuffer, options?: { stream?: boolean }): string;
}
declare class TextEncoder {
  encode(input?: string): Uint8Array;
}
declare const performance: { now(): number };
declare function structuredClone<T>(value: T): T;

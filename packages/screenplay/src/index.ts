/**
 * @vnbobo/screenplay — roteiro em texto (`.vnr`, ROTEIRO v0) → projeto VNbobo (F8_DESENHO §3; `docs/PLANO_F8.md`).
 * PURO como o `@vnbobo/format` (sem Node nem DOM — `tsconfig.src.json`): o disco, a trava de pasta, a cópia conferida
 * das imagens e o comando `vnbobo roteiro` moram na CLI (`packages/cli/src/screenplay/**`).
 *
 * Barril do arquiteto da F8 (S0). Os módulos são reexportados por inteiro (`export *`): a tarefa dona de cada um
 * acrescenta exportações SEM pedido; tirar o reexporte de um módulo ou acrescentar um módulo novo = pedido ao S0.
 *   - F8.03a: tipos, analisador, compilador, contrato de extensão, travamento de IDs, relatórios;
 *   - F8.03b: regras de continuidade (`src/rules/**`);
 *   - F8.03d: a vitrine só REGISTRA diretivas e atributos pelo contrato de extensão (não passa pelo barril).
 */
export * from './types.ts';
export * from './parse.ts';
export * from './compile.ts';
export * from './extension.ts';
export * from './ids.ts';
export * from './report.ts';
export * from './rules/index.ts';

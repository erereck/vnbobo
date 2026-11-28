/**
 * R1 (F7) — os GANCHOS que a R1 pede em arquivos de outros donos (PLANO_F7 §2.1: a L02/F5 é dona de
 * `runtime/src/**` enquanto aberta), ESCRITOS COMO DADOS: cada um é o trecho EXATO de hoje (`find`, uma única
 * ocorrência) e o trecho depois do gancho (`replace`). É a MESMA lista que o pedido no CONTRACT.md copia, e a que os
 * testes aplicam para provar a R1 "atrás do gancho" antes de o dono aplicá-lo:
 * - `runtime/test/dom-f7-version.test.ts` aplica numa CÓPIA de `runtime/src` (pasta temporária) e joga de verdade;
 * - `player/test/e2e-f7-*.test.ts` aplica no `vite build` do player (plugin `transform`) e joga no Edge.
 * Gancho já aplicado pelo dono (o `replace` está no arquivo) = pulado; âncora que mudou = erro com o nome do gancho
 * (refazer o pedido). Nada aqui grava em `packages/`.
 */

export interface HookPatch {
  /** Nome curto (aparece no erro e no pedido). */
  id: string;
  /** Arquivo, relativo à raiz do repositório, com `/`. */
  file: string;
  /** Dono do arquivo agora (PLANO_F7 §2.1/§3). */
  owner: string;
  /** Trecho EXATO de hoje (uma ocorrência). */
  find: string;
  /** Trecho depois do gancho. */
  replace: string;
  /**
   * Texto que só existe com o gancho aplicado (o dono pode formatar diferente do `replace`): achado = gancho já
   * aplicado, pula. Padrão: o próprio `replace`.
   */
  marker?: string;
}

/** Ganchos da R1 no `@vnbobo/runtime`. */
export const R1_RUNTIME_HOOKS: readonly HookPatch[] = [
  {
    id: 'runtime-barrel',
    marker: './dom/version-recovery.ts',
    file: 'packages/runtime/src/index.ts',
    owner: 'arquiteto (barril)',
    find: "export * from './dom/browser.ts';\n",
    replace: "export * from './dom/browser.ts';\nexport * from './dom/version-recovery.ts';\n",
  },
  {
    id: 'game-adopt-api',
    marker: 'adoptProject?(project: Project)',
    file: 'packages/runtime/src/dom/game.ts',
    owner: 'L02 da F6 (runtime/src/**); hoje a F5',
    find: '  setTextScale(scale: number): void;\n}\n',
    replace:
      '  setTextScale(scale: number): void;\n' +
      '  /**\n' +
      '   * R1 (F7, aditivo): versão nova publicada no meio do jogo (`version-recovery.ts`) — o jogo passa a navegar pelo\n' +
      '   * projeto novo (índice, variáveis); o estado vivo é reconciliado NO LUGAR como num carregar (`adoptVersionState`),\n' +
      '   * sem trocar o slide que está na tela.\n' +
      '   */\n' +
      '  adoptProject?(project: Project): void;\n' +
      '}\n',
  },
  {
    id: 'game-runtime-fields',
    marker: 'private project: Project;',
    file: 'packages/runtime/src/dom/game-runtime.ts',
    owner: 'L02 da F6 (runtime/src/**); hoje a F5',
    find: '  private readonly project: Project;\n  private readonly index: ProjectIndex;\n',
    replace: '  private project: Project;\n  private index: ProjectIndex;\n',
  },
  {
    id: 'game-runtime-vardefs',
    marker: 'private varDefs: Map<string, VariableDef>;',
    file: 'packages/runtime/src/dom/game-runtime.ts',
    owner: 'L02 da F6 (runtime/src/**); hoje a F5',
    find: '  private readonly varDefs: Map<string, VariableDef>;\n',
    replace: '  private varDefs: Map<string, VariableDef>;\n',
  },
  {
    id: 'game-runtime-import',
    marker: "from './version-recovery.ts'",
    file: 'packages/runtime/src/dom/game-runtime.ts',
    owner: 'L02 da F6 (runtime/src/**); hoje a F5',
    find: "import type { SlideSource } from './source.ts';\n",
    replace:
      "import type { SlideSource } from './source.ts';\nimport { SlideRemovedError, adoptVersionState } from './version-recovery.ts';\n",
  },
  {
    id: 'game-runtime-failure-type',
    marker: 'removed?: true } | null = null;',
    file: 'packages/runtime/src/dom/game-runtime.ts',
    owner: 'L02 da F6 (runtime/src/**); hoje a F5',
    find: '  private lastFailure: { slide: SlideId | null; why: string } | null = null;\n',
    replace: '  private lastFailure: { slide: SlideId | null; why: string; removed?: true } | null = null;\n',
  },
  {
    id: 'game-runtime-removed-log',
    marker: 'if (err instanceof SlideRemovedError) this.lastFailure.removed = true;',
    file: 'packages/runtime/src/dom/game-runtime.ts',
    owner: 'L02 da F6 (runtime/src/**); hoje a F5',
    find:
      '      this.lastFailure = { slide: e.target, why: `slide ${e.target} não carregou: ${errorText(err)}` };\n' +
      "      this.log('error', this.lastFailure.why);\n",
    replace:
      '      this.lastFailure = { slide: e.target, why: `slide ${e.target} não carregou: ${errorText(err)}` };\n' +
      '      // R1 (F7): slide apagado na versão nova não é falha — o player vai ao destino (`redirects`) ou à tela\n' +
      '      if (err instanceof SlideRemovedError) this.lastFailure.removed = true;\n' +
      "      this.log(this.lastFailure.removed ? 'info' : 'error', this.lastFailure.why);\n",
  },
  {
    id: 'game-runtime-removed-toast',
    marker: 'if (!this.lastFailure?.removed) {',
    file: 'packages/runtime/src/dom/game-runtime.ts',
    owner: 'L02 da F6 (runtime/src/**); hoje a F5',
    find:
      "        const text = offline ? NEXT_SLIDE_OFFLINE_TEXT : 'Não foi possível carregar o próximo slide.';\n" +
      "        this.emit({ type: 'message', text, style: 'toast' });\n" +
      "        void this.ui.message?.(text, 'toast');\n",
    replace:
      "        const text = offline ? NEXT_SLIDE_OFFLINE_TEXT : 'Não foi possível carregar o próximo slide.';\n" +
      '        // R1 (F7): slide apagado na versão nova — sem o toast de falha (o player cuida)\n' +
      '        if (!this.lastFailure?.removed) {\n' +
      "          this.emit({ type: 'message', text, style: 'toast' });\n" +
      "          void this.ui.message?.(text, 'toast');\n" +
      '        }\n',
  },
  {
    id: 'game-runtime-adopt',
    marker: 'adoptProject(project: Project): void {',
    file: 'packages/runtime/src/dom/game-runtime.ts',
    owner: 'L02 da F6 (runtime/src/**); hoje a F5',
    find: '  setTextScale(scale: number): void {\n',
    replace:
      '  /** R1 (F7): versão nova publicada — navega pelo projeto novo; o estado vivo é reconciliado no lugar. */\n' +
      '  adoptProject(project: Project): void {\n' +
      '    const index = buildProjectIndex(project);\n' +
      '    if (this.gameState) adoptVersionState(this.gameState, this.project, project, index);\n' +
      '    this.project = project;\n' +
      '    this.index = index;\n' +
      '    this.varDefs = new Map(project.variables.map((d) => [d.name, d]));\n' +
      '  }\n' +
      '\n' +
      '  setTextScale(scale: number): void {\n',
  },
];

/** Aplica os ganchos de `hooks` que valem para `file` (relativo à raiz, com `/`) no texto `code`. */
export function applyHooks(
  file: string,
  code: string,
  hooks: readonly HookPatch[],
): { code: string; applied: string[]; already: string[] } {
  const norm = file.replace(/\\/g, '/');
  const applied: string[] = [];
  const already: string[] = [];
  let out = code;
  for (const h of hooks) {
    if (!norm.endsWith(h.file)) continue;
    if (out.includes(h.marker ?? h.replace)) {
      already.push(h.id);
      continue;
    }
    const at = out.indexOf(h.find);
    if (at < 0 || out.indexOf(h.find, at + 1) >= 0)
      throw new Error(
        `gancho R1 "${h.id}": o trecho esperado ${at < 0 ? 'não está' : 'aparece mais de uma vez'} em ${h.file} ` +
          '(o arquivo mudou — refazer o pedido no CONTRACT.md)',
      );
    out = out.slice(0, at) + h.replace + out.slice(at + h.find.length);
    applied.push(h.id);
  }
  return { code: out, applied, already };
}

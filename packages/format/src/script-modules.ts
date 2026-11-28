/**
 * O NOME de um módulo de SCRIPT (F7, W15 — pedido 4 da L04-A da F6; FORMATO §5.9.6): o `ModuleDecl.id` de um módulo
 * com `entry` em `scripts/…` vira nome de ARQUIVO no site publicado (`game/scripts/<id>.js`). Por isso:
 *
 * - só letras, números, `-` e `_`, começando por letra ou número, até 64 (`SCRIPT_MODULE_ID_RE`);
 * - nunca um nome reservado de dispositivo do Windows (`con`, `nul`, `com1`…: `CON.js` não vira arquivo);
 * - ÚNICO ignorando maiúsculas/minúsculas ("Heli" e "heli" seriam o MESMO arquivo no Windows/macOS — o segundo
 *   sobrescreve o primeiro — e, no GitHub Pages, que diferencia, um daria 404).
 *
 * A regra é UMA (puro, aqui): a CLI RECUSA o build/a prévia com estas frases (`checkScriptModuleIds`, `@vnbobo/cli`) e
 * a integridade do projeto AVISA antes (`checkProjectIntegrity`, aviso — nunca erro: o projeto continua abrindo no
 * editor para a pessoa renomear). Módulo `builtin:` não vira arquivo e fica de fora.
 */

/** ID de módulo que serve de nome de arquivo (`game/scripts/<id>.js`). */
export const SCRIPT_MODULE_ID_RE = /^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/;

/** Nomes que o Windows reserva para dispositivos (`CON.js` não vira arquivo): recusados como ID de script. */
export const WINDOWS_RESERVED_NAME_RE = /^(con|prn|aux|nul|com[0-9]|lpt[0-9])$/i;

/** O módulo é um SCRIPT do projeto (`entry` em `scripts/…`, com `\` ou `/`)? */
export function isScriptModuleEntry(entry: string): boolean {
  return entry.split('\\').join('/').startsWith('scripts/');
}

/** Por que o ID não serve de nome do arquivo do script (`null` = serve). Frase pt-BR com o ID. */
export function scriptModuleIdProblem(id: string): string | null {
  if (!SCRIPT_MODULE_ID_RE.test(id))
    return (
      `Módulo "${id}": o ID de um módulo de script vira nome de arquivo (game/scripts/<id>.js) — use só letras, ` +
      'números, "-" e "_" (até 64)'
    );
  if (WINDOWS_RESERVED_NAME_RE.test(id))
    return (
      `Módulo "${id}": o ID de um módulo de script vira nome de arquivo (game/scripts/<id>.js) e "${id}" é ` +
      'um nome reservado do Windows — escolha outro'
    );
  return null;
}

/** Um problema de nome de script (`index` = posição em `Project.modules`). */
export interface ScriptModuleIdIssue {
  readonly index: number;
  readonly id: string;
  /** `name`: não serve de nome de arquivo; `duplicate`: repetido (ou só difere em maiúsculas/minúsculas). */
  readonly kind: 'name' | 'duplicate';
  readonly message: string;
}

/**
 * Os problemas de nome dos módulos de SCRIPT de uma lista (`Project.modules`): ID que não serve de nome de arquivo e
 * IDs repetidos ou que só diferem em maiúsculas/minúsculas (acusados no SEGUNDO). Os `builtin:` ficam de fora.
 */
export function scriptModuleIdIssues(modules: readonly { id: string; entry: string }[]): ScriptModuleIdIssue[] {
  const out: ScriptModuleIdIssue[] = [];
  const seen = new Map<string, string>();
  modules.forEach((m, index) => {
    if (!isScriptModuleEntry(m.entry)) return;
    const bad = scriptModuleIdProblem(m.id);
    if (bad) out.push({ index, id: m.id, kind: 'name', message: bad });
    const key = m.id.toLowerCase();
    const other = seen.get(key);
    if (other !== undefined)
      out.push({
        index,
        id: m.id,
        kind: 'duplicate',
        message:
          other === m.id
            ? `Módulo de script "${m.id}" aparece duas vezes no projeto — cada módulo precisa de um ID próprio`
            : `Módulos de script "${other}" e "${m.id}": os IDs só diferem em maiúsculas/minúsculas e viram o MESMO ` +
              `arquivo game/scripts/${m.id}.js no Windows/macOS — renomeie um deles`,
      });
    else seen.set(key, m.id);
  });
  return out;
}

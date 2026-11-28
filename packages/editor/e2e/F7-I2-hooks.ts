/**
 * GANCHOS da I2 (F7) aplicados NA MEMÓRIA, só no build dos roteiros (os arquivos do repositório não mudam): enquanto a
 * F5 fecha, os ganchos em arquivos existentes são PEDIDOS (editor/CONTRACT.md, seção I2) e o arquiteto aplica depois.
 * Este plugin do Vite aplica exatamente os trechos pedidos ao transformar os módulos — o roteiro prova o fluxo
 * inteiro "atrás do gancho" (cliques contados a partir do Arquivo › Abrir de verdade). Se o arquivo mudou e o trecho
 * âncora sumiu, o build FALHA (o pedido precisa ser revisto); se o gancho já foi aplicado de verdade, nada é feito.
 *
 * Os mesmos trechos estão no CONTRACT (seção I2, pedidos 2–4): a sobreposição (`src/import/import.overlay.tsx`, o
 * arquivo de 1 linha que a I2 cria depois da rota — aqui o módulo entra no resultado do `import.meta.glob` das
 * sobreposições), os comandos (`src/commands-ui/import.commands.ts`) e o Backstage. O da rota (pedido 1:
 * `import-route.ts` na lista de `dev/project-server.ts` e na entrada do `launcher/package.ts`) entra pelos roteiros
 * como `ProjectServerOptions.routes` (e, no pacote, por uma entrada gerada igual à pedida).
 *
 * Dono: I2 (F7).
 */
import type { Plugin } from 'vite';

export interface HookPatch {
  /** Caminho do arquivo (relativo a `packages/editor`, com `/`). */
  file: string;
  /** Texto que já existe (âncora) e o texto novo, inserido DEPOIS (`after`) ou ANTES (`before`) dela. */
  anchor: string;
  insert: string;
  where: 'after' | 'before';
  /** Presente no arquivo = gancho já aplicado de verdade. */
  applied: string;
}

/** Pedidos 2–4 do CONTRACT (seção I2). */
export const I2_HOOKS: readonly HookPatch[] = [
  {
    // pedido 2: a sobreposição (janela, Relatório, arrastar para a tela inicial) — o arquivo novo
    // `src/import/import.overlay.tsx` = `export { IMPORT_OVERLAYS as OVERLAYS } from './overlays.tsx';`
    file: 'src/app/extensions.tsx',
    anchor:
      "const modules = import.meta.glob<{ OVERLAYS: readonly OverlayDef[] }>('../**/*.overlay.tsx', { eager: true });",
    insert:
      "\n  if (!('../import/import.overlay.tsx' in modules)) Object.assign(modules, { '../import/import.overlay.tsx': { OVERLAYS: __i2Overlays } });",
    where: 'after',
    applied: '__never__',
  },
  {
    file: 'src/app/extensions.tsx',
    anchor: '/** Sobreposições de todas as tarefas, na ordem de empilhamento. */',
    insert: "import { IMPORT_OVERLAYS as __i2Overlays } from '../import/overlays.tsx';\n",
    where: 'before',
    applied: '__never__',
  },
  {
    // pedido 3: os comandos import.pptx / import.reimport / import.report no registro (o arquivo novo
    // `src/commands-ui/import.commands.ts` = `export { COMMANDS } from '../import/commands.ts';`)
    file: 'src/commands-ui/builtin.ts',
    anchor: "const modules = import.meta.glob<CommandsModule>('./*.commands.ts', { eager: true });",
    insert:
      "\n  if (!('./import.commands.ts' in modules)) Object.assign(modules, { './import.commands.ts': __i2ImportCommands });",
    where: 'after',
    applied: '__never__',
  },
  {
    file: 'src/commands-ui/builtin.ts',
    anchor: 'export function createRegistry(',
    insert: "import * as __i2ImportCommands from '../import/commands.ts';\n",
    where: 'before',
    applied: '__never__',
  },
  {
    // pedido 4: Arquivo › Abrir › "Importar do PowerPoint…" ao lado de "Abrir pasta…"
    file: 'src/app/backstage/Backstage.tsx',
    anchor: "import { InfoForm, NewProjectForm, SaveAsForm } from './Forms.tsx';",
    insert: "\nimport { ImportButton, ImportNavItems } from '../../import/backstage.tsx';",
    where: 'after',
    applied: "from '../../import/backstage.tsx'",
  },
  {
    file: 'src/app/backstage/Backstage.tsx',
    anchor: '          Abrir pasta…\n        </Button>',
    insert: '\n        <ImportButton />',
    where: 'after',
    applied: '<ImportButton />',
  },
  {
    // pedido 4 (cont.): na coluna, com projeto importado: "Reimportar do PowerPoint" e "Relatório da importação"
    file: 'src/app/backstage/Backstage.tsx',
    anchor: "            {publish\n              ? action(\n                  'Publicar',",
    insert: '            <ImportNavItems className={styles.navItem} onClose={onClose} />\n',
    where: 'before',
    applied: '<ImportNavItems',
  },
];

/** Aplica os ganchos a um texto (o caminho decide quais). Lança se a âncora sumiu. */
export function applyHooks(file: string, code: string, hooks: readonly HookPatch[] = I2_HOOKS): string {
  let out = code.replace(/\r\n/g, '\n');
  for (const h of hooks) {
    if (h.file !== file || out.includes(h.applied)) continue;
    const i = out.indexOf(h.anchor);
    if (i < 0) throw new Error(`gancho da I2: a âncora sumiu de ${file} — revise o pedido (${h.anchor.slice(0, 60)}…)`);
    const pos = h.where === 'after' ? i + h.anchor.length : i;
    out = out.slice(0, pos) + h.insert + out.slice(pos);
  }
  return out;
}

/** Plugin do Vite que aplica os ganchos ao transformar (só no build dos roteiros). */
export function i2HooksPlugin(): Plugin {
  return {
    name: 'vnbobo-i2-hooks',
    enforce: 'pre',
    transform(code, id) {
      const path = id.replace(/\\/g, '/').split('?')[0] as string;
      const file = I2_HOOKS.find((h) => path.endsWith(`/packages/editor/${h.file}`))?.file;
      return file ? { code: applyHooks(file, code), map: null } : null;
    },
  };
}

/**
 * GANCHOS da A1 (F7, troca de artes) aplicados NA MEMÓRIA, só no build dos roteiros (os arquivos do repositório não
 * mudam) — o mesmo molde da I2 (`F7-I2-hooks.ts`): enquanto a F5 fecha, a janela, os comandos e o menu da A1 ficam
 * prontos em arquivos que os pontos de extensão NÃO recolhem (`src/art-swap/{dialog.tsx,commands.ts}`), e ligá-los é
 * PEDIDO (editor/CONTRACT.md, seção A1). Este plugin do Vite faz, ao transformar os módulos, exatamente o que os
 * arquivos de gancho pedidos fariam:
 *
 * 1. `src/art-swap/art-swap.overlay.tsx` (`export { ART_SWAP_OVERLAYS as OVERLAYS } from './dialog.tsx';`) — aqui, o
 *    módulo entra no resultado do `import.meta.glob` das sobreposições (`src/app/extensions.tsx`);
 * 2. `src/commands-ui/art-swap.commands.ts` (`export { ART_SWAP_COMMANDS as COMMANDS } from '../art-swap/commands.ts';`)
 *    — no glob dos comandos (`src/commands-ui/builtin.ts`);
 * 3. `src/art-swap/art-swap.menu.ts` (`export { ART_SWAP_MENU_ITEMS as MENU_ITEMS } from './commands.ts';`) — no glob
 *    dos menus (`src/app/menus/contrib.ts`).
 *
 * O leitor de `.pptx` (`src/art-swap/zip-core.ts`) NÃO é gancho: já está no produto (o núcleo da I1 pelo caminho do
 * fonte, carregado sob demanda).
 *
 * Âncora sumiu = o build FALHA (o pedido precisa ser revisto); gancho já aplicado de verdade = nada é feito.
 *
 * Dono: A1 (F7).
 */
import type { Plugin } from 'vite';

export interface HookPatch {
  /** Caminho do arquivo (relativo a `packages/editor`, com `/`). */
  file: string;
  /** Texto que já existe (âncora) e o texto novo, inserido DEPOIS (`after`), ANTES (`before`) ou NO LUGAR (`replace`). */
  anchor: string;
  insert: string;
  where: 'after' | 'before' | 'replace';
  /** Presente no arquivo = gancho já aplicado de verdade. */
  applied: string;
}

export const A1_HOOKS: readonly HookPatch[] = [
  {
    file: 'src/app/extensions.tsx',
    anchor:
      "const modules = import.meta.glob<{ OVERLAYS: readonly OverlayDef[] }>('../**/*.overlay.tsx', { eager: true });",
    insert:
      "\n  if (!('../art-swap/art-swap.overlay.tsx' in modules)) Object.assign(modules, { '../art-swap/art-swap.overlay.tsx': { OVERLAYS: __a1Overlays } });",
    where: 'after',
    applied: '__never__',
  },
  {
    file: 'src/app/extensions.tsx',
    anchor: '/** Sobreposições de todas as tarefas, na ordem de empilhamento. */',
    insert: "import { ART_SWAP_OVERLAYS as __a1Overlays } from '../art-swap/dialog.tsx';\n",
    where: 'before',
    applied: '__never__',
  },
  {
    file: 'src/commands-ui/builtin.ts',
    anchor: "const modules = import.meta.glob<CommandsModule>('./*.commands.ts', { eager: true });",
    insert:
      "\n  if (!('./art-swap.commands.ts' in modules)) Object.assign(modules, { './art-swap.commands.ts': { COMMANDS: __a1Commands } });",
    where: 'after',
    applied: '__never__',
  },
  {
    file: 'src/commands-ui/builtin.ts',
    anchor: 'export function createRegistry(',
    insert: "import { ART_SWAP_COMMANDS as __a1Commands } from '../art-swap/commands.ts';\n",
    where: 'before',
    applied: '__never__',
  },
  {
    file: 'src/app/menus/contrib.ts',
    anchor: "const modules = import.meta.glob<MenuItemsModule>('../../**/*.menu.ts', { eager: true });",
    insert:
      "\n  if (!('../../art-swap/art-swap.menu.ts' in modules)) Object.assign(modules, { '../../art-swap/art-swap.menu.ts': { MENU_ITEMS: __a1Menu } });",
    where: 'after',
    applied: '__never__',
  },
  {
    file: 'src/app/menus/contrib.ts',
    anchor: '/** Itens de um menu, ordenados, de todas as tarefas',
    insert: "import { ART_SWAP_MENU_ITEMS as __a1Menu } from '../../art-swap/commands.ts';\n",
    where: 'before',
    applied: '__never__',
  },
];

/** Aplica os ganchos a um texto (o caminho decide quais). Lança se a âncora sumiu. */
export function applyHooks(file: string, code: string, hooks: readonly HookPatch[] = A1_HOOKS): string {
  let out = code.replace(/\r\n/g, '\n');
  for (const h of hooks) {
    if (h.file !== file || out.includes(h.applied)) continue;
    const i = out.indexOf(h.anchor);
    if (i < 0) throw new Error(`gancho da A1: a âncora sumiu de ${file} — revise o pedido (${h.anchor.slice(0, 60)}…)`);
    if (h.where === 'replace') out = out.slice(0, i) + h.insert + out.slice(i + h.anchor.length);
    else {
      const pos = h.where === 'after' ? i + h.anchor.length : i;
      out = out.slice(0, pos) + h.insert + out.slice(pos);
    }
  }
  return out;
}

/** Plugin do Vite que aplica os ganchos ao transformar (só no build dos roteiros). */
export function a1HooksPlugin(): Plugin {
  const files = [...new Set(A1_HOOKS.map((h) => h.file))];
  return {
    name: 'vnbobo-a1-hooks',
    enforce: 'pre',
    transform(code, id) {
      const path = id.replace(/\\/g, '/').split('?')[0] as string;
      const file = files.find((f) => path.endsWith(`/packages/editor/${f}`));
      return file ? { code: applyHooks(file, code), map: null } : null;
    },
  };
}

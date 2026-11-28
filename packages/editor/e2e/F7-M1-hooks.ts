/**
 * GANCHOS da M1 (F7, ferramentas de imagem) aplicados NA MEMÓRIA, só no build do roteiro (os arquivos do repositório
 * não mudam) — o molde da A1/I2 (`F7-A1-hooks.ts`). Enquanto a F5 fecha, NADA da M1 é recolhido pelo app: a janela
 * (`tool-window.tsx`), a seção do painel Formatar (`format-section.tsx`), os comandos, o menu e o assar da pasta ficam
 * prontos em arquivos que os pontos de extensão não recolhem, e ligá-los é PEDIDO (editor/CONTRACT.md, seção M1). Este
 * plugin faz exatamente o que os arquivos/linhas pedidos fariam:
 *
 * 0. `src/image-tools/image-tools.overlay.tsx` (`export { IMAGE_TOOLS_OVERLAYS as OVERLAYS } from './tool-window.tsx';`)
 *    e `src/image-tools/image-tools.format.tsx` (`export { IMAGE_TOOLS_FORMAT_SECTIONS as FORMAT_SECTIONS } from
 *    './format-section.tsx';`) — aqui, os módulos entram no glob das sobreposições (`app/extensions.tsx`) e no das
 *    seções do painel (`panes/format/FormatPane.tsx`);
 * 1. `src/commands-ui/image-tools.commands.ts` (`export { IMAGE_TOOLS_COMMANDS as COMMANDS } from
 *    '../image-tools/ui-commands.ts';`) — aqui, o módulo entra no resultado do glob dos comandos (`builtin.ts`): o
 *    botão Remover Plano de Fundo da faixa (`picture.removeBackground`, hoje "planejado F7") passa a abrir a janela;
 * 2. `src/image-tools/image-tools.menu.ts` (`export { IMAGE_TOOLS_MENU_ITEMS as MENU_ITEMS } from './menu-items.ts';`)
 *    — no glob dos menus (`app/menus/contrib.ts`): o menu da imagem (botão direito);
 * 3. `src/io/assets.ts`: `assetResolverFor` devolve `withFolderColorBake(resolvedor, source)` — a pasta do computador
 *    com as cores exatas;
 * 4. (Pedido 3) `src/image-tools/image-tools.ribbon.tsx` (`export { IMAGE_TOOLS_RIBBON_CONTROLS as RIBBON_CONTROLS }
 *    from './crop-ratio-control.tsx';`) — no glob dos controles (`ribbon/controls.ts`) — e, em `src/ribbon/tabs.ts`
 *    (Formato da Imagem), `S('picture.transparentColor')` depois de `L('picture.removeBackground')`,
 *    `S('picture.restoreOriginal')` depois de `S('picture.reset')` e `CS('picture.cropRatio')` no grupo Tamanho.
 *
 * Âncora sumiu = o build FALHA (o pedido precisa ser revisto); gancho já aplicado de verdade = nada é feito. O 3 já foi
 * aplicado no repositório (L01, W13, 18/10) — `m1UnhooksPlugin` o desfaz só no build de comparação do peso.
 *
 * Dono: M1 (F7).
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

export const M1_HOOKS: readonly HookPatch[] = [
  {
    file: 'src/app/extensions.tsx',
    anchor:
      "const modules = import.meta.glob<{ OVERLAYS: readonly OverlayDef[] }>('../**/*.overlay.tsx', { eager: true });",
    insert:
      "\n  if (!('../image-tools/image-tools.overlay.tsx' in modules)) Object.assign(modules, { '../image-tools/image-tools.overlay.tsx': { OVERLAYS: __m1Overlays } });",
    where: 'after',
    applied: '__never__',
  },
  {
    file: 'src/app/extensions.tsx',
    anchor: '/** Sobreposições de todas as tarefas, na ordem de empilhamento. */',
    insert: "import { IMAGE_TOOLS_OVERLAYS as __m1Overlays } from '../image-tools/tool-window.tsx';\n",
    where: 'before',
    applied: '__never__',
  },
  {
    file: 'src/panes/format/FormatPane.tsx',
    anchor: "  import.meta.glob(['./pose.tsx', '../../**/*.format.tsx'], { eager: true }),",
    insert:
      "  { '../../image-tools/image-tools.format.tsx': { FORMAT_SECTIONS: __m1Format }, ...import.meta.glob(['./pose.tsx', '../../**/*.format.tsx'], { eager: true }) },",
    where: 'replace',
    applied: '__never__',
  },
  {
    file: 'src/panes/format/FormatPane.tsx',
    anchor: '/** Seções de outras tarefas (F5:',
    insert: "import { IMAGE_TOOLS_FORMAT_SECTIONS as __m1Format } from '../../image-tools/format-section.tsx';\n",
    where: 'before',
    applied: '__never__',
  },
  {
    file: 'src/commands-ui/builtin.ts',
    anchor: "const modules = import.meta.glob<CommandsModule>('./*.commands.ts', { eager: true });",
    insert:
      "\n  if (!('./image-tools.commands.ts' in modules)) Object.assign(modules, { './image-tools.commands.ts': { COMMANDS: __m1Commands } });",
    where: 'after',
    applied: '__never__',
  },
  {
    file: 'src/commands-ui/builtin.ts',
    anchor: 'export function createRegistry(',
    insert: "import { IMAGE_TOOLS_COMMANDS as __m1Commands } from '../image-tools/ui-commands.ts';\n",
    where: 'before',
    applied: '__never__',
  },
  {
    file: 'src/app/menus/contrib.ts',
    anchor: "const modules = import.meta.glob<MenuItemsModule>('../../**/*.menu.ts', { eager: true });",
    insert:
      "\n  if (!('../../image-tools/image-tools.menu.ts' in modules)) Object.assign(modules, { '../../image-tools/image-tools.menu.ts': { MENU_ITEMS: __m1Menu } });",
    where: 'after',
    applied: '__never__',
  },
  {
    file: 'src/app/menus/contrib.ts',
    anchor: '/** Itens de um menu, ordenados, de todas as tarefas',
    insert: "import { IMAGE_TOOLS_MENU_ITEMS as __m1Menu } from '../../image-tools/menu-items.ts';\n",
    where: 'before',
    applied: '__never__',
  },
  // Pedido 3: o controle Proporção ▾ (`image-tools.ribbon.tsx`) e os itens da faixa (Formato da Imagem)
  {
    file: 'src/ribbon/controls.ts',
    anchor: "const modules = import.meta.glob<RibbonControlsModule>('../**/*.ribbon.tsx', { eager: true });",
    insert:
      "\n  if (!('../image-tools/image-tools.ribbon.tsx' in modules)) Object.assign(modules, { '../image-tools/image-tools.ribbon.tsx': { RIBBON_CONTROLS: __m1Ribbon } });",
    where: 'after',
    applied: '__never__',
  },
  {
    file: 'src/ribbon/controls.ts',
    anchor: '/** Registro dos controles: planejados + os de cada tarefa',
    insert: "import { IMAGE_TOOLS_RIBBON_CONTROLS as __m1Ribbon } from '../image-tools/crop-ratio-control.tsx';\n",
    where: 'before',
    applied: '__never__',
  },
  {
    file: 'src/ribbon/tabs.ts',
    anchor: "items: [L('picture.crop'), CS('object.size')]",
    insert: "items: [L('picture.crop'), CS('picture.cropRatio'), CS('object.size')]",
    where: 'replace',
    applied: "CS('picture.cropRatio')",
  },
  {
    file: 'src/ribbon/tabs.ts',
    anchor: "          L('picture.removeBackground'),",
    insert: "\n          S('picture.transparentColor'),",
    where: 'after',
    applied: "S('picture.transparentColor')",
  },
  {
    file: 'src/ribbon/tabs.ts',
    anchor: "          S('picture.reset'),",
    insert: "\n          S('picture.restoreOriginal'),",
    where: 'after',
    applied: "S('picture.restoreOriginal')",
  },
  {
    file: 'src/io/assets.ts',
    anchor: 'export function assetResolverFor(source: ProjectSource): EditorAssetResolver {',
    insert:
      'export function assetResolverFor(source: ProjectSource): EditorAssetResolver {\n  return withFolderColorBake(__m1PlainResolverFor(source), source);\n}\n\nfunction __m1PlainResolverFor(source: ProjectSource): EditorAssetResolver {',
    where: 'replace',
    applied: 'withFolderColorBake',
  },
  {
    file: 'src/io/assets.ts',
    anchor: "import { pendingAssetsForSource } from './pending-assets.ts';",
    insert: "\nimport { withFolderColorBake } from '../image-tools/bake-folder.ts';",
    where: 'after',
    applied: 'withFolderColorBake',
  },
];

/** Aplica os ganchos a um texto (o caminho decide quais). Lança se a âncora sumiu. */
export function applyHooks(file: string, code: string, hooks: readonly HookPatch[] = M1_HOOKS): string {
  let out = code.replace(/\r\n/g, '\n');
  const original = out;
  for (const h of hooks) {
    if (h.file !== file || original.includes(h.applied)) continue;
    const i = out.indexOf(h.anchor);
    if (i < 0) throw new Error(`gancho da M1: a âncora sumiu de ${file} — revise o pedido (${h.anchor.slice(0, 60)}…)`);
    if (h.where === 'replace') out = out.slice(0, i) + h.insert + out.slice(i + h.anchor.length);
    else {
      const pos = h.where === 'after' ? i + h.anchor.length : i;
      out = out.slice(0, pos) + h.insert + out.slice(pos);
    }
  }
  return out;
}

/**
 * Ganchos da M1 que JÁ foram aplicados de verdade no repositório: o Pedido 2 (`io/assets.ts` + `io/open.ts`), aplicado
 * pela L01 (F6, W13) em 18/10/2026. Para o PESO (pronto (e)) o build de comparação precisa ficar SEM a M1 inteira, então
 * o roteiro os desfaz NA MEMÓRIA só nesse build (`m1UnhooksPlugin`). Texto ausente = não aplicado: nada a desfazer.
 */
export const M1_APPLIED_IN_REPO: readonly { file: string; find: string; replace: string }[] = [
  {
    file: 'src/io/assets.ts',
    find: "import { withFolderColorBake } from '../image-tools/bake-folder.ts';\n",
    replace: '',
  },
  {
    file: 'src/io/assets.ts',
    find: 'return withFolderColorBake(plainResolverFor(source), source);',
    replace: 'return plainResolverFor(source);',
  },
  {
    file: 'src/io/open.ts',
    find: "import { folderColorBakeAvailable } from '../image-tools/bake-folder.ts';\n",
    replace: '',
  },
  { file: 'src/io/open.ts', find: '!folderColorBakeAvailable() &&', replace: '' },
];

/** Desfaz num texto os ganchos já aplicados no repositório (o caminho decide quais). */
export function removeAppliedHooks(
  file: string,
  code: string,
  applied: readonly { file: string; find: string; replace: string }[] = M1_APPLIED_IN_REPO,
): string {
  let out = code.replace(/\r\n/g, '\n');
  for (const a of applied) if (a.file === file) out = out.split(a.find).join(a.replace);
  return out;
}

const pathOf = (id: string): string => id.replace(/\\/g, '/').split('?')[0] as string;

/** Plugin do Vite do build de COMPARAÇÃO do peso: o editor sem NADA da M1 (desfaz o que já foi aplicado). */
export function m1UnhooksPlugin(): Plugin {
  const files = [...new Set(M1_APPLIED_IN_REPO.map((h) => h.file))];
  return {
    name: 'vnbobo-m1-unhooks',
    enforce: 'pre',
    transform(code, id) {
      const path = pathOf(id);
      const file = files.find((f) => path.endsWith(`/packages/editor/${f}`));
      return file ? { code: removeAppliedHooks(file, code), map: null } : null;
    },
  };
}

/** Plugin do Vite que aplica os ganchos ao transformar (só no build do roteiro). */
export function m1HooksPlugin(): Plugin {
  const files = [...new Set(M1_HOOKS.map((h) => h.file))];
  return {
    name: 'vnbobo-m1-hooks',
    enforce: 'pre',
    transform(code, id) {
      const path = pathOf(id);
      const file = files.find((f) => path.endsWith(`/packages/editor/${f}`));
      return file ? { code: applyHooks(file, code), map: null } : null;
    },
  };
}

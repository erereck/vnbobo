/**
 * Só para os ROTEIROS da U1 enquanto os ganchos não estão ligados: monta o build de produção do editor COMO SE
 * os arquivos de ligação pedidos já existissem (`src/update/update.{status,overlay,options}.tsx` e
 * `src/commands-ui/update.commands.ts` — CONTRACT do editor, seção U1). Um plugin do Vite acrescenta os módulos da
 * U1 ao resultado dos `import.meta.glob` dos pontos de extensão, NO BUILD — nenhum arquivo do editor é tocado (a
 * F5 e o `npm run dev` de quem estiver trabalhando não veem nada). Se um ponto mudar de forma, o plugin FALHA
 * (o roteiro nunca testa um editor sem a interface da atualização achando que tem).
 */
import { resolve } from 'node:path';
import type { Plugin } from 'vite';

const EDITOR_DIR = resolve(import.meta.dirname, '..', '..');

interface Injection {
  /** O arquivo do editor (fim do caminho). */
  readonly file: string;
  /** O padrão do glob (como está no código). */
  readonly pattern: string;
  /** A chave fingida no resultado do glob e o que ela "exporta". */
  readonly key: string;
  readonly importPath: string;
  readonly alias: string;
  readonly exportName: string;
  readonly from: string;
}

/** Os pontos de extensão em que a U1 entra (o que os arquivos de ligação pedidos fariam). */
export const UPDATE_UI_INJECTIONS: readonly Injection[] = [
  {
    file: '/src/app/extensions.tsx',
    pattern: '../**/*.status.tsx',
    key: '../update/update.status.tsx',
    importPath: '../update/status-item.tsx',
    alias: '__u1Status',
    exportName: 'STATUS_ITEMS',
    from: 'UPDATE_STATUS_ITEMS',
  },
  {
    file: '/src/app/extensions.tsx',
    pattern: '../**/*.overlay.tsx',
    key: '../update/update.overlay.tsx',
    importPath: '../update/dialog.tsx',
    alias: '__u1Overlay',
    exportName: 'OVERLAYS',
    from: 'UPDATE_OVERLAYS',
  },
  {
    file: '/src/app/extensions.tsx',
    pattern: '../**/*.options.tsx',
    key: '../update/update.options.tsx',
    importPath: '../update/options-section.tsx',
    alias: '__u1Options',
    exportName: 'OPTION_SECTIONS',
    from: 'UPDATE_OPTION_SECTIONS',
  },
  {
    file: '/src/commands-ui/builtin.ts',
    pattern: './*.commands.ts',
    key: './update.commands.ts',
    importPath: '../update/commands.ts',
    alias: '__u1Commands',
    exportName: 'COMMANDS',
    from: 'UPDATE_COMMANDS',
  },
];

const escape = (s: string): string => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

/** Acrescenta os módulos da U1 aos globs (falha se o ponto não estiver como esperado). */
export function injectUpdateUi(code: string, id: string): string | null {
  const norm = id.replace(/\\/g, '/').split('?')[0] ?? '';
  const mine = UPDATE_UI_INJECTIONS.filter((i) => norm.endsWith(i.file));
  if (!mine.length) return null;
  let out = code;
  const imports: string[] = [];
  for (const i of mine) {
    const re = new RegExp(
      `import\\.meta\\.glob(<[^>]*>)?\\(\\s*'${escape(i.pattern)}'\\s*,\\s*\\{\\s*eager:\\s*true,?\\s*\\}\\s*\\)`,
    );
    if (!re.test(out)) throw new Error(`U1: o ponto de extensão "${i.pattern}" mudou em ${i.file}`);
    out = out.replace(
      re,
      (glob) => `({ ...${glob}, ${JSON.stringify(i.key)}: { ${i.exportName}: ${i.alias}.${i.from} } })`,
    );
    imports.push(`import * as ${i.alias} from ${JSON.stringify(i.importPath)};`);
  }
  return `${imports.join('\n')}\n${out}`;
}

/** O plugin (ordem `pre`: antes do Vite transformar os globs). */
export function updateUiPlugin(): Plugin {
  const seen = new Set<string>();
  return {
    name: 'vnbobo-u1-interface',
    enforce: 'pre',
    transform(code, id) {
      const r = injectUpdateUi(code, id);
      if (r === null) return null;
      seen.add(id.replace(/\\/g, '/').split('?')[0] ?? id);
      return { code: r, map: null };
    },
    buildEnd(err) {
      if (!err && seen.size < 2)
        this.error(`U1: só ${seen.size} dos 2 arquivos dos pontos de extensão passaram pelo plugin`);
    },
  };
}

/** Build de PRODUÇÃO do editor com a interface da atualização (para o pacote dos roteiros). */
export async function buildEditorWithUpdateUi(outDir: string): Promise<void> {
  const { build } = await import('vite');
  const { editorConfig } = await import('../../vite.config.ts');
  const cfg = editorConfig({ outDir });
  await build({
    ...cfg,
    plugins: [updateUiPlugin(), ...(cfg.plugins ?? [])],
    build: { ...cfg.build, sourcemap: false },
    configFile: false,
    root: EDITOR_DIR,
    logLevel: 'warn',
  });
}

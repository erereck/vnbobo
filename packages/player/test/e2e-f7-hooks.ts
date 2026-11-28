/**
 * R1 (F7) — os GANCHOS que a R1 pede no PLAYER (`app.ts`, `main.ts`, `index.html` — donos: L04 da F6; hoje a F5),
 * escritos como DADOS (trecho exato de hoje → trecho com o gancho), mais os do runtime
 * (`runtime/test/dom-f7-version-hooks.ts`). É a mesma lista do pedido no CONTRACT.md do player, e a que o `vite build`
 * dos testes aplica (plugin `r1HooksPlugin`) para provar a R1 no Edge ANTES de o dono aplicar. Gancho já aplicado no
 * código (o `marker` está no arquivo) = pulado; âncora que mudou = erro com o nome do gancho.
 */
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import type { Plugin } from 'vite';
import { applyHooks, R1_RUNTIME_HOOKS, type HookPatch } from '../../runtime/test/dom-f7-version-hooks.ts';
import { FILE_NOTICE_BODY, FILE_NOTICE_HEAD } from '../src/version/file-notice.ts';

export { applyHooks, R1_RUNTIME_HOOKS, type HookPatch };

const OWNER = 'L04 da F6 (player/src/**, index.html); hoje a F5';

/** Ganchos da R1 no `@vnbobo/player`. */
export const R1_PLAYER_HOOKS: readonly HookPatch[] = [
  {
    id: 'app-import-runtime',
    file: 'packages/player/src/app.ts',
    owner: OWNER,
    marker: '  createVersionedSlideSource,\n',
    find: '  createFetchSlideSource,\n  createGame,\n',
    replace: '  createGame,\n',
  },
  {
    id: 'app-import-runtime-2',
    file: 'packages/player/src/app.ts',
    owner: OWNER,
    marker: '  createVersionedSlideSource,\n',
    find: '  createSaveStore,\n  GameStartError,\n',
    replace: '  createSaveStore,\n  createVersionedSlideSource,\n  GameStartError,\n',
  },
  {
    id: 'app-import-version',
    file: 'packages/player/src/app.ts',
    owner: OWNER,
    marker: "from './version/index.ts';",
    find: "import { createBuildAssetResolver } from './assets.ts';\n",
    replace:
      "import { attachVersionToApp, versionedAssetResolver, type AppVersionRecovery } from './version/index.ts';\n",
  },
  {
    id: 'app-field',
    file: 'packages/player/src/app.ts',
    owner: OWNER,
    marker: '  private version: AppVersionRecovery | null = null;\n',
    find: '  private vn: VnLayer | null = null;\n',
    replace:
      '  private vn: VnLayer | null = null;\n' +
      '  /** R1 (F7): versão nova publicada no meio do jogo (`version/`). */\n' +
      '  private version: AppVersionRecovery | null = null;\n',
  },
  {
    id: 'app-resolver',
    file: 'packages/player/src/app.ts',
    owner: OWNER,
    marker: 'versionedAssetResolver(this.manifest, this.gameBase)',
    find: '    this.resolver = createBuildAssetResolver(this.manifest, this.gameBase);\n',
    replace:
      '    // R1 (F7): o resolvedor troca de versão por dentro (o jogo recebe este objeto uma vez)\n' +
      '    this.resolver = versionedAssetResolver(this.manifest, this.gameBase);\n',
  },
  {
    id: 'app-source',
    file: 'packages/player/src/app.ts',
    owner: OWNER,
    marker: 'const source = createVersionedSlideSource(',
    find: '    const source = createFetchSlideSource(this.gameBase, this.project, {\n',
    replace: '    const source = createVersionedSlideSource(this.gameBase, this.project, {\n',
  },
  {
    id: 'app-attach',
    file: 'packages/player/src/app.ts',
    owner: OWNER,
    marker: 'this.version = attachVersionToApp(',
    find: '    this.game.on((e) => this.onGameEvent(e));\n',
    // 3 linhas (PLANO_F7 §2.1: ≤ 5 por gancho); o resto mora em `src/version/app-hook.ts`
    replace:
      '    this.game.on((e) => this.onGameEvent(e));\n' +
      '    // R1 (F7): versão nova publicada no meio do jogo — relê e continua (`version/`)\n' +
      '    this.version = attachVersionToApp(source, this.game, this.resolver, this.ui, this.gameBase, this.cleanups);\n' +
      '    this.version.listen((l, m) => this.note(l, m), (p, m) => void ((this.project = p), (this.manifest = m)));\n',
  },
  {
    id: 'app-offer-update',
    file: 'packages/player/src/app.ts',
    owner: OWNER,
    marker: 'this.version?.offerUpdate(apply);',
    find: '    this.updateOffer = apply;\n',
    replace:
      '    this.updateOffer = apply;\n' +
      '    this.version?.offerUpdate(apply); // R1 (F7): também no jogo, fora de slide de fala\n',
  },
  {
    id: 'app-prune-after-download',
    file: 'packages/player/src/app.ts',
    owner: OWNER,
    marker: 'void this.version?.prune();',
    find: "        this.ui.toast('Capítulo baixado: dá para jogar sem internet');\n",
    replace:
      "        this.ui.toast('Capítulo baixado: dá para jogar sem internet');\n" +
      '        void this.version?.prune(); // R1 (F7): os pedaços que ninguém cita mais saem do cache\n',
  },
  {
    id: 'main-import',
    file: 'packages/player/src/main.ts',
    owner: OWNER,
    marker: "from './version/file-notice.ts';",
    find: "import { bootPlayer, parsePlayerUrl } from './index.ts';\n",
    replace:
      "import { bootPlayer, parsePlayerUrl } from './index.ts';\nimport { removeFileNotice } from './version/file-notice.ts';\n",
  },
  {
    id: 'main-remove-notice',
    file: 'packages/player/src/main.ts',
    owner: OWNER,
    marker: 'removeFileNotice(document);',
    find: "const root = document.getElementById('app') ?? document.body;\n",
    replace:
      '// R1 (F7): o módulo carregou (endereço de verdade): o aviso do `file://` sai\n' +
      'removeFileNotice(document);\n' +
      "const root = document.getElementById('app') ?? document.body;\n",
  },
  {
    id: 'html-head',
    file: 'packages/player/index.html',
    owner: OWNER,
    marker: '.nvp-file-notice {',
    find: '    <!--vnbobo:head (o `vnbobo build` substitui por título, descrição e Open Graph do jogo)-->\n',
    replace:
      FILE_NOTICE_HEAD +
      '    <!--vnbobo:head (o `vnbobo build` substitui por título, descrição e Open Graph do jogo)-->\n',
  },
  {
    id: 'html-body',
    file: 'packages/player/index.html',
    owner: OWNER,
    marker: 'id="nvp-file-notice"',
    find: '    <div id="app"></div>\n',
    replace: FILE_NOTICE_BODY + '    <div id="app"></div>\n',
  },
];

/** Todos os ganchos da R1 (runtime + player). */
export const R1_HOOKS: readonly HookPatch[] = [...R1_RUNTIME_HOOKS, ...R1_PLAYER_HOOKS];

/** A CSP que a L04 da F6 vai pôr no `index.html` (PLANO_F6 L04-A) — SIMULADA no build dos testes enquanto não entra. */
export const L04_CSP = "script-src 'self'; object-src 'none'; base-uri 'self'; worker-src 'self'";

export interface HookReport {
  applied: Set<string>;
  already: Set<string>;
}

/**
 * Plugin do Vite que aplica os ganchos no código-fonte ANTES de qualquer transformação (TS cru, HTML cru). `csp`:
 * acrescenta a meta CSP da L04 quando o `index.html` ainda não tem uma.
 */
export function r1HooksPlugin(report: HookReport, opts: { csp?: boolean } = {}): Plugin {
  const apply = (id: string, code: string): string => {
    const file = id.split('?')[0]?.replace(/\\/g, '/') ?? id;
    if (!R1_HOOKS.some((h) => file.endsWith(h.file))) return code;
    const r = applyHooks(file, code, R1_HOOKS);
    for (const a of r.applied) report.applied.add(a);
    for (const a of r.already) report.already.add(a);
    return r.code;
  };
  return {
    name: 'vnbobo-r1-hooks',
    enforce: 'pre',
    transform(code, id) {
      // só o fonte cru (`.ts`); o HTML passa pelo `transformIndexHtml` (e o `<style>` embutido vira um módulo virtual
      // `index.html?html-proxy&inline-css…` — não é o HTML)
      if (id.includes('?') || !/\.ts$/.test(id)) return null;
      const out = apply(id, code);
      return out === code ? null : { code: out, map: null };
    },
    transformIndexHtml: {
      order: 'pre',
      handler(html, ctx) {
        let out = apply(ctx.filename, html);
        if (opts.csp && !/http-equiv="Content-Security-Policy"/i.test(out))
          out = out.replace(
            '<meta charset="UTF-8" />',
            `<meta charset="UTF-8" />\n    <meta http-equiv="Content-Security-Policy" content="${L04_CSP}" />`,
          );
        return out;
      },
    },
  };
}

export const PLAYER_DIR = resolve(import.meta.dirname, '..');

/** `vite build` do player COM os ganchos da R1 (pasta temporária; `packages/player/dist` intocado). */
export async function buildHookedPlayer(opts: { csp?: boolean } = {}): Promise<{
  dir: string;
  report: HookReport;
  dispose(): void;
}> {
  const dir = mkdtempSync(join(tmpdir(), 'vnbobo-r1-player-'));
  const report: HookReport = { applied: new Set(), already: new Set() };
  const { build } = await import('vite');
  // como o `buildPlayerOnce` (support/edge.ts): `import.meta.env.PROD` só liga com NODE_ENV=production
  const prevEnv = process.env.NODE_ENV;
  process.env.NODE_ENV = 'production';
  try {
    await build({
      root: PLAYER_DIR,
      configFile: join(PLAYER_DIR, 'vite.config.ts'),
      mode: 'production',
      logLevel: 'warn',
      plugins: [r1HooksPlugin(report, opts)],
      build: { outDir: dir, emptyOutDir: true, sourcemap: false },
    });
  } finally {
    if (prevEnv === undefined) delete process.env.NODE_ENV;
    else process.env.NODE_ENV = prevEnv;
  }
  return {
    dir,
    report,
    dispose: () => {
      try {
        rmSync(dir, { recursive: true, force: true });
      } catch {
        // pasta temporária
      }
    },
  };
}

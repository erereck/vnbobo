/**
 * Mundos SINTÉTICOS dos testes da L04-A (F6) na CLI: a fixture `minimal` do formato numa raiz temporária com o layout
 * `local/`, um player FALSO (o bundle real é do player) e uma pasta `scripts/` escrita pelo teste — inclusive os
 * arquivos de ATAQUE do critério (h) (PLANO_F6 L04): `postcss.config.mjs`/`vite.config.mjs` que gravam um marcador,
 * `.env` com `VITE_SEGREDO`, arquivos "secretos" fora de `scripts/`. Nada dos jogos.
 */
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import type { ModuleDecl, Project } from '@vnbobo/format';
import { REPO_ROOT, vnboboPaths, type CliIO, type VnboboPaths } from '../src/index.ts';

export const MINIMAL = resolve(REPO_ROOT, 'packages/format/fixtures/minimal');
export const LOGIC = resolve(REPO_ROOT, 'packages/format/fixtures/logic');
export const NOW = (): Date => new Date('2026-10-19T12:00:00.000Z');
/** Valor do `.env` que NÃO pode aparecer em nenhum arquivo gerado. */
export const SECRET_ENV = 'vazou-o-env-1234';
/** Conteúdo dos arquivos de fora de `scripts/` que NÃO podem aparecer no site. */
export const SECRET_FILE = 'SEGREDO-DO-PC-5678';

const roots: string[] = [];

/** Apaga as raízes criadas (chamar no `afterAll`). */
export function cleanupScriptWorlds(): void {
  for (const r of roots.splice(0)) rmSync(r, { recursive: true, force: true });
}

export interface ScriptWorld {
  root: string;
  paths: VnboboPaths;
  id: string;
  /** `local/projects/<id>`. */
  dir: string;
  player: string;
  cacheDir: string;
  /** Arquivo que os configs maliciosos gravam se forem EXECUTADOS. */
  marker: string;
}

/** Código que grava o marcador (o que um `postcss.config.mjs`/`vite.config.mjs` malicioso faria). */
const evil = (marker: string): string =>
  `import fs from 'node:fs';\nfs.writeFileSync(${JSON.stringify(marker)}, 'rodou');\nexport default {};\n`;

/**
 * Raiz temporária com `local/projects/<id>` (cópia da fixture `minimal` ou `logic`), um player falso, os arquivos de
 * ATAQUE e os `scripts` pedidos (caminho relativo a `scripts/` → texto). `modules` entra no `project.json`.
 */
export function makeScriptWorld(
  opts: {
    fixture?: 'minimal' | 'logic';
    scripts?: Record<string, string>;
    modules?: ModuleDecl[];
    playerHtml?: string;
  } = {},
): ScriptWorld {
  const root = mkdtempSync(join(tmpdir(), 'vnbobo-cli-l04-'));
  roots.push(root);
  const paths = vnboboPaths(root);
  const id = opts.fixture === 'logic' ? 'logica' : 'minimal';
  const dir = join(paths.projects, id);
  cpSync(opts.fixture === 'logic' ? LOGIC : MINIMAL, dir, { recursive: true });
  const marker = join(root, 'MARCADOR-codigo-do-projeto-rodou.txt');
  // ataques do critério (h): configs que EXECUTAM se forem carregados, `.env` com VITE_*, arquivos de fora
  for (const d of [dir, join(dir, 'scripts')]) {
    mkdirSync(d, { recursive: true });
    for (const f of ['postcss.config.mjs', 'postcss.config.js', 'vite.config.mjs'])
      writeFileSync(join(d, f), evil(marker));
    writeFileSync(join(d, '.env'), `VITE_SEGREDO=${SECRET_ENV}\n`);
    writeFileSync(join(d, '.env.production'), `VITE_SEGREDO=${SECRET_ENV}\n`);
  }
  writeFileSync(join(dir, 'segredo.txt'), SECRET_FILE);
  writeFileSync(join(dir, 'x'), SECRET_FILE);
  writeFileSync(join(paths.projects, 'fora.ts'), `export default ${JSON.stringify(SECRET_FILE)};\n`);
  for (const [rel, text] of Object.entries(opts.scripts ?? {})) {
    const abs = join(dir, 'scripts', rel);
    mkdirSync(dirname(abs), { recursive: true });
    writeFileSync(abs, text);
  }
  if (opts.modules) {
    const p = JSON.parse(readFileSync(join(dir, 'project.json'), 'utf8')) as Project;
    p.modules = [...(p.modules ?? []).filter((m) => !m.entry.startsWith('scripts/')), ...opts.modules];
    writeFileSync(join(dir, 'project.json'), JSON.stringify(p, null, 2));
  }
  return {
    root,
    paths,
    id,
    dir,
    player: fakePlayer(root, opts.playerHtml),
    cacheDir: join(paths.cache, 'assets'),
    marker,
  };
}

/** Player falso com o que o build precisa: marcador do head, manifest, sw.js com precache. */
export function fakePlayer(root: string, html?: string): string {
  const dir = join(root, 'player-dist');
  mkdirSync(join(dir, 'assets'), { recursive: true });
  writeFileSync(
    join(dir, 'index.html'),
    html ??
      `<!doctype html>\n<html lang="pt-BR">\n  <head>\n    <meta charset="UTF-8" />\n    <title>VNbobo</title>\n    <!--vnbobo:head (substituído)-->\n    <script type="module" crossorigin src="./assets/index-abc.js"></script>\n  <link rel="manifest" href="./manifest.webmanifest"></head>\n  <body><div id="app"></div></body>\n</html>\n`,
  );
  writeFileSync(join(dir, 'assets', 'index-abc.js'), 'console.log("player");\n');
  writeFileSync(
    join(dir, 'manifest.webmanifest'),
    JSON.stringify({ name: 'VNbobo', short_name: 'VNbobo', start_url: './', display: 'fullscreen', icons: [] }),
  );
  writeFileSync(
    join(dir, 'sw.js'),
    `define(["./workbox-x"],function(e){e.precacheAndRoute([{url:"manifest.webmanifest",revision:"${'b'.repeat(32)}"},{url:"index.html",revision:"${'a'.repeat(32)}"}],{})});\n`,
  );
  return dir;
}

/** Todos os arquivos de uma pasta (caminhos relativos com `/`). */
export function listAll(dir: string, rel = ''): string[] {
  if (!existsSync(join(dir, rel))) return [];
  const out: string[] = [];
  for (const e of readdirSync(join(dir, rel), { withFileTypes: true })) {
    const r = rel ? `${rel}/${e.name}` : e.name;
    if (e.isDirectory()) out.push(...listAll(dir, r));
    else out.push(r);
  }
  return out.sort();
}

/** Algum arquivo (texto) da pasta contém algum dos `needles`? Devolve `arquivo: needle`. */
export function findInFiles(dir: string, needles: readonly string[]): string[] {
  const hits: string[] = [];
  for (const f of listAll(dir)) {
    const text = readFileSync(join(dir, f)).toString('latin1');
    for (const n of needles) if (text.includes(n)) hits.push(`${f}: ${n}`);
  }
  return hits;
}

export function capture(): CliIO & { text: () => string; lines: string[] } {
  const lines: string[] = [];
  return { out: (l) => lines.push(l), err: (l) => lines.push(l), text: () => lines.join('\n'), lines };
}

/**
 * Script SINTÉTICO de ~150 linhas no molde do Heli de aceitação (F6_DESENHO §D7.7): fábrica pelo `vnbobo/kit`
 * (`defineGame`, `createSpawner`, `overlaps`, `countdownText`), FORMAS sintéticas, `ctx.go.end`. Só para empacotar
 * (o tipo do `ctx` é da L10/L02).
 */
export function heliScript(): string {
  const lines = [
    "import type { ModuleContext } from 'vnbobo';",
    "import { defineGame, createSpawner, overlaps, countdownText, clamp } from 'vnbobo/kit';",
    "import { CONFIG, type HeliConfig } from './heli-config.ts';",
    '',
    '/** Heli sintético: sobe/desce com ↑ ↓, atira com Fogo, desvia dos blocos até o tempo acabar. */',
    'interface Bloco {',
    '  x: number;',
    '  y: number;',
    '  vx: number;',
    '  vivo: boolean;',
    '}',
    '',
    'export default defineGame({',
    "  id: 'heli-sintetico',",
    "  title: 'Heli (sintético)',",
    '  create(ctx: ModuleContext) {',
    '    const cfg: HeliConfig = { ...CONFIG };',
    "    const heli = ctx.obj('Heli');",
    "    const tempo = ctx.find('Tempo');",
    "    const blocos = createSpawner(ctx, 'Bloco', 'bloco');",
    '    let y = heli.y;',
    '    let vy = 0;',
    '    let restante = cfg.duracao;',
    '    let tiros = 0;',
    '    let pontos = 0;',
    '    const vivos: Bloco[] = [];',
    "    ctx.controls(['up', 'down', 'fire'], { layout: 'split' });",
  ];
  for (let i = 0; i < 16; i++)
    lines.push(
      `    const regra${i} = (b: Bloco): boolean => b.x < ${100 + i * 10} && b.y > ${i * 5} && b.vivo;`,
      `    if (cfg.extra > ${i}) vivos.push({ x: ${400 + i * 20}, y: ${30 + i * 25}, vx: -${60 + i}, vivo: true });`,
    );
  lines.push(
    '    function atualizarTempo(): void {',
    "      if (tempo) tempo.setText(countdownText(restante, { format: 'mm:ss' }));",
    '    }',
    '    function atirar(): void {',
    '      tiros++;',
    '      for (const b of vivos) {',
    '        if (!b.vivo) continue;',
    '        if (Math.abs(b.y - y) < cfg.mira) {',
    '          b.vivo = false;',
    '          pontos++;',
    "          ctx.vars.set('Placar', pontos);",
    '          break;',
    '        }',
    '      }',
    '    }',
    '    function bateu(): boolean {',
    '      const caixa = { x: heli.x, y, w: heli.w, h: heli.h };',
    '      return vivos.some((b) => b.vivo && overlaps(caixa, { x: b.x, y: b.y, w: 40, h: 40 }));',
    '    }',
    '    atualizarTempo();',
    '    return {',
    '      tick(dt: number) {',
    "        if (ctx.input.down('up')) vy -= cfg.subida * dt;",
    "        if (ctx.input.down('down')) vy += cfg.subida * dt;",
    "        if (ctx.input.pressed('fire')) atirar();",
    '        vy = clamp(vy + cfg.gravidade * dt, -cfg.vmax, cfg.vmax);',
    '        y = clamp(y + vy * dt, 0, ctx.stage.h - heli.h);',
    '        heli.moveTo(heli.x, y);',
    '        for (const b of vivos) {',
    '          b.x += b.vx * dt;',
    '          if (b.x < -50) b.x = ctx.stage.w + ctx.rand.int(0, 200);',
    '        }',
    '        if (ctx.rand.chance(cfg.chance * dt)) blocos.spawn({ x: ctx.stage.w, y: ctx.rand.int(0, ctx.stage.h - 40) });',
    '        restante = Math.max(0, restante - dt);',
    '        atualizarTempo();',
  );
  for (let i = 0; i < 16; i++)
    lines.push(`        if (regra${i}(vivos[${i}] ?? { x: 0, y: 0, vx: 0, vivo: false })) pontos += 0;`);
  lines.push(
    "        if (bateu()) return ctx.go.end('perdeu');",
    "        if (restante <= 0) return ctx.go.end(pontos >= cfg.meta ? 'venceu' : 'perdeu');",
    '      },',
    '      exit() {',
    '        blocos.clear();',
    "        ctx.log('info', `tiros: ${tiros}, pontos: ${pontos}`);",
    '      },',
    '      devWin() {',
    '        pontos = cfg.meta;',
    '      },',
    '    };',
    '  },',
    '});',
    '',
    '/** Para "Executar macro:": soma pontos (args posicionais, como o formato grava). */',
    'export function bonus(api: { vars: { get(n: string): unknown; set(n: string, v: number): void } }, n = 1): void {',
    "  api.vars.set('Placar', Number(api.vars.get('Placar') ?? 0) + n);",
    '}',
  );
  return `${lines.join('\n')}\n`;
}

/** O arquivo de configuração que o `heliScript` importa (relativo, dentro de `scripts/`). */
export const HELI_CONFIG = [
  'export interface HeliConfig {',
  '  duracao: number;',
  '  subida: number;',
  '  gravidade: number;',
  '  vmax: number;',
  '  mira: number;',
  '  chance: number;',
  '  meta: number;',
  '  extra: number;',
  '}',
  'export const CONFIG: HeliConfig = {',
  '  duracao: 30,',
  '  subida: 900,',
  '  gravidade: 300,',
  '  vmax: 400,',
  '  mira: 24,',
  '  chance: 0.8,',
  '  meta: 5,',
  '  extra: 6,',
  '};',
  '',
].join('\n');

/**
 * Mundos SINTÉTICOS dos testes da F7 na CLI (B1 — `build-f7*.test.ts`, `export-f7*`, `deploy-f7*`): a fixture `minimal`
 * do formato copiada para uma raiz temporária com o layout `local/`, um player FALSO (o bundle real é do player) e
 * uma seção grande para os pedaços. Nada dos jogos.
 */
import { cpSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import type { Project, SectionFile, Slide, TextBody } from '@vnbobo/format';
import { REPO_ROOT, vnboboPaths, type CliIO, type VnboboPaths } from '../src/index.ts';

export const FIXTURE = resolve(REPO_ROOT, 'packages/format/fixtures/minimal');
export const NOW = (): Date => new Date('2026-10-18T12:00:00.000Z');

const roots: string[] = [];

/** Apaga as raízes criadas (chamar no `afterAll`). */
export function cleanupRoots(): void {
  for (const r of roots.splice(0)) rmSync(r, { recursive: true, force: true });
}

export interface World {
  root: string;
  paths: VnboboPaths;
  /** `local/projects/minimal`. */
  dir: string;
  player: string;
  /** Cache do build (`local/.cache/assets` da raiz temporária). */
  cacheDir: string;
}

/** Raiz temporária com `local/projects/minimal` (cópia da fixture) e um player falso. */
export function makeWorld(): World {
  const root = mkdtempSync(join(tmpdir(), 'vnbobo-cli-f7-'));
  roots.push(root);
  const paths = vnboboPaths(root);
  const dir = join(paths.projects, 'minimal');
  cpSync(FIXTURE, dir, { recursive: true });
  return { root, paths, dir, player: fakePlayer(root), cacheDir: join(paths.cache, 'assets') };
}

/** Player falso com o que o build precisa: marcador do head, manifest, sw.js com precache. */
export function fakePlayer(root: string): string {
  const dir = join(root, 'player-dist');
  mkdirSync(join(dir, 'assets'), { recursive: true });
  writeFileSync(
    join(dir, 'index.html'),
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

export const readJson = <T>(p: string): T => JSON.parse(readFileSync(p, 'utf8')) as T;

/** Todos os arquivos de uma pasta (caminhos relativos com `/`). */
export function listAll(dir: string, rel = ''): string[] {
  const out: string[] = [];
  for (const e of readdirSync(join(dir, rel), { withFileTypes: true })) {
    const r = rel ? `${rel}/${e.name}` : e.name;
    if (e.isDirectory()) out.push(...listAll(dir, r));
    else out.push(r);
  }
  return out.sort();
}

export function capture(): CliIO & { text: () => string; lines: string[] } {
  const lines: string[] = [];
  return { out: (l) => lines.push(l), err: (l) => lines.push(l), text: () => lines.join('\n'), lines };
}

/** Caixa de texto mínima (fonte livre; o que o formato exige). */
const textBody = (text: string): TextBody => ({
  insets: { l: 7.2, t: 3.6, r: 7.2, b: 3.6 },
  anchor: 't',
  wrap: true,
  autofit: 'none',
  paragraphs: [{ runs: [{ text, font: 'Arimo', size: 18, color: '#FFFFFF' }] }],
});

/**
 * Troca a seção da fixture por `n` slides simples (`demo.s1000…`): com 120, 3 pedaços de 50/50/20. Cada slide tem
 * uma caixa de texto (`texto`), para "mudar 1 slide" mudar o conteúdo de UM pedaço.
 */
export function bigSection(dir: string, n = 120): string[] {
  const p = readJson<Project>(join(dir, 'project.json'));
  const ids = Array.from({ length: n }, (_, i) => `demo.s${1000 + i}`);
  const slides: Slide[] = ids.map((id, i) => ({
    id,
    hidden: false,
    kind: 'cutscene',
    background: { type: 'solid', color: '#000000' },
    objects: [
      {
        id: `${id}/1`,
        kind: 'shape',
        name: 'Texto',
        x: 10,
        y: 10,
        w: 200,
        h: 40,
        geometry: { preset: 'rect' },
        fill: { type: 'none' },
        text: textBody(`fala ${i}`),
      },
    ],
    advance: i === ids.length - 1 ? { onClick: false } : { onClick: false, afterMs: 1000 },
  }));
  p.start = ids[0]!;
  p.chapters[0]!.start = ids[0]!;
  p.chapters[0]!.sections[0]!.slides = ids;
  delete p.chapters[0]!.sections[0]!.hidden;
  writeFileSync(join(dir, 'project.json'), JSON.stringify(p));
  writeFileSync(
    join(dir, 'chapters/demo/main.json'),
    JSON.stringify({ format: 'novelo/1', chapter: 'demo', section: 'main', slides } satisfies SectionFile),
  );
  return ids;
}

/** Muda o texto do slide `i` da seção (só ele). */
export function editSlideText(dir: string, i: number, text: string): void {
  const file = join(dir, 'chapters/demo/main.json');
  const sec = readJson<SectionFile>(file);
  const o = sec.slides[i]!.objects[0]!;
  if (o.kind !== 'shape' || !o.text) throw new Error('slide sem texto');
  o.text.paragraphs = textBody(text).paragraphs;
  writeFileSync(file, JSON.stringify(sec));
}

/** Grava o `publish.json` na pasta do projeto. */
export function writePublishJson(dir: string, doc: unknown): void {
  writeFileSync(join(dir, 'publish.json'), typeof doc === 'string' ? doc : JSON.stringify(doc, null, 2));
}

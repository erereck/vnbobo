/**
 * Apoio dos roteiros de ACEITAÇÃO da F6 (L11 — PLANO_F6 L11, Anexo A) no MICROSOFT EDGE, sobre `e2e/support.ts` e
 * `e2e/E14-lib.ts`:
 *
 * - o projeto SINTÉTICO "parecido com o JANTAR" gerado A PARTIR do modelo "Novela visual" (`makeFriendProject`): o
 *   `project.json` do modelo (fontes, player em quiosque, layouts e personagens) com um capítulo de 10 slides de FORMAS —
 *   Corredor (hub: Quarto, Cozinha, a Porta da sala e a Lanterna), Quarto (Chave), Cozinha (Mapa), Sala (Ir à quadra),
 *   basquete de 3 rodadas (Aro e Errar), Resultado, Vitória e Derrota — e 3 imagens SINTÉTICAS de cor lisa (os itens da
 *   mochila). O HUD de EXEMPLO do modelo (Pontos/Energia) NÃO vem: o amigo faz o placar dele (A.1);
 * - a contagem do E14-novice (regra 14: cliques — clique, botão direito, toque —, teclas de comando, caracteres à parte,
 *   KLM = 1,3 s × cliques + 0,28 s × caracteres + 1,35 s × passos) — `measured`;
 * - "0 slide copiado": pares de slides com o MESMO palco RESOLVIDO (fundo + objetos sem os IDs), fora os vinculados —
 *   `copiedStages`;
 * - o site PUBLICADO do projeto gravado (`buildSite` + `serveStatic` da `@vnbobo/cli/site`) para jogar no Android
 *   emulado 800 × 360 com toques reais (`openSite` do E14-lib).
 *
 * Nada dos jogos: textos, nomes e imagens daqui são sintéticos.
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { crc32, deflateSync } from 'node:zlib';
import type { Locator, Page } from 'playwright-core';
import { createSlideResolver, type Project, type SectionFile, type Slide } from '@vnbobo/format';
import { actionCount, st } from './E14-lib.ts';
import { outDirFor, REPO_ROOT } from './support.ts';

export const L11_OUT = outDirFor('L11');

/** KLM do Anexo A (regra 14). */
export const KLM = (clicks: number, chars: number, steps: number): number =>
  Math.round((1.3 * clicks + 0.28 * chars + 1.35 * steps) * 10) / 10;

export type Json = Record<string, unknown>;

// ---------------------------------------------------------------------------------------------------------------
// imagens sintéticas
// ---------------------------------------------------------------------------------------------------------------

/** PNG RGB de cor lisa (sem dependência: zlib do Node). */
export function solidPng(w: number, h: number, rgb: readonly [number, number, number]): Buffer {
  const chunk = (type: string, data: Buffer): Buffer => {
    const len = Buffer.alloc(4);
    len.writeUInt32BE(data.length);
    const td = Buffer.concat([Buffer.from(type, 'ascii'), data]);
    const crc = Buffer.alloc(4);
    crc.writeUInt32BE(crc32(td) >>> 0);
    return Buffer.concat([len, td, crc]);
  };
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w, 0);
  ihdr.writeUInt32BE(h, 4);
  ihdr[8] = 8;
  ihdr[9] = 2;
  const row = Buffer.alloc(1 + w * 3);
  for (let x = 0; x < w; x++) row.set(rgb, 1 + x * 3);
  const raw = Buffer.concat(Array.from({ length: h }, () => row));
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr),
    chunk('IDAT', deflateSync(raw)),
    chunk('IEND', Buffer.alloc(0)),
  ]);
}

/** Os itens da mochila (A.6): nome, ID do asset e a cor da imagem sintética. */
export const ITEMS = [
  { name: 'Chave', asset: 'e1e1000000000001', rgb: [230, 180, 30] as [number, number, number] },
  { name: 'Mapa', asset: 'e1e1000000000002', rgb: [60, 160, 70] as [number, number, number] },
  { name: 'Lanterna', asset: 'e1e1000000000003', rgb: [220, 60, 50] as [number, number, number] },
] as const;

// ---------------------------------------------------------------------------------------------------------------
// o projeto do amigo (sintético, a partir do "Novela visual")
// ---------------------------------------------------------------------------------------------------------------

const TEMPLATE = join(REPO_ROOT, 'packages', 'editor', 'templates', 'novela-visual');

const textOf = (t: string, size = 24, color = '#FFFFFF', bold = true) => ({
  anchor: 'ctr',
  autofit: 'none',
  insets: { l: 14, t: 10, r: 14, b: 10 },
  wrap: true,
  paragraphs: [{ align: 'ctr', runs: [{ text: t, font: 'Calibri', size, color, bold }] }],
});

interface ShapeSpec {
  n: number;
  name: string;
  x: number;
  y: number;
  w: number;
  h: number;
  color: string;
  label?: string;
  preset?: string;
  click?: Json[];
}

const shape = (slide: string, s: ShapeSpec): Json => ({
  id: `${slide}/${s.n}`,
  name: s.name,
  kind: 'shape',
  x: s.x,
  y: s.y,
  w: s.w,
  h: s.h,
  geometry: { preset: s.preset ?? 'roundRect' },
  fill: { type: 'solid', color: s.color },
  ...(s.label ? { text: textOf(s.label) } : {}),
  ...(s.click ? { on: { click: s.click }, ui: true } : {}),
});

const gradient = (top: string) => ({
  type: 'gradient',
  kind: 'linear',
  angle: 90,
  stops: [
    { pos: 0, color: top },
    { pos: 1, color: '#FFFFFF' },
  ],
});

/** O título de cada slide (uma caixa de texto no alto, fora do canto do HUD). */
const title = (slide: string, text: string): Json => ({
  ...shape(slide, { n: 1, name: 'Título', x: 200, y: 90, w: 520, h: 70, color: '#FFFFFFE6' }),
  text: textOf(text, 30, '#222222'),
});

/** IDs dos slides do capítulo (os nomes servem ao roteiro). */
export const FRIEND = {
  hub: 'jogo.s1',
  quarto: 'jogo.s2',
  cozinha: 'jogo.s3',
  sala: 'jogo.s4',
  rounds: ['jogo.s5', 'jogo.s6', 'jogo.s7'],
  resultado: 'jogo.s8',
  vitoria: 'jogo.s9',
  derrota: 'jogo.s10',
  /** Objetos. */
  aro: (round: number) => `jogo.s${5 + round}/2`,
  errar: (round: number) => `jogo.s${5 + round}/3`,
  porta: 'jogo.s1/4',
  lanterna: 'jogo.s1/5',
  chave: 'jogo.s2/2',
  mapa: 'jogo.s3/2',
  quartoBtn: 'jogo.s1/2',
  cozinhaBtn: 'jogo.s1/3',
  quadraBtn: 'jogo.s4/2',
  voltar: (slide: string) => `${slide}/9`,
} as const;

/**
 * Grava `<projects>/<id>/` — o projeto do amigo. O `project.json` sai do modelo "Novela visual" (sem o HUD de
 * exemplo e sem as falas de exemplo); o capítulo tem 10 slides de FORMAS e nenhuma variável.
 */
export function makeFriendProject(projects: string, id: string): string {
  const dir = join(projects, id);
  mkdirSync(join(dir, 'chapters', 'jogo'), { recursive: true });
  mkdirSync(join(dir, 'assets'), { recursive: true });
  const base = JSON.parse(readFileSync(join(TEMPLATE, 'project.json'), 'utf8')) as Project;
  const assets: Project['assets'] = {};
  for (const it of ITEMS) {
    const bytes = solidPng(96, 96, it.rgb);
    writeFileSync(join(dir, 'assets', `${it.asset}.png`), bytes);
    assets[it.asset] = {
      kind: 'image',
      w: 96,
      h: 96,
      bytes: bytes.length,
      file: `assets/${it.asset}.png`,
      mime: 'image/png',
      hasAlpha: false,
      origin: [{ file: 'sintetico.pptx' }],
      originalName: `${it.name}.png`,
    } as Project['assets'][string];
  }
  const voltar = (slide: string, to: string): Json =>
    shape(slide, {
      n: 9,
      name: 'Voltar',
      x: 40,
      y: 440,
      w: 180,
      h: 60,
      color: '#555555',
      label: 'Voltar',
      click: [{ do: 'goto', slide: to }],
    });
  const slide = (sid: string, name: string, top: string, objects: Json[]): Json => ({
    id: sid,
    name,
    kind: 'exploration',
    hidden: false,
    advance: { onClick: false },
    background: gradient(top),
    objects,
  });
  const S = FRIEND;
  const slides: Json[] = [
    slide(S.hub, 'Corredor', '#BFD9EA', [
      title(S.hub, 'Corredor'),
      shape(S.hub, {
        n: 2,
        name: 'Quarto',
        x: 120,
        y: 220,
        w: 300,
        h: 64,
        color: '#4472C4',
        label: 'Ir ao quarto',
        click: [{ do: 'goto', slide: S.quarto }],
      }),
      shape(S.hub, {
        n: 3,
        name: 'Cozinha',
        x: 120,
        y: 310,
        w: 300,
        h: 64,
        color: '#4472C4',
        label: 'Ir à cozinha',
        click: [{ do: 'goto', slide: S.cozinha }],
      }),
      shape(S.hub, { n: 4, name: 'Porta da sala', x: 600, y: 200, w: 200, h: 200, color: '#8D6E63', label: 'Sala' }),
      shape(S.hub, {
        n: 5,
        name: 'Lanterna',
        x: 140,
        y: 420,
        w: 200,
        h: 70,
        color: '#DC3C32',
        label: 'Lanterna',
        preset: 'ellipse',
      }),
    ]),
    slide(S.quarto, 'Quarto', '#E6CFE8', [
      title(S.quarto, 'Quarto'),
      shape(S.quarto, { n: 2, name: 'Chave', x: 400, y: 260, w: 160, h: 70, color: '#E6B41E', label: 'Chave' }),
      voltar(S.quarto, S.hub),
    ]),
    slide(S.cozinha, 'Cozinha', '#F3E3B5', [
      title(S.cozinha, 'Cozinha'),
      shape(S.cozinha, { n: 2, name: 'Mapa', x: 400, y: 260, w: 160, h: 70, color: '#3CA046', label: 'Mapa' }),
      voltar(S.cozinha, S.hub),
    ]),
    slide(S.sala, 'Sala', '#D7CCC8', [
      title(S.sala, 'Sala'),
      shape(S.sala, {
        n: 2,
        name: 'Ir à quadra',
        x: 330,
        y: 260,
        w: 300,
        h: 70,
        color: '#ED7D31',
        label: 'Ir à quadra',
        click: [{ do: 'goto', slide: S.rounds[0] }],
      }),
      voltar(S.sala, S.hub),
    ]),
    ...S.rounds.map((sid, i) =>
      slide(sid, `Rodada ${i + 1}`, ['#C8E6C9', '#B3E5FC', '#FFE0B2'][i] as string, [
        title(sid, `Basquete — rodada ${i + 1}`),
        shape(sid, {
          n: 2,
          name: 'Aro',
          x: 420,
          y: 210,
          w: 130,
          h: 130,
          color: '#ED7D31',
          label: 'Aro',
          preset: 'ellipse',
          click: [{ do: 'next' }],
        }),
        shape(sid, {
          n: 3,
          name: 'Errar',
          x: 40,
          y: 440,
          w: 180,
          h: 60,
          color: '#777777',
          label: 'Errar',
          click: [{ do: 'next' }],
        }),
      ]),
    ),
    slide(S.resultado, 'Resultado', '#ECEFF1', [title(S.resultado, 'Resultado')]),
    slide(S.vitoria, 'Vitória', '#C5E1A5', [
      title(S.vitoria, 'Vitória!'),
      shape(S.vitoria, {
        n: 2,
        name: 'Recomeçar',
        x: 330,
        y: 300,
        w: 300,
        h: 64,
        color: '#4472C4',
        label: 'Voltar ao corredor',
        click: [{ do: 'goto', slide: S.hub }],
      }),
    ]),
    slide(S.derrota, 'Derrota', '#FFCDD2', [
      title(S.derrota, 'Derrota'),
      shape(S.derrota, {
        n: 2,
        name: 'Recomeçar',
        x: 330,
        y: 300,
        w: 300,
        h: 64,
        color: '#4472C4',
        label: 'Voltar ao corredor',
        click: [{ do: 'goto', slide: S.hub }],
      }),
    ]),
  ];
  const ids = slides.map((s) => s['id'] as string);
  const project = {
    ...base,
    id,
    title: 'Jogo do amigo (sintético)',
    description: 'Projeto sintético da aceitação da F6 (L11), a partir do modelo "Novela visual".',
    cover: { slide: S.hub },
    start: S.hub,
    variables: [],
    tables: [],
    assets,
    chapters: [
      {
        id: 'jogo',
        title: 'Capítulo 1',
        kind: 'story',
        start: S.hub,
        onEnd: 'endShow',
        sections: [{ id: 'cenas', title: 'Cenas', file: 'chapters/jogo/cenas.json', slides: ids }],
      },
    ],
  } as unknown as Project;
  writeFileSync(join(dir, 'project.json'), JSON.stringify(project, null, 2));
  const sec = { format: 'novelo/1', chapter: 'jogo', section: 'cenas', slides };
  writeFileSync(join(dir, 'chapters', 'jogo', 'cenas.json'), JSON.stringify(sec, null, 2));
  return dir;
}

// ---------------------------------------------------------------------------------------------------------------
// "0 slide copiado" — pelo palco RESOLVIDO
// ---------------------------------------------------------------------------------------------------------------

/** Tira IDs (os de objeto e de slide citados) para comparar palcos. */
function stripIds(v: unknown): unknown {
  if (Array.isArray(v)) return v.map(stripIds);
  if (v && typeof v === 'object') {
    const out: Json = {};
    for (const [k, x] of Object.entries(v as Json)) if (k !== 'id') out[k] = stripIds(x);
    return out;
  }
  return v;
}

/**
 * Pares de slides com o MESMO palco resolvido (fundo + objetos, sem IDs), fora os VINCULADOS (`inherits`) e os do
 * sistema (HUD, mochila): "0 slide copiado" do L11 (a)/(b). Devolve os grupos repetidos (IDs).
 */
export function copiedStages(project: Project, sections: readonly SectionFile[]): string[][] {
  const raw = new Map<string, Slide>();
  for (const f of sections) for (const s of f.slides) raw.set(s.id, s);
  const resolver = createSlideResolver((id) => raw.get(id));
  const groups = new Map<string, string[]>();
  for (const s of raw.values()) {
    if (s.inherits || s.kind === 'system') continue;
    const r = resolver.resolve(project, s.id);
    const key = JSON.stringify(stripIds({ background: r.slide.background, objects: r.slide.objects }));
    groups.set(key, [...(groups.get(key) ?? []), s.id]);
  }
  return [...groups.values()].filter((g) => g.length > 1);
}

/** Objetos com `control label` cujo texto cita a variável (`{Placar}`) em todo o projeto gravado. */
export function labelsOf(sections: readonly SectionFile[], variable: string): string[] {
  const out: string[] = [];
  const walk = (list: readonly Json[], slide: string): void => {
    for (const o of list) {
      const c = o['control'] as Json | undefined;
      if (c?.['type'] === 'label' && String(c['text'] ?? '').includes(`{${variable}}`)) out.push(`${slide}:${o['id']}`);
      if (Array.isArray(o['children'])) walk(o['children'] as Json[], slide);
    }
  };
  for (const f of sections) for (const s of f.slides) walk(s.objects as unknown as Json[], s.id);
  return out;
}

// ---------------------------------------------------------------------------------------------------------------
// interface (rótulos visíveis — regra 13) e contagem (regra 14)
// ---------------------------------------------------------------------------------------------------------------

/** Aba da faixa (o mouse sai de cima de um botão antes: a dica do Fluent cobriria as abas). */
export async function tab(page: Page, name: string): Promise<void> {
  await page.mouse.move(700, 420);
  await page.waitForTimeout(120);
  await page.getByRole('tab', { name, exact: true }).click();
}

export const ribbon = (page: Page): Locator => page.locator('[data-testid="ribbon"] [role="toolbar"]');
export const actionsPane = (page: Page): Locator => page.getByTestId('actions-pane');

/** O que uma tarefa custou: cliques, teclas de comando, caracteres (informados), passos e KLM. */
export interface Measured<T> {
  result: T;
  clicks: number;
  keys: string[];
  chars: number;
  steps: number;
  klmS: number;
  ms: number;
}

export async function measured<T>(
  page: Page,
  fn: () => Promise<{ result: T; chars: number; steps: number }>,
): Promise<Measured<T>> {
  const a = await actionCount(page);
  const t0 = performance.now();
  const { result, chars, steps } = await fn();
  const b = await actionCount(page);
  const log = b.log.slice(a.log.length);
  const pointer = (x: string): boolean => x === 'clique' || x === 'toque' || x === 'botão direito';
  const clicks = log.filter(pointer).length;
  return {
    result,
    clicks,
    keys: log.filter((x) => !pointer(x)),
    chars,
    steps,
    klmS: KLM(clicks, chars, steps),
    ms: Math.round(performance.now() - t0),
  };
}

/** JSON do slide no documento (gancho de teste — só LEITURA). */
export const rawSlide = (page: Page, id: string): Promise<Json> =>
  st<Json>(page, '(s, id) => JSON.parse(JSON.stringify(s.doc.slides[id] ?? null))', id);

/** Um objeto (com filhos) do slide no documento. */
export async function objectOf(page: Page, slide: string, id: string): Promise<Json | undefined> {
  const walk = (list: Json[]): Json | undefined => {
    for (const o of list) {
      if (o['id'] === id) return o;
      const f = Array.isArray(o['children']) ? walk(o['children'] as Json[]) : undefined;
      if (f) return f;
    }
    return undefined;
  };
  return walk(((await rawSlide(page, slide))['objects'] as Json[]) ?? []);
}

/** Centro de um objeto do palco do editor (px de tela) — pela caixa desenhada. */
export async function objectCenter(page: Page, id: string): Promise<{ x: number; y: number }> {
  const box = await page.locator(`[data-testid="slide-canvas"] .nv-o[data-nv-id="${id}"]`).first().boundingBox();
  if (!box) throw new Error(`objeto ${id} fora do palco`);
  return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
}

/** Clica na miniatura do slide (rola a faixa até ela, como a pessoa faria com a roda do mouse). */
export async function thumb(page: Page, slide: string): Promise<void> {
  const loc = page.locator(`[data-testid="thumbnails"] [data-slide="${slide}"]`).first();
  await loc.scrollIntoViewIfNeeded();
  await loc.click();
  await page.waitForSelector(`[data-testid="slide-canvas"] .nv-slide[data-nv-slide="${slide}"]`, { timeout: 30_000 });
}

/** O mouse fora de cima de tudo (as dicas do Fluent não cobrem o próximo clique). */
export async function rest(page: Page): Promise<void> {
  await page.mouse.move(5, 760);
  await page.waitForTimeout(80);
}

// ---------------------------------------------------------------------------------------------------------------
// relatório
// ---------------------------------------------------------------------------------------------------------------

/** Verificações e medidas de um roteiro da L11 (o JSON em `local/.cache/editor/L11/<nome>.json`). */
export class L11Report {
  readonly checks: { name: string; ok: boolean; detail?: string }[] = [];
  readonly data: Record<string, unknown> = {};
  readonly name: string;
  private readonly t0 = performance.now();
  private readonly startedAt = new Date().toISOString();
  constructor(name: string) {
    this.name = name;
  }
  check(ok: boolean, name: string, detail?: unknown): boolean {
    const d = detail === undefined ? undefined : typeof detail === 'string' ? detail : JSON.stringify(detail);
    this.checks.push({ name, ok, ...(d !== undefined ? { detail: d.slice(0, 3000) } : {}) });
    console.log(`${ok ? 'ok    ' : 'FALHOU'} ${name}${d && !ok ? ` — ${d.slice(0, 600)}` : ''}`);
    return ok;
  }
  set(key: string, value: unknown): void {
    this.data[key] = value;
  }
  get failed(): { name: string; ok: boolean; detail?: string }[] {
    return this.checks.filter((c) => !c.ok);
  }
  write(file = this.name): string {
    const path = join(L11_OUT, `${file}.json`);
    const out = {
      name: this.name,
      startedAt: this.startedAt,
      wallMs: Math.round(performance.now() - this.t0),
      ok: this.failed.length === 0,
      passed: this.checks.length - this.failed.length,
      total: this.checks.length,
      checks: this.checks,
      data: this.data,
    };
    writeFileSync(path, `${JSON.stringify(out, null, 2)}\n`);
    return path;
  }
}

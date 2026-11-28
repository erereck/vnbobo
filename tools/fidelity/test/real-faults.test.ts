/**
 * Sensibilidade da checagem de sanidade nos dados REAIS (só na máquina do autor: precisa de
 * `local/projects/subteste`, do XML extraído e dos renders do ep3; pulado sem eles e sem o Edge).
 *
 * Falhas INJETADAS em slides do ep3, uma por slide, escolhidas por predicado (nada de conteúdo
 * do jogo no repositório), e slides de CONTROLE sem mutação:
 * - no SITE servido (um proxy na frente da prévia troca o pedaço da seção ou some com a imagem):
 *   o player executa algo diferente do projeto importado → camadas render/runtime/texto/player;
 * - no PROJETO em memória (o servido fica igual): o projeto diverge do XML original → camada de
 *   importação (e as do render, que comparam com o projeto).
 * Cada falha precisa virar o código esperado no slide (e no objeto) certo; os controles, nada.
 */
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { BuildManifest, Effect, ImportReport, SceneObject, SectionFile, ShapeObject, Slide } from '@vnbobo/format';
import { resolvePlayerDist } from '../../../packages/cli/src/commands/build.ts';
import { loadProjectDir, type LoadedProject } from '../../../packages/cli/src/config.ts';
import { vnboboPaths } from '../../../packages/cli/src/paths.ts';
import { startPreviewServer, type PreviewServer } from '../../../packages/cli/src/server-preview.ts';
import { expectSlide, type ExpectedObject } from '../src/expect.ts';
import { auditTransitions, runFidelity, type FidelityRun, type TransitionAudit } from '../src/index.ts';

const LOCAL = resolve(import.meta.dirname, '../../../local');
const PROJECT = join(LOCAL, 'projects', 'subteste');
const XML = join(LOCAL, 'extract', 'sub_ep3', 'raw');
const RENDERS = join(LOCAL, 'renders', 'sub_ep3');
const HAVE = existsSync(join(PROJECT, 'project.json')) && existsSync(XML) && existsSync(RENDERS);

interface Fault {
  name: string;
  slide: string;
  objectId?: string;
  /** Algum destes códigos no slide (no objeto, quando houver). */
  expect: string[];
}

let preview: PreviewServer | null = null;
let proxy: Server | null = null;
let edge = false;
const out = mkdtempSync(join(tmpdir(), 'vnbobo-fidelity-real-'));

afterAll(async () => {
  await new Promise<void>((r) => (proxy ? proxy.close(() => r()) : r()));
  await preview?.close();
  rmSync(out, { recursive: true, force: true });
});

/** Proxy da prévia: troca respostas (`overrides`) e devolve 404 para o que `block` pegar. */
function startProxy(
  upstream: string,
  overrides: Map<string, string>,
  block: (path: string) => boolean,
): Promise<string> {
  proxy = createServer((req, res) => {
    void (async () => {
      const path = new URL(req.url ?? '/', 'http://x').pathname;
      if (block(path)) {
        res.writeHead(404).end();
        return;
      }
      const body = overrides.get(path);
      if (body !== undefined) {
        res.writeHead(200, { 'content-type': 'application/json', 'cache-control': 'no-store' }).end(body);
        return;
      }
      const r = await fetch(new URL(req.url ?? '/', upstream), {
        headers: req.headers.range ? { range: req.headers.range } : {},
      });
      const headers: Record<string, string> = {};
      for (const h of ['content-type', 'content-range', 'accept-ranges']) {
        const v = r.headers.get(h);
        if (v) headers[h] = v;
      }
      res.writeHead(r.status, headers).end(Buffer.from(await r.arrayBuffer()));
    })().catch(() => res.writeHead(502).end());
  });
  return new Promise((done) =>
    proxy?.listen(0, '127.0.0.1', () => done(`http://127.0.0.1:${(proxy?.address() as AddressInfo).port}/`)),
  );
}

const walk = (list: readonly SceneObject[], fn: (o: SceneObject) => void): void => {
  for (const o of list) {
    fn(o);
    if (o.kind === 'group') walk(o.children, fn);
  }
};
const find = (s: Slide, id: string): SceneObject | undefined => {
  let r: SceneObject | undefined;
  walk(s.objects, (o) => {
    if (o.id === id) r = o;
  });
  return r;
};

/** Objeto de topo bem visível e "simples": sem animação, giro, 3D, lógica; caixa média. */
function plainObject(s: Slide, kinds: SceneObject['kind'][] = ['shape', 'image']): ExpectedObject | undefined {
  const exp = expectSlide(s);
  const animated = new Set(exp.effects.map((e) => e.object));
  return exp.objects.find(
    (o) =>
      o.depth === 0 &&
      kinds.includes(o.kind) &&
      !o.hidden &&
      !o.conditional &&
      !o.rotated &&
      !o.camera3d &&
      !animated.has(o.id) &&
      !o.animatedImage &&
      o.world.w >= 40 &&
      o.world.h >= 40 &&
      o.world.w * o.world.h < 0.4 * 960 * 540 &&
      o.world.x >= 0 &&
      o.world.y >= 0 &&
      o.world.x + o.world.w <= 880 &&
      o.world.y + o.world.h <= 540,
  );
}

/** Entrada automática do objeto inteiro (esmaecer ou voar), longa o bastante, num objeto visível. */
function fadeEntrance(s: Slide): { e: Effect; group: number; fly: boolean } | undefined {
  const exp = expectSlide(s);
  for (const [gi, g] of (s.timeline?.main ?? []).entries()) {
    if (g.trigger !== 'auto') continue;
    for (const e of g.effects) {
      const x = exp.effects.find((y) => y.id === e.id && y.object === e.target.object);
      const o = exp.byId.get(e.target.object);
      if (!x || !o || o.hidden || o.conditional || x.partial || x.repeats) continue;
      const ch = [...x.channels].sort().join();
      if (x.cls === 'entr' && (ch === 'fade,vis' || ch === 'move,vis') && x.end - x.start >= 400)
        return { e, group: gi, fly: ch === 'move,vis' };
    }
  }
  return undefined;
}

describe.skipIf(!HAVE)('sensibilidade nos dados reais do ep3 (falhas injetadas)', () => {
  let loaded: LoadedProject;
  let run: FidelityRun;
  const faults: Fault[] = [];
  const controls: string[] = [];
  /** Pares (anterior → com esmaecer) para a transição: um trocado no site, um de controle. */
  const pairs: SectionFile[] = [];
  let base = '';

  beforeAll(async () => {
    try {
      const { chromium } = await import('playwright-core');
      await (await chromium.launch({ channel: 'msedge', headless: true })).close();
      edge = true;
    } catch {
      return;
    }
    loaded = loadProjectDir(PROJECT);
    const ep3 = loaded.sections.filter((s) => s.chapter === 'ep3');
    const slides = ep3.flatMap((s) => s.slides.filter((x) => !x.hidden && !x.module && !x.challenge));
    const used = new Set<string>();
    const pick = (pred: (s: Slide) => boolean): Slide => {
      const s = slides.find((x) => !used.has(x.id) && pred(x));
      if (!s) throw new Error('nenhum slide do ep3 serve para esta falha');
      used.add(s.id);
      return s;
    };
    preview = await startPreviewServer('subteste', {
      port: 0,
      player: { static: (await resolvePlayerDist(vnboboPaths(), () => undefined)).dir },
    });
    const manifest = (await (await fetch(new URL('game/build.json', preview.url))).json()) as BuildManifest;
    const overrides = new Map<string, string>();
    const blocked: string[] = [];
    /** Muda o slide NO SITE SERVIDO (pedaço da seção). */
    const served = async (s: Slide, mutate: (x: Slide) => void): Promise<void> => {
      const sec = ep3.find((x) => x.slides.includes(s)) as SectionFile;
      for (const file of manifest.sections[`${sec.chapter}/${sec.section}`] ?? []) {
        const path = `/game/${file}`;
        const chunk = JSON.parse(
          overrides.get(path) ?? (await (await fetch(new URL(path.slice(1), preview?.url))).text()),
        ) as SectionFile;
        const target = chunk.slides.find((x) => x.id === s.id);
        if (!target) continue;
        mutate(target);
        overrides.set(path, JSON.stringify(chunk));
        return;
      }
      throw new Error(`pedaço de ${s.id} não encontrado`);
    };
    // ---- falhas no SITE servido ----
    {
      const s = pick((x) => !!plainObject(x));
      const o = plainObject(s) as ExpectedObject;
      await served(s, (x) => ((find(x, o.id) as { x: number }).x += 80));
      faults.push({ name: 'objeto movido 80 pt no player', slide: s.id, objectId: o.id, expect: ['render.geometry'] });
    }
    {
      const s = pick((x) => !!plainObject(x));
      const o = plainObject(s) as ExpectedObject;
      await served(s, (x) => ((find(x, o.id) as { hidden?: boolean }).hidden = true));
      faults.push({ name: 'objeto oculto no player', slide: s.id, objectId: o.id, expect: ['render.objectMissing'] });
    }
    {
      const s = pick((x) => !!plainObject(x));
      const o = plainObject(s) as ExpectedObject;
      const extraId = `${s.id}/99999`;
      await served(s, (x) => {
        const copy = structuredClone(find(x, o.id) as SceneObject);
        copy.id = extraId;
        (copy as { x: number }).x = Math.max(0, o.world.x - 30);
        delete copy.origin;
        x.objects.push(copy);
      });
      faults.push({ name: 'objeto a mais no player', slide: s.id, objectId: extraId, expect: ['render.objectExtra'] });
    }
    {
      const s = pick((x) => !!fadeEntrance(x));
      const { e, fly } = fadeEntrance(s) as { e: Effect; fly: boolean };
      await served(s, (x) => {
        const fx = x.timeline?.main
          .flatMap((g) => g.effects)
          .find((y) => y.id === e.id && y.target.object === e.target.object) as Effect;
        // voar vira esmaecer e vice-versa (mesma duração aproximada)
        fx.behaviors = [
          { type: 'set', attr: 'style.visibility', delay: 0, dur: 1, fill: 'hold', to: 'visible' },
          fly
            ? { type: 'animEffect', transition: 'in', filter: 'fade', delay: 0, dur: 600 }
            : {
                type: 'anim',
                attr: 'ppt_x',
                calc: 'lin',
                valueType: 'num',
                delay: 0,
                dur: 600,
                fill: 'hold',
                keyframes: [
                  { t: 0, value: '0-#ppt_w/2' },
                  { t: 1, value: '#ppt_x' },
                ],
              },
        ];
      });
      faults.push({
        name: `${fly ? 'voar trocado por esmaecer' : 'esmaecer trocado por voar'} no player`,
        slide: s.id,
        objectId: e.target.object,
        expect: ['anim.channels'],
      });
    }
    {
      const s = pick((x) => !!fadeEntrance(x));
      const { e } = fadeEntrance(s) as { e: Effect };
      await served(s, (x) => {
        const fx = x.timeline?.main
          .flatMap((g) => g.effects)
          .find((y) => y.id === e.id && y.target.object === e.target.object) as Effect;
        fx.delay += 2500;
      });
      faults.push({
        name: 'entrada 2,5 s atrasada no player',
        slide: s.id,
        objectId: e.target.object,
        expect: ['anim.timing', 'anim.endState'],
      });
    }
    {
      const textObj = (x: Slide): ExpectedObject | undefined =>
        expectSlide(x).objects.find(
          (o) =>
            o.kind === 'shape' &&
            o.hasText &&
            !o.hidden &&
            !o.conditional &&
            !o.rotated &&
            !o.camera3d &&
            o.world.w >= 120 &&
            o.world.y + o.world.h < 400,
        );
      const s = pick((x) => !!textObj(x));
      const o = textObj(s) as ExpectedObject;
      await served(s, (x) => {
        for (const p of (find(x, o.id) as ShapeObject).text?.paragraphs ?? []) for (const r of p.runs) r.size *= 3;
      });
      faults.push({
        name: 'texto 3× maior no player',
        slide: s.id,
        objectId: o.id,
        expect: ['text.overflow', 'text.cut'],
      });
    }
    {
      // transbordo de um texto longo que NÃO sai do slide: o caso que a comparação tolerante de
      // pixels mais poderia esconder (letras finas)
      const bubble = (x: Slide): ExpectedObject | undefined =>
        expectSlide(x).objects.find(
          (o) =>
            o.kind === 'shape' &&
            o.hasText &&
            !o.hidden &&
            !o.conditional &&
            !o.rotated &&
            !o.camera3d &&
            o.world.w >= 120 &&
            o.world.y > 40 &&
            o.world.y + o.world.h < 420 &&
            // texto longo (40+ letras): 2× quebra em mais linhas
            ((find(x, o.id) as ShapeObject).text?.paragraphs.reduce(
              (n, p) => n + p.runs.reduce((m, r) => m + r.text.length, 0),
              0,
            ) ?? 0) >= 40,
        );
      const s = pick((x) => !!bubble(x));
      const o = bubble(s) as ExpectedObject;
      await served(s, (x) => {
        for (const p of (find(x, o.id) as ShapeObject).text?.paragraphs ?? []) for (const r of p.runs) r.size *= 2;
      });
      faults.push({
        name: 'texto longo 2× maior no player',
        slide: s.id,
        objectId: o.id,
        expect: ['text.overflow', 'text.cut'],
      });
    }
    {
      const imageObj = (x: Slide): ExpectedObject | undefined => plainObject(x, ['image']);
      const s = pick((x) => {
        const o = imageObj(x);
        if (!o) return false;
        const asset = (find(x, o.id) as { image: { asset: string } }).image.asset;
        // a imagem não pode aparecer em outro slide escolhido (bloqueio é por asset)
        return !slides.some((y) => y !== x && JSON.stringify(y).includes(asset));
      });
      const o = imageObj(s) as ExpectedObject;
      blocked.push((find(s, o.id) as { image: { asset: string } }).image.asset);
      faults.push({
        name: 'imagem faltando no site',
        slide: s.id,
        objectId: o.id,
        expect: ['render.imageBroken', 'player.request'],
      });
    }
    // ---- falhas no PROJETO (o XML original não muda) ----
    const sections = structuredClone(loaded.sections) as SectionFile[];
    const mine = (id: string): Slide => sections.flatMap((x) => x.slides).find((x) => x.id === id) as Slide;
    {
      const s = pick((x) => !!plainObject(x));
      const o = plainObject(s) as ExpectedObject;
      mine(s.id).objects = mine(s.id).objects.filter((x) => x.id !== o.id);
      faults.push({ name: 'objeto sumido do projeto', slide: s.id, objectId: o.id, expect: ['import.objectMissing'] });
    }
    {
      const s = pick((x) => !!plainObject(x));
      const o = plainObject(s) as ExpectedObject;
      (find(mine(s.id), o.id) as { x: number }).x += 80;
      faults.push({ name: 'objeto movido no projeto', slide: s.id, objectId: o.id, expect: ['import.geometry'] });
    }
    {
      const s = pick((x) => !!fadeEntrance(x));
      const { e } = fadeEntrance(s) as { e: Effect };
      const fx = mine(s.id)
        .timeline?.main.flatMap((g) => g.effects)
        .find((y) => y.id === e.id) as Effect;
      fx.class = 'exit';
      fx.presetId = 2;
      faults.push({
        name: 'efeito trocado no projeto',
        slide: s.id,
        objectId: e.target.object,
        expect: ['import.effectKind'],
      });
    }
    {
      const s = pick((x) => !!fadeEntrance(x));
      const { e } = fadeEntrance(s) as { e: Effect };
      const fx = mine(s.id)
        .timeline?.main.flatMap((g) => g.effects)
        .find((y) => y.id === e.id) as Effect;
      fx.delay += 1500;
      faults.push({
        name: 'efeito em outro momento no projeto',
        slide: s.id,
        objectId: e.target.object,
        expect: ['import.effectTiming'],
      });
    }
    {
      const s = pick((x) => !!fadeEntrance(x) && !!plainObject(x));
      const { e } = fadeEntrance(s) as { e: Effect };
      const other = plainObject(s) as ExpectedObject;
      const fx = mine(s.id)
        .timeline?.main.flatMap((g) => g.effects)
        .find((y) => y.id === e.id) as Effect;
      fx.target = { object: other.id };
      faults.push({
        name: 'efeito em outro objeto no projeto',
        slide: s.id,
        objectId: other.id,
        expect: ['import.effectTarget'],
      });
    }
    {
      const s = pick((x) => !!fadeEntrance(x));
      const { e } = fadeEntrance(s) as { e: Effect };
      for (const g of mine(s.id).timeline?.main ?? []) g.effects = g.effects.filter((y) => y.id !== e.id);
      faults.push({ name: 'efeito sumido do projeto', slide: s.id, expect: ['import.effectMissing'] });
    }
    {
      const s = pick((x) => x.transition?.type === 'fade');
      mine(s.id).transition = { type: 'wipe', ms: 500, dir: 'r' };
      faults.push({ name: 'transição trocada no projeto', slide: s.id, expect: ['import.transition'] });
    }
    // ---- transição EXECUTADA diferente: o site troca o esmaecer por empurrar (o projeto diz esmaecer) ----
    for (const swap of [true, false]) {
      const prevOf = (x: Slide): Slide | undefined => {
        const sec = ep3.find((y) => y.slides.includes(x));
        const i = sec ? sec.slides.indexOf(x) : -1;
        return i > 0 ? sec?.slides[i - 1] : undefined;
      };
      const s = pick((x) => {
        const p = prevOf(x);
        return (
          x.transition?.type === 'fade' &&
          !x.transition.throughBlack &&
          !!p &&
          !p.module &&
          !p.challenge &&
          !used.has(p.id)
        );
      });
      const p = prevOf(s) as Slide;
      used.add(p.id);
      if (swap) await served(s, (x) => (x.transition = { type: 'push', ms: 600, dir: 'l' }));
      pairs.push({ format: 'novelo/1', chapter: 'ep3', section: swap ? 'trocada' : 'controle', slides: [p, s] });
    }
    // ---- controles: slides sem mutação ----
    for (const s of slides) {
      if (controls.length >= 6) break;
      if (!used.has(s.id) && (s.timeline?.main.length ?? 0) > 0) controls.push(s.id);
    }
    base = await startProxy(preview.url, overrides, (p) => blocked.some((a) => p.includes(a)));
    const report = JSON.parse(readFileSync(join(PROJECT, 'import', 'report.json'), 'utf8')) as ImportReport;
    run = await runFidelity({
      projectId: 'subteste',
      baseUrl: base,
      rendersByChapter: { ep3: RENDERS },
      xmlByChapter: { ep3: XML },
      outDir: out,
      project: loaded.project,
      sections,
      importReport: report,
      slides: [...faults.map((f) => f.slide), ...controls],
      transitions: false,
    });
  }, 300_000);

  it('cada falha injetada vira o achado certo no slide e no objeto certos', (t) => {
    if (!edge) return t.skip();
    const missed: string[] = [];
    for (const f of faults) {
      const s = run.sanity.slides.find((x) => x.slideId === f.slide);
      // achado de verdade (erro ou aviso), não só informação
      const hit = s?.findings.some(
        (x) => x.severity !== 'info' && f.expect.includes(x.code) && (!f.objectId || x.objectId === f.objectId),
      );
      if (!hit)
        missed.push(
          `${f.name} (${f.slide} ${f.objectId ?? ''}): ${s?.findings.map((x) => `${x.code} ${x.objectId ?? ''}`).join('; ') ?? 'sem resultado'}`,
        );
    }
    if (process.env['VNBOBO_FIDELITY_LOG'])
      for (const f of faults) {
        const s = run.sanity.slides.find((x) => x.slideId === f.slide);
        console.log(
          `${f.name} — ${f.slide}: ${s?.findings.map((x) => `${x.code} [${x.severity}] ${x.message.slice(0, 160)}`).join(' | ')}`,
        );
      }
    expect(missed).toEqual([]);
    expect(faults.length).toBe(15);
  });

  it('transição trocada no player é observada no Edge; a de controle confere', async (t) => {
    if (!edge) return t.skip();
    const audits: TransitionAudit[] = await auditTransitions(base, loaded.project, pairs);
    const by = (section: string): TransitionAudit | undefined =>
      audits.find((a) => a.to === pairs.find((p) => p.section === section)?.slides[1]?.id);
    expect(by('trocada')).toMatchObject({ expectedKind: 'fade', observedKind: 'push', ok: false });
    expect(by('controle')).toMatchObject({ expectedKind: 'fade', observedKind: 'fade', ok: true });
  }, 120_000);

  it('slides de controle (sem mutação) ficam sem erro nem aviso', (t) => {
    if (!edge) return t.skip();
    const noisy = controls.flatMap((id) =>
      (run.sanity.slides.find((x) => x.slideId === id)?.findings ?? [])
        .filter((f) => f.severity !== 'info')
        .map((f) => `${id} ${f.code}: ${f.message}`),
    );
    expect(controls.length).toBe(6);
    expect(noisy).toEqual([]);
  });
});

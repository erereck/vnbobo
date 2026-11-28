// @vitest-environment node
/**
 * Mapa do Jogo (F6, L09) sem interface: o MOTOR do Worker do mapa (`src/map/engine.ts` — `buildMapGraph` do
 * `@vnbobo/verify` + o layout em camadas), o RUNNER da página (`runner.ts` — só o que mudou, em lotes; Worker que
 * morre = recomeça) e o modelo PURO da tela (`model.ts` — achados por bloco = os do painel, teclado, textos pt-BR).
 * Fixtures SINTÉTICAS (`syntheticDoc`, `minimal`, `vn`, `logic` do formato).
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { buildFlowGraph } from '@vnbobo/verify';
import type { Project, SectionFile, Slide } from '@vnbobo/format';
import { describe, expect, it, vi } from 'vitest';
import { createDoc, sectionFiles, type EditorDoc } from '../src/doc/model.ts';
import { createMapEngine, layoutEdges } from '../src/map/engine.ts';
import {
  edgeLabelText,
  entriesOf,
  exitsOf,
  findingsByNode,
  idsForFilter,
  linkedTo,
  MAP_APP_COMMANDS,
  mapKeyVerdict,
  neighborInDirection,
  nodeDescription,
  nodeDomId,
  overlaps,
  type MapFinding,
} from '../src/map/model.ts';
import type { FromMapWorker, ToMapWorker } from '../src/map/protocol.ts';
import { createMapRunner, type MapWorkerLike } from '../src/map/runner.ts';
import { DEFAULT_LAYOUT, layoutMap } from '../src/map/layout.ts';
import { syntheticDoc } from './doc-fixture.ts';
import { REPO_ROOT } from './support.ts';

/** Documento de uma fixture do formato (todas as seções). */
function fixture(name: 'minimal' | 'vn' | 'logic'): EditorDoc {
  const dir = join(REPO_ROOT, 'packages', 'format', 'fixtures', name);
  const project = JSON.parse(readFileSync(join(dir, 'project.json'), 'utf8')) as Project;
  const sections = project.chapters.flatMap((c) =>
    c.sections.map((s) => JSON.parse(readFileSync(join(dir, s.file), 'utf8')) as SectionFile),
  );
  return createDoc(project, sections);
}

const allSlides = (doc: EditorDoc): Slide[] =>
  doc.project.chapters.flatMap((c) => c.sections.flatMap((s) => s.slides.map((id) => doc.slides[id] as Slide)));

function engineFor(doc: EditorDoc) {
  const e = createMapEngine();
  e.setProject(doc.project);
  e.putSlides(allSlides(doc));
  return e;
}

/**
 * Worker falso: o motor numa "outra thread" (respostas assíncronas, mensagens clonadas), contando o que chega.
 * `hold = true` segura as respostas (o pedido fica "no Worker" até `kill` ou `hold = false` + nova mensagem).
 */
function countingWorker(): MapWorkerLike & {
  sent: ToMapWorker[];
  kill(msg: string): void;
  dead: boolean;
  hold: boolean;
} {
  const engine = createMapEngine();
  const listeners = {
    message: [] as ((e: MessageEvent<FromMapWorker>) => void)[],
    error: [] as ((e: ErrorEvent) => void)[],
  };
  const w = {
    sent: [] as ToMapWorker[],
    dead: false,
    hold: false,
    postMessage(msg: ToMapWorker) {
      w.sent.push(msg);
      const reply = engine.handle(structuredClone(msg));
      if (reply && !w.hold) setTimeout(() => listeners.message.forEach((fn) => fn({ data: reply } as MessageEvent)), 0);
    },
    addEventListener(type: 'message' | 'error', fn: never) {
      listeners[type].push(fn);
    },
    terminate() {
      w.dead = true;
      listeners.message = [];
    },
    kill(message: string) {
      listeners.error.forEach((fn) => fn({ message } as ErrorEvent));
    },
  };
  return w;
}

const slidesSent = (msgs: readonly ToMapWorker[]): number =>
  msgs.reduce((n, m) => n + (m.type === 'slides' ? m.slides.length : 0), 0);

describe('motor do Worker do mapa', () => {
  it('projeto sintético: cada slide em exatamente 1 bloco, blocos na ordem do projeto, layout de todos', () => {
    const doc = syntheticDoc();
    const r = engineFor(doc).run(null, null);
    const all = r.graph.nodes.flatMap((n) => n.slides);
    expect(new Set(all).size).toBe(all.length);
    expect(all.sort()).toEqual(Object.keys(doc.slides).sort());
    expect(r.slides).toBe(Object.keys(doc.slides).length);
    expect(r.missing).toBe(0);
    expect(r.ids).toEqual(r.graph.nodes.map((n) => n.id));
    expect(Object.keys(r.layout.pos).sort()).toEqual([...r.ids].sort());
    // o slide de pausa (a.s9) é bloco e tem o selo "é a pausa"; a ligação de pausa fica de lado
    expect(r.graph.nodes.find((n) => n.slides.includes('a.s9'))?.badges).toContain('overlay');
    expect(r.graph.sideEdges.some((e) => e.side === 'pause')).toBe(true);
    // as ligações do desenho entre blocos desenhados = as do layout
    const ids = new Set(r.ids);
    expect(layoutEdges(r.graph, ids).length).toBe(
      r.graph.edges.filter((e) => e.to !== 'endShow' && e.to !== 'dynamic' && ids.has(e.from) && ids.has(e.to)).length,
    );
  });

  it('filtro de capítulo/seção: só os blocos dele, com o layout próprio; o grafo é o MESMO (cache)', () => {
    const doc = syntheticDoc();
    const e = engineFor(doc);
    const all = e.run(null, null);
    expect(all.ms.graph).toBeGreaterThan(0);
    const b = e.run('b', null);
    expect(b.graph).toBe(all.graph);
    expect(b.ms.graph).toBe(0);
    expect(b.ms.layout).toBeGreaterThanOrEqual(0);
    expect(b.ids.every((id) => all.graph.nodes.find((n) => n.id === id)?.chapter === 'b')).toBe(true);
    expect(b.ids.length).toBeGreaterThan(0);
    const meio = e.run('a', 'meio');
    expect(meio.ids).toEqual(idsForFilter(all.graph, 'a', 'meio'));
    expect(meio.ids.every((id) => all.graph.nodes.find((n) => n.id === id)?.section === 'meio')).toBe(true);
    // trocar o filtro e voltar: o layout vem do cache (mesmo objeto, 0 ms)
    const again = e.run(null, null);
    expect(again.layout).toBe(all.layout);
    expect(again.ms).toEqual({ sections: 0, graph: 0, layout: 0 });
  });

  it('slide novo/mudado invalida o grafo; projeto sem um slide = "faltou" (seção que não abriu)', () => {
    const doc = syntheticDoc();
    const e = engineFor(doc);
    const first = e.run(null, null);
    // muda o hub: o botão da direita passa a levar a b.s1
    const hub = structuredClone(doc.slides['a.s5']) as Slide;
    (hub.objects[1] as { on: { click: unknown[] } }).on.click = [{ do: 'goto', slide: 'b.s1' }];
    e.putSlides([hub]);
    const second = e.run(null, null);
    expect(second.graph).not.toBe(first.graph);
    expect(second.ms.graph).toBeGreaterThan(0);
    expect(second.graph.edges.some((x) => x.to === 'b.s1')).toBe(true);
    // nenhum slide novo = nada recalculado
    e.putSlides([]);
    expect(e.run(null, null).graph).toBe(second.graph);
    // motor sem um dos slides
    const partial = createMapEngine();
    partial.setProject(doc.project);
    partial.putSlides(allSlides(doc).filter((s) => s.id !== 'a.s10'));
    const r = partial.run(null, null);
    expect(r.missing).toBe(1);
    expect(r.graph.nodeOf['a.s10']).toBeUndefined();
  });

  it('slides que saíram do projeto não ficam na memória do Worker', () => {
    const doc = syntheticDoc();
    const e = engineFor(doc);
    e.putSlides([{ ...(doc.slides['a.s10'] as Slide), id: 'a.s99' }]);
    expect(e.size()).toBe(Object.keys(doc.slides).length + 1);
    e.run(null, null);
    expect(e.size()).toBe(Object.keys(doc.slides).length);
  });

  it('protocolo: "run" antes do projeto = erro pt-BR; reset esquece tudo', () => {
    const e = createMapEngine();
    expect(e.handle({ type: 'run', id: 1, chapter: null, section: null })).toEqual({
      type: 'error',
      id: 1,
      message: 'Mapa do Jogo: o projeto ainda não chegou.',
    });
    const doc = syntheticDoc();
    expect(e.handle({ type: 'project', project: doc.project })).toBeNull();
    expect(e.handle({ type: 'slides', slides: allSlides(doc) })).toBeNull();
    const ok = e.handle({ type: 'run', id: 2, chapter: null, section: null });
    expect(ok?.type).toBe('result');
    e.handle({ type: 'reset' });
    expect(e.size()).toBe(0);
    expect(e.handle({ type: 'run', id: 3, chapter: null, section: null })?.type).toBe('error');
  });

  it('fixtures do formato (minimal, vn, logic): grafo + layout sem sobreposição; a lógica da F6 de lado', () => {
    for (const name of ['minimal', 'vn', 'logic'] as const) {
      const doc = fixture(name);
      const r = engineFor(doc).run(null, null);
      const all = r.graph.nodes.flatMap((n) => n.slides);
      expect(new Set(all).size, name).toBe(Object.keys(doc.slides).length);
      const boxes = r.ids.map((id) => ({ id, ...(r.layout.pos[id] as { x: number; y: number }), w: 220, h: 84 }));
      expect(overlaps(boxes), name).toEqual([]);
      // toda aresta não passiva do fluxo cai num bloco do mapa (aresta ou elo interno — o verificador garante; o
      // editor só confere que nenhum destino desenhado ficou fora do layout)
      for (const ed of r.graph.edges)
        if (ed.to !== 'endShow' && ed.to !== 'dynamic') expect(r.layout.pos[ed.to], `${name}: ${ed.to}`).toBeDefined();
    }
    const logic = engineFor(fixture('logic')).run(null, null);
    // o HUD do capítulo e a Regra do Capítulo da fixture aparecem como selos/ligações laterais, fora do desenho
    const sides = new Set(logic.graph.sideEdges.map((e) => e.side));
    expect(sides.has('hud') || sides.has('rule')).toBe(true);
    expect(logic.graph.nodes.some((n) => n.badges.includes('chapterRule') || n.badges.includes('hud'))).toBe(true);
    // o mesmo conjunto de slides que o grafo de fluxo do verificador (o editor não reescreve a condensação)
    const logicDoc = fixture('logic');
    const flow = buildFlowGraph(logicDoc.project, sectionFiles(logicDoc));
    expect(flow.slides.size).toBe(Object.keys(logic.graph.nodeOf).length);
  });

  it('determinístico: dois motores com a mesma entrada = o mesmo JSON (grafo e layout)', () => {
    for (const doc of [syntheticDoc(), fixture('vn'), fixture('logic')]) {
      const a = engineFor(doc).run(null, null);
      const b = engineFor(doc).run(null, null);
      expect(JSON.stringify(b.graph)).toBe(JSON.stringify(a.graph));
      expect(JSON.stringify(b.layout)).toBe(JSON.stringify(a.layout));
    }
  });
});

describe('runner (página → Worker do mapa)', () => {
  it('1ª vez manda tudo em lotes; 2ª sem editar não manda nada; depois de editar, só o slide tocado', async () => {
    const doc = syntheticDoc();
    const w = countingWorker();
    const runner = createMapRunner({ createWorker: () => w, batchSlides: 4, yieldFn: () => Promise.resolve() });
    const n = Object.keys(doc.slides).length;
    const r1 = await runner.run(doc, null, null);
    expect(r1.stats).toMatchObject({ sent: n, batches: Math.ceil(n / 4), worker: true });
    expect(slidesSent(w.sent)).toBe(n);
    expect(w.sent.filter((m) => m.type === 'project')).toHaveLength(1);
    expect(r1.result.slides).toBe(n);

    const before = w.sent.length;
    const r2 = await runner.run(doc, null, null);
    expect(r2.stats.sent).toBe(0);
    expect(w.sent.slice(before).map((m) => m.type)).toEqual(['run']);
    expect(r2.result.ms.graph).toBe(0);

    const edited: EditorDoc = { ...doc, slides: { ...doc.slides, 'a.s10': { ...(doc.slides['a.s10'] as Slide) } } };
    const mark = w.sent.length;
    const r3 = await runner.run(edited, 'a', null);
    expect(r3.stats.sent).toBe(1);
    expect(w.sent.slice(mark).map((m) => m.type)).toEqual(['slides', 'run']);
    expect(r3.result.chapter).toBe('a');
    runner.dispose();
    expect(w.dead).toBe(true);
  });

  it('Worker que morre: o pedido falha com a mensagem pt-BR e o próximo manda tudo de novo', async () => {
    const doc = syntheticDoc();
    const workers: ReturnType<typeof countingWorker>[] = [];
    const runner = createMapRunner({
      createWorker: () => {
        const w = countingWorker();
        workers.push(w);
        return w;
      },
      yieldFn: () => Promise.resolve(),
    });
    await runner.run(doc, null, null);
    // o Worker morre no meio de um pedido (o "run" já chegou nele e a resposta não veio)
    const first = workers[0]!;
    first.hold = true;
    const runs = first.sent.filter((m) => m.type === 'run').length;
    const pending = runner.run(doc, null, null);
    await vi.waitFor(() => expect(first.sent.filter((m) => m.type === 'run').length).toBe(runs + 1));
    first.kill('sem memória');
    await expect(pending).rejects.toThrow('O Mapa do Jogo parou: sem memória');
    const again = await runner.run(doc, null, null);
    expect(workers).toHaveLength(2);
    expect(again.stats.sent).toBe(Object.keys(doc.slides).length);
    expect(again.result.missing).toBe(0);
  });

  it('Worker que morre ENTRE os lotes: recomeça num Worker novo (mandando tudo); morrendo de novo, falha — nunca trava', async () => {
    const doc = syntheticDoc();
    const n = Object.keys(doc.slides).length;
    const workers: ReturnType<typeof countingWorker>[] = [];
    let kills = 1;
    const runner = createMapRunner({
      createWorker: () => {
        const w = countingWorker();
        workers.push(w);
        return w;
      },
      batchSlides: 3,
      // a pausa entre os lotes é onde o `error` do Worker chega
      yieldFn: async () => {
        if (kills > 0) {
          kills--;
          workers[workers.length - 1]!.kill('sem memória');
        }
      },
    });
    const r1 = await runner.run(doc, null, null);
    expect(workers).toHaveLength(2);
    // o 1º não recebeu mais nada depois de morrer (nem o "run"); o 2º recebeu tudo
    expect(workers[0]!.sent.filter((m) => m.type === 'run')).toHaveLength(0);
    expect(slidesSent(workers[1]!.sent)).toBe(n);
    expect(r1.result.slides).toBe(n);
    expect(r1.result.missing).toBe(0);
    // morre na 1ª vez E no recomeço: o pedido falha com a mensagem pt-BR (sem travar a fila)…
    kills = 2;
    const edited: EditorDoc = {
      ...doc,
      slides: Object.fromEntries(Object.entries(doc.slides).map(([k, s]) => [k, { ...(s as Slide) }])),
    };
    await expect(runner.run(edited, null, null)).rejects.toThrow('O Mapa do Jogo parou: sem memória');
    // …e o próximo pedido funciona num Worker novo
    const r3 = await runner.run(edited, 'a', null);
    expect(r3.result.chapter).toBe('a');
    expect(r3.result.missing).toBe(0);
    expect(r3.stats.sent).toBe(n);
  });

  it('Worker que perdeu a conta (recriado por fora): "faltou" mais que o documento = recomeça e manda tudo', async () => {
    const doc = syntheticDoc();
    let engineReset = false;
    const w = countingWorker();
    const runner = createMapRunner({ createWorker: () => w, yieldFn: () => Promise.resolve() });
    await runner.run(doc, null, null);
    // simula o Worker esquecendo os slides (sem o runner saber)
    w.postMessage({ type: 'reset' });
    w.postMessage({ type: 'project', project: doc.project });
    engineReset = true;
    const r = await runner.run(doc, null, null);
    expect(engineReset).toBe(true);
    expect(r.result.missing).toBe(0);
    expect(r.stats.sent).toBe(Object.keys(doc.slides).length);
  });

  it('sem Worker (`createWorker` → null): o MESMO motor roda na página', async () => {
    const doc = fixture('minimal');
    const runner = createMapRunner({ createWorker: () => null, yieldFn: () => Promise.resolve() });
    const { result, stats } = await runner.run(doc, null, null);
    expect(stats.worker).toBe(false);
    expect(result.graph.nodes.length).toBeGreaterThan(0);
    const direct = engineFor(doc).run(null, null);
    expect(JSON.stringify(result.graph)).toBe(JSON.stringify(direct.graph));
  });

  it('pedidos em fila: um de cada vez, na ordem', async () => {
    const doc = syntheticDoc();
    const runner = createMapRunner({ createWorker: () => countingWorker(), yieldFn: () => Promise.resolve() });
    const order: string[] = [];
    await Promise.all([
      runner.run(doc, null, null).then(() => order.push('todos')),
      runner.run(doc, 'b', null).then(() => order.push('b')),
      runner.run(doc, 'a', 'meio').then(() => order.push('a/meio')),
    ]);
    expect(order).toEqual(['todos', 'b', 'a/meio']);
  });
});

describe('modelo da tela', () => {
  const doc = syntheticDoc();
  const r = engineFor(doc).run(null, null);
  const g = r.graph;

  it('achados por bloco: a soma por código (blocos + sem lugar) = a do painel; o nível é contado', () => {
    const findings: MapFinding[] = [
      { code: 'flow.deadEnd', level: 'warning', slide: 'a.s6' },
      { code: 'flow.deadEnd', level: 'warning', slide: 'a.s7' },
      { code: 'touch.smallTarget', level: 'warning', slide: 'a.s5' },
      { code: 'text.smallOnPhone', level: 'info', slide: 'b.s3' },
      { code: 'links.relative', level: 'info', slide: 'a.s2' },
      { code: 'flow.deadLink', level: 'error', slide: 'a.s5' },
      // do projeto (sem slide) e de um slide que não está no mapa
      { code: 'font.unlicensed', level: 'warning' },
      { code: 'flow.deadEnd', level: 'warning', slide: 'z.s1' },
    ];
    const f = findingsByNode(g.nodeOf, findings);
    const sum: Record<string, number> = { ...f.unplaced };
    for (const n of f.byNode.values()) for (const [c, k] of Object.entries(n.byCode)) sum[c] = (sum[c] ?? 0) + k;
    const panel: Record<string, number> = {};
    for (const x of findings) panel[x.code] = (panel[x.code] ?? 0) + 1;
    expect(sum).toEqual(panel);
    expect(f.unplaced).toEqual({ 'font.unlicensed': 1, 'flow.deadEnd': 1 });
    const hub = f.byNode.get(g.nodeOf['a.s5'] as string);
    expect(hub).toMatchObject({ errors: 1, warnings: 1, infos: 0 });
    // os achados de slides do MESMO bloco somam no bloco
    const total = [...f.byNode.values()].reduce((a, n) => a + n.errors + n.warnings + n.infos, 0);
    expect(total).toBe(findings.length - 2);
  });

  it('saídas e entradas de um bloco; ligados no desenho', () => {
    const hub = g.nodeOf['a.s5'] as string;
    const exits = exitsOf(g, hub);
    expect(exits.length).toBeGreaterThan(0);
    expect(exits.every((e) => e.from === hub)).toBe(true);
    for (const e of exits)
      if (e.to !== 'endShow' && e.to !== 'dynamic' && e.to !== hub)
        expect(entriesOf(g, e.to).some((x) => x.from === hub)).toBe(true);
    const drawn = new Set(r.ids);
    const linked = linkedTo(g, hub, drawn);
    expect(linked.has(hub)).toBe(false);
    for (const id of linked) expect(drawn.has(id)).toBe(true);
  });

  it('teclado: a seta escolhe o bloco ligado na direção; sem ligado, ← → andam na camada', () => {
    // a no alto; b e c embaixo (b à esquerda); d embaixo dos dois
    const layout = layoutMap(
      ['a', 'b', 'c', 'd'],
      [
        { from: 'a', to: 'b' },
        { from: 'a', to: 'c' },
        { from: 'b', to: 'd' },
        { from: 'c', to: 'd' },
      ],
    );
    const linked = (id: string) =>
      new Set(({ a: ['b', 'c'], b: ['a', 'd'], c: ['a', 'd'], d: ['b', 'c'] } as Record<string, string[]>)[id] ?? []);
    expect(neighborInDirection('a', 'ArrowDown', layout, linked('a'))).toBe('b');
    expect(neighborInDirection('b', 'ArrowDown', layout, linked('b'))).toBe('d');
    expect(neighborInDirection('d', 'ArrowUp', layout, linked('d'))).toBe('b');
    expect(neighborInDirection('b', 'ArrowUp', layout, linked('b'))).toBe('a');
    // b → c: não são ligados, mas estão na mesma camada (→ anda na camada)
    expect(neighborInDirection('b', 'ArrowRight', layout, linked('b'))).toBe('c');
    expect(neighborInDirection('c', 'ArrowLeft', layout, linked('c'))).toBe('b');
    expect(neighborInDirection('c', 'ArrowRight', layout, linked('c'))).toBeNull();
    expect(neighborInDirection('a', 'ArrowUp', layout, linked('a'))).toBeNull();
    expect(neighborInDirection('fora', 'ArrowUp', layout, new Set())).toBeNull();
  });

  it('textos pt-BR: tipo, resultado de minigame, leitura do bloco, ID de elemento', () => {
    expect(nodeDescription({ slides: ['x', 'y', 'z'], kind: 'menu' }, 'Parque', 3)).toBe(
      'Bloco: Parque, 3 slides, 3 saídas (menu)',
    );
    expect(nodeDescription({ slides: ['x'], kind: 'dialogue' }, 'Início', 1)).toBe(
      'Bloco: Início, 1 slide, 1 saída (fala)',
    );
    expect(nodeDescription({ slides: Array.from({ length: 1200 }, (_, i) => `s${i}`), kind: 'end' }, 'Fim', 0)).toBe(
      'Bloco: Fim, 1.200 slides, 0 saídas (fim)',
    );
    expect(edgeLabelText('win / lose / skip')).toBe('vencer / perder / pular');
    expect(edgeLabelText('Ir ao parque')).toBe('Ir ao parque');
    expect(edgeLabelText(undefined)).toBe('');
    expect(nodeDomId('ep3.s2680')).toBe('map-node-ep3_s2680');
  });

  it('caixas do layout: `overlaps` acha encostadas por dentro e ignora as separadas', () => {
    expect(
      overlaps([
        { id: 'a', x: 0, y: 0, w: 10, h: 10 },
        { id: 'b', x: 9, y: 9, w: 10, h: 10 },
      ]),
    ).toEqual([['a', 'b']]);
    expect(
      overlaps([
        { id: 'a', x: 0, y: 0, w: 10, h: 10 },
        { id: 'b', x: 10, y: 0, w: 10, h: 10 },
      ]),
    ).toEqual([]);
    expect(DEFAULT_LAYOUT.nodeW).toBe(220);
  });

  it('teclas com o mapa aberto: só as da tela, as dos controles e as GLOBAIS passam; Tab anda o foco sem o app', () => {
    const key = (k: string, shortcut: string, o: Partial<Parameters<typeof mapKeyVerdict>[0]> = {}) => ({
      key: k,
      shortcut,
      ctrl: false,
      alt: false,
      meta: false,
      onFlow: true,
      typing: false,
      interactive: false,
      ...o,
    });
    // os atalhos de edição do Normal (os IDs do registro de verdade): nada chega ao app nem ao navegador
    expect(mapKeyVerdict(key('Delete', 'Delete'), ['object.delete', 'slide.delete'])).toBe('block');
    expect(mapKeyVerdict(key('Backspace', 'Backspace'), ['object.delete', 'slide.delete'])).toBe('block');
    expect(mapKeyVerdict(key('x', 'Ctrl+X', { ctrl: true }), ['clipboard.cut'])).toBe('block');
    expect(mapKeyVerdict(key('d', 'Ctrl+D', { ctrl: true }), ['object.duplicate', 'slide.duplicate'])).toBe('block');
    expect(mapKeyVerdict(key('m', 'Ctrl+M', { ctrl: true }), ['slide.new'])).toBe('block');
    expect(mapKeyVerdict(key('F2', 'F2'), ['text.edit', 'slide.rename'])).toBe('block');
    expect(mapKeyVerdict(key('PageDown', 'PageDown'), ['nav.next'])).toBe('block');
    // fora do mapa (foco no body) também
    expect(mapKeyVerdict(key('Delete', 'Delete', { onFlow: false }), ['slide.delete'])).toBe('block');
    // Tab: o foco anda (o navegador), o "selecionar o próximo objeto" do palco escondido não roda
    expect(mapKeyVerdict(key('Tab', 'Tab'), ['object.selectNext'])).toBe('stop');
    expect(mapKeyVerdict(key('Tab', 'Shift+Tab'), ['object.selectPrevious'])).toBe('stop');
    // as da própria tela do mapa (setas, Enter, Espaço, Esc, + − 0) no mapa
    for (const k of ['ArrowDown', 'ArrowLeft', 'Enter', ' ', 'Escape', '+', '-', '0'])
      expect(mapKeyVerdict(key(k, k === ' ' ? 'Space' : k), ['nav.down', 'object.nudgeLeft']), k).toBe('pass');
    // …mas não fora dele (a seta no body moveria o slide ativo escondido)
    expect(mapKeyVerdict(key('ArrowDown', 'ArrowDown', { onFlow: false }), ['nav.down'])).toBe('block');
    // controles (botão, caixa) ficam com as teclas deles — o app também as deixa
    expect(mapKeyVerdict(key('Enter', 'Enter', { onFlow: false, interactive: true }), ['slide.new'])).toBe('pass');
    expect(mapKeyVerdict(key('ArrowDown', 'ArrowDown', { onFlow: false, typing: true }), ['nav.down'])).toBe('pass');
    // num campo de digitar (Pesquisar comandos), Ctrl+X/C/V/A são do campo (o app só roda os globais ali)
    for (const [k, s, id] of [
      ['x', 'Ctrl+X', 'clipboard.cut'],
      ['v', 'Ctrl+V', 'clipboard.paste'],
      ['a', 'Ctrl+A', 'object.selectAll'],
    ] as const)
      expect(mapKeyVerdict(key(k, s, { onFlow: false, typing: true, ctrl: true }), [id]), s).toBe('pass');
    // num botão (da barra do mapa), Ctrl+D não chega ao "duplicar slide" do Normal escondido
    expect(
      mapKeyVerdict(key('d', 'Ctrl+D', { onFlow: false, interactive: true, ctrl: true }), ['slide.duplicate']),
    ).toBe('block');
    // os globais: desfazer/refazer, salvar, apresentar, Pesquisar, ampliar/reduzir (o mapa)
    for (const [k, s, id] of [
      ['z', 'Ctrl+Z', 'edit.undo'],
      ['y', 'Ctrl+Y', 'edit.redo'],
      ['b', 'Ctrl+B', 'file.save'],
      ['F5', 'F5', 'show.fromStart'],
      ['=', 'Ctrl+=', 'view.zoomIn'],
    ] as const)
      expect(mapKeyVerdict(key(k, s, { ctrl: s.startsWith('Ctrl') }), ['text.bold', id]), s).toBe('pass');
    for (const id of ['edit.undo', 'edit.redo', 'file.save', 'show.fromStart', 'app.search'])
      expect(MAP_APP_COMMANDS.has(id)).toBe(true);
    // tecla de ninguém e modificador sozinho: segue
    expect(mapKeyVerdict(key('q', 'Q'), [])).toBe('pass');
    expect(mapKeyVerdict({ ...key('Control', 'x'), shortcut: null }, ['clipboard.cut'])).toBe('pass');
  });
});

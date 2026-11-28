import { checkProjectIntegrity, type Action, type SceneObject, type Slide } from '@vnbobo/format';
import { describe, expect, it } from 'vitest';
import {
  VERIFY_CODES,
  buildFlowGraph,
  hasBlockingIssues,
  verifyProject,
  type VerifyCode,
  type VerifyReport,
} from '../src/index.ts';
import { f8Positives } from './f8-build.ts';
import {
  build,
  button,
  go,
  lastViewedChain,
  shape,
  slide,
  syntheticChapter,
  type Built,
  type SyntheticProfile,
} from './build.ts';
import { vnKitchenSink } from './f5-build.ts';
import { logicKitchenSink } from './f6-build.ts';

/** Um projeto que dispara TODOS os códigos do catálogo (um caso de cada). */
function kitchenSink(): Built {
  const auto = { onClick: false, afterMs: 0 };
  const slides: Slide[] = [
    slide('a.s1', {
      objects: [
        button('a.s1/2', [go('a.s2')]), // ok
        button('a.s1/3', [go('a.s99')], { y: 0 }), // flow.deadLink
        button('a.s1/4', [go('a.s5'), go('a.s3')], { y: 400 }), // flow.navShadowed (a.s5 nunca vale)
        button('a.s1/5', [{ do: 'call', slide: 'a.s6' }], { x: 0 }), // flow.callWithoutReturn
        button('a.s1/6', [go('a.s7', { when: 'visible("a.s2/2") || visible("a.s99/1")' })], { x: 800 }), // expr.*
        shape('a.s1/8', { x: 300, y: 200, w: 20, h: 12, ui: true, on: { click: [go('a.s1')] } }), // touch.smallTarget
        shape('a.s1/7', { x: 325, y: 195, w: 30, h: 30 }), // (por cima: impede a ampliação)
        shape('a.s1/9', { alt: 'C:\\Users\\fulano\\x.png' }), // privacy.localPath
      ],
      notes: 'fulano@exemplo.com', // privacy.metadata
      onExit: [go('a.s2')], // flow.navInOnExit
    }),
    slide('a.s2', {
      objects: [
        shape('a.s2/2', { hidden: true }),
        shape('a.s2/3', {
          fill: { type: 'none' },
          w: 300,
          h: 24,
          text: {
            insets: { l: 0, t: 0, r: 0, b: 0 },
            anchor: 't',
            wrap: true,
            autofit: 'none',
            paragraphs: [{ runs: [{ text: 'x'.repeat(30), font: 'Trebuchet MS', size: 20, color: '#000000' }] }],
          },
        }), // text.overflowRisk
      ],
      background: { type: 'image', image: { asset: 'ffffffffffffffff' }, mode: 'stretch' }, // asset.missing
      advance: auto,
    }),
    slide('a.s3', {
      hidden: true,
      advance: { onClick: false, tapAnywhere: true },
      objects: [shape('a.s3/2', { on: { click: [go('a.s8')] } })], // flow.inertNav (sem ui: vira o toque)
    }),
    slide('a.s4', { hidden: true, advance: auto }), // flow.hiddenOnlyByNext
    slide('a.s5'), // flow.deadEnd
    slide('a.s6', { hidden: true }),
    slide('a.s7', { hidden: true }),
    slide('a.s8'), // flow.unreachable
  ];
  return build([{ id: 'a', slides }], {
    fonts: {
      substitutions: {
        Calibri: { family: 'Calibri', metricCompatible: true }, // font.unlicensed
        'Trebuchet MS': { family: 'Fira Sans', metricCompatible: false },
      },
    },
  });
}

function runSink(): VerifyReport {
  const { project, sections } = kitchenSink();
  return verifyProject(project, sections, { now: () => new Date(0) });
}

describe('verifyProject — relatório', () => {
  it('projetos sintéticos cobrem CADA código do catálogo', () => {
    const chain = lastViewedChain(3);
    const incomplete = verifyProject(chain.project, chain.sections, { maxFixedPointIterations: 2 });
    // F5 (P03): os códigos vn.* saem do kitchen sink da camada de VN
    const vn = vnKitchenSink();
    const vnIssues = verifyProject(vn.project, vn.sections).issues;
    // F6 (L03): os códigos da lógica, do HUD, dos scripts e as três regras adiadas da F4
    const logic = logicKitchenSink();
    const logicIssues = verifyProject(logic.built.project, logic.built.sections, {
      tables: logic.tables,
      // W17 (codigo-06): um script que grava uma variável não declarada (`script.varUndeclared`)
      scriptVars: { reads: [], writes: ['naoDeclarada'] },
    }).issues;
    // W17 (fechamento): visited() de slide que não existe e a comparação com literal de outro tipo
    const w17 = build([
      {
        id: 'a',
        slides: [slide('a.s1', { objects: [button('a.s1/2', [go('a.s1', { when: 'visited("a.s9") or n == "1"' })])] })],
      },
    ]);
    const w17Issues = verifyProject(w17.project, w17.sections).issues;
    // W18 (fechamento): o gatilho de sequência interativa sem "Recebe Toque" num slide de toque (`anim.triggerNotUi`)
    const w18 = build([
      {
        id: 'a',
        slides: [
          slide('a.s1', {
            advance: { onClick: false, tapAnywhere: true },
            objects: [button('a.s1/2', [go('a.s1')], { ui: false })],
            timeline: {
              main: [],
              interactive: [
                {
                  trigger: 'a.s1/2',
                  groups: [
                    {
                      trigger: 'click',
                      effects: [
                        {
                          target: { object: 'a.s1/2' },
                          class: 'emph',
                          start: 'click',
                          delay: 0,
                          behaviors: [{ type: 'anim', attr: 'ppt_x', delay: 0, dur: 100, from: 0, to: 1 }],
                        },
                      ],
                    },
                  ],
                },
              ],
            } as never,
          }),
        ],
      },
    ]);
    const w18Issues = verifyProject(w18.project, w18.sections).issues;
    // W19 (fechamento): a imagem num formato que o navegador não mostra (`asset.unsupportedFormat`)
    const w19 = build([
      {
        id: 'a',
        slides: [
          slide('a.s1', {
            objects: [
              {
                id: 'a.s1/2',
                name: 'Clip-art',
                kind: 'image',
                x: 0,
                y: 0,
                w: 9,
                h: 9,
                image: { asset: 'e0e0e0e0e0e0e0e0' },
              },
            ] as never,
          }),
        ],
      },
    ]);
    w19.project.assets['e0e0e0e0e0e0e0e0'] = {
      kind: 'other',
      mime: 'image/emf',
      file: 'assets/x.emf',
      bytes: 10,
      originalName: 'x.emf',
      origin: [],
    };
    const w19Issues = verifyProject(w19.project, w19.sections).issues;
    const produced = new Set(
      [
        ...runSink().issues,
        ...incomplete.issues,
        ...vnIssues,
        ...logicIssues,
        ...w17Issues,
        ...w18Issues,
        ...w19Issues,
        // F8.16: um projeto sintético por código novo (f8-build.ts)
        ...f8Positives().flatMap((b) => verifyProject(b.project, b.sections).issues),
      ].map((i) => i.code),
    );
    const missing = (Object.keys(VERIFY_CODES) as VerifyCode[]).filter((c) => !produced.has(c));
    expect(missing).toEqual([]);
  });

  it('severidade padrão do catálogo (exceto as que dependem do caso), ordem por slide, contagens', () => {
    const r = runSink();
    for (const i of r.issues)
      if (!['flow.unreachable', 'privacy.localPath', 'font.unlicensed'].includes(i.code))
        expect(i.severity, i.code).toBe(VERIFY_CODES[i.code].severity);
    const order = new Map(['a.s1', 'a.s2', 'a.s3', 'a.s4', 'a.s5', 'a.s6', 'a.s7', 'a.s8'].map((s, k) => [s, k]));
    const positions = r.issues.map((i) => (i.slideId === undefined ? -1 : (order.get(i.slideId) ?? 99)));
    expect(positions).toEqual([...positions].sort((x, y) => x - y));
    const total = Object.values(r.counts ?? {}).reduce((s, n) => s + n, 0);
    expect(total).toBe(r.issues.length);
    expect(hasBlockingIssues(r)).toBe(true);
  });

  it('determinístico: mesma entrada → mesmo relatório (relógio injetado)', () => {
    expect(JSON.stringify(runSink())).toBe(JSON.stringify(runSink()));
  });

  it('não muta o projeto nem as seções', () => {
    const b = kitchenSink();
    const before = JSON.stringify(b);
    verifyProject(b.project, b.sections);
    buildFlowGraph(b.project, b.sections);
    expect(JSON.stringify(b)).toBe(before);
  });

  it('o resumo vai para ImportReport.flow (FlowSummary)', () => {
    const r = runSink();
    expect(r.summary.reachable).toBe(7);
    expect(r.summary.unreachable).toEqual(['a.s8']);
    expect(r.summary.deadEnds).toEqual(['a.s5', 'a.s6', 'a.s7']);
    expect(r.summary.deadLinks).toEqual([{ from: 'a.s1', objectId: 'a.s1/3', target: 'a.s99' }]);
  });

  it('projeto limpo: nenhum erro (hasBlockingIssues false)', () => {
    const b = build([{ id: 'a', slides: [slide('a.s1', { objects: [button('a.s1/2', [{ do: 'endShow' }])] })] }]);
    const r = verifyProject(b.project, b.sections);
    expect(r.issues).toEqual([]);
    expect(hasBlockingIssues(r)).toBe(false);
  });
});

// ---------------------------------------------------------------------------
// Desempenho em escala de jogo real (censo: ep3 = 272 slides/3.983 shapes; ep2 = 1.125/14.969)
// ---------------------------------------------------------------------------

interface Timing {
  ms: number;
  slides: number;
  objects: number;
  edges: number;
}

function timeVerify(chapters: { id: string; n: number; objects: number }[], profile: SyntheticProfile): Timing {
  const b = build(
    chapters.map((c) => ({
      id: c.id,
      slides: syntheticChapter(c.id, c.n, c.objects, profile),
      pauseSlide: `${c.id}.s258`,
    })),
  );
  expect(checkProjectIntegrity(b.project, b.sections).filter((i) => i.severity === 'error')).toEqual([]);
  // Tempo = o MENOR entre o de parede e o de CPU do processo (T13): no portão GLOBAL os 80 arquivos de
  // teste disputam a máquina (Edge, censo do importador…) e o tempo de parede do mesmo trabalho chegou a
  // 2,15 s (sozinho: ~0,3 s). Sem disputa os dois coincidem; com disputa, a CPU mede o trabalho do verificador.
  const c0 = process.cpuUsage();
  const t0 = performance.now();
  const r = verifyProject(b.project, b.sections);
  const wall = performance.now() - t0;
  const cpu = process.cpuUsage(c0);
  const ms = Math.min(wall, (cpu.user + cpu.system) / 1000);
  expect(r.summary.reachable).toBeGreaterThan(0);
  return {
    ms,
    slides: b.sections.reduce((s, f) => s + f.slides.length, 0),
    objects: chapters.reduce((s, c) => s + c.n * c.objects, 0),
    edges: buildFlowGraph(b.project, b.sections).edges.length,
  };
}

const EP3 = [{ id: 'ep3', n: 272, objects: 15 }];
const EP2 = [{ id: 'ep2', n: 1125, objects: 14 }];
const SUB = [
  { id: 'menu', n: 5, objects: 12 },
  { id: 'ep1', n: 1071, objects: 12 },
  { id: 'ep2', n: 1125, objects: 14 },
  { id: 'ep3', n: 272, objects: 15 },
];

describe('desempenho (escala do censo; o ep3 importado de verdade fica com a T13)', () => {
  const fmt = (x: Timing): string =>
    `${x.slides} slides/${x.objects} objetos/${x.edges} arestas em ${Math.round(x.ms)} ms`;

  // prazo do TESTE largo (180 s): montar os projetos sintéticos, a integridade e o grafo das arestas ficam fora do
  // relógio do critério e, com a máquina carregada (W13: vários portões ao mesmo tempo), passaram dos 60 s
  it('perfil realista: ep3 < 2 s; ep2 e o SUB inteiro também', { timeout: 180_000 }, () => {
    const ep3 = timeVerify(EP3, 'realistic');
    const ep2 = timeVerify(EP2, 'realistic');
    const sub = timeVerify(SUB, 'realistic');
    console.info(`[verify realista] ep3 ${fmt(ep3)} | ep2 ${fmt(ep2)} | SUB ${fmt(sub)}`);
    expect(ep3.ms).toBeLessThan(2000);
    expect(ep2.ms).toBeLessThan(2000);
    expect(sub.ms).toBeLessThan(5000);
  });

  it('pior caso (call/lastViewed em todo objeto): ep3 < 2 s; ep2 medido', { timeout: 180_000 }, () => {
    const ep3 = timeVerify(EP3, 'stress');
    const ep2 = timeVerify(EP2, 'stress');
    console.info(`[verify estresse] ep3 ${fmt(ep3)} | ep2 ${fmt(ep2)}`);
    expect(ep3.ms).toBeLessThan(2000);
    expect(ep2.ms).toBeLessThan(10_000);
  });
});

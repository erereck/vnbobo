// @vitest-environment node
/**
 * Verificar Jogo (E13) sem interface: o motor do Worker dá o MESMO resultado do verificador do build,
 * o runner manda só o que mudou (em lotes) e recomeça quando o Worker morre, os achados viram grupos
 * em pt-BR (link quebrado = AVISO; objeto inexistente vem da integridade; sem achado repetido), os
 * links relativos fora das falas são achados e convertidos em "Ir para" com UM desfazer — e, com o
 * SUB real (cópia, `skipIf`), a verificação inteira cabe no critério (< 3 s) e os 3 jogos são contados.
 */
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { checkProjectIntegrity, forEachAction, type Project, type SectionFile, type Slide } from '@vnbobo/format';
import { WEB_FONTS } from '@vnbobo/fonts';
import { verifyProject } from '@vnbobo/verify';
import { pinRelativeLinks } from '../src/doc/commands/verify.ts';
import { createDoc, sectionFiles, type EditorDoc } from '../src/doc/model.ts';
import { createEditorStore } from '../src/doc/store.ts';
import { createVerifyEngine } from '../src/verify/engine.ts';
import {
  alsoInNote,
  countFindings,
  findingsFrom,
  friendlyMessage,
  groupFindings,
  navText,
  placeOfIntegrityPath,
  FINDING_TEXT,
} from '../src/verify/findings.ts';
import type { FromVerifyWorker, ToVerifyWorker } from '../src/verify/protocol.ts';
import { looseRelativeLinks } from '../src/verify/relative.ts';
import { createVerifyRunner, type WorkerLike } from '../src/verify/runner.ts';
import { docProblems, shape, syntheticProject } from './doc-fixture.ts';
import { fixtureDoc, LOCAL_PROJECTS, seqUlid } from './support.ts';
import { cpuMs } from './thumbnails-support.ts';

const NOW = Date.parse('2026-10-15T12:00:00Z');

/** O projeto sintético com um link quebrado (b.s1 → slide que não existe) e um `show` de objeto apagado. */
function brokenDoc(): EditorDoc {
  const { project, sections } = syntheticProject();
  const copy = JSON.parse(JSON.stringify(sections)) as SectionFile[];
  const b = copy.find((s) => s.chapter === 'b')!;
  const s1 = b.slides[0] as unknown as { objects: { on?: { click?: unknown[] } }[] };
  s1.objects[0]!.on = { click: [{ do: 'goto', slide: 'a.sSUMIU' }] };
  const a2 = copy.flatMap((s) => s.slides).find((s) => s.id === 'a.s4') as unknown as { onEnter?: unknown[] };
  a2.onEnter = [{ do: 'show', targets: ['a.s1/999'] }];
  return createDoc(project, copy);
}

/** Worker falso: o motor numa "outra thread" (respostas assíncronas), contando as mensagens. */
function countingWorker(): WorkerLike & { sent: ToVerifyWorker[]; kill(msg: string): void } {
  const engine = createVerifyEngine();
  const listeners: { message: ((e: MessageEvent<FromVerifyWorker>) => void)[]; error: ((e: ErrorEvent) => void)[] } = {
    message: [],
    error: [],
  };
  const sent: ToVerifyWorker[] = [];
  return {
    sent,
    postMessage(msg) {
      sent.push(msg);
      const reply = engine.handle(structuredClone(msg));
      if (reply) setTimeout(() => listeners.message.forEach((fn) => fn({ data: reply } as MessageEvent)), 0);
    },
    addEventListener(type: 'message' | 'error', fn: never) {
      listeners[type].push(fn);
    },
    terminate() {
      listeners.message = [];
    },
    kill(message) {
      listeners.error.forEach((fn) => fn({ message } as ErrorEvent));
    },
  };
}

describe('motor do Worker', () => {
  it('dá o mesmo resultado do verificador do build (fixture) e a integridade com link pendurado como aviso', () => {
    const doc = fixtureDoc();
    const engine = createVerifyEngine();
    engine.setProject(doc.project);
    engine.putSlides(Object.values(doc.slides));
    const r = engine.run({ now: () => new Date(NOW) });
    const files = sectionFiles(doc);
    const direct = verifyProject(doc.project, files, {
      freeFontFamilies: Object.keys(WEB_FONTS),
      now: () => new Date(NOW),
    });
    expect(r.issues).toEqual(direct.issues);
    expect(r.chapters).toEqual(direct.chapters);
    expect(r.integrity).toEqual(checkProjectIntegrity(doc.project, files, { danglingSeverity: 'warning' }));
    expect(r.slides).toBe(Object.keys(doc.slides).length);
    expect(r.missing).toBe(0);
  });

  it('slides que saíram do projeto são esquecidos; projeto que não chegou = erro', () => {
    const engine = createVerifyEngine();
    expect(engine.handle({ type: 'run', id: 1 })).toMatchObject({ type: 'error', id: 1 });
    const doc = fixtureDoc();
    engine.handle({ type: 'project', project: doc.project });
    engine.handle({
      type: 'slides',
      slides: [...Object.values(doc.slides), { ...doc.slides['demo.s256']!, id: 'x.s1' }],
    });
    expect(engine.size()).toBe(5);
    const out = engine.handle({ type: 'run', id: 2 });
    expect(out).toMatchObject({ type: 'result', id: 2 });
    expect(engine.size()).toBe(4);
  });
});

describe('runner (lado da página)', () => {
  it('1ª verificação manda tudo em lotes; depois só o que mudou; o resultado é o mesmo do build', async () => {
    const w = countingWorker();
    const runner = createVerifyRunner({ createWorker: () => w, batchSlides: 2 });
    const store = createEditorStore({ newUlid: seqUlid() });
    store.getState().open(brokenDoc(), 'sintético');
    const progress: number[] = [];
    const first = await runner.verify(store.getState().doc!, { onProgress: (p) => progress.push(p.sent) });
    const slides = Object.keys(store.getState().doc!.slides).length;
    expect(first.stats).toMatchObject({ sent: slides, batches: Math.ceil(slides / 2), worker: true });
    expect(w.sent.filter((m) => m.type === 'slides').every((m) => m.type === 'slides' && m.slides.length <= 2)).toBe(
      true,
    );
    expect(progress.at(-1)).toBe(slides);
    // nada mudou: nenhum slide, nem o projeto
    w.sent.length = 0;
    const again = await runner.verify(store.getState().doc!);
    expect(again.stats.sent).toBe(0);
    expect(w.sent.map((m) => m.type)).toEqual(['run']);
    expect(again.result.issues).toEqual(first.result.issues);
    // um comando muda 1 slide → só ele vai
    expect(store.getState().dispatch(pinRelativeLinks, { links: [{ slide: 'a.s2', ordinal: 0, nav: 'next' }] })).toBe(
      true,
    );
    w.sent.length = 0;
    const third = await runner.verify(store.getState().doc!);
    expect(third.stats.sent).toBe(1);
    expect(
      w.sent.filter((m) => m.type === 'slides').flatMap((m) => (m.type === 'slides' ? m.slides : [])),
    ).toHaveLength(1);
    const direct = verifyProject(store.getState().doc!.project, sectionFiles(store.getState().doc!), {
      freeFontFamilies: Object.keys(WEB_FONTS),
    });
    expect(third.result.issues).toEqual(direct.issues);
  });

  it('Worker que morre: a verificação falha com mensagem e a próxima recomeça mandando tudo', async () => {
    let w = countingWorker();
    const workers: ReturnType<typeof countingWorker>[] = [];
    const runner = createVerifyRunner({
      createWorker: () => {
        w = countingWorker();
        workers.push(w);
        // o 1º Worker morre ao receber o pedido de verificação
        if (workers.length === 1) {
          const post = w.postMessage.bind(w);
          const dying = w;
          w.postMessage = (msg) => (msg.type === 'run' ? setTimeout(() => dying.kill('sem memória'), 0) : post(msg));
        }
        return w;
      },
    });
    const doc = fixtureDoc();
    await expect(runner.verify(doc)).rejects.toThrow(/sem memória/);
    const ok = await runner.verify(doc);
    expect(workers).toHaveLength(2);
    expect(ok.stats.sent).toBe(Object.keys(doc.slides).length);
    expect(ok.result.missing).toBe(0);
  });

  it('sem Worker (happy-dom/Node) roda na página com o mesmo resultado', async () => {
    const runner = createVerifyRunner({ createWorker: () => null });
    const doc = brokenDoc();
    const { result, stats } = await runner.verify(doc);
    expect(stats.worker).toBe(false);
    expect(result.issues.map((i) => i.code)).toContain('flow.deadLink');
  });
});

describe('achados para o painel', () => {
  it('link quebrado é AVISO; objeto apagado vem da integridade; o "slide inexistente" não repete', () => {
    const doc = brokenDoc();
    const engine = createVerifyEngine();
    engine.setProject(doc.project);
    engine.putSlides(Object.values(doc.slides));
    const r = engine.run();
    const has = (id: string): boolean => !!doc.slides[id];
    const f = findingsFrom(r, has);
    const dead = f.filter((x) => x.code === 'flow.deadLink');
    expect(dead).toHaveLength(1);
    expect(dead[0]).toMatchObject({
      level: 'warning',
      slide: 'b.s1',
      object: 'b.s1/2',
      message: 'Leva a um slide que não existe (a.sSUMIU) — ao tocar/clicar no objeto',
    });
    const obj = f.filter((x) => x.code === 'ref.object');
    expect(obj).toHaveLength(1);
    expect(obj[0]).toMatchObject({
      level: 'warning',
      slide: 'a.s4',
      message: 'Usa um objeto que não existe mais (a.s1/999)',
    });
    // a integridade também diz "slide inexistente" para o link: não entra de novo
    expect(r.integrity.some((i) => i.message.startsWith('slide inexistente'))).toBe(true);
    expect(f.filter((x) => x.code !== 'flow.deadLink' && x.message.startsWith('slide inexistente'))).toHaveLength(0);
    // ordem: erros, avisos, informações; dentro do nível, a do catálogo
    const levels = f.map((x) => x.level);
    expect(
      [...levels].sort((a, b) => ['error', 'warning', 'info'].indexOf(a) - ['error', 'warning', 'info'].indexOf(b)),
    ).toEqual(levels);
    const groups = groupFindings(f);
    expect(groups.find((g) => g.code === 'flow.deadLink')?.title).toBe('Links quebrados');
    const counts = countFindings(f);
    expect(counts.errors + counts.warnings + counts.infos).toBe(f.length);
    expect(new Set(f.map((x) => x.id)).size).toBe(f.length);
  });

  it('erro estrutural da integridade vira "Erros no projeto"; o lugar sai do caminho', () => {
    expect(placeOfIntegrityPath('slide ep3.s2680 object.click (ep3.s2680/12)', (id) => id === 'ep3.s2680')).toEqual({
      slide: 'ep3.s2680',
      object: 'ep3.s2680/12',
    });
    expect(placeOfIntegrityPath('slide ep3.s2680.timeline', (id) => id === 'ep3.s2680')).toEqual({
      slide: 'ep3.s2680',
    });
    expect(placeOfIntegrityPath('slide a.s1 a.s1/15', (id) => id === 'a.s1')).toEqual({
      slide: 'a.s1',
      object: 'a.s1/15',
    });
    expect(placeOfIntegrityPath('$.redirects.slides', () => true)).toEqual({});
    const f = findingsFrom(
      {
        issues: [],
        integrity: [
          {
            path: '$.chapters[0].sections[0].slides',
            message: 'ordem/conjunto de slides difere do arquivo chapters/a/inicio.json',
            severity: 'error',
          },
          { path: '$.redirects.slides', message: 'redireciona um slide que existe: a.s2', severity: 'warning' },
        ],
        chapters: [],
        slides: 0,
        missing: 0,
        ms: { build: 0, verify: 0, integrity: 0 },
      },
      () => false,
    );
    expect(f).toEqual([
      expect.objectContaining({
        code: 'project.structure',
        level: 'error',
        message: 'A lista de slides de uma seção não bate com o arquivo dela (capítulos).',
      }),
      expect.objectContaining({
        code: 'project.notice',
        level: 'warning',
        message: 'Um redirecionamento de saves sai de um slide que ainda existe (a.s2).',
      }),
    ]);
  });

  it('todo código do verificador tem título e explicação em pt-BR (sem crase de código)', () => {
    for (const [code, t] of Object.entries(FINDING_TEXT)) {
      expect(t.title.length, code).toBeGreaterThan(3);
      expect(t.help, code).not.toMatch(/`/);
      expect(`${t.title} ${t.help}`, code).not.toMatch(JARGON);
    }
  });

  it('cada achado vem em pt-BR para quem não programa: nada de campo do JSON, "runtime", documento interno', () => {
    const doc = jargonDoc();
    const engine = createVerifyEngine();
    engine.setProject(doc.project);
    engine.putSlides(Object.values(doc.slides));
    const r = engine.run();
    const name = (id: string): string | undefined => (doc.slides[id] ? `Slide «${id}»` : undefined);
    const f = findingsFrom(r, (id) => !!doc.slides[id], name);
    const raw = new Map(r.issues.map((i) => [`${i.slideId}|${i.code}`, i.message]));
    const byCode = new Map<string, string>();
    for (const x of f) {
      expect(x.message, `${x.code}: ${x.message}`).not.toMatch(JARGON);
      expect(x.message, x.code).not.toBe(raw.get(`${x.slide}|${x.code}`));
      if (!byCode.has(x.code)) byCode.set(x.code, x.message);
    }
    // os códigos que o projeto provoca (o verificador de verdade, não mensagens escritas à mão)
    for (const code of [
      'flow.deadLink',
      'ref.object',
      'flow.inertNav',
      'flow.navInOnExit',
      'flow.navShadowed',
      'flow.unreachable',
      'expr.unknownRef',
      'touch.smallTarget',
      'privacy.metadata',
      'privacy.localPath',
      'font.unlicensed',
      'asset.missing',
    ])
      expect([...byCode.keys()], code).toContain(code);
    // os textos (registro do que o painel mostra)
    expect(byCode.get('flow.inertNav')).toBe(
      'Neste slide de fala, tocar no botão avança a fala: "Ir para: Slide «a.s5»" nunca acontece (tocar na fala leva a Slide «a.s8»). Para o botão funcionar, ligue Jogo › Recebe Toque nele.',
    );
    expect(byCode.get('flow.navInOnExit')).toBe(
      '"Ir para: Slide «a.s5»" em "Ao Sair do Slide" não acontece no jogo: ponha a navegação num botão ou em "Ao Entrar no Slide".',
    );
    expect(byCode.get('expr.unknownRef')).toBe(
      'A condição "a.s1/nada está visível" (na condição de aparecer do objeto) cita um objeto que não existe em nenhum slide.',
    );
    console.log(`[E13] textos do painel por código:\n${[...byCode].map(([c, m]) => `  ${c}: ${m}`).join('\n')}`);
  });

  it('navegações e mensagens fora do molde: frase geral do código, nunca o texto cru', () => {
    expect(navText('next → a.s3', (id) => `Slide ${id}`)).toBe('"Próximo slide" (Slide a.s3)');
    expect(navText('endShow')).toBe('"Finalizar apresentação"');
    expect(navText('call a.s9')).toBe('"Ir e voltar: a.s9"');
    expect(friendlyMessage('flow.inertNav', 'texto novo do verificador; marque ui: true')).not.toMatch(JARGON);
    expect(friendlyMessage('touch.smallTarget', 'algo que mudou')).toBe('Botões pequenos para o dedo.');
    expect(
      friendlyMessage(
        'flow.hiddenOnlyByNext',
        'slide oculto alcançado só por "próximo" a partir de a.s2 (oculto → seguinte, DECISOES #18b)',
      ),
    ).toBe(
      'Este slide oculto só aparece pelo "Próximo slide" de outro slide oculto (a.s2): confira se os ocultos estão na ordem certa.',
    );
    expect(
      friendlyMessage(
        'expr.crossSlideBase',
        'visible("ep3:Virus") em object.click > if.cond: a identidade só existe em outros slides (ex. ep3.s9/2, base OCULTA); sem estado de mundo o runtime devolve true',
      ),
    ).toBe(
      'A condição "ep3:Virus está visível" (ao tocar/clicar no objeto) olha um objeto que só existe em outros slides, que começa oculto: fora daquele slide o jogo considera sempre que ele está visível.',
    );
  });
});

/** Palavras de desenvolvedor que não podem aparecer no painel (nomes de campo, documentos internos, comandos). */
const JARGON =
  /DECISOES|runtime|\bui\b|onExit|onEnter|tapAnywhere|visibleWhen|input\.confirm|`|\$\.|\bgoto\b|\bcall\b|npm run|patches\/|\bsubstituta\b/;

/**
 * O projeto sintético com o que provoca os achados que o painel traduz: botão sem "Recebe Toque" numa
 * fala, "Ir para" em "Ao Sair do Slide", duas navegações na mesma lista, condição com objeto que não
 * existe, e-mail e pasta do computador num texto, fonte da Microsoft na internet, imagem que falta.
 */
function jargonDoc(): EditorDoc {
  const { project, sections } = syntheticProject();
  const p = JSON.parse(JSON.stringify(project)) as Project & Record<string, unknown>;
  const copy = JSON.parse(JSON.stringify(sections)) as SectionFile[];
  const slide = (id: string) =>
    copy.flatMap((s) => s.slides).find((s) => s.id === id) as unknown as Record<string, unknown> & {
      objects: unknown[];
    };
  const shapeAt = (id: string, extra: Record<string, unknown>) =>
    shape(
      id,
      Number(extra['x'] ?? 100),
      Number(extra['y'] ?? 100),
      Number(extra['w'] ?? 120),
      Number(extra['h'] ?? 60),
      extra as never,
    );
  // fala (tocar em qualquer lugar) com um botão SEM "Recebe Toque" que leva a outro lugar
  slide('a.s7').objects.push(shapeAt('a.s7/9', { on: { click: [{ do: 'goto', slide: 'a.s5' }] } }));
  // "Ir para" em "Ao Sair do Slide"
  slide('a.s4')['onExit'] = [{ do: 'goto', slide: 'a.s5' }];
  // mostrar um objeto que foi apagado
  slide('a.s4')['onEnter'] = [{ do: 'show', targets: ['a.s1/999'] }];
  // duas navegações na mesma lista (a 1ª nunca vale) + condição com objeto que não existe
  slide('a.s10').objects.push(
    shapeAt('a.s10/7', {
      on: {
        click: [
          { do: 'goto', slide: 'a.s5' },
          { do: 'goto', slide: 'a.s6' },
        ],
      },
      ui: true,
    }),
    shapeAt('a.s10/8', { visibleWhen: 'visible("a.s1/nada")' }),
    // link quebrado
    shapeAt('a.s10/9', { x: 400, on: { click: [{ do: 'goto', slide: 'a.sSUMIU' }] }, ui: true }),
  );
  // botão pequeno, sem espaço em volta
  slide('b.s3').objects.push(
    shapeAt('b.s3/5', { x: 10, y: 10, w: 12, h: 12, on: { click: [{ do: 'goto', slide: 'a.s5' }] }, ui: true }),
    shapeAt('b.s3/6', { x: 22, y: 10, w: 12, h: 12, on: { click: [{ do: 'goto', slide: 'a.s6' }] }, ui: true }),
  );
  // e-mail e pasta do computador num texto
  const speech = (slide('a.s7').objects as { id: string }[]).find((o) => o.id === 'a.s7/2') as unknown as {
    text: { paragraphs: { runs: { text: string }[] }[] };
  };
  speech.text.paragraphs[0]!.runs[0]!.text =
    'Escreva para ana@exemplo.com.br ou veja C:\\Users\\fulano\\Desktop\\notas.txt';
  // fonte da Microsoft na internet; imagem que falta no projeto
  (p.fonts.substitutions as Record<string, unknown>)['Calibri'] = { family: 'Arial', metricCompatible: true };
  slide('b.s3')['background'] = { type: 'image', image: { asset: 'ffffffffffffffff' }, mode: 'stretch' };
  return createDoc(p, copy);
}

describe('links relativos fora das falas (Converter em links fixos)', () => {
  it('acha os de hub/sala/entrada e deixa o avanço da fala; converter = Ir para o destino de agora, 1 desfazer', () => {
    const store = createEditorStore({ newUlid: seqUlid() });
    const { project, sections } = syntheticProject();
    store.getState().open(createDoc(project, sections), 'sintético');
    const doc = store.getState().doc!;
    const loose = looseRelativeLinks(doc);
    const keys = loose.map((l) => `${l.slide}:${l.nav}:${l.where}→${l.to}`);
    // a.s2 → a.s4: o b.s1 também leva a a.s4 por "Ir para" (várias entradas); a.s6 → a.s5: o hub (menu).
    // Ficam: a.s1 "Voltar" (prev do 1º slide, sem destino), o ▶ da fala a.s7 (avanço) e o "Slide anterior"
    // de a.s8 → a.s7 (sequência comum: a.s7 não é menu nem tem outra entrada)
    expect(keys).toEqual(['a.s2:next:object.click→a.s4', 'a.s6:prev:object.click→a.s5']);
    const before = store.getState().doc!;
    expect(
      store.getState().dispatch(pinRelativeLinks, {
        links: loose.map((l) => ({
          slide: l.slide,
          ordinal: l.ordinal,
          nav: l.nav,
          where: l.where,
          ...(l.objectId ? { objectId: l.objectId } : {}),
        })),
      }),
    ).toBe(true);
    const after = store.getState().doc!;
    const gotos = (s: Slide): string[] => {
      const out: string[] = [];
      forEachAction(s, (a, site) => {
        if (a.do === 'goto') out.push(`${site.where}→${a.slide}`);
      });
      return out;
    };
    expect(gotos(after.slides['a.s2']!)).toEqual(['object.click→a.s4']);
    expect(gotos(after.slides['a.s6']!)).toEqual(['object.click→a.s5']);
    expect(gotos(after.slides['a.s8']!)).toEqual([]); // a sequência comum continua relativa
    expect(looseRelativeLinks(after)).toEqual([]);
    expect(docProblems(after)).toEqual([]);
    expect(store.getState().history.past).toHaveLength(1);
    store.getState().undo();
    expect(store.getState().doc).toEqual(before);
  });

  it('sequências comuns ficam de fora: "Próximo slide" para um slide sem outra entrada; menu na origem conta', () => {
    const { project, sections } = syntheticProject();
    const copy = JSON.parse(JSON.stringify(sections)) as SectionFile[];
    const b1 = copy.find((s) => s.chapter === 'b')!.slides[0] as unknown as { objects: { on?: unknown }[] };
    // sem o "Ir para" de b.s1, o a.s4 só é alcançado pelo "Próximo slide" de a.s2: sequência comum
    b1.objects[0]!.on = { click: [{ do: 'goto', slide: 'b.s3' }] };
    const linear = looseRelativeLinks(createDoc(project, copy)).map((l) => `${l.slide}:${l.nav}→${l.to}`);
    expect(linear).toEqual(['a.s6:prev→a.s5']);
    // a.s2 vira menu (um "Ir para" além do "Próximo slide"): o "Próximo" dele volta a ser de hub
    const copy2 = JSON.parse(JSON.stringify(copy)) as SectionFile[]; // o createDoc congelou a 1ª cópia
    const a2 = copy2.flatMap((s) => s.slides).find((s) => s.id === 'a.s2') as unknown as { objects: unknown[] };
    a2.objects.push(shape('a.s2/5', 200, 0, 50, 50, { on: { click: [{ do: 'goto', slide: 'a.s10' }] }, ui: true }));
    const menu = looseRelativeLinks(createDoc(project, copy2)).map((l) => `${l.slide}:${l.nav}→${l.to}`);
    expect(menu).toEqual(['a.s2:next→a.s4', 'a.s6:prev→a.s5']);
  });

  it('link que mudou depois da verificação fica como estava (aviso); nenhum = recusa', () => {
    const store = createEditorStore({ newUlid: seqUlid() });
    const { project, sections } = syntheticProject();
    store.getState().open(createDoc(project, sections), 'sintético');
    expect(
      store.getState().dispatch(pinRelativeLinks, {
        links: [
          { slide: 'a.s2', ordinal: 0, nav: 'next', where: 'object.click', objectId: 'a.s2/2' },
          // o link do ordinal 5 não existe mais (objetos reordenados/apagados depois da verificação)
          { slide: 'a.s6', ordinal: 5, nav: 'prev', where: 'object.click', objectId: 'a.s6/2' },
        ],
      }),
    ).toBe(true);
    expect(store.getState().messages.at(-1)?.text).toMatch(/1 link mudou/);
    expect(store.getState().dispatch(pinRelativeLinks, { links: [{ slide: 'a.s1', ordinal: 0, nav: 'prev' }] })).toBe(
      false,
    );
  });
});

// ---------------------------------------------------------------------------
// Dados reais (cópia em memória dos JSON; `skipIf`)
// ---------------------------------------------------------------------------

function loadReal(id: string): EditorDoc | null {
  const dir = join(LOCAL_PROJECTS, id);
  if (!existsSync(join(dir, 'project.json'))) return null;
  const project = JSON.parse(readFileSync(join(dir, 'project.json'), 'utf8')) as Project;
  const sections = project.chapters.flatMap((c) =>
    c.sections.map((s) => JSON.parse(readFileSync(join(dir, s.file), 'utf8')) as SectionFile),
  );
  return createDoc(project, sections);
}

const HAS_SUB = existsSync(join(LOCAL_PROJECTS, 'subteste', 'project.json'));

describe.skipIf(!HAS_SUB)('jogos reais', () => {
  it('SUB inteiro pelo runner (motor na página, lotes de 64): < 3 s de CPU; 0 erros; mesmo resultado do build', async () => {
    const doc = loadReal('subteste')!;
    const runner = createVerifyRunner({ createWorker: () => null });
    const c0 = cpuMs();
    const t0 = performance.now();
    const { result, stats } = await runner.verify(doc);
    const wall = performance.now() - t0;
    const cpu = cpuMs() - c0;
    const f = findingsFrom(result, (id) => !!doc.slides[id]);
    const counts = countFindings(f);
    const t1 = performance.now();
    const loose = looseRelativeLinks(doc);
    const looseMs = performance.now() - t1;
    console.log(
      `[E13] SUB: ${result.slides} slides, ${stats.batches} lotes; verificar ${wall.toFixed(0)} ms (CPU ${cpu.toFixed(0)} ms; ` +
        `motor: seções ${result.ms.build.toFixed(0)} + verificador ${result.ms.verify.toFixed(0)} + integridade ` +
        `${result.ms.integrity.toFixed(0)} ms); achados ${counts.errors}/${counts.warnings}/${counts.infos}; ` +
        `links relativos fora das falas ${loose.length} (${looseMs.toFixed(0)} ms)`,
    );
    expect(result.missing).toBe(0);
    expect(counts.errors).toBe(0);
    expect(cpu).toBeLessThan(3000);
  }, 300_000);

  it('os 3 jogos: contagem dos achados e dos links relativos fora das falas (registro)', () => {
    for (const id of ['subteste', 'jantar', 'salve']) {
      const doc = loadReal(id);
      if (!doc) continue;
      const engine = createVerifyEngine();
      engine.setProject(doc.project);
      engine.putSlides(Object.values(doc.slides));
      const r = engine.run();
      const f = findingsFrom(r, (s) => !!doc.slides[s]);
      const byCode: Record<string, number> = {};
      const sample = new Map<string, string>();
      for (const x of f) {
        byCode[x.code] = (byCode[x.code] ?? 0) + 1;
        // nenhum achado do jogo real com texto de desenvolvedor
        expect(x.message, `${id} ${x.code}: ${x.message}`).not.toMatch(JARGON);
        if (!sample.has(x.code)) sample.set(x.code, x.message);
      }
      console.log(`[E13] ${id}, um achado de cada código:\n${[...sample].map(([c, m]) => `  ${c}: ${m}`).join('\n')}`);
      const loose = looseRelativeLinks(doc);
      const nav = {
        next: loose.filter((l) => l.nav === 'next').length,
        prev: loose.filter((l) => l.nav === 'prev').length,
      };
      console.log(`[E13] ${id}: ${JSON.stringify(byCode)}; relativos fora das falas ${JSON.stringify(nav)}`);
      expect(countFindings(f).errors).toBe(0);
    }
  }, 300_000);
});

describe('F5: achado agrupado por causa (VerifyIssue.alsoIn, P03) no painel', () => {
  it('o item leva os outros slides e a frase diz quantos, sem jargão', () => {
    const f = findingsFrom(
      {
        issues: [
          {
            code: 'vn.portraitMissing',
            severity: 'warn',
            message: 'vaga de retrato do layout "Fala" sem imagem do personagem ana',
            slideId: 'c.s1',
            objectId: 'layout:fala/3',
            alsoIn: ['c.s2', 'c.s3'],
          },
          { code: 'vn.portraitMissing', severity: 'warn', message: 'outro', slideId: 'c.s9' },
        ],
        integrity: [],
        chapters: [],
        slides: 0,
        missing: 0,
        ms: { build: 0, verify: 0, integrity: 0 },
      },
      () => true,
    );
    expect(f[0]?.alsoIn).toEqual(['c.s2', 'c.s3']);
    expect(f[1]?.alsoIn).toBeUndefined();
    expect(alsoInNote(f[0]?.alsoIn)).toBe(' Aparece também em mais 2 slides: corrigir aqui corrige todos.');
    expect(alsoInNote(['c.s2'])).toBe(' Aparece também em mais 1 slide: corrigir aqui corrige os dois.');
    expect(alsoInNote(undefined)).toBe('');
    expect(alsoInNote(Array.from({ length: 1200 }, (_, i) => `c.s${i}`))).toContain('1.200 slides');
  });
});

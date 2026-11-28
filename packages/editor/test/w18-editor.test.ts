// @vitest-environment node
/**
 * W18 — conserto do grupo editor (2ª rodada da caça a bugs pelo uso real). Cada `describe` prende um achado
 * confirmado (`local/.cache/w18/CONFIRM.{avancado,versoes}.json`) com o que falhava antes do conserto. Projetos
 * SINTÉTICOS (o gerador de falas sobre a fixture `vn` do formato), pastas temporárias e servidores locais de teste —
 * nada dos jogos.
 */
import { createServer, type Server } from 'node:http';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync, existsSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Patch } from 'immer';
import type { ShapeObject, Slide, SlideId } from '@vnbobo/format';
import { compileTimeline } from '@vnbobo/runtime/core';
import { afterAll, describe, expect, it } from 'vitest';
import * as animationCmds from '../src/doc/commands/animation.ts';
import { newLine } from '../src/doc/commands/speech.ts';
import { insertObjects, viewSlide } from '../src/doc/slide-view.ts';
import { reorderObjects } from '../src/doc/commands/objects.ts';
import * as textCmds from '../src/doc/commands/text.ts';
import { setTransition, applyTransitionToAll } from '../src/doc/commands/transition.ts';
import { patchLayoutObject, setLayoutTypewriter } from '../src/doc/commands/layouts.ts';
import { defineCommand } from '../src/doc/command.ts';
import type { EditorDoc } from '../src/doc/model.ts';
import { reachOf, reachText } from '../src/link/reach.ts';
import * as layoutMod from '../launcher/update/layout.ts';
import * as releaseMod from '../launcher/release.ts';
import { startLauncher, type RunningLauncher } from '../launcher/server.ts';
import { f5Problems, run, syntheticLines } from './doc-link-support.ts';
import { seqUlid } from './support.ts';

// (namespaces: a contraprova roda ESTE arquivo no código de ANTES — export que não existia = `undefined` e o teste
// falha na asserção, não na carga do arquivo)
const { addAnimation, setAnimationTrigger } = animationCmds;
const { changeParagraph, DEFAULT_LIST_HANG_PT, LIST_HANG_PT, LIST_LEVEL_PT, listMargin } = textCmds;
const { cleanupOldLayout, layoutAt, OLD_LAYOUT, oldLayoutProblems } = layoutMod;
const { SERVER_MINIFY } = releaseMod;

const s = (n: number): SlideId => `c.s${n}`;

/** Três objetos PRÓPRIOS (Retângulo 1..3) no slide-BASE da cena (layout `fala`, sem herança). */
function baseWithOwn(): EditorDoc {
  const doc = syntheticLines({ scenes: [{ lines: 3 }], objects: 1 });
  const shape = (id: string, name: string): ShapeObject => ({
    id,
    name,
    kind: 'shape',
    x: 100,
    y: 100,
    w: 200,
    h: 100,
    geometry: { preset: 'rect' },
    fill: { type: 'solid', color: '#3366CC' },
  });
  return run(
    doc,
    defineCommand<null>({
      id: 'test.own',
      label: 'own',
      apply(d) {
        // os do gerador (grupo) saem: o slide-base fica só com os 3 retângulos
        (d.slides[s(1)] as Slide).objects = [];
        insertObjects(d, s(1), { parent: null }, [
          shape('c.s1/71', 'Retângulo 1'),
          shape('c.s1/72', 'Retângulo 2'),
          shape('c.s1/73', 'Retângulo 3'),
        ]);
      },
    }),
    null,
  ).doc;
}

const own = (doc: EditorDoc, slide: SlideId): string[] =>
  (viewSlide(doc, slide)?.objects ?? []).map((o) => o.id).filter((id) => /^c\.s1\/7\d$/.test(id));
const shownIds = (doc: EditorDoc, slide: SlideId): string[] => (viewSlide(doc, slide)?.objects ?? []).map((o) => o.id);

describe('W18 avancado-02 — Organizar no slide com layout (também no slide-BASE): só entre os próprios', () => {
  it('Trazer para a Frente no slide-base com layout põe o objeto acima dos outros próprios (as vagas continuam por cima)', () => {
    const doc = baseWithOwn();
    expect(doc.slides[s(1)]?.layout).toBe('fala');
    expect(doc.slides[s(1)]?.inherits).toBeUndefined();
    const r = run(doc, reorderObjects, { slide: s(1), ids: ['c.s1/71'], op: 'front' });
    expect(own(r.doc, s(1))).toEqual(['c.s1/72', 'c.s1/73', 'c.s1/71']);
    // as vagas do layout continuam por cima de todos os próprios
    const ids = shownIds(r.doc, s(1));
    const firstLayout = ids.findIndex((x) => x.startsWith('layout:'));
    expect(firstLayout).toBeGreaterThan(ids.indexOf('c.s1/71'));
    expect(r.messages).toEqual([]);
    expect(f5Problems(r.doc)).toEqual([]);
  });

  it('Enviar para Trás e depois Trazer para a Frente: o objeto volta à frente (antes ficava preso atrás)', () => {
    const back = run(baseWithOwn(), reorderObjects, { slide: s(1), ids: ['c.s1/73'], op: 'back' }).doc;
    expect(own(back, s(1))).toEqual(['c.s1/73', 'c.s1/71', 'c.s1/72']);
    const front = run(back, reorderObjects, { slide: s(1), ids: ['c.s1/73'], op: 'front' }).doc;
    expect(own(front, s(1))).toEqual(['c.s1/71', 'c.s1/72', 'c.s1/73']);
  });

  it('Avançar/Trazer para a Frente no de cima dos próprios não troca com a vaga: nada muda e a barra diz por quê (antes, mudo); Recuar/Avançar entre os próprios', () => {
    const doc = baseWithOwn();
    // correção final: o clique não fica mudo — a frase das vagas (a recusa = nada aplicado)
    for (const op of ['forward', 'front'] as const) {
      expect(() => run(doc, reorderObjects, { slide: s(1), ids: ['c.s1/73'], op })).toThrow(
        /^Já está na frente dos objetos do slide: os objetos do layout "Fala \(ADV\)" ficam sempre por cima.*Slide Mestre/,
      );
    }
    expect(() => run(doc, reorderObjects, { slide: s(1), ids: ['c.s1/72', 'c.s1/73'], op: 'front' })).toThrow(
      /^Já estão na frente/,
    );
    // controle: o de baixo dos próprios no slide-base (embaixo dele não há nada) — como no PowerPoint, sem mensagem
    const bottom = run(doc, reorderObjects, { slide: s(1), ids: ['c.s1/71'], op: 'back' });
    expect(bottom.patches).toEqual([]);
    expect(bottom.messages).toEqual([]);
    const fwd = run(doc, reorderObjects, { slide: s(1), ids: ['c.s1/71'], op: 'forward' });
    expect(own(fwd.doc, s(1))).toEqual(['c.s1/72', 'c.s1/71', 'c.s1/73']);
    const bwd = run(doc, reorderObjects, { slide: s(1), ids: ['c.s1/73'], op: 'backward' });
    expect(own(bwd.doc, s(1))).toEqual(['c.s1/71', 'c.s1/73', 'c.s1/72']);
  });

  it('a vaga do layout selecionada: recusa com a frase do LAYOUT (não a da "fala vinculada")', () => {
    const doc = baseWithOwn();
    expect(() => run(doc, reorderObjects, { slide: s(1), ids: ['layout:fala/1'], op: 'back' })).toThrow(
      /objetos do layout "Fala \(ADV\)" ficam sempre por cima.*Slide Mestre/,
    );
  });

  it('numa fala VINCULADA: herdado selecionado continua recusado com a frase dos herdados', () => {
    const doc = baseWithOwn();
    expect(() => run(doc, reorderObjects, { slide: s(2), ids: ['c.s1/71'], op: 'front' })).toThrow(
      /herdados não mudam de ordem numa fala vinculada/,
    );
  });

  it('correção final: o ÚNICO próprio de uma fala vinculada (entre herdados e vagas) — Trás/Recuar e Frente/Avançar dizem o que o segura', () => {
    const doc = run(
      baseWithOwn(),
      defineCommand<null>({
        id: 'test.own2',
        label: 'own2',
        apply(d) {
          insertObjects(d, s(2), { parent: null }, [
            {
              id: 'c.s2/81',
              name: 'Retângulo 8',
              kind: 'shape',
              x: 50,
              y: 50,
              w: 80,
              h: 80,
              geometry: { preset: 'rect' },
            } as ShapeObject,
          ]);
        },
      }),
      null,
    ).doc;
    expect(doc.slides[s(2)]?.inherits).toBeTruthy();
    const ids = shownIds(doc, s(2));
    // a ordem vista: herdados, o próprio, as vagas do layout
    expect(ids.indexOf('c.s2/81')).toBeGreaterThan(ids.indexOf('c.s1/73'));
    expect(ids.indexOf('c.s2/81')).toBeLessThan(ids.findIndex((x) => x.startsWith('layout:')));
    for (const op of ['back', 'backward'] as const) {
      expect(() => run(doc, reorderObjects, { slide: s(2), ids: ['c.s2/81'], op })).toThrow(
        /^Já está atrás dos objetos desta fala: os objetos herdados do slide-base ficam sempre embaixo.*Desvincule/,
      );
    }
    for (const op of ['front', 'forward'] as const) {
      expect(() => run(doc, reorderObjects, { slide: s(2), ids: ['c.s2/81'], op })).toThrow(
        /^Já está na frente dos objetos do slide: os objetos do layout "Fala \(ADV\)" ficam sempre por cima/,
      );
    }
    // herdado + o próprio, Enviar para Trás: nada muda — a frase do que segurou (herdados embaixo)
    expect(() => run(doc, reorderObjects, { slide: s(2), ids: ['c.s1/71', 'c.s2/81'], op: 'back' })).toThrow(
      /^Já está atrás dos objetos desta fala/,
    );
  });
});

describe('W18 avancado-04 — Nova Fala não copia a Transformação nem a entrada da cena', () => {
  const MORPH = { type: 'morph', ms: 2000 } as const;
  const FADE = { type: 'fade', ms: 700 } as const;
  const newLineAfter = (doc: EditorDoc, after: SlideId): { doc: EditorDoc; id: SlideId } => {
    const r = run(doc, newLine, { after, mode: 'linked' }, {}, seqUlid());
    return { doc: r.doc, id: r.selection?.slide as SlideId };
  };

  it('slide-base com layout e Transformar (2 s): as falas novas (Enter) sem transição — como o Ctrl+M', () => {
    const doc0 = run(syntheticLines({ scenes: [{ lines: 1 }] }), setTransition, { slides: [s(1)], ...MORPH }).doc;
    expect(doc0.slides[s(1)]?.transition?.type).toBe('morph');
    const a = newLineAfter(doc0, s(1));
    expect(a.doc.slides[a.id]?.transition).toBeUndefined();
    const b = newLineAfter(a.doc, a.id);
    expect(b.doc.slides[b.id]?.transition).toBeUndefined();
    // o slide-base continua com a entrada da cena
    expect(b.doc.slides[s(1)]?.transition?.type).toBe('morph');
  });

  it('slide-base com layout e Esmaecer: a entrada da cena não vai para cada fala', () => {
    const doc0 = run(syntheticLines({ scenes: [{ lines: 1 }] }), setTransition, { slides: [s(1)], ...FADE }).doc;
    const a = newLineAfter(doc0, s(1));
    expect(a.doc.slides[a.id]?.transition).toBeUndefined();
  });

  it('fala VINCULADA com Esmaecer (efeito de cada fala): a nova copia (EDITOR §12.2); com Transformar, não', () => {
    const doc0 = syntheticLines({ scenes: [{ lines: 2 }] });
    const fade = run(doc0, setTransition, { slides: [s(2)], ...FADE }).doc;
    expect(fade.slides[s(2)]?.transition?.type).toBe('fade');
    const a = newLineAfter(fade, s(2));
    expect(a.doc.slides[a.id]?.transition).toEqual(fade.slides[s(2)]?.transition);
    const morph = run(doc0, setTransition, { slides: [s(2)], ...MORPH }).doc;
    const b = newLineAfter(morph, s(2));
    expect(b.doc.slides[b.id]?.transition).toBeUndefined();
  });
});

describe('W18 avancado-05 — a frase do alcance só fala do PALCO', () => {
  it('Transições › Aplicar a Todos: nada de "Só nesta fala: os N slides que herdam deste…"', () => {
    const doc0 = syntheticLines({ scenes: [{ lines: 4 }, { lines: 3 }] });
    const doc1 = run(doc0, setTransition, { slides: [s(1)], ...{ type: 'fade', ms: 700 } }).doc;
    const r = run(doc1, applyTransitionToAll, { slide: s(1) });
    expect(r.patches.length).toBeGreaterThan(3);
    const reach = reachOf(doc1, r.doc, r.patches as Patch[], s(1));
    expect(reach ? reachText(r.doc, reach) : null).toBeNull();
  });

  it('Slide Mestre › máquina de escrever do layout: nada de "esta fala não mudou… valor próprio"', () => {
    const doc = syntheticLines({ scenes: [{ lines: 4 }] });
    const r = run(doc, setLayoutTypewriter, { layout: 'fala', typewriter: { letterMs: 80 } });
    const reach = reachOf(doc, r.doc, r.patches as Patch[], s(3));
    expect(reach ? reachText(r.doc, reach) : null).toBeNull();
  });

  it('controle: mudar um objeto do layout continua dizendo onde mudou', () => {
    const doc = syntheticLines({ scenes: [{ lines: 4 }] });
    const r = run(doc, patchLayoutObject, { layout: 'fala', id: 'layout:fala/1', patch: { x: 33 } });
    const reach = reachOf(doc, r.doc, r.patches as Patch[], s(3));
    expect(reach?.changed.length).toBeGreaterThan(0);
    expect(reachText(r.doc, reach as NonNullable<typeof reach>)).toMatch(/Mudou também/);
  });
});

describe('W18 avancado-07 — recuo deslocado e nível da lista', () => {
  const bullet = { type: 'autoNum', scheme: 'arabicPeriod' } as const;

  it('fechamento: ligar os marcadores grava o recuo deslocado PADRÃO (27 pt) — o render já desenha o marcador na margem', () => {
    // a correção final deixou 0 enquanto o span do marcador do render herdava o `text-indent` negativo (o glifo saía
    // 27 pt à esquerda da caixa); o fechamento zerou o `text-indent` do `.nv-bu` (pedido 4) e ligou o padrão
    expect(DEFAULT_LIST_HANG_PT).toBe(LIST_HANG_PT);
    const on = changeParagraph({}, { set: { bullet }, listIndent: 'hang' });
    expect(on).toEqual({ bullet, marginLeft: LIST_HANG_PT, indent: -LIST_HANG_PT });
    expect(changeParagraph(on, { unset: ['bullet'], listIndent: 'clear' })).toEqual({});
    // sem recuo deslocado (listHang 0): só o marcador (o caminho da correção final continua valendo)
    expect(changeParagraph({}, { set: { bullet }, listIndent: 'hang', listHang: 0 })).toEqual({ bullet });
    // um recuo deslocado importado DIFERENTE do padrão (13,5/-13,5) fica ao desligar o marcador; o igual ao padrão
    // (27/-27) é o padrão — sai com o marcador (como no conserto da W18)
    const imported = { bullet, marginLeft: 13.5, indent: -13.5 };
    expect(changeParagraph(imported, { unset: ['bullet'], listIndent: 'clear' })).toEqual({
      marginLeft: 13.5,
      indent: -13.5,
    });
  });

  it('com o recuo deslocado (listHang 27): ligar os marcadores põe o recuo deslocado (a linha quebrada alinha com o texto); desligar tira', () => {
    const hang = { listHang: LIST_HANG_PT };
    const on = changeParagraph({}, { set: { bullet }, listIndent: 'hang', ...hang });
    expect(on).toEqual({ bullet, marginLeft: LIST_HANG_PT, indent: -LIST_HANG_PT });
    const off = changeParagraph(on, { unset: ['bullet'], listIndent: 'clear', ...hang });
    expect(off).toEqual({});
  });

  it('parágrafo com recuo PRÓPRIO (importado) mantém o recuo ao ganhar marcador', () => {
    const p = { marginLeft: 10, indent: 5 };
    expect(changeParagraph(p, { set: { bullet }, listIndent: 'hang' })).toEqual({ ...p, bullet });
    expect(changeParagraph(p, { set: { bullet }, listIndent: 'hang', listHang: LIST_HANG_PT })).toEqual({
      ...p,
      bullet,
    });
  });

  it('Aumentar/Diminuir Nível da Lista: nível 0..8 e o recuo de cada nível (padrão: a margem + o recuo deslocado)', () => {
    const on = changeParagraph({}, { set: { bullet }, listIndent: 'hang' });
    const l1 = changeParagraph(on, { listIndent: 1 });
    expect(l1).toEqual({ bullet, level: 1, marginLeft: LIST_HANG_PT + LIST_LEVEL_PT, indent: -LIST_HANG_PT });
    expect(listMargin(1)).toBe(LIST_HANG_PT + LIST_LEVEL_PT);
    expect(changeParagraph(l1, { listIndent: -1 })).toEqual(on);
    expect(changeParagraph(on, { listIndent: -1 })).toBe(on); // já no 0
    let p: Parameters<typeof changeParagraph>[0] = on;
    for (let i = 0; i < 12; i++) p = changeParagraph(p, { listIndent: 1 });
    expect(p).toEqual({ bullet, level: 8, marginLeft: LIST_HANG_PT + 8 * LIST_LEVEL_PT, indent: -LIST_HANG_PT });
    // sem recuo deslocado (listHang 0): só a margem anda
    const flat = changeParagraph({}, { set: { bullet }, listIndent: 'hang', listHang: 0 });
    expect(changeParagraph(flat, { listIndent: 1, listHang: 0 })).toEqual({
      bullet,
      level: 1,
      marginLeft: LIST_LEVEL_PT,
    });
    // sem marcador: só a margem anda
    expect(changeParagraph({}, { listIndent: 1 })).toEqual({ level: 1, marginLeft: LIST_LEVEL_PT });
    // o recuo deslocado dos importados (27/-27): a margem anda um passo e o recuo da 1ª linha fica
    const imported = { bullet, marginLeft: LIST_HANG_PT, indent: -LIST_HANG_PT };
    const i1 = changeParagraph(imported, { listIndent: 1 });
    expect(i1).toEqual({ bullet, level: 1, marginLeft: listMargin(1, LIST_HANG_PT), indent: -LIST_HANG_PT });
    expect(changeParagraph(i1, { listIndent: -1 })).toEqual(imported);
  });

  it('com o recuo deslocado (listHang 27): cada nível com a margem + o recuo deslocado', () => {
    const hang = { listHang: LIST_HANG_PT };
    const on = changeParagraph({}, { set: { bullet }, listIndent: 'hang', ...hang });
    const l1 = changeParagraph(on, { listIndent: 1, ...hang });
    expect(l1).toEqual({ bullet, level: 1, marginLeft: listMargin(1, LIST_HANG_PT), indent: -LIST_HANG_PT });
    expect(changeParagraph(l1, { listIndent: -1, ...hang })).toEqual(on);
  });
});

describe('W18 avancado-08 — Animações › Gatilho › Ao Clicar em <objeto>', () => {
  function animated(): EditorDoc {
    const doc = baseWithOwn();
    return run(doc, addAnimation, { slide: s(1), objects: ['c.s1/71', 'c.s1/72'], item: 'entr.fade', mode: 'add' }).doc;
  }

  it('a animação vai para a sequência interativa do objeto (o toque nele dispara); volta com "Na Sequência de Cliques"', () => {
    const doc = animated();
    expect(doc.slides[s(1)]?.timeline?.main.flatMap((g) => g.effects)).toHaveLength(2);
    const r = run(doc, setAnimationTrigger, { slide: s(1), refs: [{ seq: -1, index: 1 }], trigger: 'c.s1/73' });
    const tl = r.doc.slides[s(1)]?.timeline;
    expect(tl?.main.flatMap((g) => g.effects).map((e) => e.target.object)).toEqual(['c.s1/71']);
    expect(tl?.interactive).toHaveLength(1);
    expect(tl?.interactive?.[0]?.trigger).toBe('c.s1/73');
    expect(tl?.interactive?.[0]?.groups[0]).toMatchObject({ trigger: 'click' });
    expect(tl?.interactive?.[0]?.groups[0]?.effects[0]).toMatchObject({
      start: 'click',
      target: { object: 'c.s1/72' },
    });
    expect(f5Problems(r.doc)).toEqual([]);
    // slide "Ao tocar em qualquer lugar": o gatilho passa a receber o toque (senão o toque nele avançava o slide)
    expect(r.doc.slides[s(1)]?.advance.tapAnywhere).toBe(true);
    expect(r.doc.slides[s(1)]?.objects.find((o) => o.id === 'c.s1/73')?.ui).toBe(true);
    expect(r.notes.join(' ')).toMatch(/Retângulo 3" passa a receber o toque/);
    // o runtime compila a sequência interativa do gatilho
    const compiled = compileTimeline(viewSlide(r.doc, s(1)) as Slide, () => null);
    expect(compiled.interactive.map((q) => q.trigger)).toEqual(['c.s1/73']);
    // e volta
    const back = run(r.doc, setAnimationTrigger, { slide: s(1), refs: [{ seq: 0, index: 0 }], trigger: null });
    const tl2 = back.doc.slides[s(1)]?.timeline;
    expect(tl2?.interactive).toBeUndefined();
    const main = tl2?.main.flatMap((g) => g.effects) ?? [];
    expect(main.map((e) => e.target.object)).toEqual(['c.s1/71', 'c.s1/72']);
    expect(main[1]?.start).toBe('after'); // o "Ao Clicar" do gatilho não fica "Ao Clicar" na principal
  });

  it('dois gatilhos no mesmo objeto = dois toques; objeto que não está no slide é recusado', () => {
    const doc = animated();
    const one = run(doc, setAnimationTrigger, { slide: s(1), refs: [{ seq: -1, index: 0 }], trigger: 'c.s1/73' }).doc;
    const two = run(one, setAnimationTrigger, { slide: s(1), refs: [{ seq: -1, index: 0 }], trigger: 'c.s1/73' }).doc;
    expect(two.slides[s(1)]?.timeline?.interactive?.[0]?.groups).toHaveLength(2);
    expect(two.slides[s(1)]?.timeline?.main ?? []).toEqual([]);
    expect(() =>
      run(doc, setAnimationTrigger, { slide: s(1), refs: [{ seq: -1, index: 0 }], trigger: 'c.s9/nada' }),
    ).toThrow(/não está neste slide/);
  });
});

describe('W18 VER-01 — a faxina do 1º pacote com o atualizador apaga node\\ e app\\ do pacote de hoje', () => {
  const root = mkdtempSync(join(tmpdir(), 'vnbobo-w18-ver01-'));
  afterAll(() => rmSync(root, { recursive: true, force: true }));

  /** O pacote ANTIGO como o `package.ts` de hoje monta (os nomes do zip de 23/10: app com THIRD_PARTY.txt). */
  function oldPackage(dir: string): void {
    for (const d of ['chunks', 'web', 'player', 'node_modules']) mkdirSync(join(dir, 'app', d), { recursive: true });
    for (const f of ['server.mjs', 'LICENSE', 'THIRD_PARTY.txt']) writeFileSync(join(dir, 'app', f), 'x');
    mkdirSync(join(dir, 'node'), { recursive: true });
    for (const f of ['node.exe', 'LICENSE']) writeFileSync(join(dir, 'node', f), 'x');
  }

  it('app\\ com THIRD_PARTY.txt: "removed" (antes "kept-unknown-files" e ~140 MB ficavam)', async () => {
    const dir = join(root, 'VNbobo');
    oldPackage(dir);
    expect(oldLayoutProblems(dir)).toEqual([]);
    expect(await cleanupOldLayout(layoutAt(dir))).toBe('removed');
    expect(existsSync(join(dir, 'app')) || existsSync(join(dir, 'node'))).toBe(false);
  });

  it('arquivo do usuário dentro de app\\: continua sem mexer', async () => {
    const dir = join(root, 'Vnbobo2');
    oldPackage(dir);
    writeFileSync(join(dir, 'app', 'meu-arquivo.txt'), 'meu');
    expect(oldLayoutProblems(dir)).toEqual(['app/meu-arquivo.txt']);
    expect(await cleanupOldLayout(layoutAt(dir))).toBe('kept-unknown-files');
  });

  it('o gerador do pacote (package.ts) só grava na raiz de app\\ e node\\ o que a faxina conhece', () => {
    const src = readFileSync(join(import.meta.dirname, '..', 'launcher', 'package.ts'), 'utf8');
    const written = [...src.matchAll(/join\(stage, '(app|node)', '([^']+)'/g)].map(
      (m) => [m[1] ?? '', m[2] ?? ''] as const,
    );
    expect(written.length).toBeGreaterThan(4);
    for (const [part, name] of written)
      expect(OLD_LAYOUT[part as 'app' | 'node'].has(name), `${part}/${name}`).toBe(true);
    // e confere o que montou antes do zip
    expect(src).toMatch(/oldLayoutProblems\(stage\)/);
  });
});

describe('W18 VER-02 — a parte app da atualização volta para dentro da meta de 2,5 MB', () => {
  it('o servidor empacotado sai só sem os espaços (nada de compressão nem nomes trocados), nos dois geradores', () => {
    expect(SERVER_MINIFY).toEqual({ compress: false, mangle: false, codegen: { removeWhitespace: true } });
    for (const f of ['release.ts', 'package.ts']) {
      const src = readFileSync(join(import.meta.dirname, '..', 'launcher', f), 'utf8');
      expect(src.match(/minify: SERVER_MINIFY/g)?.length, f).toBe(1);
    }
  });
});

describe('W18 VER-03 — npm run editor com a janela preta ANTIGA aberta: não mistura interface nova e servidor velho', () => {
  const root = mkdtempSync(join(tmpdir(), 'vnbobo-w18-ver03-'));
  const projects = join(root, 'Projetos');
  const running: RunningLauncher[] = [];
  const servers: Server[] = [];
  afterAll(async () => {
    for (const r of running) await r.close();
    for (const sv of servers) await new Promise((done) => sv.close(done));
    rmSync(root, { recursive: true, force: true });
  });
  const dist = (name: string, html: string): string => {
    const d = join(root, name);
    mkdirSync(d, { recursive: true });
    writeFileSync(join(d, 'index.html'), html);
    return d;
  };
  const start = async (d: string, port: number, strict = false): Promise<RunningLauncher> => {
    const r = await startLauncher({ dist: d, projectsDir: projects, port, log: () => undefined, strictReuse: strict });
    running.push(r);
    return r;
  };

  it('o MESMO build (2º duplo clique): reaproveita, sem aviso', async () => {
    const d = dist('a', '<!doctype html><script src="/assets/index-AAA.js"></script>');
    const first = await start(d, 0);
    const second = await start(d, first.port, true);
    expect(second.reused).toBe(true);
    expect(second.otherVersion).toBeUndefined();
  });

  it('a MESMA pasta reconstruída com o VNbobo aberto: outra versão (antes reaproveitava e abria a interface nova)', async () => {
    const d = dist('b', '<!doctype html><script src="/assets/index-OLD.js"></script>');
    const old = await start(d, 0);
    writeFileSync(join(d, 'index.html'), '<!doctype html><script src="/assets/index-NEW.js"></script>');
    const again = await start(d, old.port);
    expect(again.reused).toBe(true);
    expect(again.otherVersion).toBe(true);
  });

  it('o servidor mudou (repositório: a data do código do servidor na impressão): outra versão', async () => {
    const d = dist('c', '<!doctype html>');
    const first = await startLauncher({
      dist: d,
      projectsDir: projects,
      port: 0,
      log: () => undefined,
      stampExtra: '1',
    });
    running.push(first);
    const second = await startLauncher({
      dist: d,
      projectsDir: projects,
      port: first.port,
      log: () => undefined,
      stampExtra: '2',
    });
    expect(second.otherVersion).toBe(true);
  });

  it('VNbobo de antes da W18 (sem a rota da identidade): no repositório (strict) é outra versão; no portátil, reaproveita', async () => {
    const legacy = createServer((req, res) => {
      if (req.url === '/__vnbobo/api/projects') {
        res.writeHead(200, { 'Content-Type': 'application/json' }).end('[]');
        return;
      }
      res.writeHead(405).end('operação não suportada');
    });
    servers.push(legacy);
    await new Promise<void>((done) => legacy.listen(0, '127.0.0.1', done));
    const port = (legacy.address() as { port: number }).port;
    const d = dist('d', '<!doctype html>');
    const repo = await start(d, port, true);
    expect(repo.otherVersion).toBe(true);
    const portable = await start(d, port, false);
    expect(portable.reused).toBe(true);
    expect(portable.otherVersion).toBeUndefined();
  });

  it('outra PASTA de build (outra versão do portátil, que serve a própria interface): reaproveita', async () => {
    const one = await start(dist('e1', '<!doctype html>1'), 0);
    const two = await start(dist('e2', '<!doctype html>2'), one.port, true);
    expect(two.reused).toBe(true);
    expect(two.otherVersion).toBeUndefined();
  });

  it('a rota da identidade só responde no próprio computador (Host local)', async () => {
    const r = await start(dist('f', '<!doctype html>'), 0);
    const ok = await fetch(`http://127.0.0.1:${r.port}/__vnbobo/launcher`);
    expect(ok.status).toBe(200);
    const j = (await ok.json()) as { vnbobo: boolean; build: string; dist: string };
    expect(j.vnbobo).toBe(true);
    expect(j.build).toMatch(/^[0-9a-f]{24}$/);
    expect(j.dist).toMatch(/^[0-9a-f]{16}$/);
    expect(JSON.stringify(j)).not.toContain(root.replaceAll('\\', '\\\\'));
  });
});

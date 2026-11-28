// @vitest-environment node
/**
 * L08 — os componentes de ESTADO pelo contrato da L07 (Barra, Temporizador/QTE, Inventário, Loja, Deck de cartas) e o
 * comando `components.applyState`, na fixture SINTÉTICA `logic` do formato (+ imagens fictícias no manifesto — nada dos
 * jogos, CLAUDE.md #3). PLANO_F6 regra 6: depois de cada comando o que seria GRAVADO valida com `ENGINE_ACCEPT` +
 * integridade, o verificador não ganha ERRO e desfazer volta o documento igual.
 *
 * - (a) Barra `meter` ligada à variável (a nova nasce cheia); (b) QTE: o "Avançar após 3 s para…" (o MESMO
 *   temporizador da L06), a barra de tempo `max(0, 3000 − slideTime())`, o clique de sucesso nos alvos; tocar no alvo
 *   antes = sucesso, esgotar = falha (a semântica do runtime: `advanceTimerOf`);
 * - (c) Inventário de 8 casas com 5 itens criados NO FORMULÁRIO: a tabela embutida + a lista com `itemTable`; pegar 3
 *   em ordem → casas 1–3 com as imagens certas na ordem (expressões AVALIADAS pelo contexto do runtime); tirar o 2º →
 *   a grade empacota; save/carga = o mesmo; a Mochila oculta com Voltar e o botão no HUD (o HUD nasce na mesma
 *   entrada num capítulo sem HUD); o seletor de itens da L06 mostra os 5 com a imagem;
 * - (d) Loja sintética (3 itens com preço, dinheiro 10): o minigame `builtin:shop`, as tabelas e os objetos pelos NOMES
 *   do esquema; comprar o de 5 → dinheiro 5 e o item na lista; o de 8 → "Dinheiro insuficiente" e nada muda (a regra
 *   PURA do módulo sobre as tabelas geradas);
 * - (g) desfazer cada criação = documento igual; reabrir relê; "OK sem mexer" = nada; regenerar escreve só o que mudou;
 * - a janela da L07 despacha o comando de estado (`def.command`): UMA entrada, desfazer volta igual.
 */
import {
  buildProjectIndex,
  compileExpr as compile,
  ENGINE_ACCEPT,
  isTruthy,
  parseTemplate,
  renderTemplate,
  validateProject,
  type AssetId,
  type JsonValue,
  type ObjectId,
  type SceneObject,
  type Slide,
  type SlideId,
} from '@vnbobo/format';
import {
  createEvalContext,
  createRng,
  newGameState,
  restoreSave,
  snapshotSave,
  type GameState,
} from '@vnbobo/runtime/core';
import { applyPatches, produce } from 'immer';
import { describe, expect, it } from 'vitest';
import { readCardTable, readShop } from '../../modules/src/battle/cards.ts';
import { DECK_DEFAULTS } from '../../modules/src/deck/config.ts';
import { SHOP_DEFAULTS } from '../../modules/src/shop/config.ts';
import { buyCard } from '../../modules/src/shop/rules.ts';
import { componentApplyArgs } from '../src/components/form/component.overlay.tsx';
import type { AnyComponentDef, ComponentContext } from '../src/components/form/def.ts';
import { componentDef, componentDefs } from '../src/components/registry.ts';
import { generateInventory, type InventoryValue } from '../src/components/inventory/model.ts';
import type { MeterValue } from '../src/components/meter/model.ts';
import type { ShopValue } from '../src/components/shop/model.ts';
import type { TimerValue } from '../src/components/timer/model.ts';
import type { DeckValue } from '../src/components/deck/model.ts';
import { runCommand, type CommandContext } from '../src/doc/command.ts';
import { applyComponent, type ApplyComponentArgs } from '../src/doc/commands/components.ts';
import { applyStateComponent, type ApplyStateComponentArgs } from '../src/doc/commands/hud.ts';
import { advanceTimerOf } from '../src/doc/commands/logic.ts';
import { stageOf } from '../src/doc/commands/insert.ts';
import { placeOf, type EditorDoc } from '../src/doc/model.ts';
import { EMPTY_SELECTION } from '../src/doc/selection.ts';
import { rawSlide, readObject, type ReadonlyObject } from '../src/doc/slide-view.ts';
import { createEditorStore } from '../src/doc/store.ts';
import { itemChoices } from '../src/logic/items.ts';
import { parseItemImage } from '../src/logic/conditions.format.tsx';
import { logicDoc, savedProblems, seqUlid, verifierErrors } from './logic-support.ts';
import { fakeClock } from './support.ts';

const ulid = seqUlid();
const cmdCtx = (): CommandContext => ({ selection: EMPTY_SELECTION, newUlid: ulid, now: 0 });

/** 5 imagens fictícias (só o manifesto — o documento não lê bytes). */
const IMGS = ['1111111111111111', '2222222222222222', '3333333333333333', '4444444444444444', '5555555555555555'];

function withImages(doc: EditorDoc): EditorDoc {
  return produce(doc, (d) => {
    for (const id of IMGS)
      d.project.assets[id] = {
        kind: 'image',
        w: 64,
        h: 64,
        bytes: 100,
        file: `assets/${id}.png`,
        mime: 'image/png',
        hasAlpha: true,
        originalName: `item-${id.slice(0, 1)}.png`,
        origin: [{ file: 'sintetico.pptx' }],
      } as never;
  });
}

const base = withImages(logicDoc({ tables: true }));

function def(type: string): AnyComponentDef {
  const d = componentDef(type);
  if (!d) throw new Error(`componente ${type} não registrado`);
  return d;
}

function ctxOf(
  doc: EditorDoc,
  slide: SlideId,
  selected: ObjectId[] = [],
  root: ObjectId | null = null,
): ComponentContext {
  return { doc, slide, stage: stageOf(doc), selected, root };
}

/** Roda e confere (regra 6): válido, integridade, verificador sem erro NOVO, desfazer igual. */
function check(doc: EditorDoc, args: ApplyStateComponentArgs) {
  const before = verifierErrors(doc);
  const r = runCommand(doc, applyStateComponent, args, cmdCtx());
  expect(r.patches.length, 'nenhum patch').toBeGreaterThan(0);
  expect(savedProblems(r.doc)).toEqual([]);
  const after = verifierErrors(r.doc);
  if (before && after) expect(after.filter((e) => !before.includes(e))).toEqual([]);
  expect(applyPatches(r.doc, r.inverse)).toEqual(doc);
  return r;
}

function create<V>(doc: EditorDoc, type: string, slide: SlideId, edit: (v: V) => V, selected: ObjectId[] = []) {
  const d = def(type);
  const ctx = ctxOf(doc, slide, selected);
  const value = edit(d.create(ctx) as V);
  expect(d.problem?.(ctx, value) ?? null, `${type}: problema`).toBeNull();
  const args = componentApplyArgs(d, ctx, null, value, value) as ApplyStateComponentArgs;
  const r = check(doc, args);
  return { doc: r.doc, slide: r.selection!.slide as SlideId, root: r.selection!.objects[0] as ObjectId, value };
}

function reopen<V>(doc: EditorDoc, slide: SlideId, root: ObjectId) {
  const o = readObject(doc, slide, root) as ReadonlyObject;
  const d = def(o.component!.type);
  const ctx = ctxOf(doc, slide, [], root);
  return { value: d.read(ctx, o) as V, ctx, def: d };
}

function edit<V>(doc: EditorDoc, slide: SlideId, root: ObjectId, change: (v: V) => V): EditorDoc {
  const { value, ctx, def: d } = reopen<V>(doc, slide, root);
  const next = change(structuredClone(value));
  expect(d.problem?.(ctx, next) ?? null).toBeNull();
  const args = componentApplyArgs(d, ctx, root, value, next) as ApplyStateComponentArgs | null;
  expect(args).not.toBeNull();
  return check(doc, args!).doc;
}

function okUnchanged(doc: EditorDoc, slide: SlideId, root: ObjectId): void {
  const { value, ctx, def: d } = reopen(doc, slide, root);
  expect(componentApplyArgs(d, ctx, root, value, structuredClone(value))).toBeNull();
}

const obj = (doc: EditorDoc, slide: SlideId, id: ObjectId): SceneObject =>
  readObject(doc, slide, id) as unknown as SceneObject;

/** Avaliador das expressões como o runtime (estado de jogo com `vars`). */
function evaluator(doc: EditorDoc, state: GameState, slide: Slide) {
  const ctx = createEvalContext({
    state,
    rng: createRng('t'),
    tables: new Map<string, JsonValue>(Object.entries(doc.data) as [string, JsonValue][]),
    tableDefs: doc.project.tables,
    profile: {
      formatVersion: 1,
      projectId: doc.project.id,
      prefs: {},
      flags: {},
      completedChapters: [],
      seen: [],
    } as never,
    slide,
    slideTime: () => 0,
  });
  return ctx;
}

describe('registro: os componentes da L08 entram pelo contrato da L07', () => {
  it('Barra, Temporizador, Inventário, Loja e Deck de cartas na galeria, com as palavras do usuário', () => {
    const byType = new Map(componentDefs().map((d) => [d.type, d]));
    for (const [type, label] of [
      ['meter', 'Barra'],
      ['timer', 'Temporizador'],
      ['inventory', 'Inventário'],
      ['shop', 'Loja'],
      ['deck', 'Deck de cartas'],
    ] as const) {
      expect(byType.get(type)?.label, type).toBe(label);
    }
    expect(byType.get('meter')!.keywords).toContain('vida');
    expect(byType.get('timer')!.keywords).toEqual(expect.arrayContaining(['cronometro', 'tempo', 'qte']));
    expect(byType.get('inventory')!.keywords).toEqual(expect.arrayContaining(['mochila', 'inventario', 'itens']));
    // os de estado levam o comando de estado (o campo do pedido à L07)
    for (const t of ['timer', 'inventory', 'shop', 'deck'])
      expect((byType.get(t) as unknown as { command?: { id: string } }).command?.id, t).toBe('components.applyState');
  });
});

describe('Barra (meter)', () => {
  it('nova variável Vida nasce cheia; a raiz é o controle; reabrir relê; OK sem mexer = nada; desfazer = igual', () => {
    const r = create<MeterValue>(base, 'meter', 'jogo.s2', (v) => ({
      ...v,
      variable: { name: 'Energia', create: true },
      max: '5',
      segments: 5,
      label: '{Energia}/5',
    }));
    const o = obj(r.doc, r.slide, r.root);
    expect(o).toMatchObject({
      kind: 'control',
      component: { type: 'meter', version: 1 },
      control: { type: 'meter', value: 'Energia', max: '5', segments: 5, label: '{Energia}/5' },
    });
    expect(r.doc.project.variables.find((v) => v.name === 'Energia')).toMatchObject({ type: 'number', initial: 5 });
    okUnchanged(r.doc, r.slide, r.root);
    const again = reopen<MeterValue>(r.doc, r.slide, r.root).value;
    expect(again).toMatchObject({ variable: { name: 'Energia', create: false }, max: '5', segments: 5 });
    // regenerar: a cor muda; a posição mexida à mão fica
    const moved = produce(r.doc, (d) => {
      const s = d.slides[r.slide] as Slide;
      const x = s.objects.find((y) => y.id === r.root)!;
      x.x = 333;
    });
    const recolored = edit<MeterValue>(moved, r.slide, r.root, (v) => ({ ...v, fill: '#70AD47' }));
    expect(obj(recolored, r.slide, r.root)).toMatchObject({ x: 333, control: { fill: { color: '#70AD47' } } });
  });
});

describe('Temporizador / QTE (b)', () => {
  it('"Avançar após 3 s para: Falhou" + barra de tempo + o clique de sucesso no alvo; reabrir relê do temporizador', () => {
    // jogo.s2 tem o aro (jogo.s2/2): é o alvo
    const target = 'jogo.s2/2';
    const r = create<TimerValue>(
      base,
      'timer',
      'jogo.s2',
      (v) => ({
        ...v,
        seconds: 3,
        onTimeout: { kind: 'link', target: { kind: 'slide', slide: 'jogo.s6' } },
        onTarget: { kind: 'link', target: { kind: 'slide', slide: 'jogo.s5' } },
      }),
      [target],
    );
    const s = rawSlide(r.doc, 'jogo.s2') as Slide;
    const t = advanceTimerOf(s);
    expect(t).toMatchObject({ afterMs: 3000, actions: [{ do: 'goto', slide: 'jogo.s6' }] });
    expect((obj(r.doc, 'jogo.s2', target) as SceneObject).on?.click).toEqual([{ do: 'goto', slide: 'jogo.s5' }]);
    const root = obj(r.doc, r.slide, r.root);
    expect(root.kind === 'group' && root.children[0]).toMatchObject({
      control: { type: 'meter', value: 'max(0, 3000 - slideTime())', max: '3000' },
      component: { type: 'timer', part: 'bar' },
    });
    // a barra de tempo AVALIADA no relógio: cheia no começo, 1/3 aos 2 s, vazia aos 3 s
    const bar = (root as { children: SceneObject[] }).children[0] as SceneObject & { control: { value: string } };
    const state = newGameState(r.doc.project, { seed: 't', chapter: 'jogo' });
    for (const [ms, want] of [
      [0, 3000],
      [2000, 1000],
      [3500, 0],
    ] as const) {
      const ctx = createEvalContext({
        state,
        rng: createRng('t'),
        tables: new Map(),
        tableDefs: [],
        profile: {} as never,
        slide: s,
        slideTime: () => ms,
      });
      expect(Number(evaluatorValue(ctx, bar.control.value)), `barra aos ${ms} ms`).toBe(want);
    }
    // reabrir: o tempo e o destino vêm do TEMPORIZADOR (mudar pelo controle "Avançar após" aparece aqui)
    expect(reopen<TimerValue>(r.doc, r.slide, r.root).value).toMatchObject({
      seconds: 3,
      onTimeout: { kind: 'link', target: { kind: 'slide', slide: 'jogo.s6' } },
      bar: true,
    });
    okUnchanged(r.doc, r.slide, r.root);
    // regenerar 3 s → 5 s: o temporizador (mesmo ID) e a barra mudam; o clique do alvo fica
    const five = edit<TimerValue>(r.doc, r.slide, r.root, (v) => ({ ...v, seconds: 5 }));
    const t5 = advanceTimerOf(rawSlide(five, 'jogo.s2') as Slide);
    expect(t5).toMatchObject({ id: t!.id, afterMs: 5000 });
    const root5 = obj(five, r.slide, r.root) as SceneObject & { children: SceneObject[] };
    expect(root5.children[0]).toMatchObject({ control: { value: 'max(0, 5000 - slideTime())', max: '5000' } });
    expect((obj(five, 'jogo.s2', target) as SceneObject).on?.click).toEqual([{ do: 'goto', slide: 'jogo.s5' }]);
  });

  it('"Próximo slide" = o afterMs de sempre (o QTE do JANTAR)', () => {
    const r = create<TimerValue>(base, 'timer', 'jogo.s3', (v) => ({
      ...v,
      seconds: 2,
      onTimeout: { kind: 'link', target: { kind: 'next' } },
    }));
    expect((rawSlide(r.doc, 'jogo.s3') as Slide).advance.afterMs).toBe(2000);
  });
});

/** Valor de uma expressão no contexto do runtime. */
function evaluatorValue(ctx: ReturnType<typeof createEvalContext>, expr: string): unknown {
  return compile(expr).evaluate(ctx);
}

describe('Inventário (c)', () => {
  const ITEMS = ['Chave', 'Mapa', 'Lanterna', 'Corda', 'Moeda'];

  function inventoryIn(doc: EditorDoc, slide: SlideId, edit: (v: InventoryValue) => InventoryValue = (v) => v) {
    return create<InventoryValue>(doc, 'inventory', slide, (v) =>
      edit({
        ...v,
        list: { name: 'Bolsa', create: true },
        table: 'bolsa_itens',
        items: ITEMS.map((name, i) => ({ key: '', name, image: IMGS[i] as AssetId })),
        slots: 8,
      }),
    );
  }

  it('8 casas, 5 itens NO FORMULÁRIO: tabela + lista com itemTable + Mochila oculta + botão no HUD; empacota; save/carga', () => {
    const r = inventoryIn(base, 'jogo.s2');
    const d = r.doc;
    // a tabela embutida (objeto por chave) e a lista com "Itens de"
    expect(d.project.tables.find((t) => t.id === 'bolsa_itens')).toMatchObject({
      file: 'data/bolsa_itens.json',
      columns: [
        { name: 'nome', type: 'string' },
        { name: 'imagem', type: 'asset' },
      ],
    });
    expect(d.data['bolsa_itens']).toEqual({
      chave: { nome: 'Chave', imagem: IMGS[0] },
      mapa: { nome: 'Mapa', imagem: IMGS[1] },
      lanterna: { nome: 'Lanterna', imagem: IMGS[2] },
      corda: { nome: 'Corda', imagem: IMGS[3] },
      moeda: { nome: 'Moeda', imagem: IMGS[4] },
    });
    expect(d.project.variables.find((v) => v.name === 'Bolsa')).toMatchObject({
      type: 'list',
      initial: [],
      itemTable: 'bolsa_itens',
      max: 8,
    });
    // a grade mora no slide NOVO "Mochila": oculto na sequência, sem HUD, com Voltar (return)
    const mochila = rawSlide(d, r.slide) as Slide;
    expect(mochila).toMatchObject({ name: 'Mochila', hidden: true, hud: 'hide' });
    expect(placeOf(d.project, r.slide)?.chapter).toBe('jogo');
    const root = obj(d, r.slide, r.root) as SceneObject & { children: SceneObject[] };
    const parts = new Map(root.children.map((c) => [c.component?.part, c]));
    expect([...parts.keys()].filter((p) => p?.startsWith('item-'))).toHaveLength(8);
    expect(parts.get('back')?.on?.click).toEqual([{ do: 'return' }]);
    // a casa usa o MESMO "item N da lista" do Formatar da L06
    expect(parseItemImage((parts.get('item-2') as { imageExpr: string }).imageExpr)).toEqual({
      table: 'bolsa_itens',
      list: 'Bolsa',
      position: 2,
      column: 'imagem',
    });
    // o botão Mochila no HUD do capítulo chama o slide (o HUD já existia na fixture: só ganhou o botão)
    const hud = rawSlide(d, d.project.chapters[0]!.hud!.slide) as Slide;
    const btn = hud.objects.find((o) => o.component?.type === 'inventory');
    expect(btn).toMatchObject({ name: 'Mochila', ui: true, on: { click: [{ do: 'call', slide: r.slide }] } });
    expect(btn!.w).toBeGreaterThanOrEqual(66);
    // pegar 3 em ordem → casas 1–3 com as imagens certas na ordem; o resto oculto
    const s = mochila;
    const shown = (vars: string[]): (string | null)[] => {
      const state = { ...newGameState(d.project, { seed: 't', chapter: 'jogo' }) };
      state.vars = { ...state.vars, Bolsa: vars };
      const ctx = evaluator(d, state, s);
      return Array.from({ length: 8 }, (_, k) => {
        const img = parts.get(`item-${k + 1}`) as { imageExpr: string; visibleWhen: string };
        if (!isTruthy(compile(img.visibleWhen).evaluate(ctx))) return null;
        return compile(img.imageExpr).evaluate(ctx) as string;
      });
    };
    expect(shown(['lanterna', 'chave', 'moeda'])).toEqual([IMGS[2], IMGS[0], IMGS[4], null, null, null, null, null]);
    // tirar o 2º → a grade empacota
    expect(shown(['lanterna', 'moeda'])).toEqual([IMGS[2], IMGS[4], null, null, null, null, null, null]);
    // o nome debaixo da casa (o rótulo)
    const name1 = parts.get('name-1') as { control: { text: string } };
    {
      const state = newGameState(d.project, { seed: 't', chapter: 'jogo' });
      state.vars = { ...state.vars, Bolsa: ['lanterna'] };
      expect(renderTemplate(parseTemplate(name1.control.text), evaluator(d, state, s))).toBe('Lanterna');
    }
    // save/carga = o mesmo (o estado é a variável lista)
    {
      const state = newGameState(d.project, { seed: 't', chapter: 'jogo' });
      state.vars = { ...state.vars, Bolsa: ['lanterna', 'moeda'] };
      const save = snapshotSave(state, d.project, 'slot1', new Date(0), 'current');
      const back = restoreSave(JSON.parse(JSON.stringify(save)), d.project, buildProjectIndex(d.project));
      expect(back.state.vars['Bolsa']).toEqual(['lanterna', 'moeda']);
    }
    // o seletor de itens da L06 ("Dar item") mostra os 5 com a miniatura
    expect(itemChoices(d, 'Bolsa')).toMatchObject({
      table: 'bolsa_itens',
      loaded: true,
      items: ITEMS.map((label, i) => ({ label, image: IMGS[i] })),
    });
    okUnchanged(d, r.slide, r.root);
  });

  it('capítulo SEM HUD: o HUD nasce na mesma entrada com a mochila; reabrir relê os itens; tirar a mochila tira o botão', () => {
    const noHud = produce(base, (d) => {
      delete d.project.chapters[0]!.hud;
    });
    const r = inventoryIn(noHud, 'jogo.s2');
    const ch = r.doc.project.chapters[0]!;
    expect(ch.hud?.slide).toBeTruthy();
    const hud = rawSlide(r.doc, ch.hud!.slide) as Slide;
    expect(hud.objects.filter((o) => o.component?.part === 'hud-button')).toHaveLength(1);
    const again = reopen<InventoryValue>(r.doc, r.slide, r.root).value;
    expect(again).toMatchObject({
      list: { name: 'Bolsa', create: false },
      table: 'bolsa_itens',
      slots: 8,
      mode: 'grid',
      backpack: true,
      items: ITEMS.map((name, i) => ({ name, image: IMGS[i], key: name.toLowerCase() })),
    });
    // regenerar: um item novo entra na tabela; a chave dos antigos fica
    const plus = edit<InventoryValue>(r.doc, r.slide, r.root, (v) => ({
      ...v,
      items: [...v.items, { key: '', name: 'Faca', image: IMGS[0] as AssetId }],
    }));
    expect(Object.keys(plus.data['bolsa_itens'] as object)).toEqual([
      'chave',
      'mapa',
      'lanterna',
      'corda',
      'moeda',
      'faca',
    ]);
    // sem a mochila: o botão sai do HUD
    const off = edit<InventoryValue>(plus, r.slide, r.root, (v) => ({ ...v, backpack: false }));
    const hud2 = rawSlide(off, ch.hud!.slide) as Slide;
    expect(hud2.objects.filter((o) => o.component?.part === 'hud-button')).toHaveLength(0);
  });

  it('lugar fixo: um objeto por item com has(Bolsa, "chave")', () => {
    const r = inventoryIn(base, 'jogo.s2', (v) => ({ ...v, mode: 'fixed', backpack: false }));
    expect(r.slide).toBe('jogo.s2');
    const root = obj(r.doc, r.slide, r.root) as SceneObject & { children: SceneObject[] };
    const fixed = root.children.filter((c) => c.component?.part?.startsWith('fixed-'));
    expect(fixed.map((c) => c.visibleWhen)).toEqual(ITEMS.map((n) => `has(Bolsa, "${n.toLowerCase()}")`));
    expect(fixed.map((c) => (c as { image: { asset: string } }).image.asset)).toEqual(IMGS);
  });

  it('o gerador é determinístico (mesmos valores = mesma saída)', () => {
    const ctx = ctxOf(base, 'jogo.s2');
    const v = {
      ...(def('inventory').create(ctx) as InventoryValue),
      items: [{ key: '', name: 'A', image: IMGS[0] as AssetId }],
    };
    expect(generateInventory(ctx, v, null)).toEqual(generateInventory(ctx, v, null));
  });
});

describe('Loja (d) e Deck de cartas', () => {
  it('3 itens com preço, dinheiro 10: o minigame builtin:shop, as tabelas e os objetos pelos NOMES; a regra da compra', () => {
    const r = create<ShopValue>(base, 'shop', 'jogo.s2', (v) => ({
      ...v,
      money: { name: 'Moedas', create: true },
      startMoney: 10,
      list: { name: 'Compras', create: true },
      items: [
        { name: 'Pão', price: 5, image: IMGS[0] as AssetId },
        { name: 'Bota', price: 8, image: IMGS[1] as AssetId },
        { name: 'Mapa', price: 3, image: IMGS[2] as AssetId },
      ],
    }));
    const d = r.doc;
    const slide = rawSlide(d, r.slide) as Slide;
    expect(slide).toMatchObject({ name: 'Loja', hidden: true, hud: 'hide', module: { module: 'loja' } });
    const decl = d.project.modules?.find((m) => m.id === 'loja');
    expect(decl).toMatchObject({ entry: 'builtin:shop', config: { table: 'loja', money: 'Moedas', list: 'Compras' } });
    expect(d.project.variables.find((v) => v.name === 'Moedas')).toMatchObject({ type: 'number', initial: 10 });
    // os objetos pelos nomes que o módulo procura
    const names: string[] = [];
    const walk = (list: readonly SceneObject[]): void => {
      for (const o of list) {
        names.push(o.name);
        if (o.kind === 'group') walk(o.children);
      }
    };
    walk(slide.objects);
    for (const n of ['Compra1', 'Compra2', 'Compra3', 'SairLoja', 'Aviso', 'Dinheiros', 'Imagem', 'Nome', 'Valor'])
      expect(names, n).toContain(n);
    // a regra PURA do módulo sobre as tabelas geradas: comprar o de 5 com 10 → 5 e o item na lista
    const items = readShop(d.data['loja'] as JsonValue);
    const cards = readCardTable(d.data[decl!.config!['cardTable'] as string] as JsonValue);
    expect(items).toEqual([
      { name: 'Pão', price: 5 },
      { name: 'Bota', price: 8 },
      { name: 'Mapa', price: 3 },
    ]);
    expect([...cards.keys()]).toEqual(['Pão', 'Bota', 'Mapa']);
    const rules = { max: 10, chargeDuplicate: false };
    const buy1 = buyCard(10, [], items[0]!, rules);
    expect(buy1).toMatchObject({ result: 'bought', money: 5, deck: ['Pão'] });
    // o de 8 com 5 → dinheiro insuficiente e nada muda
    const buy2 = buyCard(buy1.money, buy1.deck, items[1]!, rules);
    expect(buy2).toMatchObject({ result: 'noMoney', money: 5, deck: ['Pão'], charged: false });
    expect(decl!.config!['messages']).toMatchObject({ noMoney: 'Dinheiro insuficiente' });
    // reabrir relê da config e das tabelas; OK sem mexer = nada
    const again = reopen<ShopValue>(d, r.slide, r.root).value;
    expect(again).toMatchObject({
      moduleId: 'loja',
      money: { name: 'Moedas' },
      items: [{ name: 'Pão', price: 5 }, {}, {}],
    });
    okUnchanged(d, r.slide, r.root);
    // mudar o preço: só a tabela da loja muda
    const cheaper = edit<ShopValue>(d, r.slide, r.root, (v) => ({
      ...v,
      items: v.items.map((i) => (i.name === 'Bota' ? { ...i, price: 4 } : i)),
    }));
    expect(readShop(cheaper.data['loja'] as JsonValue)[1]).toEqual({ name: 'Bota', price: 4 });
    expect(cheaper.project.modules).toEqual(d.project.modules);
  });

  it('Deck: Carta1..N (requeridas pelo módulo), Gerenciar Cartas, Painel com Sim/Cancelar; a lista começa com as cartas', () => {
    const r = create<DeckValue>(base, 'deck', 'jogo.s2', (v) => ({
      ...v,
      max: 4,
      startCards: 2,
      cards: [
        { name: 'Fogo', image: IMGS[0] as AssetId, desc: 'Queima.' },
        { name: 'Água', image: IMGS[1] as AssetId, desc: 'Molha.' },
        { name: 'Vento', image: IMGS[2] as AssetId, desc: 'Sopra.' },
      ],
    }));
    const slide = rawSlide(r.doc, r.slide) as Slide;
    const all: SceneObject[] = [];
    const walk = (list: readonly SceneObject[]): void => {
      for (const o of list) {
        all.push(o);
        if (o.kind === 'group') walk(o.children);
      }
    };
    walk(slide.objects);
    const names = all.map((o) => o.name);
    for (const n of [
      'Carta1',
      'Carta2',
      'Carta3',
      'Carta4',
      'Carta1b',
      'Carta4b',
      'Opaco',
      'Sair',
      'Painel',
      'Aviso',
      'Dinheiros',
    ])
      expect(names, n).toContain(n);
    const texts = all.flatMap((o) =>
      o.kind === 'shape' && o.text ? [o.text.paragraphs.map((p) => p.runs.map((x) => x.text).join('')).join('\n')] : [],
    );
    for (const t of [DECK_DEFAULTS.buttons.manage, DECK_DEFAULTS.buttons.yes, DECK_DEFAULTS.buttons.no])
      expect(texts).toContain(t);
    expect(r.doc.project.variables.find((v) => v.name === 'Cartas')).toMatchObject({
      initial: ['Fogo', 'Água'],
      max: 4,
    });
    expect(r.doc.project.modules?.find((m) => m.entry === 'builtin:deck')?.config).toMatchObject({
      max: 4,
      list: 'Cartas',
    });
    okUnchanged(r.doc, r.slide, r.root);
  });
});

describe('a janela da L07 despacha o comando do componente (`def.command` — o pedido da L08 atendido)', () => {
  it('Temporizador pela janela: UMA entrada "Inserir Temporizador" com o temporizador do slide; desfazer volta igual', () => {
    const store = createEditorStore({ now: fakeClock().now, newUlid: seqUlid() });
    store.getState().open(base, 'teste');
    const d = def('timer');
    const ctx = ctxOf(base, 'jogo.s3');
    const value: TimerValue = {
      ...(d.create(ctx) as TimerValue),
      seconds: 4,
      onTimeout: { kind: 'link', target: { kind: 'slide', slide: 'jogo.s6' } },
    };
    // o que o OK da janela faz (`component.overlay.tsx`): `dispatch(def.command ?? applyComponent, args)`
    const args = componentApplyArgs(d, ctx, null, value, value) as ApplyComponentArgs;
    expect(store.getState().dispatch(d.command ?? applyComponent, args)).toBe(true);
    const after = store.getState().doc!;
    expect(advanceTimerOf(rawSlide(after, 'jogo.s3') as Slide)).toMatchObject({ afterMs: 4000 });
    expect(store.getState().history.past).toHaveLength(1);
    expect(store.getState().history.past[0]!.label).toBe('Inserir Temporizador');
    expect(savedProblems(after)).toEqual([]);
    store.getState().undo();
    expect(store.getState().doc).toEqual(base);
  });
});

describe('o esquema de Loja/Deck confere com os padrões dos minigames (contorno do BuiltinModule.form)', () => {
  it('as chaves existem com o mesmo tipo; os nomes são os das configs', async () => {
    const { SHOP_FORM, DECK_FORM, SHOP_NAMES, DECK_NAMES, DECK_BUTTONS, configPath } =
      await import('../src/components/shop/schema.ts');
    for (const [form, defaults] of [
      [SHOP_FORM, SHOP_DEFAULTS],
      [DECK_FORM, DECK_DEFAULTS],
    ] as const)
      for (const k of form.keys)
        expect(typeof configPath(defaults, k.path), `${form.entry} ${k.path.join('.')}`).toBe(k.type);
    expect(SHOP_NAMES).toEqual(SHOP_DEFAULTS.names);
    expect(DECK_NAMES).toEqual(DECK_DEFAULTS.names);
    expect({
      manage: DECK_DEFAULTS.buttons.manage,
      shop: DECK_DEFAULTS.buttons.shop,
      yes: DECK_DEFAULTS.buttons.yes,
      no: DECK_DEFAULTS.buttons.no,
    }).toEqual(DECK_BUTTONS);
    // o que a Loja gera valida com a guarda aceita (o formato não conhece `builtin:` além do caminho)
    expect(validateProject(base.project, ENGINE_ACCEPT).ok).toBe(true);
  });
});

describe('o que foi feito em Dados não some (achados do verificador da L08)', () => {
  /** A imagem dos itens da fixture `logic`. */
  const FIX_IMG = 'b0bddbff73a4d537';
  /** A fixture com uma coluna `peso` a mais na tabela de itens (feita em Dados). */
  const withWeight = produce(base, (d) => {
    const t = d.project.tables.find((x) => x.id === 'itens')!;
    t.columns = [...(t.columns ?? []), { name: 'peso', type: 'number' }];
    const data = d.data['itens'] as Record<string, Record<string, JsonValue>>;
    for (const k of Object.keys(data)) data[k]!['peso'] = 7;
  });

  it('Inventário sobre a tabela de itens que JÁ existe: mescla — a coluna e os valores de Dados ficam; sai só o que a pessoa tirou', () => {
    const r = create<InventoryValue>(withWeight, 'inventory', 'jogo.s2', (v) => {
      // adota a lista "Itens" (Itens de: itens) com os itens da tabela
      expect(v.list).toEqual({ name: 'Itens', create: false });
      expect(v.table).toBe('itens');
      expect(v.items.map((i) => i.name)).toEqual(['Chave', 'Lanterna', 'Mapa']);
      return { ...v, items: [...v.items, { key: '', name: 'Corda', image: IMGS[0] as AssetId }] };
    });
    const cols = (d: EditorDoc) => d.project.tables.find((x) => x.id === 'itens')?.columns?.map((c) => c.name);
    expect(cols(r.doc)).toEqual(['nome', 'imagem', 'peso']);
    expect(r.doc.data['itens']).toEqual({
      chave: { nome: 'Chave', imagem: FIX_IMG, peso: 7 },
      lanterna: { nome: 'Lanterna', imagem: FIX_IMG, peso: 7 },
      mapa: { nome: 'Mapa', imagem: FIX_IMG, peso: 7 },
      corda: { nome: 'Corda', imagem: IMGS[0] },
    });
    // reabrir: tirar o Mapa e renomear a Chave — e uma linha criada em Dados DEPOIS de abrir o formulário
    const { value, ctx, def: d } = reopen<InventoryValue>(r.doc, r.slide, r.root);
    const next: InventoryValue = {
      ...structuredClone(value),
      items: value.items
        .filter((i) => i.key !== 'mapa')
        .map((i) => (i.key === 'chave' ? { ...i, name: 'Chave velha' } : i)),
    };
    const later = produce(r.doc, (dd) => {
      (dd.data['itens'] as Record<string, JsonValue>)['extra'] = { nome: 'Extra', imagem: IMGS[1]!, peso: 1 };
    });
    const args = componentApplyArgs(d, ctx, r.root, value, next) as ApplyStateComponentArgs;
    const r2 = check(later, args);
    expect(cols(r2.doc)).toEqual(['nome', 'imagem', 'peso']);
    expect(r2.doc.data['itens']).toEqual({
      chave: { nome: 'Chave velha', imagem: FIX_IMG, peso: 7 },
      lanterna: { nome: 'Lanterna', imagem: FIX_IMG, peso: 7 },
      corda: { nome: 'Corda', imagem: IMGS[0] },
      extra: { nome: 'Extra', imagem: IMGS[1], peso: 1 },
    });
    expect(Object.keys(r2.doc.data['itens'] as object)).toEqual(['chave', 'lanterna', 'corda', 'extra']);
  });

  it('tabela feita em Dados com outros nomes (titulo/foto): o Inventário usa os campos DELA, sem colunas repetidas', () => {
    const doc = produce(base, (d) => {
      d.project.tables.push({
        id: 'achados',
        file: 'data/achados.json',
        columns: [
          { name: 'titulo', type: 'string' },
          { name: 'foto', type: 'asset' },
          { name: 'raridade', type: 'string' },
        ],
      });
      d.data['achados'] = { pena: { titulo: 'Pena', foto: IMGS[1]!, raridade: 'rara' } };
      d.project.variables.push({ name: 'Achados', type: 'list', initial: [], scope: 'series', itemTable: 'achados' });
    });
    const r = create<InventoryValue>(doc, 'inventory', 'jogo.s2', (v) => ({
      ...v,
      list: { name: 'Achados', create: false },
      table: 'achados',
      items: [
        { key: 'pena', name: 'Pena', image: IMGS[1] as AssetId },
        { key: '', name: 'Osso', image: IMGS[2] as AssetId },
      ],
      backpack: false,
    }));
    expect(r.doc.project.tables.find((t) => t.id === 'achados')?.columns?.map((c) => c.name)).toEqual([
      'titulo',
      'foto',
      'raridade',
    ]);
    expect(r.doc.data['achados']).toEqual({
      pena: { titulo: 'Pena', foto: IMGS[1], raridade: 'rara' },
      osso: { titulo: 'Osso', foto: IMGS[2] },
    });
    const root = obj(r.doc, r.slide, r.root) as SceneObject & { children: SceneObject[] };
    const item1 = root.children.find((c) => c.component?.part === 'item-1') as { imageExpr?: string };
    expect(item1.imageExpr).toBe('table("achados", at(Achados, 0), "foto")');
    expect(itemChoices(r.doc, 'Achados').items).toEqual([
      { key: 'pena', label: 'Pena', image: IMGS[1] },
      { key: 'osso', label: 'Osso', image: IMGS[2] },
    ]);
    // a lista é a do componente: a capacidade = as casas
    expect(r.doc.project.variables.find((v) => v.name === 'Achados')?.max).toBe(8);
  });

  it('mudar as Casas ao regenerar: a capacidade da lista do componente acompanha (8 → 4 → 12)', () => {
    const r = create<InventoryValue>(base, 'inventory', 'jogo.s2', (v) => ({
      ...v,
      list: { name: 'Bolsa', create: true },
      table: 'bolsa',
      items: ['A', 'B', 'C'].map((name, k) => ({ key: '', name, image: IMGS[k] as AssetId })),
      slots: 8,
    }));
    const max = (d: EditorDoc) => d.project.variables.find((v) => v.name === 'Bolsa')?.max;
    expect(max(r.doc)).toBe(8);
    const four = edit<InventoryValue>(r.doc, r.slide, r.root, (v) => ({ ...v, slots: 4 }));
    expect(max(four)).toBe(4);
    const twelve = edit<InventoryValue>(four, r.slide, r.root, (v) => ({ ...v, slots: 12 }));
    expect(max(twelve)).toBe(12);
    // a capacidade mexida à mão (Variáveis) fica enquanto as Casas não mudam
    const byHand = produce(twelve, (d) => {
      d.project.variables.find((v) => v.name === 'Bolsa')!.max = 20;
    });
    const recolored = edit<InventoryValue>(byHand, r.slide, r.root, (v) => ({ ...v, frame: '#70AD47' }));
    expect(max(recolored)).toBe(20);
  });

  it('item sem imagem: o formulário pede a imagem dele (a casa mostraria a de OUTRO item)', () => {
    const d = def('inventory');
    const ctx = ctxOf(base, 'jogo.s2');
    const v: InventoryValue = {
      ...(d.create(ctx) as InventoryValue),
      list: { name: 'Bolsa', create: true },
      table: 'bolsa',
      items: [
        { key: '', name: 'Chave', image: IMGS[0] as AssetId },
        { key: '', name: 'Senha', image: null },
      ],
    };
    expect(d.problem?.(ctx, v)).toBe('Escolha a imagem de "Senha" (Imagem…).');
  });

  it('Loja regenerada: a descrição e as colunas feitas em Dados nas tabelas ficam', () => {
    const r = create<ShopValue>(base, 'shop', 'jogo.s2', (v) => ({
      ...v,
      items: [
        { name: 'Pão', price: 5, image: IMGS[0] as AssetId },
        { name: 'Bota', price: 8, image: IMGS[1] as AssetId },
      ],
    }));
    const decl = r.doc.project.modules!.find((m) => m.id === 'loja')!;
    const itemTable = decl.config!['cardTable'] as string;
    const inDados = produce(r.doc, (d) => {
      const t = d.project.tables.find((x) => x.id === itemTable)!;
      t.columns = [...(t.columns ?? []), { name: 'raridade', type: 'string' }];
      const rows = d.data[itemTable] as Record<string, Record<string, JsonValue>>;
      rows['Pão']!['Desc'] = 'Mata a fome.';
      rows['Pão']!['raridade'] = 'comum';
      const shop = d.data['loja'] as Record<string, JsonValue>[];
      shop[0]!['nota'] = 'feito em Dados';
    });
    const cheaper = edit<ShopValue>(inDados, r.slide, r.root, (v) => ({
      ...v,
      items: v.items.map((i) => (i.name === 'Pão' ? { ...i, price: 4, image: IMGS[2] as AssetId } : i)),
    }));
    expect((cheaper.data[itemTable] as Record<string, JsonValue>)['Pão']).toEqual({
      Tipo: 'item',
      Poder: 0,
      Desc: 'Mata a fome.',
      raridade: 'comum',
      image: IMGS[2],
    });
    expect(cheaper.project.tables.find((x) => x.id === itemTable)?.columns?.map((c) => c.name)).toContain('raridade');
    expect((cheaper.data['loja'] as JsonValue[])[0]).toEqual({ name: 'Pão', price: 4, nota: 'feito em Dados' });
  });

  it('Barra: a variável sugerida é a Vida (nova, se faltar) — nunca a 1ª variável número (o Placar)', () => {
    const suggested = (d: EditorDoc) => (def('meter').create(ctxOf(d, 'jogo.s2')) as MeterValue).variable;
    expect(suggested(base)).toEqual({ name: 'Vida', create: false });
    const onlyScore = produce(base, (d) => {
      d.project.variables = d.project.variables.filter((v) => v.name !== 'Vida');
    });
    expect(suggested(onlyScore)).toEqual({ name: 'Vida', create: true });
    const vidaIsList = produce(base, (d) => {
      const v = d.project.variables.find((x) => x.name === 'Vida')!;
      v.type = 'list';
      v.initial = [];
    });
    expect(suggested(vidaIsList)).toEqual({ name: 'Vida2', create: true });
  });
});

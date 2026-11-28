// @vitest-environment node
/**
 * L07 — o FRAMEWORK dos componentes por formulário (marco 1: `ComponentDef`, registro, `components.apply` com a mescla
 * em 3 vias, `components.convert`) e os 6 componentes da L07 (Escolha, Teclado de senha, Campo de Texto, Contador,
 * Ponto de save, Game over) na fixture SINTÉTICA `logic` do formato — PLANO_F6 L07 (a), (b), (c), (f), (g):
 *
 * - cada componente criado pelo gerador do formulário → válido com `ENGINE_ACCEPT` + integridade + verificador sem ERRO
 *   novo; desfazer = documento igual (regra 6);
 * - reabrir RELÊ das partes: o destino mudado pelo Ctrl+K, a variável renomeada, o texto mudado no palco; "OK sem
 *   mexer" = nenhum comando (documento idêntico);
 * - regenerar mantém o que o autor mexeu à mão parte a parte (a cor da tecla 1 ao passar de 4 → 6 dígitos);
 * - Converter em Formas tira as marcas e deixa os objetos comuns.
 */
import type { Action, ObjectId, SceneObject, Slide, SlideId } from '@vnbobo/format';
import { applyPatches, produce } from 'immer';
import { describe, expect, it } from 'vitest';
import { componentApplyArgs } from '../src/components/form/component.overlay.tsx';
import type { AnyComponentDef, ComponentContext } from '../src/components/form/def.ts';
import { colorName } from '../src/components/form/fields.tsx';
import { MIN_TARGET_PT, TOUCH_PX_PER_PT } from '../src/components/form/kit.ts';
import { collectComponents, componentDef, componentDefs } from '../src/components/registry.ts';
import { savePointDropsNavigation } from '../src/components/savepoint/model.ts';
import { CommandError, runCommand, type CommandContext, type DocCommand } from '../src/doc/command.ts';
import { setChoices, setLink } from '../src/doc/commands/actions.ts';
import {
  applyComponent,
  convertComponent,
  isComponentRoot,
  mergePatch,
  partsOf,
  type ApplyComponentArgs,
} from '../src/doc/commands/components.ts';
import { setFill } from '../src/doc/commands/format.ts';
import { stageOf } from '../src/doc/commands/insert.ts';
import { setTextBody } from '../src/doc/commands/text.ts';
import { renameVariable } from '../src/doc/commands/variables.ts';
import { placeOf, type EditorDoc } from '../src/doc/model.ts';
import { migrationDiff } from '../src/io/migration.ts';
import { EMPTY_SELECTION } from '../src/doc/selection.ts';
import { rawSlide, readObject, type ReadonlyObject } from '../src/doc/slide-view.ts';
import { logicDoc, savedProblems, seqUlid, verifierErrors } from './logic-support.ts';

// UM gerador de ULID para o arquivo inteiro: IDs novos nunca repetem entre comandos encadeados
const ulid = seqUlid();
const cmdCtx = (): CommandContext => ({ selection: EMPTY_SELECTION, newUlid: ulid, now: 0 });

/** Roda e confere tudo (regra 6): válido, integridade, verificador sem erro NOVO, desfazer igual. */
function check<A>(
  doc: EditorDoc,
  cmd: DocCommand<A>,
  args: A,
): { doc: EditorDoc; messages: string[]; selection: ReturnType<typeof runCommand>['selection'] } {
  const before = verifierErrors(doc);
  const r = runCommand(doc, cmd, args, cmdCtx());
  expect(r.patches.length, `${cmd.id}: nenhum patch`).toBeGreaterThan(0);
  expect(savedProblems(r.doc), cmd.id).toEqual([]);
  const after = verifierErrors(r.doc);
  if (before && after)
    expect(
      after.filter((e) => !before.includes(e)),
      `${cmd.id}: erro novo do verificador`,
    ).toEqual([]);
  expect(applyPatches(r.doc, r.inverse)).toEqual(doc);
  return { doc: r.doc, messages: r.messages, selection: r.selection };
}

function ctxOf(
  doc: EditorDoc,
  slide: SlideId,
  selected: ObjectId[] = [],
  root: ObjectId | null = null,
): ComponentContext {
  return { doc, slide, stage: stageOf(doc), selected, root };
}

function def(type: string): AnyComponentDef {
  const d = componentDef(type);
  if (!d) throw new Error(`componente ${type} não registrado`);
  return d;
}

/** Cria um componente pelo gerador do formulário (com os valores mudados por `edit`) e confere. */
function create<V>(
  doc: EditorDoc,
  type: string,
  slide: SlideId,
  edit: (v: V) => V = (v) => v,
  selected: ObjectId[] = [],
): { doc: EditorDoc; slide: SlideId; root: ObjectId; messages: string[] } {
  const d = def(type);
  const ctx = ctxOf(doc, slide, selected);
  const value = edit(d.create(ctx) as V);
  expect(d.problem?.(ctx, value) ?? null, `${type}: problema`).toBeNull();
  const args = componentApplyArgs(d, ctx, null, value, value) as ApplyComponentArgs | null;
  expect(args).not.toBeNull();
  const r = check(doc, applyComponent, args!);
  const sel = r.selection!;
  return { doc: r.doc, slide: sel.slide as SlideId, root: sel.objects[0] as ObjectId, messages: r.messages };
}

/** Reabre (Editar Componente…): os valores RELIDOS das partes. */
function reopen<V>(
  doc: EditorDoc,
  slide: SlideId,
  root: ObjectId,
): { value: V; ctx: ComponentContext; def: AnyComponentDef } {
  const o = readObject(doc, slide, root) as ReadonlyObject;
  const type = o.component!.type;
  const ctx = ctxOf(doc, slide, [], root);
  return { value: def(type).read(ctx, o) as V, ctx, def: def(type) };
}

/** Reabre, muda e dá OK (com a conferência da regra 6). */
function edit<V>(doc: EditorDoc, slide: SlideId, root: ObjectId, change: (v: V) => V): EditorDoc {
  const { value, ctx, def: d } = reopen<V>(doc, slide, root);
  const next = change(structuredClone(value));
  expect(d.problem?.(ctx, next) ?? null).toBeNull();
  const args = componentApplyArgs(d, ctx, root, value, next) as ApplyComponentArgs | null;
  expect(args, 'o formulário mudou: deveria despachar').not.toBeNull();
  return check(doc, applyComponent, args!).doc;
}

/** "OK sem mexer": nenhum comando. */
function okUnchanged(doc: EditorDoc, slide: SlideId, root: ObjectId): void {
  const { value, ctx, def: d } = reopen(doc, slide, root);
  expect(componentApplyArgs(d, ctx, root, value, structuredClone(value))).toBeNull();
}

const plainObj = (doc: EditorDoc, slide: SlideId, id: ObjectId): SceneObject =>
  readObject(doc, slide, id) as unknown as SceneObject;

/** As marcas (raiz e partes) de uma subárvore. */
function marks(o: SceneObject): string[] {
  const out: string[] = [];
  const walk = (x: SceneObject): void => {
    if (x.component)
      out.push(`${x.component.type}@${x.component.version}${x.component.part ? `:${x.component.part}` : ''}`);
    if (x.kind === 'group') x.children.forEach(walk);
  };
  walk(o);
  return out;
}

/** Slide de fala "tocar em qualquer lugar" (o caso das regras do `ui` e do menu). */
function withDialogue(doc: EditorDoc, slide: SlideId): EditorDoc {
  return produce(doc, (d) => {
    (d.slides[slide] as Slide).advance = { onClick: true, tapAnywhere: true };
  });
}

const base = logicDoc();

describe('registro dos componentes (marco 1)', () => {
  it('os 6 da L07 estão registrados, na ordem da galeria', () => {
    const types = componentDefs().map((d) => d.type);
    const mine = ['choice', 'keypad', 'textfield', 'counter', 'savepoint', 'gameover'];
    for (const t of mine) expect(types, t).toContain(t);
    const pos = mine.map((t) => types.indexOf(t));
    expect([...pos].sort((a, b) => a - b)).toEqual(pos);
    for (const d of componentDefs()) {
      expect(d.label.trim(), d.type).not.toBe('');
      expect(
        d.keywords.every(
          (k) =>
            k ===
            k
              .normalize('NFD')
              .replace(/\p{M}+/gu, '')
              .toLowerCase(),
        ),
        d.type,
      ).toBe(true);
    }
  });

  it('tipo repetido ou versão inválida = erro (duas tarefas não entregam o mesmo componente sem saber)', () => {
    const fake = (type: string, version: number) => ({ COMPONENT: { ...def('counter'), type, version } });
    expect(() => collectComponents({ './a/component.tsx': fake('x', 1), './b/component.tsx': fake('x', 1) })).toThrow(
      /repetido/,
    );
    expect(() => collectComponents({ './a/component.tsx': fake('y', 0) })).toThrow(/versão/);
    expect(collectComponents({ './z/other.tsx': {} })).toEqual([]);
  });
});

describe('mescla em 3 vias (`mergePatch`)', () => {
  it('só escreve as chaves que o formulário mudou; a mão do autor fica', () => {
    const old = { x: 50, fill: 'vermelho', text: 'A', on: 1 };
    const b = { x: 10, fill: 'azul', text: 'A', on: 1 };
    const n = { x: 10, fill: 'azul', text: 'B', on: 2 };
    expect(mergePatch(old, b, n)).toEqual({ text: 'B', on: 2 });
    expect(mergePatch(old, b, b)).toEqual({});
    // chave tirada pelo formulário = `undefined` (sai do objeto)
    expect(mergePatch({ when: 'a' }, { when: 'a' }, {})).toEqual({ when: undefined });
  });
});

describe('Escolha', () => {
  type V = import('../src/components/choice/model.ts').ChoiceValue;
  const slide = 'jogo.s2';
  const made = create<V>(base, 'choice', slide, (v) => {
    v.options[0]!.text = 'Ir ao parque';
    v.options[0]!.dest = { kind: 'link', target: { kind: 'slide', slide: 'jogo.s3' } };
    v.options[1]!.text = 'Ficar em casa';
    v.options[1]!.dest = { kind: 'link', target: { kind: 'slide', slide: 'jogo.s4' } };
    v.options.push({
      part: 'option-3',
      text: 'Bônus',
      dest: { kind: 'link', target: { kind: 'slide', slide: 'jogo.s8' } },
    });
    v.options[2]!.enabledWhen = 'Placar >= 3';
    return v;
  });

  it('gera as opções (botões com `ui`, alvos ≥ 66 pt), as escolhas na ordem e o "disponível se"', () => {
    const root = plainObj(made.doc, slide, made.root);
    expect(root.kind).toBe('group');
    expect(marks(root)).toEqual(['choice@1', 'choice@1:option-1', 'choice@1:option-2', 'choice@1:option-3']);
    const parts = [...partsOf(readObject(made.doc, slide, made.root)).values()].map((p) => p as unknown as SceneObject);
    for (const p of parts) {
      expect(p.ui).toBe(true);
      expect(Math.min(p.w, p.h)).toBeGreaterThanOrEqual(66);
    }
    const s = rawSlide(made.doc, slide)!;
    expect(s.choices?.items).toEqual(parts.map((p) => p.id));
    expect(parts[2]?.enabledWhen).toBe('Placar >= 3');
    expect(parts[0]?.on?.click).toEqual([{ do: 'goto', slide: 'jogo.s3' }]);
    expect(root.component?.params).toEqual({ layout: 'list' });
  });

  it('(b) reabrir depois do Ctrl+K num destino e de renomear a variável mostra os valores NOVOS', () => {
    const opt1 = [...partsOf(readObject(made.doc, slide, made.root)).values()][0]!.id;
    let d = check(made.doc, setLink, { slide, ids: [opt1], target: { kind: 'slide', slide: 'jogo.s8' } }).doc;
    d = check(d, renameVariable, { from: 'Placar', to: 'Pontos' }).doc;
    const { value } = reopen<V>(d, slide, made.root);
    expect(value.options[0]?.dest).toEqual({ kind: 'link', target: { kind: 'slide', slide: 'jogo.s8' } });
    expect(value.options[2]?.enabledWhen).toBe('Pontos >= 3');
    okUnchanged(d, slide, made.root);
  });

  it('(g) o texto mudado NO PALCO aparece no formulário; OK sem mexer = 0 diferença', () => {
    const opt2 = plainObj(made.doc, slide, [...partsOf(readObject(made.doc, slide, made.root)).values()][1]!.id);
    const body = structuredClone(opt2.kind === 'shape' ? opt2.text! : null)!;
    body.paragraphs[0]!.runs[0]!.text = 'Dormir';
    const d = check(made.doc, setTextBody, { slide, id: opt2.id, text: body }).doc;
    const { value } = reopen<V>(d, slide, made.root);
    expect(value.options[1]?.text).toBe('Dormir');
    okUnchanged(d, slide, made.root);
  });

  it('tirar a 2ª opção não troca o estilo da 3ª (a parte fica com a opção); mover à mão fica ao mudar o texto', () => {
    const ids = [...partsOf(readObject(made.doc, slide, made.root)).values()].map((p) => p.id);
    let d = check(made.doc, setFill, { slide, ids: [ids[2]!], fill: { type: 'solid', color: '#C00000' } }).doc;
    d = edit<V>(d, slide, made.root, (v) => ({ ...v, options: v.options.filter((_, i) => i !== 1) }));
    const parts = partsOf(readObject(d, slide, made.root));
    expect([...parts.keys()]).toEqual(['option-1', 'option-3']);
    expect((plainObj(d, slide, ids[2]!) as { fill?: unknown }).fill).toEqual({ type: 'solid', color: '#C00000' });
    expect(rawSlide(d, slide)?.choices?.items).toEqual([ids[0], ids[2]]);
    expect(plainObj(d, slide, ids[1]!)).toBeNull();
  });
});

describe('Teclado de senha', () => {
  type V = import('../src/components/keypad/model.ts').KeypadValue;
  const slide = 'jogo.s5';
  const doc0 = withDialogue(base, slide);
  const made = create<V>(doc0, 'keypad', slide, (v) => ({
    ...v,
    password: '1234',
    onSuccess: { kind: 'link', target: { kind: 'slide', slide: 'jogo.s8' } },
  }));

  it('gera teclas 0–9, C e OK (≥ 66 pt), a variável de TEXTO do capítulo, o limpar ao entrar e o slide vira quiosque', () => {
    const root = plainObj(made.doc, slide, made.root);
    const parts = partsOf(readObject(made.doc, slide, made.root));
    for (const k of ['0', '1', '2', '3', '4', '5', '6', '7', '8', '9']) expect(parts.has(`key-${k}`), k).toBe(true);
    for (const p of ['display-bg', 'display', 'clear', 'ok']) expect(parts.has(p), p).toBe(true);
    for (const [name, p] of parts)
      if (name.startsWith('key-') || name === 'ok' || name === 'clear') {
        expect(Math.min(p.w, p.h), name).toBeGreaterThanOrEqual(66);
        expect(p.ui, name).toBe(true);
      }
    const v = made.doc.project.variables.find((x) => x.name === 'Teclado_digitado');
    expect(v).toMatchObject({ type: 'string', scope: 'chapter', chapter: 'jogo', initial: '' });
    expect(rawSlide(made.doc, slide)?.onEnter).toContainEqual({
      do: 'setVar',
      name: 'Teclado_digitado',
      op: 'set',
      value: '""',
    });
    expect(rawSlide(made.doc, slide)?.advance.tapAnywhere).toBeUndefined();
    expect(made.messages.join(' ')).toMatch(/menu/);
    const key1 = (parts.get('key-1') as unknown as SceneObject).on?.click;
    expect(key1).toEqual([
      {
        do: 'setVar',
        name: 'Teclado_digitado',
        op: 'set',
        value: 'Teclado_digitado + "1"',
        when: 'len(Teclado_digitado) < 4',
      },
    ]);
    const ok = (parts.get('ok') as unknown as SceneObject).on?.click?.[0] as Extract<Action, { do: 'if' }>;
    expect(ok.cond).toBe('Teclado_digitado == "1234"');
    expect(ok.then).toEqual([
      { do: 'setVar', name: 'Teclado_digitado', op: 'set', value: '""' },
      { do: 'goto', slide: 'jogo.s8' },
    ]);
    expect(ok.else?.[0]).toMatchObject({ do: 'message', text: 'Senha errada' });
    expect(root.component?.params).toEqual({ digits: 4, mode: 'drawn' });
    okUnchanged(made.doc, slide, made.root);
  });

  it('(c) regenerar de 4 → 6 dígitos mantém a cor mudada à mão na tecla 1', () => {
    const key1 = partsOf(readObject(made.doc, slide, made.root)).get('key-1')!.id;
    let d = check(made.doc, setFill, { slide, ids: [key1], fill: { type: 'solid', color: '#C00000' } }).doc;
    const { value } = reopen<V>(d, slide, made.root);
    expect(value.fill).toBe('#4472C4'); // a cor da MAIORIA, não a da tecla pintada
    d = edit<V>(d, slide, made.root, (v) => ({ ...v, password: '123456', digits: 6 }));
    const parts = partsOf(readObject(d, slide, made.root));
    expect((parts.get('key-1') as unknown as { fill: unknown }).fill).toEqual({ type: 'solid', color: '#C00000' });
    expect((parts.get('key-2') as unknown as { fill: unknown }).fill).toEqual({ type: 'solid', color: '#4472C4' });
    expect((parts.get('key-1') as unknown as SceneObject).on?.click?.[0]?.when).toBe('len(Teclado_digitado) < 6');
    expect(plainObj(d, slide, made.root).component?.params).toEqual({ digits: 6, mode: 'drawn' });
    const re = reopen<V>(d, slide, made.root).value;
    expect(re.password).toBe('123456');
    expect(re.onSuccess).toEqual({ kind: 'link', target: { kind: 'slide', slide: 'jogo.s8' } });
  });

  it('com "•" o visor vira N pontos com `visibleWhen`; o teclado do celular usa o `prompt`', () => {
    let d = edit<V>(made.doc, slide, made.root, (v) => ({ ...v, mask: true }));
    let parts = partsOf(readObject(d, slide, made.root));
    expect(parts.has('display')).toBe(false);
    expect((parts.get('dot-4') as unknown as SceneObject).visibleWhen).toBe('len(Teclado_digitado) >= 4');
    d = edit<V>(d, slide, made.root, (v) => ({ ...v, mode: 'phone' }));
    parts = partsOf(readObject(d, slide, made.root));
    expect([...parts.keys()]).toEqual(['button']);
    const prompt = (parts.get('button') as unknown as SceneObject).on?.click?.[0];
    expect(prompt).toMatchObject({
      do: 'prompt',
      variable: 'Teclado_digitado',
      numeric: true,
      password: true,
      maxLength: 4,
    });
    expect(reopen<V>(d, slide, made.root).value).toMatchObject({ mode: 'phone', mask: true, password: '1234' });
  });

  it('o problema do formulário: senha com o número errado de dígitos, variável que não é texto', () => {
    const d = def('keypad');
    const ctx = ctxOf(base, slide);
    const v = d.create(ctx) as V;
    expect(d.problem!(ctx, { ...v, password: '12' })).toMatch(/4 dígitos/);
    expect(d.problem!(ctx, { ...v, password: '12ab' })).toMatch(/só números/);
    expect(d.problem!(ctx, { ...v, password: '1234', variable: { name: 'Placar', create: false } })).toMatch(/Texto/);
  });
});

describe('Campo de Texto, Contador e Ponto de save', () => {
  it('Campo de Texto novo (variável nova) com itálico/sublinhado no estilo; reabrir = os mesmos valores', () => {
    type V = import('../src/components/textfield/model.ts').TextFieldValue;
    const made = create<V>(base, 'textfield', 'jogo.s2', (v) => ({
      ...v,
      variable: { name: 'Nome', create: true },
      italic: true,
      underline: true,
      onSubmit: { kind: 'link', target: { kind: 'slide', slide: 'jogo.s3' } },
    }));
    const o = plainObj(made.doc, 'jogo.s2', made.root);
    expect(o.kind === 'control' && o.control).toMatchObject({
      type: 'textInput',
      variable: 'Nome',
      style: { italic: true, underline: 'sng' },
      onSubmit: [{ do: 'goto', slide: 'jogo.s3' }],
    });
    expect(Math.min(o.w, o.h)).toBeGreaterThanOrEqual(66);
    expect(marks(o)).toEqual(['textfield@1']);
    okUnchanged(made.doc, 'jogo.s2', made.root);
  });

  it('Contador (pílula) mostra a variável; renomear a variável aparece no formulário', () => {
    type V = import('../src/components/counter/model.ts').CounterValue;
    const made = create<V>(base, 'counter', 'jogo.s2', (v) => ({ ...v, template: '{Placar} pts' }));
    const d = check(made.doc, renameVariable, { from: 'Placar', to: 'Pontos' }).doc;
    const { value } = reopen<V>(d, 'jogo.s2', made.root);
    expect(value.template).toBe('{Pontos} pts');
    expect(value.variable.name).toBe('Pontos');
    okUnchanged(d, 'jogo.s2', made.root);
  });

  it('Ponto de save NO objeto selecionado: só o clique, o `ui` e a marca mudam (a imagem e o lugar ficam)', () => {
    type V = import('../src/components/savepoint/model.ts').SavePointValue;
    const target = 'jogo.s3/2';
    const before = plainObj(base, 'jogo.s3', target);
    const made = create<V>(base, 'savepoint', 'jogo.s3', (v) => ({ ...v, label: 'Parque', checkpoint: true }), [
      target,
    ]);
    expect(made.root).toBe(target);
    const after = plainObj(made.doc, 'jogo.s3', target);
    expect(after.on?.click).toEqual([{ do: 'checkpoint' }, { do: 'save', label: 'Parque' }]);
    const { on: _a, ui: _b, component: _c, ...restAfter } = after;
    const { on: _d, ui: _e, component: _f, ...restBefore } = before;
    expect(restAfter).toEqual(restBefore);
    expect(after.component).toEqual({ type: 'savepoint', version: 1 });
    const { value } = reopen<V>(made.doc, 'jogo.s3', target);
    expect(value).toMatchObject({ mode: 'menu', label: 'Parque', checkpoint: true, button: false });
    okUnchanged(made.doc, 'jogo.s3', target);
    const d = edit<V>(made.doc, 'jogo.s3', target, (v) => ({ ...v, mode: 'quick' }));
    expect(plainObj(d, 'jogo.s3', target).on?.click).toEqual([
      { do: 'checkpoint' },
      { do: 'save', slot: 'quick', label: 'Parque' },
      { do: 'message', text: 'Jogo salvo: Parque', style: 'toast' },
    ]);
  });

  it('Ponto de save sem seleção = botão "Salvar" novo', () => {
    type V = import('../src/components/savepoint/model.ts').SavePointValue;
    const made = create<V>(base, 'savepoint', 'jogo.s2', (v) => ({ ...v, label: 'Lugar A' }));
    const o = plainObj(made.doc, 'jogo.s2', made.root);
    expect(o.kind).toBe('shape');
    expect(o.component).toEqual({ type: 'savepoint', version: 1, params: { button: true } });
    expect(o.ui).toBe(true);
    expect(Math.min(o.w, o.h)).toBeGreaterThanOrEqual(66);
    okUnchanged(made.doc, 'jogo.s2', made.root);
  });
});

describe('Game over / Tentar de novo', () => {
  type V = import('../src/components/gameover/model.ts').GameOverValue;
  const trigger = 'jogo.s2/1';
  const made = create<V>(base, 'gameover', 'jogo.s2', (v) => v, [trigger]);
  const screen = made.slide;

  it('nova tela de derrota: slide oculto `system` depois do atual, o gatilho leva a ela, checkpoint no começo da cena', () => {
    expect(screen).not.toBe('jogo.s2');
    const place = placeOf(made.doc.project, screen)!;
    const section = made.doc.project.chapters[place.ci]!.sections[place.si]!;
    expect(section.slides.indexOf(screen)).toBe(section.slides.indexOf('jogo.s2') + 1);
    expect(section.hidden).toContain(screen);
    const s = rawSlide(made.doc, screen)!;
    expect(s.kind).toBe('system');
    expect(s.hidden).toBe(true);
    const parts = partsOf(readObject(made.doc, screen, made.root));
    expect([...parts.keys()]).toEqual(['title', 'retry', 'menu']);
    expect((parts.get('retry') as unknown as SceneObject).on?.click).toEqual([{ do: 'retry' }]);
    expect((parts.get('menu') as unknown as SceneObject).on?.click).toEqual([{ do: 'menu', menu: 'title' }]);
    expect(plainObj(made.doc, 'jogo.s2', trigger).on?.click?.at(-1)).toEqual({ do: 'gameOver', slide: screen });
    expect(rawSlide(made.doc, 'jogo.s1')?.onEnter).toContainEqual({ do: 'checkpoint' });
    okUnchanged(made.doc, screen, made.root);
  });

  it('(e) UMA tela serve a vários lugares: o 2º gatilho usa a tela que já existe — 0 slide copiado', () => {
    const count = (d: EditorDoc): number => Object.keys(d.slides).length;
    const second = create<V>(made.doc, 'gameover', 'jogo.s3', (v) => ({ ...v, screen: 'existing', existing: screen }), [
      'jogo.s3/2',
    ]);
    expect(count(second.doc)).toBe(count(made.doc));
    expect(second.root).toBe('jogo.s3/2');
    expect(plainObj(second.doc, 'jogo.s3', 'jogo.s3/2').on?.click?.at(-1)).toEqual({ do: 'gameOver', slide: screen });
    expect(reopen<V>(second.doc, 'jogo.s3', 'jogo.s3/2').value).toMatchObject({ screen: 'existing', existing: screen });
    okUnchanged(second.doc, 'jogo.s3', 'jogo.s3/2');
  });

  it('"o último save" troca o botão para Carregar o mais recente; tela nativa no objeto = `gameOver` sem slide', () => {
    const d = edit<V>(made.doc, screen, made.root, (v) => ({ ...v, retryTo: 'save', retryText: 'Carregar' }));
    const retry = partsOf(readObject(d, screen, made.root)).get('retry') as unknown as SceneObject;
    expect(retry.on?.click).toEqual([{ do: 'load', slot: 'latest' }]);
    const native = create<V>(base, 'gameover', 'jogo.s3', (v) => ({ ...v, screen: 'native', retryTo: 'checkpoint' }), [
      'jogo.s3/2',
    ]);
    expect(plainObj(native.doc, 'jogo.s3', 'jogo.s3/2').on?.click?.at(-1)).toEqual({ do: 'gameOver' });
    expect(
      def('gameover').problem!(ctxOf(base, 'jogo.s3'), {
        ...(def('gameover').create(ctxOf(base, 'jogo.s3')) as V),
        screen: 'native',
      }),
    ).toMatch(/Selecione/);
  });
});

describe('Converter em Formas e recusas', () => {
  it('Converter em Formas tira a marca da raiz e das partes; ficam as ações e as escolhas', () => {
    const made = create(base, 'choice', 'jogo.s2', (v) => v);
    const d = check(made.doc, convertComponent, { slide: 'jogo.s2', root: made.root }).doc;
    const o = plainObj(d, 'jogo.s2', made.root);
    expect(marks(o)).toEqual([]);
    expect(o.kind === 'group' && o.children.every((c) => c.ui === true)).toBe(true);
    expect(rawSlide(d, 'jogo.s2')?.choices?.items.length).toBe(2);
    expect(isComponentRoot(readObject(d, 'jogo.s2', made.root))).toBe(false);
  });

  it('recusa sem mudar nada: raiz que sumiu; Converter num objeto comum', () => {
    const made = create(base, 'counter', 'jogo.s2', (v) => v);
    const { value, ctx, def: d } = reopen(made.doc, 'jogo.s2', made.root);
    const args = {
      ...(componentApplyArgs(d, ctx, made.root, value, { ...(value as object), size: 48 }) as ApplyComponentArgs),
    };
    expect(() => runCommand(base, applyComponent, args, cmdCtx())).toThrow(CommandError);
    expect(() => runCommand(base, convertComponent, { slide: 'jogo.s2', root: 'jogo.s2/1' }, cmdCtx())).toThrow(
      /Selecione um componente/,
    );
  });

  it('objeto do AUTOR dentro do grupo (sem marca de parte) fica ao regenerar', () => {
    const made = create(base, 'counter', 'jogo.s2', (v) => v);
    const extra: SceneObject = {
      id: 'jogo.s2/99',
      name: 'Enfeite',
      kind: 'shape',
      x: 0,
      y: 0,
      w: 10,
      h: 10,
      geometry: { preset: 'rect' },
      fill: { type: 'none' },
    };
    const withExtra = produce(made.doc, (d) => {
      const root = (d.slides['jogo.s2'] as Slide).objects.find((o) => o.id === made.root);
      if (root?.kind === 'group') root.children.push(extra);
    });
    type V = import('../src/components/counter/model.ts').CounterValue;
    const d = edit<V>(withExtra, 'jogo.s2', made.root, (v) => ({ ...v, style: 'icon' }));
    const o = plainObj(d, 'jogo.s2', made.root);
    expect(o.kind === 'group' && o.children.map((c) => c.component?.part ?? c.id)).toEqual([
      'background',
      'icon',
      'value',
      'jogo.s2/99',
    ]);
  });
});

describe('projeto importado EM MIGRAÇÃO (regra 7): componente = ESTRUTURAL (pede Concluir migração)', () => {
  const imported = produce(base, (d) => {
    (d.project as EditorDoc['project']).import = {
      profile: 'generic',
      importerVersion: '0.0.0',
      sources: [{ file: 'f.pptx', chapter: 'jogo', bytes: 1 }],
    };
  });
  it('um componente NOVO (objetos novos) e um com SLIDE novo (tela de derrota) são estruturais', () => {
    const counter = create(imported, 'counter', 'jogo.s2', (v) => v);
    expect(migrationDiff(imported, counter.doc).structural.length).toBeGreaterThan(0);
    const screen = create(imported, 'gameover', 'jogo.s2', (v) => v, ['jogo.s2/1']);
    expect(migrationDiff(imported, screen.doc).structural.length).toBeGreaterThan(0);
  });
  it('o Ponto de save NUM objeto que já existe também é estrutural (a marca `component` não é patch — F6_PATCH_KEYS)', () => {
    const sp = create(imported, 'savepoint', 'jogo.s3', (v) => v, ['jogo.s3/2']);
    expect(migrationDiff(imported, sp.doc).structural.length).toBeGreaterThan(0);
  });
});

// ---------------------------------------------------------------------------------------------------------------
// Correção final (verificação independente da L07, 21/10/2026 — local/.cache/w13/L07.verify.json)
// ---------------------------------------------------------------------------------------------------------------

/** Cor do 1º trecho do texto de uma forma. */
const runColor = (o: SceneObject | ReadonlyObject | null | undefined): string | undefined =>
  o?.kind === 'shape' ? o.text?.paragraphs[0]?.runs[0]?.color : undefined;
const partObj = (doc: EditorDoc, slide: SlideId, root: ObjectId, part: string): SceneObject =>
  partsOf(readObject(doc, slide, root)).get(part) as unknown as SceneObject;

/** Grupo comum (do autor, sem marca) com duas formas — como os 151/135/2.621 grupos de topo dos importados. */
function withGroup(doc: EditorDoc, slide: SlideId, click?: Action[]): { doc: EditorDoc; group: ObjectId } {
  const group = `${slide}/90`;
  const out = produce(doc, (d) => {
    const s = d.slides[slide] as Slide;
    const shape = (id: string, x: number): SceneObject => ({
      id,
      name: `Peça ${id}`,
      kind: 'shape',
      x,
      y: 0,
      w: 120,
      h: 80,
      geometry: { preset: 'rect' },
      fill: { type: 'solid', color: '#70AD47' },
    });
    s.objects.push({
      id: group,
      name: 'Grupo 1',
      kind: 'group',
      x: 40,
      y: 40,
      w: 300,
      h: 80,
      ...(click ? { on: { click } } : {}),
      children: [shape(`${slide}/91`, 0), shape(`${slide}/92`, 180)],
    });
  });
  return { doc: out, group };
}

describe('correção final: "Cor do texto" pelo Editar Componente… muda o texto das partes', () => {
  const GOLD = '#FFC000';

  it('Escolha: reabrir › Cor do texto › Ouro › OK → o texto de TODAS as opções fica ouro (1 comando)', () => {
    type V = import('../src/components/choice/model.ts').ChoiceValue;
    const made = create<V>(base, 'choice', 'jogo.s2');
    const d = edit<V>(made.doc, 'jogo.s2', made.root, (v) => ({ ...v, textColor: GOLD }));
    const parts = [...partsOf(readObject(d, 'jogo.s2', made.root)).values()];
    expect(parts.map(runColor)).toEqual([GOLD, GOLD]);
    expect(reopen<V>(d, 'jogo.s2', made.root).value.textColor).toBe(GOLD);
    okUnchanged(d, 'jogo.s2', made.root);
  });

  it('Teclado de senha: reabrir › Cor do texto › Ouro › OK → as teclas, o C e o OK ficam com o texto ouro', () => {
    type V = import('../src/components/keypad/model.ts').KeypadValue;
    const made = create<V>(base, 'keypad', 'jogo.s2', (v) => ({ ...v, password: '1234' }));
    const d = edit<V>(made.doc, 'jogo.s2', made.root, (v) => ({ ...v, textColor: GOLD }));
    for (const p of ['key-1', 'key-0', 'clear', 'ok'])
      expect(runColor(partObj(d, 'jogo.s2', made.root, p)), p).toBe(GOLD);
  });

  it('Game over: "Cor do título" e "Cor do texto dos botões" mudam o título e os botões', () => {
    type V = import('../src/components/gameover/model.ts').GameOverValue;
    const made = create<V>(base, 'gameover', 'jogo.s2', (v) => v, ['jogo.s2/1']);
    const d = edit<V>(made.doc, made.slide, made.root, (v) => ({ ...v, titleColor: GOLD, textColor: '#000000' }));
    expect(runColor(partObj(d, made.slide, made.root, 'title'))).toBe(GOLD);
    expect(runColor(partObj(d, made.slide, made.root, 'retry'))).toBe('#000000');
    expect(runColor(partObj(d, made.slide, made.root, 'menu'))).toBe('#000000');
  });

  it('Ponto de save (botão): "Cor do texto" muda o texto do botão', () => {
    type V = import('../src/components/savepoint/model.ts').SavePointValue;
    const made = create<V>(base, 'savepoint', 'jogo.s3', (v) => ({ ...v, label: 'Lugar B' }));
    const d = edit<V>(made.doc, 'jogo.s3', made.root, (v) => ({ ...v, textColor: GOLD }));
    expect(runColor(plainObj(d, 'jogo.s3', made.root))).toBe(GOLD);
  });

  it('a cor posta À MÃO numa opção fica quando o formulário muda só o TEXTO dela (mescla do texto)', () => {
    type V = import('../src/components/choice/model.ts').ChoiceValue;
    const made = create<V>(base, 'choice', 'jogo.s2');
    const opt2 = partObj(made.doc, 'jogo.s2', made.root, 'option-2');
    const body = structuredClone(opt2.kind === 'shape' ? opt2.text! : null)!;
    body.paragraphs[0]!.runs[0]!.color = '#C00000';
    let d = check(made.doc, setTextBody, { slide: 'jogo.s2', id: opt2.id, text: body }).doc;
    d = edit<V>(d, 'jogo.s2', made.root, (v) => {
      v.options[1]!.text = 'Dormir';
      return v;
    });
    const after = partObj(d, 'jogo.s2', made.root, 'option-2');
    expect(after.kind === 'shape' && after.text?.paragraphs[0]?.runs[0]).toMatchObject({
      text: 'Dormir',
      color: '#C00000',
    });
    expect(runColor(partObj(d, 'jogo.s2', made.root, 'option-1'))).toBe('#FFFFFF');
  });

  it('`mergePatch` do texto: só a cor muda → o texto do palco fica; só o texto muda → a cor da mão fica', () => {
    const body = (text: string, color: string) => ({
      anchor: 'ctr',
      paragraphs: [{ align: 'ctr', runs: [{ text, font: 'Calibri', size: 24, color }] }],
    });
    expect(
      mergePatch(
        { text: body('Dormir', '#C00000') },
        { text: body('Dormir', '#FFFFFF') },
        { text: body('Dormir', GOLD) },
      ),
    ).toEqual({ text: body('Dormir', GOLD) });
    expect(
      mergePatch({ text: body('A', '#C00000') }, { text: body('A', '#FFFFFF') }, { text: body('B', '#FFFFFF') }),
    ).toEqual({ text: body('B', '#C00000') });
    // outro número de linhas: o texto do formulário inteiro (como antes)
    const two = {
      ...body('B', '#FFFFFF'),
      paragraphs: [...body('B', '#FFFFFF').paragraphs, ...body('C', '#FFFFFF').paragraphs],
    };
    expect(mergePatch({ text: body('A', '#C00000') }, { text: body('A', '#FFFFFF') }, { text: two })).toEqual({
      text: two,
    });
  });
});

describe('correção final: Ponto de save e Game over num GRUPO comum selecionado', () => {
  it('Ponto de save no grupo: o grupo vira a raiz (os filhos ficam como estão); reabrir e mudar o modo funciona', () => {
    type V = import('../src/components/savepoint/model.ts').SavePointValue;
    const { doc, group } = withGroup(base, 'jogo.s3');
    const kidsBefore = (plainObj(doc, 'jogo.s3', group) as Extract<SceneObject, { kind: 'group' }>).children;
    const made = create<V>(doc, 'savepoint', 'jogo.s3', (v) => ({ ...v, label: 'Parque' }), [group]);
    expect(made.root).toBe(group);
    const o = plainObj(made.doc, 'jogo.s3', group) as Extract<SceneObject, { kind: 'group' }>;
    expect(o.component).toEqual({ type: 'savepoint', version: 1 });
    expect(o.on?.click).toEqual([{ do: 'save', label: 'Parque' }]);
    expect(o.ui).toBe(true);
    expect(o.children).toEqual(kidsBefore);
    okUnchanged(made.doc, 'jogo.s3', group);
    const d = edit<V>(made.doc, 'jogo.s3', group, (v) => ({ ...v, mode: 'quick' }));
    expect(plainObj(d, 'jogo.s3', group).on?.click?.[0]).toEqual({ do: 'save', slot: 'quick', label: 'Parque' });
    expect((plainObj(d, 'jogo.s3', group) as Extract<SceneObject, { kind: 'group' }>).children).toEqual(kidsBefore);
    const c = check(d, convertComponent, { slide: 'jogo.s3', root: group }).doc;
    expect(plainObj(c, 'jogo.s3', group).component).toBeUndefined();
  });

  it('Game over com a tela pronta do jogo e com uma tela que já existe, num grupo: o grupo ganha o `gameOver`', () => {
    type V = import('../src/components/gameover/model.ts').GameOverValue;
    const { doc, group } = withGroup(base, 'jogo.s3');
    const native = create<V>(doc, 'gameover', 'jogo.s3', (v) => ({ ...v, screen: 'native', retryTo: 'checkpoint' }), [
      group,
    ]);
    expect(plainObj(native.doc, 'jogo.s3', group).on?.click).toEqual([{ do: 'gameOver' }]);
    okUnchanged(native.doc, 'jogo.s3', group);
    const screenDoc = create<V>(base, 'gameover', 'jogo.s2', (v) => v, ['jogo.s2/1']);
    const g2 = withGroup(screenDoc.doc, 'jogo.s3');
    const existing = create<V>(
      g2.doc,
      'gameover',
      'jogo.s3',
      (v) => ({ ...v, screen: 'existing', existing: screenDoc.slide }),
      [g2.group],
    );
    expect(plainObj(existing.doc, 'jogo.s3', g2.group).on?.click).toEqual([{ do: 'gameOver', slide: screenDoc.slide }]);
  });

  it('nenhuma recusa chega ao usuário com "(gerador)"; um gerador com peça sem nome é recusado em pt-BR', () => {
    const bad = {
      slide: 'jogo.s2',
      root: null,
      base: null,
      next: {
        root: {
          id: '#root',
          name: 'X',
          kind: 'group',
          x: 0,
          y: 0,
          w: 10,
          h: 10,
          component: { type: 'x', version: 1 },
          children: [{ id: '#part:a', name: 'a', kind: 'group', x: 0, y: 0, w: 1, h: 1, children: [] }],
        },
      },
    } as unknown as ApplyComponentArgs;
    expect(() => runCommand(base, applyComponent, bad, cmdCtx())).toThrow(/^Não deu para aplicar o componente/);
    expect(() => runCommand(base, applyComponent, bad, cmdCtx())).not.toThrow(/gerador/);
  });
});

describe('correção final: o clique que o objeto já tinha e as escolhas que o slide já tinha', () => {
  it('Ponto de save num objeto que já tem clique: o resto fica, a ida a outro slide sai COM aviso', () => {
    type V = import('../src/components/savepoint/model.ts').SavePointValue;
    const d0 = produce(base, (d) => {
      const o = (d.slides['jogo.s3'] as Slide).objects.find((x) => x.id === 'jogo.s3/2')!;
      o.on = {
        click: [
          { do: 'setVar', name: 'Placar', op: 'add', value: '1' },
          { do: 'goto', slide: 'jogo.s1' },
        ],
      };
    });
    expect(savePointDropsNavigation(ctxOf(d0, 'jogo.s3', ['jogo.s3/2']))).toBe(true);
    expect(savePointDropsNavigation(ctxOf(base, 'jogo.s2', ['jogo.s2/2']))).toBe(false);
    const made = create<V>(d0, 'savepoint', 'jogo.s3', (v) => ({ ...v, label: 'Parque' }), ['jogo.s3/2']);
    expect(plainObj(made.doc, 'jogo.s3', 'jogo.s3/2').on?.click).toEqual([
      { do: 'setVar', name: 'Placar', op: 'add', value: '1' },
      { do: 'save', label: 'Parque' },
    ]);
    expect(made.messages.join(' ')).toMatch(/não leva mais a outro slide/);
    // regenerar não repete o aviso e mantém o setVar
    const d = edit<V>(made.doc, 'jogo.s3', 'jogo.s3/2', (v) => ({ ...v, checkpoint: true }));
    expect(plainObj(d, 'jogo.s3', 'jogo.s3/2').on?.click).toEqual([
      { do: 'setVar', name: 'Placar', op: 'add', value: '1' },
      { do: 'checkpoint' },
      { do: 'save', label: 'Parque' },
    ]);
  });

  it('o objeto que JÁ salvava (save rápido + aviso): o formulário abre com o modo e o nome dele, nada se perde', () => {
    type V = import('../src/components/savepoint/model.ts').SavePointValue;
    const ctx = ctxOf(base, 'jogo.s2', ['jogo.s2/2']);
    const v = def('savepoint').create(ctx) as V;
    expect(v).toMatchObject({ mode: 'quick', label: 'Lugar A', button: false });
    const made = create<V>(base, 'savepoint', 'jogo.s2', (x) => x, ['jogo.s2/2']);
    const click = plainObj(made.doc, 'jogo.s2', 'jogo.s2/2').on?.click ?? [];
    expect(click[0]).toEqual({ do: 'save', slot: 'quick', label: 'Lugar A' });
    expect(click[1]).toMatchObject({ do: 'message', style: 'toast' });
    expect(made.messages.join(' ')).not.toMatch(/não leva mais/);
  });

  it('inserir uma Escolha num slide que JÁ tem escolhas: as de antes continuam no menu (ordem visual)', () => {
    const d0 = check(base, setChoices, { slide: 'jogo.s1', items: ['jogo.s1/1', 'jogo.s1/2'] }).doc;
    const made = create(d0, 'choice', 'jogo.s1');
    const parts = [...partsOf(readObject(made.doc, 'jogo.s1', made.root)).values()].map((p) => p.id);
    const items = rawSlide(made.doc, 'jogo.s1')!.choices!.items;
    expect([...items].sort()).toEqual(['jogo.s1/1', 'jogo.s1/2', ...parts].sort());
    // editar a Escolha (tirar uma opção) não tira as do autor
    type V = import('../src/components/choice/model.ts').ChoiceValue;
    const d = edit<V>(made.doc, 'jogo.s1', made.root, (v) => ({ ...v, options: v.options.slice(0, 1) }));
    expect([...rawSlide(d, 'jogo.s1')!.choices!.items].sort()).toEqual(['jogo.s1/1', 'jogo.s1/2', parts[0]!].sort());
  });

  it('duas Escolhas no mesmo slide: editar uma não tira a outra do menu', () => {
    type V = import('../src/components/choice/model.ts').ChoiceValue;
    const a = create<V>(base, 'choice', 'jogo.s8');
    const b = create<V>(a.doc, 'choice', 'jogo.s8');
    const idsOf = (doc: EditorDoc, root: ObjectId) =>
      [...partsOf(readObject(doc, 'jogo.s8', root)).values()].map((p) => p.id);
    expect(rawSlide(b.doc, 'jogo.s8')!.choices!.items).toHaveLength(4);
    const d = edit<V>(b.doc, 'jogo.s8', b.root, (v) => ({ ...v, wrap: false, options: v.options.slice(0, 1) }));
    expect([...rawSlide(d, 'jogo.s8')!.choices!.items].sort()).toEqual(
      [...idsOf(d, a.root), ...idsOf(d, b.root)].sort(),
    );
  });
});

describe('correção final: a Escolha nova num lugar livre; alvos de toque; nomes das cores', () => {
  const box = (o: { x: number; y: number; w: number; h: number }) => o;
  const cross = (a: ReturnType<typeof box>, b: ReturnType<typeof box>): boolean =>
    a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;

  it('no slide 2 (Aro, Salvar e Voltar no meio) a Escolha não cobre nenhum botão e não avisa', () => {
    const made = create(base, 'choice', 'jogo.s2');
    const root = plainObj(made.doc, 'jogo.s2', made.root);
    const others = rawSlide(made.doc, 'jogo.s2')!.objects.filter((o) => o.id !== made.root);
    for (const o of others) expect(cross(root, o), o.name).toBe(false);
    expect(made.messages.join(' ')).not.toMatch(/por cima/);
  });

  it('num slide sem lugar livre, a Escolha entra embaixo no centro e AVISA o que cobre', () => {
    const full = produce(base, (d) => {
      const s = d.slides['jogo.s7'] as Slide;
      for (const [i, [x, y]] of [
        [0, 0],
        [480, 0],
        [0, 270],
        [480, 270],
      ].entries())
        s.objects.push({
          id: `jogo.s7/${80 + i}`,
          name: `Quadro ${i + 1}`,
          kind: 'shape',
          x: x!,
          y: y!,
          w: 480,
          h: 270,
          geometry: { preset: 'rect' },
          fill: { type: 'solid', color: '#A5A5A5' },
        });
    });
    const made = create(full, 'choice', 'jogo.s7');
    expect(made.messages.join(' ')).toMatch(/A escolha ficou por cima de "Quadro \d" e mais \d objeto/);
  });

  it('66 pt = 44 px no 800 × 360 (palco limitado pela ALTURA: 0,667 px/pt)', () => {
    expect(TOUCH_PX_PER_PT).toBeCloseTo(360 / 540, 6);
    expect(MIN_TARGET_PT * TOUCH_PX_PER_PT).toBeGreaterThanOrEqual(44 - 1e-9);
  });

  it('nome da cor nunca é o hexadecimal cru (o modelo da tela de derrota, uma cor qualquer)', () => {
    expect(colorName('#1E1E1E')).toBe('Quase preto');
    expect(colorName('#FFC000')).toBe('Ouro');
    for (const c of ['#123456', '#8B0000', '#E6E6FA', '#00FF00'] as const) expect(colorName(c), c).not.toMatch(/#/);
    expect(colorName('#8B0000')).toBe('Vermelho escuro');
  });
});

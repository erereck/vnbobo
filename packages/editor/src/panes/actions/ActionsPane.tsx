/**
 * Painel **Configurações de Ação** (dono: E11 → L06 — docs/EDITOR.md §3.5, §11.1, §11.2; PLANO_F6 L06), como a janela
 * do PowerPoint, com as duas abas renomeadas para o toque:
 *
 * - **Ao clicar/tocar** (`on.click`) e **Ao passar o mouse/arrastar o dedo** (`on.hover`, com "no toque: arrastar /
 *   tocar / ignorar" e a zona de início do arrasto): Nenhuma / Hiperlink para (Próximo e Anterior marcados RELATIVOS)
 *   / Ir e voltar / Tocar som / Ação do objeto (mídia) / **Mais ações (lista)** — o editor de lista com o catálogo
 *   inteiro. F6 (L06): abaixo das opções, duas CAIXAS que combinam com a opção sem virar lista — **☑ Mudar variável:
 *   [Somar ▾] [1] em [Placar ▾]** e **☑ Dar item: [▾]** (o seletor de itens, sem aspas). O modo simples reconhece a
 *   lista "[setVar?] [giveItem?] [a ação da opção]"; o resto vai para "Mais ações (lista)".
 * - a caixa **"Recebe o toque mesmo com 'Ao tocar em qualquer lugar'"** (`ui`);
 * - Rótulo de Variável / Campo de Texto (o modelo `{…}` e a variável);
 * - modo **Slide**: Avançar ("Ao tocar em qualquer lugar" — com a pergunta da regra 2 — e, F6, **Avançar após N s
 *   para: [Próximo slide | Slide… | Fazer ações…]**), o que o toque faz, **Ao entrar** / **Ao sair** do slide, F6:
 *   **Mostrar na sequência só quando…**, **Só deixar avançar quando…**, **Regras do Slide**, **Regras do capítulo
 *   que valem aqui** (só leitura) e **Minigame deste slide**; **Escolhas** (ordem visual) e a zona de início do
 *   arrasto;
 * - modo **Capítulo** (F6): as **Regras do Capítulo** (Jogo › Projeto › Regras do Capítulo…).
 *
 * O painel SEGUE a seleção: selecionar outro objeto mostra o modo Objeto dele (sem reabrir). Cada mudança = UM comando
 * (`doc/commands/actions.ts`, `doc/commands/logic.ts`), com as regras do `ui` e do menu.
 */
import {
  Button,
  Checkbox,
  makeStyles,
  MessageBar,
  MessageBarActions,
  MessageBarBody,
  Radio,
  RadioGroup,
  Tab,
  TabList,
  tokens,
} from '@fluentui/react-components';
import {
  type Action,
  type ControlObject,
  type ControlSpec,
  type GiveItemAction,
  type Interactions,
  type ModuleRef,
  type ObjectId,
  type SetVarAction,
  type Slide,
  type SlideId,
  type SoundAction,
  type StartZone,
  type Watch,
  type SlideTimer,
} from '@vnbobo/format';
import { useEffect, useRef, useState } from 'react';
import { useEditor, useEditorEnv } from '../../app/env.tsx';
import { ActionList, templateProblem, type ListUpdate } from '../../actions/ActionList.tsx';
import { actionPhrase, actionUi, MEDIA_OPS } from '../../actions/catalog.ts';
import { exprProblem } from '../../actions/condition.ts';
import { catalogContext } from '../../actions/context.ts';
import { ANY_VARIABLE, preferredVariable, type VariableHistory } from '../../actions/default-variable.ts';
import {
  CheckField,
  FieldRow,
  MultiSelectField,
  NumberField,
  PendingText,
  SelectField,
  SlideField,
  useFieldStyles,
  useObjectOptions,
} from '../../actions/fields.tsx';
import { actionsExt, setActionsExt, type ActionsPaneFocus, type ActionsPaneTab } from '../../actions/view.ts';
import {
  hasClick,
  linkAction,
  linkTargetOfAction,
  setChoices,
  setControl,
  setInteractions,
  setSlideActions,
  setStartZone,
  setUiElement,
  type LinkTarget,
} from '../../doc/commands/actions.ts';
import {
  setAdvanceTarget,
  setChapterRules,
  setSlideConditions,
  setSlideModule,
  setSlideRules,
  type AdvanceTargetArg,
} from '../../doc/commands/logic.ts';
import { clickableWithoutUi, setAdvance } from '../../doc/commands/transition.ts';
import { placeOf, type EditorDoc } from '../../doc/model.ts';
import { loadTables } from '../../io/doc-files.ts';
import { rawSlide, readObject, viewSlide, type ReadonlyObject } from '../../doc/slide-view.ts';
import { ConditionField } from '../../logic/ConditionField.tsx';
import { ItemPicker } from '../../logic/ItemPicker.tsx';
import { itemChoices, itemExpr } from '../../logic/items.ts';
import { scriptOutcomesOf } from '../../logic/macros.ts';
import { logicPhraseContext } from '../../logic/phrases.ts';
import {
  advanceTargetOf,
  advanceTimerOf,
  chapterRulesOf,
  keepAsRules,
  nextSlideCaption,
  slideRules,
} from '../../logic/model.ts';
import { RuleList } from '../../logic/RuleList.tsx';

const useStyles = makeStyles({
  pane: { display: 'flex', flexDirection: 'column', gap: '10px', padding: '8px 10px 16px', minWidth: 0 },
  section: { display: 'flex', flexDirection: 'column', gap: '6px', minWidth: 0 },
  focused: { boxShadow: `-3px 0 0 0 ${tokens.colorBrandStroke1}`, paddingLeft: '4px' },
  title: { fontWeight: tokens.fontWeightSemibold, fontSize: tokens.fontSizeBase300 },
  subtitle: { fontWeight: tokens.fontWeightSemibold },
  hint: { fontSize: tokens.fontSizeBase200, color: tokens.colorNeutralForeground3 },
  modes: { display: 'flex', gap: '4px' },
  options: { display: 'flex', flexDirection: 'column', gap: '2px' },
  indent: { paddingLeft: '28px', display: 'flex', flexDirection: 'column', gap: '4px', minWidth: 0 },
  boxes: { display: 'flex', flexDirection: 'column', gap: '2px', minWidth: 0 },
  boxRow: { display: 'flex', alignItems: 'center', gap: '4px', flexWrap: 'wrap', minWidth: 0 },
  sep: { height: '1px', backgroundColor: tokens.colorNeutralStroke2, margin: '4px 0' },
  name: { fontSize: tokens.fontSizeBase200, color: tokens.colorNeutralForeground2 },
  readOnly: { margin: 0, paddingLeft: '20px', fontSize: tokens.fontSizeBase200 },
  /** As duas abas cabem no painel estreito: a 2ª desce de linha em vez de ser cortada. */
  tabs: { flexWrap: 'wrap' },
});

// ---------------------------------------------------------------------------
// As opções do PowerPoint ↔ a lista de ações
// ---------------------------------------------------------------------------

/** Opção da aba (o rádio do PowerPoint). */
export type SimpleOption = 'none' | 'link' | 'call' | 'sound' | 'media' | 'list';

/**
 * O MODO SIMPLES de uma lista (F6, L06): "[Mudar variável?] [Dar item?] [a ação da opção]" — as caixas e o rádio; o
 * resto (`null`) é "Mais ações (lista)".
 */
export interface SimpleModel {
  readonly setVar: SetVarAction | null;
  readonly giveItem: GiveItemAction | null;
  readonly option: Exclude<SimpleOption, 'list'>;
  /** A ação da opção (a navegação do Hiperlink, o som…); `null` com "Nenhuma". */
  readonly main: Action | null;
}

const plain = (a: Action): boolean => a.when === undefined && a.note === undefined;

/** A opção de UMA ação simples (ou `null` = não é uma opção do rádio). */
function optionOf(a: Action): Exclude<SimpleOption, 'list' | 'none'> | null {
  if (!plain(a)) return null;
  if (a.do === 'call') return 'call';
  if (a.do === 'sound') return 'sound';
  if (a.do === 'media') return 'media';
  return linkTargetOfAction(a) ? 'link' : null;
}

/** A lista no modo simples, ou `null` (vai para "Mais ações (lista)"). */
export function simpleModelOf(list: readonly Action[] | undefined): SimpleModel | null {
  const l = list ?? [];
  let i = 0;
  let setVar: SetVarAction | null = null;
  let giveItem: GiveItemAction | null = null;
  const first = l[i];
  if (first?.do === 'setVar' && plain(first)) {
    setVar = first;
    i++;
  }
  const second = l[i];
  if (second?.do === 'giveItem' && plain(second) && second.max === undefined && second.onFull === undefined) {
    giveItem = second;
    i++;
  }
  const rest = l.slice(i);
  if (rest.length > 1) return null;
  const main = rest[0] ?? null;
  if (!main) return { setVar, giveItem, option: 'none', main: null };
  const option = optionOf(main);
  return option ? { setVar, giveItem, option, main } : null;
}

/** A lista de um modelo simples (na ordem: mudar variável, dar item, a opção — a navegação por último). */
export function simpleList(m: Pick<SimpleModel, 'setVar' | 'giveItem' | 'main'>): Action[] {
  return [...(m.setVar ? [m.setVar] : []), ...(m.giveItem ? [m.giveItem] : []), ...(m.main ? [m.main] : [])];
}

/**
 * W19 (PPTX-07): o rádio escolhido a partir de uma lista que NÃO é simples (a macro importada "Ignorada pelo jogo", o
 * som `a:snd`, a ação externa, várias ações): antes a lista voltava igual e o clique não fazia nada, sem mensagem —
 * justo nos botões que o relatório e o Verificar mandam consertar. Como no PowerPoint, a opção SUBSTITUI a ação: as
 * "Ignoradas pelo jogo" saem (o resto simples — Mudar variável, Dar item — fica); se nem assim a lista for simples, ela
 * inteira vira a opção. `dropped` = o que saiu (a barra diz; Ctrl+Z desfaz). `main` `null` = "Nenhuma".
 */
export function replaceWithOption(list: readonly Action[], main: Action | null): { list: Action[]; dropped: Action[] } {
  const m = simpleModelOf(list);
  if (m) return { list: simpleList({ ...m, main }), dropped: [] };
  const kept = list.filter((a) => a.do !== 'unsupported');
  const m2 = simpleModelOf(kept);
  if (m2) return { list: simpleList({ ...m2, main }), dropped: list.filter((a) => a.do === 'unsupported') };
  return { list: simpleList({ setVar: null, giveItem: null, main }), dropped: [...list] };
}

/** Qual opção uma lista mostra: o rádio do modo simples; o resto é "Mais ações (lista)". */
export function simpleOptionOf(list: readonly Action[] | undefined): SimpleOption {
  return simpleModelOf(list)?.option ?? 'list';
}

/** Hiperlink para: (os destinos da Ação; "Slide…" abre o seletor). */
const LINK_OPTIONS = [
  { value: 'next', label: 'Próximo slide (relativo)' },
  { value: 'prev', label: 'Slide anterior (relativo)' },
  { value: 'first', label: 'Primeiro slide' },
  { value: 'last', label: 'Último slide' },
  { value: 'lastViewed', label: 'Último slide exibido' },
  { value: 'endShow', label: 'Finalizar apresentação' },
  { value: 'slide', label: 'Slide…' },
] as const;

const HOVER_TOUCH = [
  { value: 'drag', label: 'arrastar o dedo por cima (padrão)' },
  { value: 'tap', label: 'tocar' },
  { value: 'none', label: 'ignorar' },
];

/**
 * "Tocar som:" troca SÓ o som (`null` = nenhum) e/ou o "Parar outros sons" da ação única: as outras
 * chaves (volume) ficam. Sem som, a ação só faz sentido parando os outros (`stopAll`). A lista que
 * não é mais um som só (mudou por fora) volta igual.
 */
export function editSound(list: readonly Action[], change: { asset?: string | null; stopAll?: boolean }): Action[] {
  const cur = list[0];
  if (list.length !== 1 || cur?.do !== 'sound') return [...list];
  const next: SoundAction = { ...cur };
  if (change.asset !== undefined) {
    if (change.asset) next.asset = change.asset;
    else delete next.asset;
  }
  if ((change.stopAll ?? cur.stopAll === true) || !next.asset) next.stopAll = true;
  else delete next.stopAll;
  return [next];
}

/** A ação inicial ao escolher uma opção (`undefined` = não dá agora; `null` = nenhuma). */
function mainForOption(opt: Exclude<SimpleOption, 'list'>, doc: EditorDoc, slide: SlideId): Action | null | undefined {
  const ctx = catalogContext(doc, slide);
  switch (opt) {
    case 'none':
      return null;
    case 'link':
      return { do: 'next' };
    case 'call':
      return ctx.defaultSlide ? { do: 'call', slide: ctx.defaultSlide } : undefined;
    case 'sound':
      return actionUi('sound').create(ctx);
    case 'media':
      return actionUi('media').unavailable(ctx) ? undefined : actionUi('media').create(ctx);
  }
}

// ---------------------------------------------------------------------------
// As caixas do modo simples (F6, L06): Mudar variável / Dar item
// ---------------------------------------------------------------------------

type VarOp = 'add' | 'sub' | 'set';
const VAR_OPS = [
  { value: 'add', label: 'Somar' },
  { value: 'sub', label: 'Subtrair' },
  { value: 'set', label: 'Definir como' },
];

/** O que a caixa mostra de um `setVar` ("Subtrair 2" = somar −2). */
export function varBoxOf(a: SetVarAction): { op: VarOp; value: string } {
  if (a.op === 'set') return { op: 'set', value: a.value };
  const neg = /^-\s*(\d+(?:\.\d+)?)$/.exec(a.value.trim());
  return neg ? { op: 'sub', value: neg[1] as string } : { op: 'add', value: a.value };
}

/** O `setVar` da caixa. */
export function setVarOf(name: string, op: VarOp, value: string): SetVarAction {
  const v = value.trim();
  if (op === 'set') return { do: 'setVar', name, op: 'set', value: v };
  if (op === 'sub') return { do: 'setVar', name, op: 'add', value: /^\d+(?:\.\d+)?$/.test(v) ? `-${v}` : `-(${v})` };
  return { do: 'setVar', name, op: 'add', value: v };
}

/**
 * O "Mudar variável" padrão: Somar 1 na variável numérica PADRÃO (L11 — `actions/default-variable.ts`: a mais recente
 * na `history`, senão a mais usada, senão a criada por último; antes era a 1ª numérica e, com [Vida, Placar], o aro
 * somava em Vida) — sem numérica, Definir a padrão de qualquer tipo.
 */
export function defaultSetVar(doc: EditorDoc, history?: VariableHistory | null): SetVarAction | null {
  const v = preferredVariable(doc, ['number'], history) ?? preferredVariable(doc, ANY_VARIABLE, history);
  if (!v) return null;
  if (v.type === 'number') return { do: 'setVar', name: v.name, op: 'add', value: '1' };
  return {
    do: 'setVar',
    name: v.name,
    op: 'set',
    value: v.type === 'boolean' ? 'true' : v.type === 'list' ? '[]' : '""',
  };
}

/** O "Dar item" padrão: o 1º item da lista PADRÃO (a mais recente na `history` — L11). */
export function defaultGiveItem(doc: EditorDoc, history?: VariableHistory | null): GiveItemAction | null {
  const list = preferredVariable(doc, ['list'], history);
  if (!list) return null;
  const first = itemChoices(doc, list.name).items[0]?.key ?? 'item';
  return { do: 'giveItem', list: list.name, item: itemExpr(first) };
}

function SimpleBoxes(props: {
  doc: EditorDoc;
  tab: ActionsPaneTab;
  model: SimpleModel;
  onModel(fn: (m: SimpleModel) => SimpleModel, coalesceKey?: string): void;
}) {
  const env = useEditorEnv();
  const styles = useStyles();
  const fs = useFieldStyles();
  const vars = props.doc.project.variables;
  const lists = vars.filter((v) => v.type === 'list');
  // as tabelas de itens das listas (sob demanda): o "Dar item" nasce com o 1º item de verdade
  const missing = lists.flatMap((v) => (v.itemTable && props.doc.data[v.itemTable] === undefined ? [v.itemTable] : []));
  const missingKey = missing.join('|');
  useEffect(() => {
    if (missingKey) void loadTables(env.store, missingKey.split('|'));
  }, [missingKey, env]);
  const sv = props.model.setVar;
  const gi = props.model.giveItem;
  const box = sv ? varBoxOf(sv) : null;
  return (
    <div className={styles.boxes} data-actions-boxes={props.tab}>
      <div className={styles.boxRow}>
        <Checkbox
          checked={!!sv}
          disabled={!vars.length}
          label="Mudar variável:"
          data-field={`${props.tab}.setVar`}
          onChange={(_, d) =>
            props.onModel((m) => ({
              ...m,
              setVar: d.checked === true ? defaultSetVar(props.doc, env.store.getState().history) : null,
            }))
          }
        />
        {sv && box ? (
          <>
            <SelectField
              label="Mudar variável: operação"
              fieldKey={`${props.tab}.setVar.op`}
              value={box.op}
              options={VAR_OPS}
              onChange={(op) =>
                props.onModel((m) =>
                  m.setVar ? { ...m, setVar: setVarOf(m.setVar.name, op as VarOp, varBoxOf(m.setVar).value) } : m,
                )
              }
            />
            <PendingText
              label="Mudar variável: valor"
              fieldKey={`${props.tab}.setVar.value`}
              value={box.value}
              width={64}
              selectOnFocus
              validate={(t) => exprProblem(t, vars)}
              onCommit={(t, k) =>
                props.onModel(
                  (m) => (m.setVar ? { ...m, setVar: setVarOf(m.setVar.name, varBoxOf(m.setVar).op, t) } : m),
                  k,
                )
              }
            />
            <span className={fs.hint}>{box.op === 'set' ? 'em' : box.op === 'sub' ? 'de' : 'em'}</span>
            <SelectField
              label="Mudar variável: variável"
              fieldKey={`${props.tab}.setVar.name`}
              value={sv.name}
              options={vars.map((v) => ({ value: v.name, label: v.name }))}
              onChange={(name) =>
                props.onModel((m) =>
                  m.setVar ? { ...m, setVar: setVarOf(name, varBoxOf(m.setVar).op, varBoxOf(m.setVar).value) } : m,
                )
              }
            />
          </>
        ) : null}
        {!vars.length ? <span className={fs.hint}>(crie uma variável em Jogo › Variáveis)</span> : null}
      </div>
      <div className={styles.boxRow}>
        <Checkbox
          checked={!!gi}
          disabled={!lists.length}
          label="Dar item:"
          data-field={`${props.tab}.giveItem`}
          onChange={(_, d) =>
            props.onModel((m) => ({
              ...m,
              giveItem: d.checked === true ? defaultGiveItem(props.doc, env.store.getState().history) : null,
            }))
          }
        />
        {gi ? (
          <>
            {lists.length > 1 ? (
              <SelectField
                label="Dar item: lista"
                fieldKey={`${props.tab}.giveItem.list`}
                value={gi.list}
                options={lists.map((v) => ({ value: v.name, label: v.name }))}
                onChange={(list) =>
                  props.onModel((m) => (m.giveItem ? { ...m, giveItem: { ...m.giveItem, list } } : m))
                }
              />
            ) : null}
            <ItemPicker
              doc={props.doc}
              list={gi.list}
              value={gi.item}
              label="Dar item: item"
              fieldKey={`${props.tab}.giveItem.item`}
              onChange={(item, k) =>
                props.onModel((m) => (m.giveItem ? { ...m, giveItem: { ...m.giveItem, item } } : m), k)
              }
            />
          </>
        ) : null}
        {!lists.length ? <span className={fs.hint}>(crie uma variável Lista — a mochila)</span> : null}
      </div>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Uma aba (clique ou hover) de um objeto
// ---------------------------------------------------------------------------

function InteractionTab(props: {
  doc: EditorDoc;
  slide: SlideId;
  object: ReadonlyObject;
  tab: ActionsPaneTab;
  developer: boolean;
}) {
  const env = useEditorEnv();
  const styles = useStyles();
  const fs = useFieldStyles();
  const on = props.object.on as Interactions | undefined;
  const list = (props.tab === 'click' ? on?.click : on?.hover) ?? [];
  const [forceList, setForceList] = useState(false);
  const model = forceList ? null : simpleModelOf(list);
  const option: SimpleOption = model?.option ?? 'list';
  const id = props.object.id;
  const label = props.tab === 'click' ? 'Ao clicar/tocar' : 'Ao passar o mouse/arrastar o dedo';
  /** Lista ATUAL do documento (a interface pode estar um passo atrás). */
  const update = (u: ListUpdate, coalesceKey?: string): void => {
    const st = env.store.getState();
    const o = st.doc ? readObject(st.doc, props.slide, id) : null;
    if (!o) return;
    const cur = (o.on as Interactions | undefined)?.[props.tab] ?? [];
    const next = u([...cur]);
    st.dispatch(
      setInteractions,
      { slide: props.slide, id, [props.tab]: next, label: `Configurações de Ação (${label})` },
      coalesceKey ? { coalesceKey: `${coalesceKey}:${id}` } : undefined,
    );
  };
  /** Muda o modelo simples ATUAL (a lista que não é mais simples volta igual). */
  const updateModel = (fn: (m: SimpleModel) => SimpleModel, coalesceKey?: string): void =>
    update((l) => {
      const m = simpleModelOf(l);
      return m ? simpleList(fn(m)) : l;
    }, coalesceKey);
  const choose = (opt: SimpleOption): void => {
    setForceList(opt === 'list');
    if (opt === option || opt === 'list') return;
    const main = mainForOption(opt, props.doc, props.slide);
    if (main === undefined) {
      env.store.getState().notify('warning', 'Este slide não tem áudio nem vídeo (Inserir › Áudio).');
      return;
    }
    // W19 (PPTX-07): a opção SUBSTITUI a lista que não é simples (a macro "Ignorada pelo jogo" saía só pela lixeira)
    let dropped: Action[] = [];
    update((l) => {
      const r = replaceWithOption(l, main);
      dropped = r.dropped;
      return r.list;
    });
    if (dropped.length) {
      const phrases = logicPhraseContext(props.doc, props.slide);
      const what =
        dropped.length === 1
          ? `"${actionPhrase(dropped[0] as Action, phrases)}"`
          : `${dropped.length} ações (${dropped.map((x) => `"${actionPhrase(x, phrases)}"`).join(', ')})`;
      env.store.getState().notify('info', `Saiu da lista: ${what} — Ctrl+Z desfaz.`);
    }
  };
  const a = model?.main ?? null;
  const target = a ? linkTargetOfAction(a) : null;
  const setTarget = (t: LinkTarget): void => updateModel((m) => ({ ...m, main: linkAction(t) }));
  const setMain = (fn: (main: Action) => Action): void => updateModel((m) => (m.main ? { ...m, main: fn(m.main) } : m));
  const linkValue = target ? (target.kind === 'slide' ? 'slide' : target.kind) : null;
  const zone = viewSlide(props.doc, props.slide)?.touch?.startZone;
  const objOptions = useObjectOptions(props.doc, props.slide, () => true);
  return (
    <div className={styles.section} data-actions-tab={props.tab}>
      <RadioGroup
        className={styles.options}
        value={option}
        aria-label={label}
        onChange={(_, d) => choose(d.value as SimpleOption)}
      >
        <Radio value="none" label="Nenhuma" />
        <Radio value="link" label="Hiperlink para:" />
        {option === 'link' && a ? (
          <div className={styles.indent}>
            <SelectField
              label="Hiperlink para"
              fieldKey={`${props.tab}.link`}
              value={linkValue}
              options={LINK_OPTIONS}
              onChange={(v) => {
                if (v === 'slide') {
                  const ctx = catalogContext(props.doc, props.slide);
                  if (ctx.defaultSlide) setTarget({ kind: 'slide', slide: ctx.defaultSlide });
                } else setTarget({ kind: v as Exclude<LinkTarget['kind'], 'slide' | 'call'> });
              }}
            />
            {target?.kind === 'slide' ? (
              <SlideField
                doc={props.doc}
                label="Slide de destino"
                fieldKey={`${props.tab}.slide`}
                value={target.slide}
                onChange={(slide) => setTarget({ kind: 'slide', slide })}
              />
            ) : null}
            {target?.kind === 'next' || target?.kind === 'prev' ? (
              <span className={styles.hint}>
                Relativo: muda se você inserir ou mover slides. Para voltar ao hub use "Último slide exibido" ou
                "Slide…".
              </span>
            ) : null}
          </div>
        ) : null}
        <Radio value="call" label="Ir e voltar (conversar e voltar para cá):" />
        {option === 'call' && a?.do === 'call' ? (
          <div className={styles.indent}>
            <SlideField
              doc={props.doc}
              label="Ir e voltar: slide"
              fieldKey={`${props.tab}.call`}
              value={a.slide}
              onChange={(slide) => setMain(() => ({ do: 'call', slide }))}
            />
            <span className={styles.hint}>No fim da conversa, use a ação "Voltar (fim do Ir e voltar)".</span>
          </div>
        ) : null}
        <Radio value="sound" label="Tocar som:" />
        {option === 'sound' && a?.do === 'sound' ? (
          <div className={styles.indent}>
            <SelectField
              label="Som"
              fieldKey={`${props.tab}.sound`}
              value={a.asset ?? ''}
              options={[
                { value: '', label: '(nenhum)' },
                ...Object.entries(props.doc.project.assets)
                  .filter(([, e]) => e.kind === 'audio')
                  .map(([aid, e]) => ({ value: aid, label: e.originalName })),
              ]}
              onChange={(v) => setMain((m) => editSound([m], { asset: v || null })[0] as Action)}
            />
            <CheckField
              label="Parar outros sons"
              fieldKey={`${props.tab}.stopAll`}
              checked={a.stopAll === true}
              onChange={(b) => setMain((m) => editSound([m], { stopAll: b })[0] as Action)}
            />
          </div>
        ) : null}
        <Radio value="media" label="Ação do objeto (mídia):" />
        {option === 'media' && a?.do === 'media' ? (
          <div className={styles.indent}>
            <SelectField
              label="Mídia"
              fieldKey={`${props.tab}.media`}
              value={a.target}
              options={catalogContext(props.doc, props.slide).mediaObjects.map((m) => ({
                value: m,
                label: readObject(props.doc, props.slide, m)?.name ?? m,
              }))}
              onChange={(v) => setMain((m) => ({ ...m, target: v }) as Action)}
            />
            <SelectField
              label="Ação da mídia"
              fieldKey={`${props.tab}.mediaOp`}
              value={a.op}
              options={MEDIA_OPS}
              onChange={(v) => setMain((m) => ({ ...m, op: v }) as Action)}
            />
          </div>
        ) : null}
        <Radio value="list" label="Mais ações (lista)" />
      </RadioGroup>
      {model ? <SimpleBoxes doc={props.doc} tab={props.tab} model={model} onModel={updateModel} /> : null}
      {option === 'list' ? (
        <ActionList
          doc={props.doc}
          slide={props.slide}
          list={list}
          label={label}
          path={props.tab}
          developer={props.developer}
          onChange={update}
        />
      ) : null}
      {props.tab === 'hover' ? (
        <div className={styles.section}>
          <FieldRow
            label="No toque:"
            hint="No celular não há mouse: o hover acontece ao arrastar o dedo (labirintos), ao tocar, ou nunca."
          >
            <SelectField
              label="No toque"
              fieldKey="hover.touch"
              value={on?.hoverTouch ?? 'drag'}
              options={HOVER_TOUCH}
              onChange={(v) =>
                env.store
                  .getState()
                  .dispatch(setInteractions, { slide: props.slide, id, hoverTouch: v as Interactions['hoverTouch'] })
              }
            />
          </FieldRow>
          <FieldRow
            label="Começar o arrasto em:"
            hint="Zona de início do slide: o arrasto de hover só vale se começar nela (como pegar o avatar no início do labirinto)."
          >
            <MultiSelectField
              label="Zona de início do arrasto"
              fieldKey="hover.startZone"
              values={typeof zone === 'string' ? [zone] : Array.isArray(zone) ? zone : []}
              options={objOptions}
              placeholder={zone && typeof zone === 'object' && !Array.isArray(zone) ? 'Um retângulo' : 'Qualquer lugar'}
              onChange={(vs) =>
                env.store.getState().dispatch(setStartZone, { slide: props.slide, zone: vs.length ? vs : null })
              }
            />
          </FieldRow>
        </div>
      ) : null}
      <span className={fs.hint} />
    </div>
  );
}

// ---------------------------------------------------------------------------
// Rótulo de Variável / Campo de Texto
// ---------------------------------------------------------------------------

function ControlSection({ doc, slide, object }: { doc: EditorDoc; slide: SlideId; object: ControlObject }) {
  const env = useEditorEnv();
  const styles = useStyles();
  const c = object.control;
  const set = (control: ControlSpec, coalesceKey?: string): void =>
    void env.store
      .getState()
      .dispatch(setControl, { slide, id: object.id, control }, coalesceKey ? { coalesceKey } : undefined);
  const vars = doc.project.variables.map((v) => ({ value: v.name, label: v.name }));
  // F6 (L00): a Barra (`control meter`) tem formulário próprio (componente da L08); aqui só Rótulo e Campo de Texto
  if (c.type === 'meter') return null;
  return (
    <div className={styles.section} data-actions-control={c.type}>
      <span className={styles.subtitle}>{c.type === 'label' ? 'Rótulo de Variável' : 'Campo de Texto'}</span>
      {c.type === 'label' ? (
        <FieldRow
          label="Texto"
          hint="{Nome} mostra o valor da variável e acompanha as mudanças no jogo. Fonte, tamanho e cor: Página Inicial › Fonte."
        >
          <PendingText
            label="Texto do rótulo"
            fieldKey="control.text"
            value={c.text}
            validate={(t) => (t.trim() ? templateProblem(t, doc) : 'Escreva o texto do rótulo.')}
            onCommit={(t, k) => set({ ...c, text: t }, `${k}:${object.id}`)}
          />
        </FieldRow>
      ) : (
        <>
          <FieldRow label="Guardar em">
            <SelectField
              label="Variável do campo"
              fieldKey="control.variable"
              value={c.variable}
              options={vars}
              onChange={(v) => set({ ...c, variable: v })}
            />
          </FieldRow>
          <FieldRow label="Dica no campo">
            <PendingText
              label="Dica no campo"
              fieldKey="control.placeholder"
              value={c.placeholder ?? ''}
              onCommit={(t, k) => {
                const next = { ...c };
                if (t.trim()) next.placeholder = t;
                else delete next.placeholder;
                set(next, `${k}:${object.id}`);
              }}
            />
          </FieldRow>
          <FieldRow label="Máximo de letras">
            <NumberField
              label="Máximo de letras"
              fieldKey="control.maxLength"
              kind="int"
              value={c.maxLength}
              onChange={(n) => set({ ...c, maxLength: n })}
            />
          </FieldRow>
          <CheckField
            label="Só números"
            fieldKey="control.numeric"
            checked={c.numeric === true}
            onChange={(b) => {
              const next = { ...c };
              if (b) next.numeric = true;
              else delete next.numeric;
              set(next);
            }}
          />
          <CheckField
            label="Esconder o que digita (senha)"
            fieldKey="control.password"
            checked={c.password === true}
            onChange={(b) => {
              const next = { ...c };
              if (b) next.password = true;
              else delete next.password;
              set(next);
            }}
          />
        </>
      )}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Modo objeto
// ---------------------------------------------------------------------------

function ObjectMode(props: { doc: EditorDoc; slide: SlideId; object: ReadonlyObject; developer: boolean }) {
  const env = useEditorEnv();
  const styles = useStyles();
  const tab = useEditor((s) => actionsExt(s.view).tab);
  const slide = viewSlide(props.doc, props.slide) as Slide;
  const o = props.object;
  return (
    <div className={styles.section} data-actions-object={o.id}>
      <span className={styles.name}>
        {o.name || o.id} — {kindName(o.kind)}
      </span>
      <TabList
        className={styles.tabs}
        size="small"
        selectedValue={tab}
        onTabSelect={(_, d) => setActionsExt(env.store, { tab: d.value as ActionsPaneTab })}
        aria-label="Configurações de Ação"
      >
        <Tab value="click" data-actions-tab-button="click">
          Ao clicar/tocar
        </Tab>
        <Tab value="hover" data-actions-tab-button="hover">
          Ao passar o mouse/arrastar o dedo
        </Tab>
      </TabList>
      <InteractionTab
        key={`${o.id}:${tab}`}
        doc={props.doc}
        slide={props.slide}
        object={o}
        tab={tab}
        developer={props.developer}
      />
      <div className={styles.sep} />
      <Checkbox
        checked={o.ui === true}
        data-field="object.ui"
        label="Recebe o toque mesmo com 'Ao tocar em qualquer lugar'"
        onChange={(_, d) =>
          env.store.getState().dispatch(setUiElement, { slide: props.slide, ids: [o.id], ui: d.checked === true })
        }
      />
      <span className={styles.hint}>
        {slide.advance.tapAnywhere
          ? hasClick(o) && o.ui !== true
            ? 'ATENÇÃO: este slide avança ao tocar em qualquer lugar e este objeto não recebe o toque — o clique dele nunca acontece.'
            : 'Este slide avança ao tocar em qualquer lugar: só objetos marcados recebem o toque.'
          : 'Só faz diferença em slides "Ao tocar em qualquer lugar" (falas).'}
      </span>
      {o.kind === 'control' ? (
        <>
          <div className={styles.sep} />
          <ControlSection doc={props.doc} slide={props.slide} object={o as unknown as ControlObject} />
        </>
      ) : null}
    </div>
  );
}

function kindName(kind: string): string {
  return (
    (
      {
        shape: 'forma',
        image: 'imagem',
        group: 'grupo',
        media: 'mídia',
        control: 'controle',
        hotspot: 'área de toque',
      } as Record<string, string>
    )[kind] ?? kind
  );
}

// ---------------------------------------------------------------------------
// Modo slide — F6: "Avançar após N s para:"
// ---------------------------------------------------------------------------

/** Ms padrão de um "Avançar após" novo (o QTE do JANTAR é de 2 s). */
const DEFAULT_ADVANCE_MS = 2000;

function AdvanceAfter(props: { doc: EditorDoc; slide: SlideId; developer: boolean }) {
  const env = useEditorEnv();
  const styles = useStyles();
  const fs = useFieldStyles();
  const raw = rawSlide(props.doc, props.slide) as Slide;
  const target = advanceTargetOf(raw);
  const ms = target.kind === 'none' ? undefined : target.ms;
  const dispatch = (t: AdvanceTargetArg, k?: string): void =>
    void env.store
      .getState()
      .dispatch(
        setAdvanceTarget,
        { slide: props.slide, target: t },
        k ? { coalesceKey: `${k}:${props.slide}` } : undefined,
      );
  const withMs = (n: number): AdvanceTargetArg => {
    switch (target.kind) {
      case 'none':
      case 'next':
        return { kind: 'next', ms: n };
      case 'slide':
        return { kind: 'slide', ms: n, slide: target.slide };
      case 'actions':
        return { kind: 'actions', ms: n, actions: target.actions };
    }
  };
  const next = nextSlideCaption(props.doc, props.slide);
  const options = [
    { value: 'next', label: next },
    { value: 'slide', label: 'Slide…' },
    { value: 'actions', label: 'Fazer ações…' },
  ];
  const choose = (v: string): void => {
    const t = ms ?? DEFAULT_ADVANCE_MS;
    if (v === 'next') dispatch({ kind: 'next', ms: t });
    else if (v === 'slide') {
      const to = target.kind === 'slide' ? target.slide : catalogContext(props.doc, props.slide).defaultSlide;
      if (to) dispatch({ kind: 'slide', ms: t, slide: to });
    } else {
      const actions = target.kind === 'slide' ? [{ do: 'goto', slide: target.slide } as Action] : [];
      dispatch({ kind: 'actions', ms: t, actions: target.kind === 'actions' ? target.actions : actions });
    }
  };
  return (
    <div className={styles.section} data-advance-after={target.kind}>
      <div className={styles.boxRow}>
        <span className={fs.label}>Avançar após</span>
        <NumberField
          label="Avançar após (segundos)"
          fieldKey="slide.advanceAfter.ms"
          kind="ms"
          value={ms}
          onChange={(n) => {
            // 0 s: "Próximo slide" avança logo; um temporizador (Slide…/Fazer ações…) precisa de mais de 0 s
            if (n > 0 || target.kind === 'none' || target.kind === 'next') dispatch(withMs(n));
            else
              env.store
                .getState()
                .notify('warning', 'O tempo para ir a um slide ou fazer ações precisa ser maior que 0 s.');
          }}
        />
        <span className={fs.hint}>para:</span>
        <SelectField
          label="Avançar após: para"
          fieldKey="slide.advanceAfter.target"
          value={target.kind === 'none' ? null : target.kind}
          options={options}
          placeholder="(só pelo toque/botões)"
          onChange={choose}
        />
        {target.kind !== 'none' ? (
          <Button size="small" onClick={() => dispatch({ kind: 'none' })}>
            Sem tempo
          </Button>
        ) : null}
      </div>
      {target.kind === 'slide' ? (
        <div className={styles.indent}>
          <SlideField
            doc={props.doc}
            label="Avançar após: slide"
            fieldKey="slide.advanceAfter.slide"
            value={target.slide}
            onChange={(slide) => dispatch({ kind: 'slide', ms: target.ms, slide })}
          />
        </div>
      ) : null}
      {target.kind === 'actions' ? (
        <div className={styles.indent}>
          <ActionList
            doc={props.doc}
            slide={props.slide}
            list={target.actions}
            label="Avançar após: ações"
            path="advanceTimer"
            developer={props.developer}
            onChange={(u, k) => {
              const cur = advanceTargetOf(rawSlide(env.store.getState().doc, props.slide));
              if (cur.kind !== 'actions') return;
              dispatch({ kind: 'actions', ms: cur.ms, actions: u([...cur.actions]) }, k);
            }}
          />
        </div>
      ) : null}
      <span className={styles.hint}>
        Para o tempo de um desafio (QTE) use "Slide…" — o jogo vai direto para a tela de falha.
      </span>
      {target.kind === 'next' && raw?.timers?.length ? (
        <span className={styles.hint} data-testid="advance-after-also-rules">
          Este slide também tem temporizador nas Regras do Slide (abaixo): os dois valem — o que navegar primeiro vence.
        </span>
      ) : null}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Modo slide — F6: Minigame deste slide
// ---------------------------------------------------------------------------

/** A sublista de um resultado: "Ir para: [slide]" no caso comum, a lista inteira no resto. */
function OutcomeEditor(props: {
  doc: EditorDoc;
  slide: SlideId;
  label: string;
  path: string;
  list: readonly Action[];
  developer: boolean;
  onChange(update: ListUpdate, coalesceKey?: string): void;
}) {
  const fs = useFieldStyles();
  const [more, setMore] = useState(false);
  const only = props.list.length === 1 ? props.list[0] : undefined;
  const simple = !more && (props.list.length === 0 || (only?.do === 'goto' && plain(only)));
  if (simple)
    return (
      <div className={fs.row} data-outcome={props.path}>
        <span className={fs.label}>{props.label}</span>
        <SlideField
          doc={props.doc}
          label={`${props.label}: ir para`}
          fieldKey={`${props.path}.goto`}
          value={only?.do === 'goto' ? only.slide : null}
          placeholder="Ir para o slide…"
          onChange={(slide) => props.onChange(() => [{ do: 'goto', slide }])}
        />
        <Button size="small" appearance="subtle" onClick={() => setMore(true)}>
          Mais ações…
        </Button>
      </div>
    );
  return (
    <div className={fs.col} data-outcome={props.path}>
      <span className={fs.label}>{props.label}</span>
      <ActionList
        doc={props.doc}
        slide={props.slide}
        list={props.list}
        label={props.label}
        path={props.path}
        developer={props.developer}
        depth={1}
        onChange={props.onChange}
      />
    </div>
  );
}

function ModuleSection(props: { doc: EditorDoc; slide: SlideId; developer: boolean }) {
  const env = useEditorEnv();
  const styles = useStyles();
  const fs = useFieldStyles();
  const raw = rawSlide(props.doc, props.slide) as Slide;
  const m = raw.module ?? null;
  const mods = props.doc.project.modules ?? [];
  const dispatch = (next: ModuleRef | null, k?: string): void =>
    void env.store
      .getState()
      .dispatch(
        setSlideModule,
        { slide: props.slide, module: next },
        k ? { coalesceKey: `${k}:${props.slide}` } : undefined,
      );
  /** Muda o `ModuleRef` ATUAL do documento. */
  const update = (fn: (m: ModuleRef) => ModuleRef, k?: string): void => {
    const cur = rawSlide(env.store.getState().doc, props.slide)?.module;
    if (cur) dispatch(fn(cur), k);
  };
  const listOf = (key: 'onWin' | 'onLose') => (u: ListUpdate, k?: string) =>
    update((x) => ({ ...x, [key]: u([...(x[key] ?? [])]) }), k);
  const known = m ? scriptOutcomesOf(props.doc, m.module) : [];
  const outcomes = m ? Object.keys(m.outcomes ?? {}) : [];
  const offer = known.filter((n) => !outcomes.includes(n));
  return (
    <div className={styles.section}>
      <div className={fs.row}>
        <span className={fs.label}>Minigame</span>
        <SelectField
          label="Minigame"
          fieldKey="slide.module"
          value={m?.module ?? ''}
          options={[{ value: '', label: '(nenhum)' }, ...mods.map((d) => ({ value: d.id, label: d.title ?? d.id }))]}
          placeholder={mods.length ? 'Escolha…' : 'O projeto não tem minigames'}
          onChange={(v) => dispatch(v ? { ...(m ?? {}), module: v } : null)}
        />
      </div>
      {!mods.length ? (
        <span className={styles.hint}>
          Os minigames do projeto aparecem aqui (scripts: guia Desenvolvedor › Novo Script).
        </span>
      ) : null}
      {raw.challenge ? (
        <span className={styles.hint}>
          Este slide tem um desafio "{raw.challenge.title}" (Vencer / Perder / Pular) vindo da importação.
        </span>
      ) : null}
      {m ? (
        <>
          <OutcomeEditor
            doc={props.doc}
            slide={props.slide}
            label="Se vencer (e ao pular)"
            path="module.onWin"
            list={m.onWin ?? []}
            developer={props.developer}
            onChange={listOf('onWin')}
          />
          <OutcomeEditor
            doc={props.doc}
            slide={props.slide}
            label="Se perder"
            path="module.onLose"
            list={m.onLose ?? []}
            developer={props.developer}
            onChange={listOf('onLose')}
          />
          {outcomes.map((name) => (
            <div key={name} className={fs.col}>
              <OutcomeEditor
                doc={props.doc}
                slide={props.slide}
                label={`Resultado "${name}"`}
                path={`module.outcomes.${name}`}
                list={m.outcomes?.[name] ?? []}
                developer={props.developer}
                onChange={(u, k) =>
                  update(
                    (x) => ({ ...x, outcomes: { ...(x.outcomes ?? {}), [name]: u([...(x.outcomes?.[name] ?? [])]) } }),
                    k,
                  )
                }
              />
              <Button
                size="small"
                appearance="subtle"
                onClick={() =>
                  update((x) => {
                    const rest = { ...(x.outcomes ?? {}) };
                    delete rest[name];
                    const next: ModuleRef = { ...x, outcomes: rest };
                    if (!Object.keys(rest).length) delete next.outcomes;
                    return next;
                  })
                }
              >
                Tirar o resultado "{name}"
              </Button>
            </div>
          ))}
          <div className={fs.row}>
            <span className={fs.label}>Outros resultados</span>
            {offer.length ? (
              <SelectField
                label="Outro resultado do script"
                fieldKey="module.outcomes.add"
                value={null}
                placeholder="Resultado do script…"
                options={offer.map((n) => ({ value: n, label: n }))}
                onChange={(n) => update((x) => ({ ...x, outcomes: { ...(x.outcomes ?? {}), [n]: [] } }))}
              />
            ) : null}
            <PendingText
              label="Outro resultado: nome"
              fieldKey="module.outcomes.new"
              value=""
              width={140}
              placeholder="Nome (ex.: fugiu)"
              validate={(t) =>
                !t.trim() || (/^[A-Za-z_][A-Za-z0-9_-]*$/.test(t.trim()) && !['win', 'lose', 'skip'].includes(t.trim()))
                  ? null
                  : 'Use letras sem acento, números, "_" ou "-" (nem win/lose/skip).'
              }
              onCommit={(t) => {
                const n = t.trim();
                if (n) update((x) => (x.outcomes?.[n] ? x : { ...x, outcomes: { ...(x.outcomes ?? {}), [n]: [] } }));
              }}
            />
          </div>
          <div className={fs.row}>
            <span className={fs.label}>Checkpoint</span>
            <SlideField
              doc={props.doc}
              label="Minigame: checkpoint"
              fieldKey="module.checkpoint"
              value={m.checkpoint ?? null}
              placeholder="Este slide (padrão)"
              onChange={(checkpoint) => update((x) => ({ ...x, checkpoint }))}
            />
            {m.checkpoint !== undefined ? (
              <Button
                size="small"
                appearance="subtle"
                onClick={() =>
                  update((x) => {
                    const next = { ...x };
                    delete next.checkpoint;
                    return next;
                  })
                }
              >
                Este slide
              </Button>
            ) : null}
          </div>
          <span className={styles.hint}>
            "Tentar de novo" volta ao checkpoint. Os parâmetros do minigame ficam no JSON do Objeto (guia
            Desenvolvedor).
          </span>
        </>
      ) : null}
    </div>
  );
}

// ---------------------------------------------------------------------------
// Modo slide
// ---------------------------------------------------------------------------

function SlideMode(props: { doc: EditorDoc; slide: SlideId; developer: boolean; selected: readonly ObjectId[] }) {
  const env = useEditorEnv();
  const styles = useStyles();
  const s = viewSlide(props.doc, props.slide) as Slide;
  const raw = (rawSlide(props.doc, props.slide) ?? s) as Slide;
  const [ask, setAsk] = useState(false);
  const focus = useEditor((st) => actionsExt(st.view).focus);
  const objOptions = useObjectOptions(props.doc, props.slide, () => true);
  const st = (): ReturnType<typeof env.store.getState> => env.store.getState();
  const list = (key: 'onEnter' | 'onExit' | 'tapActions') => (u: ListUpdate, coalesceKey?: string) => {
    const cur = viewSlide(st().doc, props.slide);
    if (!cur) return;
    const current = key === 'tapActions' ? (cur.advance.tapActions ?? [{ do: 'next' } as Action]) : (cur[key] ?? []);
    st().dispatch(
      setSlideActions,
      { slide: props.slide, [key]: u([...current]) },
      coalesceKey ? { coalesceKey: `${coalesceKey}:${props.slide}` } : undefined,
    );
  };
  // o MESMO Avançar Slide da aba Transições (E10): objetos com clique — ação, link de trecho ou
  // gatilho de animação — sem `ui` entram na pergunta da regra 2 (§11.4)
  const clickersWithoutUi = (): number => clickableWithoutUi(props.doc, props.slide).length;
  const advance = (args: {
    tapAnywhere?: boolean;
    onClick?: boolean;
    afterMs?: number | null;
    markUi?: boolean;
  }): void => void st().dispatch(setAdvance, { slides: [props.slide], ...args });
  // W19 (PPTX-08): fora do quiosque o clique solto (`advance.onClick`, o do PowerPoint) avança — a caixa mostra e tira
  const kiosk = props.doc.project.player.kiosk !== false;
  const tapOn = (on: boolean): void => {
    if (on && clickersWithoutUi() > 0) return setAsk(true);
    advance({ tapAnywhere: on });
  };
  const conditions = (args: { showWhen?: string | null; advanceWhen?: string | null }, k?: string): void =>
    void st().dispatch(
      setSlideConditions,
      { slides: [props.slide], ...args },
      k ? { coalesceKey: `${k}:${props.slide}` } : undefined,
    );
  // Regras do Slide: as regras e os temporizadores (fora o do "Avançar após… para", que fica no 1º lugar)
  const rules = slideRules(raw);
  const watches = rules.flatMap((r) => (r.kind === 'watch' ? [r.watch] : []));
  const timers = rules.flatMap((r) => (r.kind === 'timer' ? [r.timer] : []));
  const onWatches = (u: (l: Watch[]) => Watch[], k?: string): void => {
    const cur = rawSlide(st().doc, props.slide);
    if (!cur) return;
    st().dispatch(
      setSlideRules,
      { slide: props.slide, watches: u([...(cur.watches ?? [])]) },
      k ? { coalesceKey: `${k}:${props.slide}` } : undefined,
    );
  };
  const onTimers = (u: (l: SlideTimer[]) => SlideTimer[], k?: string): void => {
    const cur = rawSlide(st().doc, props.slide);
    if (!cur) return;
    const adv = advanceTimerOf(cur);
    const others = (cur.timers ?? []).filter((t) => t !== adv);
    const next = u([...others]);
    // uma regra nunca vira o "Avançar após… para" de cima (nem some da lista): sem o temporizador do controle na
    // frente, o 1º das regras fica marcado como regra (`keepAsRules`)
    st().dispatch(
      setSlideRules,
      { slide: props.slide, timers: adv ? [adv, ...next] : keepAsRules(next) },
      k ? { coalesceKey: `${k}:${props.slide}` } : undefined,
    );
  };
  const chapterRules = chapterRulesOf(props.doc, props.slide);
  const sectionProps = (id: ActionsPaneFocus, label: string) => ({
    className: `${styles.section}${focus === id ? ` ${styles.focused}` : ''}`,
    'data-actions-section': id,
    'aria-label': label,
    'data-focused': focus === id ? true : undefined,
  });
  const choices = s.choices?.items ?? [];
  const zone = s.touch?.startZone;
  const hidden = s.hidden === true;
  return (
    <div className={styles.section} data-actions-slide={props.slide}>
      <section {...sectionProps('advance', 'Avançar slide')}>
        <span className={styles.subtitle}>Avançar slide</span>
        <Checkbox
          checked={s.advance.tapAnywhere === true}
          data-field="slide.tapAnywhere"
          label="Ao tocar em qualquer lugar (fala)"
          onChange={(_, d) => tapOn(d.checked === true)}
        />
        {ask ? (
          <MessageBar intent="warning" data-testid="tap-anywhere-ask">
            <MessageBarBody>
              {clickersWithoutUi() === 1
                ? 'Este slide tem um objeto com clique. Ele continua recebendo o toque?'
                : `Este slide tem ${clickersWithoutUi()} objetos com clique. Eles continuam recebendo o toque?`}
            </MessageBarBody>
            <MessageBarActions>
              <Button
                appearance="primary"
                autoFocus
                onClick={() => {
                  setAsk(false);
                  advance({ tapAnywhere: true, markUi: true });
                }}
              >
                Sim (recomendado)
              </Button>
              <Button
                onClick={() => {
                  setAsk(false);
                  advance({ tapAnywhere: true, markUi: false });
                }}
              >
                Não
              </Button>
            </MessageBarActions>
          </MessageBar>
        ) : null}
        {!kiosk ? (
          <>
            <Checkbox
              checked={s.advance.onClick === true}
              data-field="slide.onClick"
              label="Ao clicar com o mouse (tocar no fundo avança)"
              onChange={(_, d) => advance({ onClick: d.checked === true })}
            />
            {s.advance.onClick && !s.advance.tapAnywhere ? (
              <span className={styles.hint}>
                Como no PowerPoint: tocar fora dos botões vai ao próximo passo/slide. Desligue num menu para só os
                botões responderem.
              </span>
            ) : null}
          </>
        ) : null}
        <AdvanceAfter doc={props.doc} slide={props.slide} developer={props.developer} />
      </section>
      {s.advance.tapAnywhere ? (
        <section className={styles.section} data-actions-section="tap" aria-label="Ao tocar em qualquer lugar">
          <span className={styles.subtitle}>Ao tocar em qualquer lugar, fazer</span>
          <ActionList
            doc={props.doc}
            slide={props.slide}
            list={s.advance.tapActions ?? [{ do: 'next' }]}
            label="Ao tocar em qualquer lugar"
            path="tapActions"
            developer={props.developer}
            onChange={list('tapActions')}
          />
        </section>
      ) : null}
      <section {...sectionProps('enter', 'Ao entrar no slide')}>
        <span className={styles.subtitle}>Ao entrar no slide</span>
        <ActionList
          doc={props.doc}
          slide={props.slide}
          list={s.onEnter ?? []}
          label="Ao entrar no slide"
          path="onEnter"
          developer={props.developer}
          onChange={list('onEnter')}
        />
      </section>
      <section {...sectionProps('exit', 'Ao sair do slide')}>
        <span className={styles.subtitle}>Ao sair do slide</span>
        <span className={styles.hint}>Navegação aqui é ignorada pelo jogo (o slide já está saindo).</span>
        <ActionList
          doc={props.doc}
          slide={props.slide}
          list={s.onExit ?? []}
          label="Ao sair do slide"
          path="onExit"
          developer={props.developer}
          onChange={list('onExit')}
        />
      </section>
      <section {...sectionProps('showWhen', 'Mostrar na sequência só quando')}>
        <span className={styles.subtitle}>Mostrar na sequência só quando…</span>
        <ConditionField
          doc={props.doc}
          slide={props.slide}
          label="Mostrar quando"
          fieldKey="slide.showWhen"
          value={raw.showWhen}
          optional
          context="trigger"
          emptyLabel="Sempre (como os outros slides)"
          defineButton
          testable
          onChange={(t, k) => conditions({ showWhen: t ?? null }, k)}
        />
        <span className={styles.hint}>
          {hidden
            ? 'Este slide está OCULTO: a sequência já o pula (Ocultar Slide vence).'
            : '"Próximo" pula este slide enquanto a condição for falsa. Um link para ele entra mesmo assim.'}
        </span>
      </section>
      <section {...sectionProps('advanceWhen', 'Só deixar avançar quando')}>
        <span className={styles.subtitle}>Só deixar avançar quando…</span>
        <ConditionField
          doc={props.doc}
          slide={props.slide}
          label="Avançar quando"
          fieldKey="slide.advanceWhen"
          value={raw.advance.when}
          optional
          context="trigger"
          emptyLabel="Sempre"
          defineButton
          testable
          onChange={(t, k) => conditions({ advanceWhen: t ?? null }, k)}
        />
        <span className={styles.hint}>
          Segura o toque "em qualquer lugar" e o avanço automático; botões e escolhas continuam funcionando.
        </span>
      </section>
      <section {...sectionProps('rules', 'Regras do Slide')}>
        <span className={styles.subtitle}>Regras do Slide</span>
        <span className={styles.hint}>O que acontece sozinho neste slide (a condição muda, o tempo passa).</span>
        <RuleList
          doc={props.doc}
          slide={props.slide}
          label="Regras do Slide"
          path="rules"
          watches={watches}
          timers={timers}
          onWatches={onWatches}
          onTimers={onTimers}
          developer={props.developer}
          empty="Nenhuma regra neste slide."
        />
      </section>
      <section
        className={styles.section}
        data-actions-section="chapterRulesHere"
        aria-label="Regras do capítulo que valem aqui"
      >
        <span className={styles.subtitle}>Regras do capítulo que valem aqui</span>
        {chapterRules?.phrases.length ? (
          <ul className={styles.readOnly} data-testid="chapter-rules-here">
            {chapterRules.phrases.map((p, i) => (
              <li key={i}>{p}</li>
            ))}
          </ul>
        ) : (
          <span className={styles.hint}>Nenhuma.</span>
        )}
        <span>
          <Button
            size="small"
            onClick={() => setActionsExt(env.store, { mode: 'chapter', focus: 'chapterRules' })}
            data-testid="edit-chapter-rules"
          >
            Editar Regras do Capítulo…
          </Button>
        </span>
      </section>
      <section {...sectionProps('module', 'Minigame deste slide')}>
        <span className={styles.subtitle}>Minigame deste slide</span>
        <ModuleSection doc={props.doc} slide={props.slide} developer={props.developer} />
      </section>
      <section {...sectionProps('choices', 'Escolhas')}>
        <span className={styles.subtitle}>Escolhas</span>
        <span className={styles.hint}>
          Menu por ↑/↓ e Enter (e toque direto): os objetos na ordem em que aparecem (de cima para baixo). Cada um com o
          seu Link/Ação.
        </span>
        {choices.length ? (
          <ol style={{ margin: 0, paddingLeft: 20 }} data-testid="choices-list">
            {choices.map((id) => (
              <li key={id}>{readObject(props.doc, props.slide, id)?.name ?? id}</li>
            ))}
          </ol>
        ) : null}
        <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
          <Button
            size="small"
            disabled={!props.selected.length}
            onClick={() => st().dispatch(setChoices, { slide: props.slide, items: props.selected })}
          >
            Usar os objetos selecionados
          </Button>
          <Button
            size="small"
            disabled={!choices.length}
            onClick={() => st().dispatch(setChoices, { slide: props.slide, items: null })}
          >
            Tirar as escolhas
          </Button>
        </div>
        {choices.length ? (
          <CheckField
            label="Circular (↑ no primeiro vai ao último)"
            fieldKey="choices.wrap"
            checked={s.choices?.wrap !== false}
            onChange={(b) => st().dispatch(setChoices, { slide: props.slide, items: choices, wrap: b })}
          />
        ) : null}
      </section>
      <section className={styles.section} data-actions-section="zone" aria-label="Zona de início do arrasto">
        <span className={styles.subtitle}>Zona de início do arrasto (labirintos)</span>
        <MultiSelectField
          label="Zona de início"
          fieldKey="slide.startZone"
          values={typeof zone === 'string' ? [zone] : Array.isArray(zone) ? zone : []}
          options={objOptions}
          placeholder={zone && typeof zone === 'object' && !Array.isArray(zone) ? 'Um retângulo' : 'Qualquer lugar'}
          onChange={(vs) =>
            st().dispatch(setStartZone, { slide: props.slide, zone: vs.length ? (vs as StartZone) : null })
          }
        />
      </section>
    </div>
  );
}

// ---------------------------------------------------------------------------
// Modo capítulo — F6: Regras do Capítulo
// ---------------------------------------------------------------------------

function ChapterMode(props: { doc: EditorDoc; slide: SlideId; developer: boolean }) {
  const env = useEditorEnv();
  const styles = useStyles();
  const place = placeOf(props.doc.project, props.slide);
  const chapter = place ? props.doc.project.chapters[place.ci] : undefined;
  if (!chapter) return <span className={styles.hint}>Escolha um slide de um capítulo.</span>;
  const onWatches = (u: (l: Watch[]) => Watch[], k?: string): void => {
    const st = env.store.getState();
    const cur = st.doc?.project.chapters.find((c) => c.id === chapter.id);
    if (!cur) return;
    st.dispatch(
      setChapterRules,
      { chapter: chapter.id, watches: u([...(cur.watches ?? [])]) },
      k ? { coalesceKey: `${k}:${chapter.id}` } : undefined,
    );
  };
  return (
    <section className={styles.section} data-actions-section="chapterRules" aria-label="Regras do Capítulo">
      <span className={styles.subtitle}>Regras do Capítulo: {chapter.title}</span>
      <span className={styles.hint}>
        Valem em TODOS os slides do capítulo (ex.: Quando Vida ≤ 0 → Fim de jogo). Uma regra dispara quando a condição
        PASSA a ser verdadeira — "venceu com 3 pontos" fica no slide de resultado (Ao entrar › Se… Senão).
      </span>
      <RuleList
        doc={props.doc}
        slide={props.slide}
        label="Regras do Capítulo"
        path="chapterRules"
        watches={chapter.watches ?? []}
        timers={null}
        onWatches={onWatches}
        developer={props.developer}
        empty="Nenhuma regra no capítulo."
      />
      <span className={styles.hint}>Para "Após N segundos", use as Regras do Slide (o tempo é de cada slide).</span>
    </section>
  );
}

// ---------------------------------------------------------------------------
// O painel
// ---------------------------------------------------------------------------

export function ActionsPane() {
  const env = useEditorEnv();
  const styles = useStyles();
  const doc = useEditor((s) => s.doc);
  const slide = useEditor((s) => s.selection.slide);
  const objects = useEditor((s) => s.selection.objects);
  const mode = useEditor((s) => actionsExt(s.view).mode);
  const focus = useEditor((s) => actionsExt(s.view).focus);
  const developer = useEditor((s) => s.view.developer);
  const root = useRef<HTMLDivElement | null>(null);
  // o painel SEGUE a seleção: outro objeto selecionado = o modo Objeto dele (sem reabrir o painel)
  const selKey = objects.length === 1 ? `${slide}:${objects[0]}` : '';
  const prev = useRef(selKey);
  useEffect(() => {
    if (selKey && selKey !== prev.current && mode !== 'object') setActionsExt(env.store, { mode: 'object' });
    prev.current = selKey;
  }, [selKey, mode, env]);
  // a seção pedida (Regras do Slide…, Mostrar na sequência só quando…) aparece na tela
  useEffect(() => {
    if (!focus) return;
    const el = root.current?.querySelector(`[data-actions-section="${focus}"]`) as HTMLElement | null;
    el?.scrollIntoView?.({ block: 'start' });
  }, [focus, mode, slide]);
  const s = doc && slide ? viewSlide(doc, slide) : null;
  if (!doc || !slide || !s) return <div className={styles.pane}>Selecione um slide.</div>;
  const object = objects.length === 1 ? readObject(doc, slide, objects[0] as ObjectId) : null;
  const show = mode === 'chapter' ? 'chapter' : mode === 'slide' || !object ? 'slide' : 'object';
  return (
    <div className={styles.pane} data-testid="actions-pane" ref={root}>
      <div className={styles.modes} role="group" aria-label="Mostrar">
        <Button
          size="small"
          appearance={show === 'object' ? 'primary' : 'secondary'}
          disabled={!object}
          onClick={() => setActionsExt(env.store, { mode: 'object' })}
          data-actions-mode="object"
        >
          Objeto
        </Button>
        <Button
          size="small"
          appearance={show === 'slide' ? 'primary' : 'secondary'}
          onClick={() => setActionsExt(env.store, { mode: 'slide' })}
          data-actions-mode="slide"
        >
          Slide
        </Button>
        <Button
          size="small"
          appearance={show === 'chapter' ? 'primary' : 'secondary'}
          onClick={() => setActionsExt(env.store, { mode: 'chapter', focus: 'chapterRules' })}
          data-actions-mode="chapter"
        >
          Capítulo
        </Button>
      </div>
      {show === 'chapter' ? (
        <ChapterMode doc={doc} slide={slide} developer={developer} />
      ) : show === 'slide' ? (
        <SlideMode doc={doc} slide={slide} developer={developer} selected={objects} />
      ) : (
        <ObjectMode doc={doc} slide={slide} object={object as ReadonlyObject} developer={developer} />
      )}
      {show !== 'chapter' && !object && objects.length > 1 ? (
        <span className={styles.hint}>
          Vários objetos selecionados: o Link (Ctrl+K) vale para todos; as Configurações de Ação, para um de cada vez.
        </span>
      ) : null}
    </div>
  );
}

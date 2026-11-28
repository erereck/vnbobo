/**
 * **ConditionField** — o construtor de condição do E11 como CAMPO REUTILIZÁVEL (dono: L06 — PLANO_F6 L06 marco 1;
 * F6_DESENHO §D5.3): variável · operador · valor; "visitou o(s) slide(s)…"; "tem o item…" com o SELETOR DE ITENS
 * (nunca aspas digitadas); expressão livre ("Expressão…" abre a caixa com o texto ATUAL, mesmo quando o construtor o
 * reconhece — é o caminho para a condição composta "Placar >= 3 and Vida > 0"). Vermelho ANTES de gravar (a mesma
 * conferência dos comandos — `checkExpr` com o contexto do campo e as variáveis declaradas) e **Testar agora** (com os
 * valores iniciais, ou com os da prévia aberta).
 *
 * Usado pela lista de ações ("Quando…", "Se…"), pela seção Lógica do Formatar (Visível/Habilitado quando…), pelas
 * Configurações de Ação do slide ("Mostrar na sequência só quando…", "Só deixar avançar quando…", Regras do Slide e
 * do Capítulo) e pelos formulários dos componentes (L07/L08). Contrato para quem monta formulário: `value` é o TEXTO da
 * expressão (`undefined` = sem condição) e `onChange` recebe o texto novo (já conferido) — quem é dono do campo
 * despacha o comando.
 */
import { Button, makeStyles, tokens } from '@fluentui/react-components';
import type { SlideId } from '@vnbobo/format';
import { useState } from 'react';
import { CONDITION_OPS, conditionText, exprProblem, parseCondition, type ConditionSpec } from '../actions/condition.ts';
import { PendingText, SelectField, SlideField, SlidesField, useFieldStyles } from '../actions/fields.tsx';
import type { FieldOption } from '../actions/catalog.ts';
import { ANY_VARIABLE, preferredVariable, type VariableHistory } from '../actions/default-variable.ts';
import { useOptionalEditorEnv } from '../app/env.tsx';
import { exprIdentifiers } from '../doc/commands/variables.ts';
import type { EditorDoc } from '../doc/model.ts';
import { previewGame } from '../preview/current-game.ts';
import { initialWorld, previewWorld, testCondition, testResultText, type EvalWorld } from './evaluate.ts';
import { ItemPicker } from './ItemPicker.tsx';
import { itemChoices, itemExpr, itemKeyOf } from './items.ts';
import { conditionPhrase } from './phrases.ts';

type CondMode = 'always' | ConditionSpec['kind'];

const COND_MODES: readonly FieldOption[] = [
  { value: 'compare', label: 'Uma variável…' },
  { value: 'visited', label: 'Já visitou o slide…' },
  { value: 'visitedAll', label: 'Já visitou os slides…' },
  { value: 'has', label: 'Tem o item…' },
  { value: 'free', label: 'Expressão…' },
];

/** Os operadores com o símbolo na frente ("≥ é pelo menos") — o que a frase mostra. */
const OPS_WITH_SYMBOL: readonly FieldOption[] = CONDITION_OPS.map((o) => ({
  value: o.value,
  label: `${{ '==': '=', '!=': '≠', '>=': '≥', '<=': '≤', '>': '>', '<': '<' }[o.value]} ${o.label}`,
}));

const useStyles = makeStyles({
  test: { display: 'flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap' },
  ok: { color: tokens.colorPaletteGreenForeground1, fontSize: tokens.fontSizeBase200 },
  no: { color: tokens.colorPaletteDarkOrangeForeground1, fontSize: tokens.fontSizeBase200 },
});

export interface ConditionFieldProps {
  doc: EditorDoc;
  /** Slide de referência (destino padrão do "visitou"; o slide da avaliação do "Testar agora"). */
  slide: SlideId;
  label: string;
  fieldKey: string;
  /** Texto da expressão; `undefined` = sem condição. */
  value: string | undefined;
  /** Pode ficar sem condição (opção "Sempre"/`emptyLabel`). */
  optional: boolean;
  onChange(text: string | undefined, coalesceKey?: string): void;
  /**
   * Contexto do `checkExpr`: `trigger` nas Regras e nas condições de sequência/avanço (sem `slideTime()` nem
   * `rand()`). Padrão `game`.
   */
  context?: 'game' | 'trigger';
  /** Rótulo da opção sem condição (padrão "Sempre"). */
  emptyLabel?: string;
  /** Sem condição: só a frase + o botão **Definir…** (o construtor aparece depois) — Formatar › Lógica. */
  defineButton?: boolean;
  /** Mostra **Testar agora**. */
  testable?: boolean;
  /** Nome da variável sugerida (padrão: a numérica mais recente — `actions/default-variable.ts`). */
  suggest?: string;
}

/** O mundo do "Testar agora": a prévia aberta (o jogo vivo) ou os valores iniciais. */
export function evalWorldFor(doc: EditorDoc, slide: SlideId): EvalWorld {
  return previewWorld(previewGame()) ?? initialWorld(doc, slide);
}

/**
 * A condição padrão de um construtor novo ("Placar ≥ 1"). A variável: a sugerida, senão a PADRÃO (L11 — a mais
 * recente na `history`, senão a mais usada, senão a criada por último; antes era a 1ª da lista).
 */
export function defaultCondition(
  doc: EditorDoc,
  slide: SlideId,
  mode: CondMode,
  suggest?: string,
  history?: VariableHistory | null,
): string | undefined {
  const vars = doc.project.variables;
  switch (mode) {
    case 'always':
      return undefined;
    case 'compare': {
      const v =
        vars.find((x) => x.name === suggest) ??
        preferredVariable(doc, ['number'], history) ??
        preferredVariable(doc, ANY_VARIABLE, history);
      if (!v) return 'true';
      return conditionText(
        {
          kind: 'compare',
          variable: v.name,
          op: v.type === 'number' ? '>=' : '==',
          value: v.type === 'number' ? '1' : v.type === 'boolean' ? 'sim' : '',
        },
        vars,
      );
    }
    case 'visited':
      return conditionText({ kind: 'visited', slide }, vars);
    case 'visitedAll':
      return conditionText({ kind: 'visitedAll', slides: [slide] }, vars);
    case 'has': {
      const list = preferredVariable(doc, ['list'], history);
      if (!list) return undefined;
      const first = itemChoices(doc, list.name).items[0]?.key ?? 'item';
      return conditionText({ kind: 'has', list: list.name, item: first }, vars);
    }
    case 'free':
      return 'true';
  }
}

export function ConditionField(props: ConditionFieldProps) {
  const env = useOptionalEditorEnv();
  const fs = useFieldStyles();
  const styles = useStyles();
  const vars = props.doc.project.variables;
  const context = props.context ?? 'game';
  const parsed = props.value === undefined ? null : parseCondition(props.value, vars);
  // "Expressão…" ESCOLHIDA pela pessoa: a caixa livre fica aberta enquanto o valor for o que estava (ou foi gravado)
  // nela — mesmo que o texto seja reconhecível pelo construtor ("Placar >= 1"), senão não haveria caminho para a
  // condição composta ("Placar >= 3 and Vida > 0"). O valor mudou por fora (outra seleção, outro campo) = volta ao
  // modo que o texto mostra.
  const [free, setFree] = useState<{ readonly text: string; readonly from: string | undefined } | null>(null);
  const freeOn = free !== null && props.value !== undefined && (props.value === free.text || props.value === free.from);
  // W19 (REG3-01): "Já visitou os slides…" ESCOLHIDO com um slide só — o texto (`visited("x")`) é o mesmo do "Já
  // visitou o slide…" e o construtor o lia de volta como um slide só (sem "Adicionar slide…": não havia como montar o
  // "visitou A, B e C" sem escrever a expressão). O modo fica enquanto o valor for o que ele gravou.
  const [allText, setAllText] = useState<string | null>(null);
  const allOn = !freeOn && allText !== null && props.value === allText && parsed?.kind === 'visited';
  const spec: ConditionSpec | null =
    freeOn && props.value !== undefined
      ? { kind: 'free', text: props.value }
      : allOn && parsed?.kind === 'visited'
        ? { kind: 'visitedAll', slides: [parsed.slide] }
        : parsed;
  const mode: CondMode = spec ? spec.kind : 'always';
  const lists = vars.filter((v) => v.type === 'list');
  const [result, setResult] = useState<string | null>(null);
  const [resultOk, setResultOk] = useState<boolean | null>(null);
  // "Tem o item…" precisa de uma variável Lista: sem nenhuma, a opção aparece desligada com o motivo
  const condModes = lists.length
    ? COND_MODES
    : COND_MODES.map((m) =>
        m.value === 'has' ? { ...m, label: 'Tem o item… (crie antes uma variável Lista)', disabled: true } : m,
      );
  const modes = props.optional ? [{ value: 'always', label: props.emptyLabel ?? 'Sempre' }, ...condModes] : condModes;
  const set = (s: ConditionSpec, key?: string): void => props.onChange(conditionText(s, vars), key);
  const change = (m: string): void => {
    setResult(null);
    if (m === 'free') {
      // a caixa livre com o texto ATUAL (nada é gravado se já havia condição); sem condição, "true"
      const text = props.value ?? 'true';
      setFree({ text, from: text });
      if (props.value === undefined) props.onChange(text);
      return;
    }
    setFree(null);
    setAllText(null);
    if (m === 'always') return props.onChange(undefined);
    // da caixa livre de volta ao modo que o texto já tem ("Placar >= 3" → Uma variável…): mantém o texto
    if (parsed?.kind === m) return;
    if (m === 'visitedAll') {
      // "os slides…" a partir de UM slide (o do "visitou o slide…", senão o de referência): o texto de um slide é o
      // mesmo nos dois modos — o modo escolhido fica (com "Adicionar slide…")
      const one = parsed?.kind === 'visited' ? parsed.slide : props.slide;
      const text = conditionText({ kind: 'visitedAll', slides: [one] }, vars);
      setAllText(text);
      if (props.value !== text) props.onChange(text);
      return;
    }
    // da caixa livre ("Placar >= 3 and Vida > 0") de volta ao construtor: recomeça com a 1ª variável DO TEXTO
    const fromText =
      m === 'compare' && props.value !== undefined
        ? exprIdentifiers(props.value).find((n) => vars.some((v) => v.name === n))
        : undefined;
    props.onChange(
      defaultCondition(props.doc, props.slide, m as CondMode, props.suggest ?? fromText, env?.store.getState().history),
    );
  };
  const test = (): void => {
    if (props.value === undefined) return;
    const r = testCondition(props.doc, props.value, evalWorldFor(props.doc, props.slide));
    setResult(testResultText(r));
    setResultOk(r.ok ? r.value : null);
  };
  if (props.defineButton && props.value === undefined) {
    return (
      <div className={fs.col} data-field={props.fieldKey}>
        <div className={fs.row}>
          <span className={fs.label}>{props.label}</span>
          <span className={fs.hint}>{props.emptyLabel ?? 'Sempre'}</span>
          <Button
            size="small"
            data-condition-define={props.fieldKey}
            onClick={() =>
              props.onChange(
                defaultCondition(props.doc, props.slide, 'compare', props.suggest, env?.store.getState().history),
              )
            }
          >
            Definir…
          </Button>
        </div>
      </div>
    );
  }
  return (
    <div className={fs.col} data-field={props.fieldKey}>
      <div className={fs.row}>
        <span className={fs.label}>{props.label}</span>
        <SelectField
          label={`${props.label}: tipo`}
          fieldKey={`${props.fieldKey}.mode`}
          value={mode}
          options={modes}
          onChange={change}
        />
      </div>
      {spec?.kind === 'compare' ? (
        <div className={fs.row}>
          <SelectField
            label={`${props.label}: variável`}
            fieldKey={`${props.fieldKey}.variable`}
            value={spec.variable}
            options={vars.map((v) => ({ value: v.name, label: v.name }))}
            onChange={(variable) => set({ ...spec, variable })}
          />
          <SelectField
            label={`${props.label}: operador`}
            fieldKey={`${props.fieldKey}.op`}
            value={spec.op}
            options={OPS_WITH_SYMBOL}
            onChange={(op) => set({ ...spec, op: op as typeof spec.op })}
          />
          <PendingText
            label={`${props.label}: valor`}
            fieldKey={`${props.fieldKey}.value`}
            value={spec.value}
            width={90}
            selectOnFocus
            validate={(t) => exprProblem(conditionText({ ...spec, value: t }, vars), vars, context)}
            onCommit={(t, k) => set({ ...spec, value: t }, k)}
          />
        </div>
      ) : null}
      {spec?.kind === 'visited' ? (
        <SlideField
          doc={props.doc}
          label={`${props.label}: slide`}
          fieldKey={`${props.fieldKey}.slide`}
          value={spec.slide}
          onChange={(slide) => set({ kind: 'visited', slide })}
        />
      ) : null}
      {spec?.kind === 'visitedAll' ? (
        <SlidesField
          doc={props.doc}
          label={`${props.label}: slides`}
          fieldKey={`${props.fieldKey}.slides`}
          value={spec.slides}
          onChange={(slides) => {
            // sem repetir slide; tirar slides até sobrar um continua no modo "os slides…"
            const unique = [...new Set(slides)];
            setAllText(unique.length === 1 ? conditionText({ kind: 'visitedAll', slides: unique }, vars) : null);
            set({ kind: 'visitedAll', slides: unique });
          }}
        />
      ) : null}
      {spec?.kind === 'has' ? (
        <div className={fs.row}>
          {lists.length > 1 ? (
            <SelectField
              label={`${props.label}: lista`}
              fieldKey={`${props.fieldKey}.list`}
              value={spec.list}
              options={lists.map((v) => ({ value: v.name, label: v.name }))}
              onChange={(list) => set({ ...spec, list })}
            />
          ) : null}
          <ItemPicker
            doc={props.doc}
            list={spec.list}
            value={itemExpr(spec.item)}
            label={`${props.label}: item`}
            fieldKey={`${props.fieldKey}.item`}
            onChange={(expr, k) => {
              const key = itemKeyOf(expr);
              if (key !== null) set({ ...spec, item: key }, k);
            }}
          />
        </div>
      ) : null}
      {spec?.kind === 'free' ? (
        <PendingText
          label={`${props.label}: expressão`}
          fieldKey={`${props.fieldKey}.expr`}
          value={spec.text}
          validate={(t) => exprProblem(t, vars, context)}
          onCommit={(t, k) => {
            // continua na caixa livre mesmo que o texto novo seja reconhecível (ou se o comando recusar)
            setFree({ text: t, from: props.value });
            props.onChange(t, k);
          }}
        />
      ) : null}
      {props.value !== undefined ? (
        <div className={styles.test}>
          <span className={fs.hint} data-condition-text={props.fieldKey}>
            {conditionPhrase(props.value, props.doc)}
          </span>
          {props.testable ? (
            <Button size="small" appearance="subtle" onClick={test} data-condition-test={props.fieldKey}>
              Testar agora
            </Button>
          ) : null}
        </div>
      ) : null}
      {result ? (
        <span
          className={resultOk === true ? styles.ok : resultOk === false ? styles.no : fs.error}
          role="status"
          data-condition-result={props.fieldKey}
        >
          {result}
        </span>
      ) : null}
    </div>
  );
}

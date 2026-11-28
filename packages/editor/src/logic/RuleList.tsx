/**
 * EDITOR DE LISTA DE REGRAS (dono: L06 — PLANO_F6 L06 marco 1; F6_DESENHO §D5.4): as **Regras do Slide** e as
 * **Regras do Capítulo** com a MESMA cara — cada regra é uma FRASE ("Quando Placar ≥ 3: Ir para: Vitória (slide 7)",
 * "A cada 1 s: Subtrair 1 de Tempo") que abre o formulário: o "quando" (condição pelo `ConditionField`, ou "estas
 * variáveis mudarem", ou o tempo) e a lista de ações do E11. À vista só **+ Quando [condição]**; o resto em **Mais…**
 * (divulgação progressiva): + A cada N segundos, + Quando [variáveis] mudarem, + Outro temporizador (Após N segundos).
 * O "Após" de uma regra grava `repeat: false` EXPLÍCITO: o mesmo jogo, mas nunca é lido como o temporizador do
 * "Avançar após… para" (`advanceTimerOf`) — a regra não some da lista nem troca o controle de cima.
 *
 * Contrato para quem é dono da lista (o painel Configurações de Ação; L07/L08 nos formulários): `watches`/`timers`
 * são as listas ATUAIS e `onWatches`/`onTimers` recebem uma FUNÇÃO sobre a lista atual do documento (como a
 * `ActionList`). Item NOVO vai com `id: ''` — o comando (`setSlideRules`/`setChapterRules`) dá o ID.
 */
import {
  Button,
  makeStyles,
  Menu,
  MenuItem,
  MenuList,
  MenuPopover,
  MenuTrigger,
  mergeClasses,
  tokens,
  Tooltip,
} from '@fluentui/react-components';
import { AddRegular } from '@fluentui/react-icons/svg/add';
import { ChevronDownRegular } from '@fluentui/react-icons/svg/chevron-down';
import { ChevronRightRegular } from '@fluentui/react-icons/svg/chevron-right';
import { DeleteRegular } from '@fluentui/react-icons/svg/delete';
import type { Action, SlideId, SlideTimer, Watch } from '@vnbobo/format';
import { useState } from 'react';
import { ActionList, type ListUpdate } from '../actions/ActionList.tsx';
import { MultiSelectField, NumberField, SelectField, useFieldStyles } from '../actions/fields.tsx';
import { ANY_VARIABLE, preferredVariable, type VariableHistory } from '../actions/default-variable.ts';
import { useOptionalEditorEnv } from '../app/env.tsx';
import type { EditorDoc } from '../doc/model.ts';
import { ConditionField, defaultCondition } from './ConditionField.tsx';
import { timerPhrase, watchPhrase } from './phrases.ts';

const useStyles = makeStyles({
  list: { display: 'flex', flexDirection: 'column', gap: '6px', minWidth: 0 },
  rule: {
    display: 'flex',
    flexDirection: 'column',
    border: `1px solid ${tokens.colorNeutralStroke2}`,
    borderLeft: `3px solid ${tokens.colorPaletteMarigoldBorderActive}`,
    borderRadius: tokens.borderRadiusMedium,
    backgroundColor: tokens.colorNeutralBackground1,
    minWidth: 0,
  },
  open: { boxShadow: `0 0 0 1px ${tokens.colorBrandStroke1}` },
  head: { display: 'flex', alignItems: 'center', gap: '2px', minHeight: '32px', paddingRight: '2px' },
  phrase: {
    flexGrow: 1,
    justifyContent: 'flex-start',
    textAlign: 'left',
    fontWeight: tokens.fontWeightRegular,
    minWidth: 0,
    overflow: 'hidden',
    whiteSpace: 'nowrap',
    textOverflow: 'ellipsis',
  },
  icon: { color: tokens.colorPaletteMarigoldForeground1, paddingLeft: '6px', fontSize: tokens.fontSizeBase300 },
  body: { display: 'flex', flexDirection: 'column', gap: '6px', padding: '6px 8px 8px' },
  tool: { minWidth: '24px', width: '24px', height: '24px', padding: 0 },
  empty: { color: tokens.colorNeutralForeground3, fontSize: tokens.fontSizeBase200 },
});

/** Uma linha da lista: regra ou temporizador (o `index` é na lista dele). */
type Row = { kind: 'watch'; watch: Watch; index: number } | { kind: 'timer'; timer: SlideTimer; index: number };

export interface RuleListProps {
  doc: EditorDoc;
  /** Slide de referência (frases, "visitou", "Testar agora"). */
  slide: SlideId;
  /** Rótulo da lista ("Regras do Slide"). */
  label: string;
  /** Caminho estável (`data-*`): `rules`, `chapterRules`. */
  path: string;
  watches: readonly Watch[];
  /** Temporizadores (os do slide — fora o do "Avançar após… para"); `null` = sem temporizadores (capítulo). */
  timers: readonly SlideTimer[] | null;
  onWatches(update: (list: Watch[]) => Watch[], coalesceKey?: string): void;
  onTimers?(update: (list: SlideTimer[]) => SlideTimer[], coalesceKey?: string): void;
  developer: boolean;
  /** Texto da lista vazia. */
  empty?: string;
}

/** Os vars de uma regra "Quando estas variáveis mudarem" (padrão: a 1ª). */
function defaultVars(doc: EditorDoc, history?: VariableHistory | null): string[] {
  // a variável PADRÃO (L11 — a mais recente na história), não a 1ª da lista
  const v = preferredVariable(doc, ANY_VARIABLE, history);
  return v ? [v.name] : [];
}

export function RuleList(props: RuleListProps) {
  const env = useOptionalEditorEnv();
  const styles = useStyles();
  const fs = useFieldStyles();
  const [open, setOpen] = useState<ReadonlySet<string>>(new Set());
  const rows: Row[] = [
    ...props.watches.map((watch, index) => ({ kind: 'watch' as const, watch, index })),
    ...(props.timers ?? []).map((timer, index) => ({ kind: 'timer' as const, timer, index })),
  ];
  const keyOf = (r: Row): string => `${r.kind}:${r.index}`;
  const toggle = (k: string): void =>
    setOpen((s) => {
      const n = new Set(s);
      if (n.has(k)) n.delete(k);
      else n.add(k);
      return n;
    });
  const hasVars = props.doc.project.variables.length > 0;
  const addWatch = (w: Omit<Watch, 'id'>): void => {
    const at = props.watches.length;
    props.onWatches((l) => [...l, { id: '', ...w }]);
    setOpen((s) => new Set([...s, `watch:${at}`]));
  };
  const addTimer = (t: Omit<SlideTimer, 'id'>): void => {
    const at = props.timers?.length ?? 0;
    props.onTimers?.((l) => [...l, { id: '', ...t }]);
    setOpen((s) => new Set([...s, `timer:${at}`]));
  };
  return (
    <div className={styles.list} data-rule-list={props.path} aria-label={props.label}>
      {!rows.length ? <span className={styles.empty}>{props.empty ?? 'Nenhuma regra.'}</span> : null}
      {rows.map((r) => {
        const k = keyOf(r);
        const isOpen = open.has(k);
        const phrase =
          r.kind === 'watch'
            ? watchPhrase(r.watch, props.doc, props.slide)
            : timerPhrase(r.timer, props.doc, props.slide);
        const remove = (): void => {
          setOpen(new Set());
          if (r.kind === 'watch') props.onWatches((l) => l.filter((_, i) => i !== r.index));
          else props.onTimers?.((l) => l.filter((_, i) => i !== r.index));
        };
        return (
          <div
            key={k}
            className={mergeClasses(styles.rule, isOpen && styles.open)}
            data-rule-row={`${props.path}.${k}`}
            data-rule-kind={r.kind}
          >
            <div className={styles.head}>
              <span className={styles.icon} aria-hidden>
                {r.kind === 'watch' ? '✦' : '⏱'}
              </span>
              <Button
                appearance="subtle"
                size="small"
                className={styles.phrase}
                icon={isOpen ? <ChevronDownRegular /> : <ChevronRightRegular />}
                aria-expanded={isOpen}
                // a frase inteira na dica (o painel estreito corta com reticências), como os selos da faixa
                title={phrase}
                onClick={() => toggle(k)}
                data-rule-phrase={`${props.path}.${k}`}
              >
                {phrase}
              </Button>
              <Tooltip content="Excluir regra" relationship="label">
                <Button
                  appearance="subtle"
                  size="small"
                  className={styles.tool}
                  icon={<DeleteRegular />}
                  onClick={remove}
                />
              </Tooltip>
            </div>
            {isOpen ? (
              r.kind === 'watch' ? (
                <WatchForm {...props} watch={r.watch} index={r.index} />
              ) : (
                <TimerForm {...props} timer={r.timer} index={r.index} />
              )
            ) : null}
          </div>
        );
      })}
      <div className={fs.row}>
        <Button
          size="small"
          icon={<AddRegular />}
          disabled={!hasVars}
          title={hasVars ? undefined : 'Crie uma variável antes (Jogo › Variáveis).'}
          onClick={() =>
            addWatch({
              when:
                defaultCondition(props.doc, props.slide, 'compare', undefined, env?.store.getState().history) ?? 'true',
              actions: [],
            })
          }
          data-rule-add="when"
        >
          Quando [condição]
        </Button>
        <Menu>
          <MenuTrigger disableButtonEnhancement>
            <Button size="small" appearance="subtle" data-rule-add="more">
              Mais…
            </Button>
          </MenuTrigger>
          <MenuPopover>
            <MenuList>
              {props.timers && props.onTimers ? (
                <MenuItem onClick={() => addTimer({ afterMs: 1000, repeat: true, actions: [] })}>
                  + A cada N segundos
                </MenuItem>
              ) : null}
              <MenuItem
                disabled={!hasVars}
                onClick={() => addWatch({ vars: defaultVars(props.doc, env?.store.getState().history), actions: [] })}
              >
                + Quando [variáveis] mudarem
              </MenuItem>
              {props.timers && props.onTimers ? (
                <MenuItem onClick={() => addTimer({ afterMs: 5000, repeat: false, actions: [] })}>
                  + Outro temporizador (Após N segundos)
                </MenuItem>
              ) : null}
            </MenuList>
          </MenuPopover>
        </Menu>
      </div>
    </div>
  );
}

const WATCH_KINDS = [
  { value: 'when', label: 'a condição ficar verdadeira' },
  { value: 'vars', label: 'estas variáveis mudarem' },
];

function WatchForm(props: RuleListProps & { watch: Watch; index: number }) {
  const env = useOptionalEditorEnv();
  const styles = useStyles();
  const fs = useFieldStyles();
  const w = props.watch;
  const i = props.index;
  const path = `${props.path}.watch.${i}`;
  const kind = w.vars?.length ? 'vars' : 'when';
  const set = (fn: (w: Watch) => Watch, k?: string): void =>
    props.onWatches((l) => l.map((x, j) => (j === i ? fn(x) : x)), k);
  const onActions = (u: ListUpdate, k?: string): void => set((x) => ({ ...x, actions: u([...x.actions]) }), k);
  return (
    <div className={styles.body} data-rule-form={path}>
      <div className={fs.row}>
        <span className={fs.label}>Quando</span>
        <SelectField
          label="Quando: tipo da regra"
          fieldKey={`${path}.kind`}
          value={kind}
          options={WATCH_KINDS}
          onChange={(v) =>
            set((x) => {
              const next: Watch = { id: x.id, actions: x.actions };
              const history = env?.store.getState().history;
              if (v === 'vars') next.vars = defaultVars(props.doc, history);
              else
                next.when = x.when ?? defaultCondition(props.doc, props.slide, 'compare', undefined, history) ?? 'true';
              return next;
            })
          }
        />
      </div>
      {kind === 'vars' ? (
        <>
          <MultiSelectField
            label="Variáveis que disparam"
            fieldKey={`${path}.vars`}
            values={w.vars ?? []}
            options={props.doc.project.variables.map((v) => ({ value: v.name, label: v.name }))}
            onChange={(vs) => vs.length && set((x) => ({ ...x, vars: vs }))}
          />
          <ConditionField
            doc={props.doc}
            slide={props.slide}
            label="E só se"
            fieldKey={`${path}.when`}
            value={w.when}
            optional
            context="trigger"
            emptyLabel="Sempre"
            testable
            onChange={(t, k) =>
              set((x) => {
                const next = { ...x };
                if (t === undefined) delete next.when;
                else next.when = t;
                return next;
              }, k)
            }
          />
        </>
      ) : (
        <ConditionField
          doc={props.doc}
          slide={props.slide}
          label="Condição"
          fieldKey={`${path}.when`}
          value={w.when ?? 'true'}
          optional={false}
          context="trigger"
          testable
          onChange={(t, k) => t !== undefined && set((x) => ({ ...x, when: t }), k)}
        />
      )}
      <span className={fs.hint}>
        {kind === 'vars'
          ? 'Dispara cada vez que uma delas muda de valor.'
          : 'Dispara quando a condição PASSA a ser verdadeira (não repete enquanto continuar verdadeira).'}
      </span>
      <span style={{ fontWeight: 600 }}>Fazer</span>
      <ActionList
        doc={props.doc}
        slide={props.slide}
        list={w.actions}
        label={`${props.label}: ações`}
        path={`${path}.actions`}
        developer={props.developer}
        onChange={onActions}
      />
    </div>
  );
}

const TIMER_KINDS = [
  { value: 'after', label: 'Após' },
  { value: 'repeat', label: 'A cada' },
];

function TimerForm(props: RuleListProps & { timer: SlideTimer; index: number }) {
  const styles = useStyles();
  const fs = useFieldStyles();
  const t = props.timer;
  const i = props.index;
  const path = `${props.path}.timer.${i}`;
  const set = (fn: (t: SlideTimer) => SlideTimer, k?: string): void =>
    props.onTimers?.((l) => l.map((x, j) => (j === i ? fn(x) : x)), k);
  const onActions = (u: ListUpdate, k?: string): void => set((x) => ({ ...x, actions: u([...x.actions]) }), k);
  return (
    <div className={styles.body} data-rule-form={path}>
      <div className={fs.row}>
        <SelectField
          label="Temporizador: tipo"
          fieldKey={`${path}.kind`}
          value={t.repeat ? 'repeat' : 'after'}
          options={TIMER_KINDS}
          onChange={(v) =>
            // "Após" grava `repeat: false` EXPLÍCITO: a regra continua regra (nunca vira o "Avançar após… para")
            set((x) => ({ ...x, repeat: v === 'repeat' }))
          }
        />
        <NumberField
          label="Temporizador: segundos"
          fieldKey={`${path}.afterMs`}
          kind="ms"
          value={t.afterMs}
          onChange={(ms) => ms > 0 && set((x) => ({ ...x, afterMs: ms }))}
        />
        <span className={fs.hint}>(conta depois que o slide terminou de entrar; a pausa congela)</span>
      </div>
      <ConditionField
        doc={props.doc}
        slide={props.slide}
        label="Só se"
        fieldKey={`${path}.when`}
        value={t.when}
        optional
        emptyLabel="Sempre"
        testable
        onChange={(c, k) =>
          set((x) => {
            const next = { ...x };
            if (c === undefined) delete next.when;
            else next.when = c;
            return next;
          }, k)
        }
      />
      <span style={{ fontWeight: 600 }}>Fazer</span>
      <ActionList
        doc={props.doc}
        slide={props.slide}
        list={t.actions as Action[]}
        label={`${props.label}: ações`}
        path={`${path}.actions`}
        developer={props.developer}
        onChange={onActions}
      />
    </div>
  );
}

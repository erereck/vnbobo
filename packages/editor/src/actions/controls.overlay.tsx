/**
 * Inserir › Jogo (dono: E11 — docs/EDITOR.md §11.5): **Área de Toque** arma a ferramenta de inserir
 * do E08 (arrastar no palco = o retângulo; clique = tamanho padrão) e **Rótulo de Variável** / **Campo
 * de Texto** abrem antes esta janela para escolher (ou criar) a VARIÁVEL — o placar `{Placar}` do
 * JANTAR sem copiar slides. Depois de criado, o objeto fica selecionado com o painel Configurações de
 * Ação aberto (o próximo passo: o que ele faz). Modal pelo store (`openModal`).
 */
import {
  Button,
  Dialog,
  DialogActions,
  DialogBody,
  DialogContent,
  DialogSurface,
  DialogTitle,
  Field,
  Input,
  makeStyles,
  tokens,
} from '@fluentui/react-components';
import type { ControlSpec, VariableType } from '@vnbobo/format';
import { useEffect, useState } from 'react';
import { useEditor, useEditorEnv, type EditorEnv } from '../app/env.tsx';
import type { OverlayDef } from '../app/extensions.tsx';
import {
  CONTROL_TEXT_STYLE,
  GAME_BASE_NAMES,
  GAME_CLICK_SIZE,
  insertControl,
  insertHotspot,
} from '../doc/commands/actions.ts';
import { addVariable, variableNameProblem } from '../doc/commands/variables.ts';
import { armCustomInsert } from '../insert/tool.ts';
import { templateVariablesProblem } from './condition.ts';
import { ANY_VARIABLE, preferredVariable } from './default-variable.ts';
import { legibleTextColorAt } from './contrast.ts';
import { viewSlide } from '../doc/slide-view.ts';
import { SelectField } from './fields.tsx';
import { actionsExt, closeOnEscape, openActionsPane, openControlDialog, type ControlDialogState } from './view.ts';

const useStyles = makeStyles({
  surface: { width: '460px', maxWidth: 'calc(100vw - 32px)' },
  form: { display: 'flex', flexDirection: 'column', gap: '10px' },
  hint: { fontSize: tokens.fontSizeBase200, color: tokens.colorNeutralForeground3 },
  row: { display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap' },
});

/** Inserir › Área de Toque: arrastar no palco cria o retângulo invisível (tracejado no editor). */
export function armHotspot(env: EditorEnv): void {
  armCustomInsert(env, {
    id: 'hotspot',
    label: GAME_BASE_NAMES.hotspot,
    clickSize: GAME_CLICK_SIZE.hotspot,
    create: (e, box) => {
      const st = e.store.getState();
      const slide = st.selection.slide;
      if (slide && st.dispatch(insertHotspot, { slide, box })) openActionsPane(e, { mode: 'object', tab: 'click' });
    },
  });
}

/**
 * Arma a inserção de um controle já configurado (a janela escolheu a variável). A cor do texto sai LEGÍVEL sobre o
 * que está atrás do lugar escolhido (`contrast.ts`: branco no slide escuro) — antes o placar nascia preto sempre.
 */
export function armControl(env: EditorEnv, control: ControlSpec): void {
  const kind = control.type;
  armCustomInsert(env, {
    id: kind,
    label: kind === 'label' ? GAME_BASE_NAMES.label : GAME_BASE_NAMES.textInput,
    clickSize: kind === 'label' ? GAME_CLICK_SIZE.label : GAME_CLICK_SIZE.textInput,
    create: (e, box) => {
      const st = e.store.getState();
      const slide = st.selection.slide;
      if (!slide || !st.doc) return;
      const placed: ControlSpec =
        control.style && control.style.color === CONTROL_TEXT_STYLE.color
          ? { ...control, style: { ...control.style, color: legibleTextColorAt(viewSlide(st.doc, slide), box) } }
          : control;
      if (st.dispatch(insertControl, { slide, box, control: placed }))
        openActionsPane(e, { mode: 'object', tab: 'click' });
    },
  });
}

const TYPES: { value: VariableType; label: string }[] = [
  { value: 'number', label: 'Número' },
  { value: 'string', label: 'Texto' },
  { value: 'boolean', label: 'Sim/Não' },
  { value: 'list', label: 'Lista' },
];

function ControlDialog({ state }: { state: ControlDialogState }) {
  const env = useEditorEnv();
  const styles = useStyles();
  const doc = useEditor((s) => s.doc);
  useEffect(() => env.store.getState().openModal('actions.control'), [env]);
  const close = (): void => openControlDialog(env.store, null);
  const vars = doc?.project.variables ?? [];
  const label = state.kind === 'label';
  // a variável PADRÃO (L11): a recente na história — não a 1ª do tipo (com [Vida, Placar], o rótulo nascia com Vida)
  const history = env.store.getState().history;
  const preferred = doc
    ? (preferredVariable(doc, [label ? 'number' : 'string'], history) ?? preferredVariable(doc, ANY_VARIABLE, history))
    : undefined;
  const [variable, setVariable] = useState<string | null>(preferred?.name ?? null);
  const [text, setText] = useState(preferred ? `{${preferred.name}}` : '');
  const [creating, setCreating] = useState(!vars.length);
  const [newName, setNewName] = useState(label ? 'Placar' : 'Nome');
  const [newType, setNewType] = useState<VariableType>(label ? 'number' : 'string');
  if (!doc) return null;
  const nameProblem = creating ? variableNameProblem(doc.project, newName) : null;
  const finalVar = creating ? newName.trim() : variable;
  const finalText = label ? (creating && !text.includes('{') ? `{${newName.trim()}}` : text) : '';
  // o modelo é conferido como no painel (sintaxe + variável DECLARADA — a nova conta como declarada):
  // um "{monye}" fica vermelho e o Inserir desliga, em vez de sair um placar quebrado no jogo
  const known = creating && finalVar ? [...vars, { name: finalVar }] : vars;
  const textProblem = label && finalText.trim() ? templateVariablesProblem(finalText, known) : null;
  const submit = (): void => {
    if (!finalVar || nameProblem || textProblem) return;
    const st = env.store.getState();
    if (creating && !st.dispatch(addVariable, { name: finalVar, type: newType })) return;
    const control: ControlSpec = label
      ? { type: 'label', text: finalText || `{${finalVar}}`, style: { ...CONTROL_TEXT_STYLE } }
      : { type: 'textInput', variable: finalVar, style: { ...CONTROL_TEXT_STYLE } };
    close();
    armControl(env, control);
    st.notify('info', `Clique ou arraste no slide para pôr o ${label ? 'Rótulo de Variável' : 'Campo de Texto'}.`);
  };
  return (
    <Dialog open modalType="modal" onOpenChange={(_, d) => (d.open ? undefined : close())}>
      <DialogSurface
        className={styles.surface}
        aria-label={label ? 'Rótulo de Variável' : 'Campo de Texto'}
        onKeyDown={closeOnEscape(close)}
      >
        <form
          onSubmit={(e) => {
            e.preventDefault();
            submit();
          }}
        >
          <DialogBody>
            <DialogTitle>{label ? 'Rótulo de Variável' : 'Campo de Texto'}</DialogTitle>
            <DialogContent className={styles.form}>
              <span className={styles.hint}>
                {label
                  ? 'Um texto que mostra o valor de uma variável e acompanha as mudanças (placar, fichas, objetivo).'
                  : 'O jogador digita (nome, senha) e o valor vai para uma variável.'}
              </span>
              {!creating ? (
                <div className={styles.row}>
                  <span>Variável</span>
                  <SelectField
                    label="Variável"
                    fieldKey="control.dialog.variable"
                    value={variable}
                    options={vars.map((v) => ({ value: v.name, label: v.name }))}
                    onChange={(v) => {
                      setVariable(v);
                      if (label) setText(`{${v}}`);
                    }}
                  />
                  <Button size="small" appearance="transparent" onClick={() => setCreating(true)}>
                    Nova variável…
                  </Button>
                </div>
              ) : (
                <div className={styles.form}>
                  <Field
                    label="Nova variável"
                    size="small"
                    validationState={nameProblem ? 'error' : 'none'}
                    {...(nameProblem ? { validationMessage: nameProblem } : {})}
                  >
                    <Input
                      size="small"
                      aria-label="Nome da nova variável"
                      value={newName}
                      onChange={(_, d) => {
                        setNewName(d.value);
                        if (label) setText(`{${d.value.trim()}}`);
                      }}
                    />
                  </Field>
                  <div className={styles.row}>
                    <span>Tipo</span>
                    <SelectField
                      label="Tipo da nova variável"
                      fieldKey="control.dialog.type"
                      value={newType}
                      options={TYPES}
                      onChange={(t) => setNewType(t as VariableType)}
                    />
                    {vars.length ? (
                      <Button size="small" appearance="transparent" onClick={() => setCreating(false)}>
                        Usar uma existente
                      </Button>
                    ) : null}
                  </div>
                </div>
              )}
              {label ? (
                <Field
                  label="Texto do rótulo"
                  size="small"
                  hint="{Nome} vira o valor da variável. Ex.: Placar: {Placar}"
                  validationState={textProblem ? 'error' : 'none'}
                  {...(textProblem ? { validationMessage: textProblem } : {})}
                >
                  <Input
                    size="small"
                    aria-label="Texto do rótulo"
                    value={finalText}
                    onChange={(_, d) => setText(d.value)}
                  />
                </Field>
              ) : null}
            </DialogContent>
            <DialogActions>
              <Button
                type="submit"
                appearance="primary"
                disabled={!finalVar || !!nameProblem || !!textProblem}
                data-testid="control-ok"
              >
                Inserir
              </Button>
              <Button type="button" onClick={close}>
                Cancelar
              </Button>
            </DialogActions>
          </DialogBody>
        </form>
      </DialogSurface>
    </Dialog>
  );
}

function ControlOverlay() {
  const state = useEditor((s) => actionsExt(s.view).control);
  return state ? <ControlDialog key={state.kind} state={state} /> : null;
}

export const OVERLAYS: readonly OverlayDef[] = [{ id: 'actions.control', order: 46, component: ControlOverlay }];

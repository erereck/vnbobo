/**
 * A JANELA do formulário de um componente (dono: L07 — PLANO_F6 L07 marco 1): Inserir › Componentes ▾ › <componente>
 * e Componente › **Editar Componente…** (também no botão direito) abrem aqui. O formulário é o do componente
 * (`ComponentDef.form`); o OK gera a saída e despacha `components.apply` — UMA entrada na história, desfazer devolve o
 * documento igual.
 *
 * Reabrir = os valores RELIDOS das partes (`read`); "OK sem mexer" não despacha nada (documento idêntico — L07 (g)).
 * Regenerar passa a saída com os valores relidos como BASE da mescla em 3 vias: só o que o formulário mudou é escrito
 * (a cor mudada à mão na tecla 1 fica — L07 (c)).
 */
import {
  Button,
  Dialog,
  DialogActions,
  DialogBody,
  DialogContent,
  DialogSurface,
  DialogTitle,
  makeStyles,
  tokens,
} from '@fluentui/react-components';
import { useEffect, useMemo, useRef, useState } from 'react';
import { closeOnEscape } from '../../actions/view.ts';
import { useEditor, useEditorEnv } from '../../app/env.tsx';
import type { OverlayDef } from '../../app/extensions.tsx';
import { applyComponent } from '../../doc/commands/components.ts';
import { stageOf } from '../../doc/commands/insert.ts';
import { deepEqual } from '../../doc/commands/text.ts';
import type { EditorDoc } from '../../doc/model.ts';
import { readObject } from '../../doc/slide-view.ts';
import { componentDef } from '../registry.ts';
import type { AnyComponentDef, ComponentContext } from './def.ts';
import { componentsExt, openComponentDialog, type ComponentDialogState } from './view.ts';

const useStyles = makeStyles({
  surface: { width: '560px', maxWidth: 'calc(100vw - 32px)' },
  content: { maxHeight: 'calc(100vh - 220px)', overflowY: 'auto', paddingRight: '4px' },
  // W17 (AMIGO-07): o aviso numa linha INTEIRA acima dos botões (antes ficava espremido ao lado deles — uma palavra
  // por linha — e esticava OK/Cancelar em quadrados de ~100 px)
  problem: {
    color: tokens.colorPaletteRedForeground1,
    fontSize: tokens.fontSizeBase200,
    flexBasis: '100%',
    textAlign: 'right',
  },
  actions: { flexWrap: 'wrap', alignItems: 'center', justifyContent: 'flex-end', rowGap: '8px' },
});

/** O contexto do formulário (`history`: a variável sugerida é a mais recente nela — L11). */
export function componentContext(
  doc: EditorDoc,
  state: ComponentDialogState,
  history?: ComponentContext['history'],
): ComponentContext {
  return {
    doc,
    slide: state.slide,
    stage: stageOf(doc),
    selected: state.root ? [] : [...state.selected],
    root: state.root,
    ...(history ? { history } : {}),
  };
}

/**
 * O que o OK despacha (puro — os testes conferem a MESMA conta): `null` = nada a fazer (reabrindo sem mudança).
 */
export function componentApplyArgs(
  def: AnyComponentDef,
  ctx: ComponentContext,
  root: string | null,
  initial: unknown,
  value: unknown,
) {
  const rootObj = root ? readObject(ctx.doc, ctx.slide, root) : null;
  if (rootObj && deepEqual(value, initial)) return null;
  const target = !rootObj && def.targetOf ? def.targetOf(ctx, value) : null;
  const prev = rootObj ?? (target ? readObject(ctx.doc, ctx.slide, target) : null);
  const next = def.generate(ctx, value, prev);
  const base = rootObj ? def.generate(ctx, initial, rootObj) : null;
  return {
    slide: ctx.slide,
    root: rootObj?.id ?? target,
    base,
    next,
    label: rootObj ? 'Editar Componente' : `Inserir ${def.label}`,
  };
}

function ComponentDialog({ state, def, doc }: { state: ComponentDialogState; def: AnyComponentDef; doc: EditorDoc }) {
  const env = useEditorEnv();
  const styles = useStyles();
  useEffect(() => env.store.getState().openModal('components.dialog'), [env]);
  const ctx = useMemo(() => componentContext(doc, state, env.store.getState().history), [doc, state, env]);
  const root = state.root ? readObject(doc, state.slide, state.root) : null;
  const [initial] = useState(() => (root ? def.read(ctx, root) : def.create(ctx)));
  const [value, setValueState] = useState<unknown>(initial);
  // o OK lê o valor MAIS NOVO: um campo que confirma ao perder o foco (a condição) muda o valor no mesmo clique
  const latest = useRef<unknown>(initial);
  const setValue = (v: unknown): void => {
    latest.current = v;
    setValueState(v);
  };
  const close = (): void => openComponentDialog(env.store, null);
  const problem = def.problem?.(ctx, value) ?? null;
  const submit = (): void => {
    const now = latest.current;
    if (def.problem?.(ctx, now)) return;
    const args = componentApplyArgs(def, ctx, state.root, initial, now);
    close();
    if (args) env.store.getState().dispatch(def.command ?? applyComponent, args);
  };
  const Form = def.form;
  const title = root ? `Editar Componente: ${def.label}` : def.label;
  return (
    <Dialog open modalType="modal" onOpenChange={(_, d) => (d.open ? undefined : close())}>
      <DialogSurface className={styles.surface} aria-label={title} onKeyDown={closeOnEscape(close)}>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            submit();
          }}
        >
          <DialogBody>
            <DialogTitle>{title}</DialogTitle>
            <DialogContent className={styles.content} data-component-form={def.type}>
              <Form ctx={ctx} value={value} onChange={setValue} editing={!!root} />
            </DialogContent>
            <DialogActions className={styles.actions}>
              {problem ? (
                <span className={styles.problem} role="alert" data-testid="component-problem">
                  {problem}
                </span>
              ) : null}
              <Button type="submit" appearance="primary" disabled={!!problem} data-testid="component-ok">
                OK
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

function ComponentOverlay() {
  const state = useEditor((s) => componentsExt(s.view).dialog);
  const doc = useEditor((s) => s.doc);
  if (!state || !doc) return null;
  const def = componentDef(state.type);
  if (!def || !doc.slides[state.slide]) return null;
  if (state.root && !readObject(doc, state.slide, state.root)) return null;
  return (
    <ComponentDialog key={`${state.type}:${state.slide}:${state.root ?? 'novo'}`} state={state} def={def} doc={doc} />
  );
}

export const OVERLAYS: readonly OverlayDef[] = [{ id: 'components.dialog', order: 47, component: ComponentOverlay }];

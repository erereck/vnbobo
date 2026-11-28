/**
 * Pendências do E14 no Rótulo de Variável e no Campo de Texto (dono: L07 — PLANO_F6 L07 "Campo de Texto (+ pendências
 * do E14: duplo clique no rótulo, cor no menu)"):
 *
 * - **duplo clique num Rótulo de Variável** (também dentro de um grupo — o valor do Contador) abre a janela "Rótulo de
 *   Variável" com o TEXTO (`{Placar} pts`) e a COR — como o duplo clique numa forma edita o texto dela (o gesto do
 *   PowerPoint). Num Campo de Texto que é componente, abre o formulário dele; num Campo de Texto comum, as
 *   Configurações de Ação (onde estão a variável, a dica e o limite);
 * - **Cor do Texto…** (botão direito, `component.textColor`): a janela com a paleta; a cor vai pelo MESMO comando da
 *   Página Inicial › Cor da Fonte (`applyRunChange` — controles e formas numa entrada só do desfazer).
 *
 * O duplo clique é ouvido no palco inteiro (como a camada de texto do E09: no Edge o `dblclick` vai para o palco por
 * causa da captura do ponteiro da ferramenta) e o rótulo é achado pela CAIXA dos elementos do render do slide ativo
 * (`data-nv-id`/`data-nv-kind`), o de cima primeiro.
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
} from '@fluentui/react-components';
import type { Color, ControlSpec, ObjectId, SlideId } from '@vnbobo/format';
import { useEffect, useState } from 'react';
import { templateVariablesProblem } from '../../actions/condition.ts';
import { closeOnEscape, openActionsPane } from '../../actions/view.ts';
import { useEditor, useEditorEnv, type EditorEnv } from '../../app/env.tsx';
import type { OverlayDef } from '../../app/extensions.tsx';
import { setControl } from '../../doc/commands/actions.ts';
import { componentRootOf } from '../../doc/f6.ts';
import { readObject, viewSlide } from '../../doc/slide-view.ts';
import { applyRunChange } from '../../text/format.ts';
import { ColorField, ColorPalette, FormRow, TextInput, useFormStyles } from '../form/fields.tsx';
import { plain, textColorOf } from '../form/kit.ts';
import {
  componentsExt,
  openComponentDialog,
  openLabelEdit,
  openTextColorDialog,
  type LabelEditState,
  type TextColorDialogState,
} from '../form/view.ts';
import { TEXTFIELD_TYPE } from './model.ts';

const useStyles = makeStyles({
  surface: { width: '440px', maxWidth: 'calc(100vw - 32px)' },
});

/** Um elemento do render: o ID e a caixa na tela. */
export interface RenderedBox {
  id: ObjectId;
  kind: string;
  rect: { left: number; top: number; right: number; bottom: number };
}

/** O controle (o de CIMA — o último na ordem do DOM) cuja caixa contém o ponto, ou `null`. PURO. */
export function controlAt(boxes: readonly RenderedBox[], x: number, y: number): ObjectId | null {
  for (let i = boxes.length - 1; i >= 0; i--) {
    const b = boxes[i] as RenderedBox;
    if (b.kind !== 'control') continue;
    if (x >= b.rect.left && x <= b.rect.right && y >= b.rect.top && y <= b.rect.bottom) return b.id;
  }
  return null;
}

/** As caixas dos objetos do slide `slide` desenhados dentro do palco (sem o HUD nem a referência). */
function renderedBoxes(viewport: Element, slide: SlideId): RenderedBox[] {
  const out: RenderedBox[] = [];
  for (const el of viewport.querySelectorAll<HTMLElement>('[data-nv-id]')) {
    if (el.closest<HTMLElement>('[data-nv-slide]')?.dataset['nvSlide'] !== slide) continue;
    const r = el.getBoundingClientRect();
    out.push({
      id: el.dataset['nvId'] as ObjectId,
      kind: el.dataset['nvKind'] ?? '',
      rect: { left: r.left, top: r.top, right: r.right, bottom: r.bottom },
    });
  }
  return out;
}

/**
 * O que o duplo clique num controle faz (PURO no documento): `label` = a janela do rótulo; `component` = o formulário
 * do Campo de Texto componente; `actions` = as Configurações de Ação; `null` = nada (não é controle).
 */
export function controlDoubleClick(
  env: EditorEnv,
  slide: SlideId,
  id: ObjectId,
): { kind: 'label' | 'actions' } | { kind: 'component'; root: ObjectId } | null {
  const st = env.store.getState();
  const o = st.doc ? readObject(st.doc, slide, id) : null;
  if (!o || o.kind !== 'control' || o.locked) return null;
  if (o.control.type === 'label') return { kind: 'label' };
  if (o.control.type === 'textInput') {
    const s = viewSlide(st.doc, slide);
    const root = s ? componentRootOf(s.objects as never, id) : null;
    if (root?.component?.type === TEXTFIELD_TYPE) return { kind: 'component', root: root.id };
    return { kind: 'actions' };
  }
  return null;
}

/** Ouve o duplo clique no palco (sem desenhar nada). */
function DoubleClickListener() {
  const env = useEditorEnv();
  useEffect(() => {
    const onDbl = (e: MouseEvent): void => {
      if (e.button !== 0 || e.shiftKey || e.ctrlKey || e.metaKey || e.altKey) return;
      const target = e.target as Element | null;
      const viewport = target?.closest?.('[data-testid="slide-canvas"]');
      if (!viewport || target?.closest?.('.nv-text-editor')) return;
      const st = env.store.getState();
      const slide = st.selection.slide;
      if (!st.doc || !slide || st.view.tool !== 'select' || st.view.editingText || st.view.modals.length) return;
      if (st.view.preview) return;
      const id = controlAt(renderedBoxes(viewport, slide), e.clientX, e.clientY);
      if (!id) return;
      const what = controlDoubleClick(env, slide, id);
      if (!what) return;
      e.preventDefault();
      if (st.selection.objects.length !== 1 || st.selection.objects[0] !== id) st.select({ objects: [id] });
      if (what.kind === 'label') openLabelEdit(env.store, { slide, id });
      else if (what.kind === 'component')
        openComponentDialog(env.store, { type: TEXTFIELD_TYPE, slide, root: what.root, selected: [] });
      else openActionsPane(env, { mode: 'object' });
    };
    window.addEventListener('dblclick', onDbl);
    return () => window.removeEventListener('dblclick', onDbl);
  }, [env]);
  return null;
}

/** Janela "Rótulo de Variável" (duplo clique): o texto e a cor, num comando só. */
function LabelEditDialog({ state }: { state: LabelEditState }) {
  const env = useEditorEnv();
  const styles = useStyles();
  const fs = useFormStyles();
  const doc = useEditor((s) => s.doc);
  useEffect(() => env.store.getState().openModal('components.labelEdit'), [env]);
  const o = doc ? readObject(doc, state.slide, state.id) : null;
  const p = plain(o);
  const control = p?.kind === 'control' && p.control.type === 'label' ? p.control : null;
  const [text, setText] = useState(control?.text ?? '');
  const [color, setColor] = useState<Color>(textColorOf(o) ?? '#000000');
  const close = (): void => openLabelEdit(env.store, null);
  if (!doc || !control) return null;
  const problem = text.trim() ? templateVariablesProblem(text, doc.project.variables) : 'Escreva o texto do rótulo.';
  const submit = (): void => {
    if (problem) return;
    close();
    const style = { ...(control.style ?? { font: 'Arial', size: 18, color: '#000000' }), color };
    const next: ControlSpec = { ...control, text, style };
    env.store.getState().dispatch(setControl, { slide: state.slide, id: state.id, control: next });
  };
  return (
    <Dialog open modalType="modal" onOpenChange={(_, d) => (d.open ? undefined : close())}>
      <DialogSurface className={styles.surface} aria-label="Rótulo de Variável" onKeyDown={closeOnEscape(close)}>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            submit();
          }}
        >
          <DialogBody>
            <DialogTitle>Rótulo de Variável</DialogTitle>
            <DialogContent className={fs.form}>
              <FormRow label="Texto do rótulo" hint="{Nome} vira o valor da variável. Ex.: Placar: {Placar}">
                <TextInput
                  label="Texto do rótulo"
                  fieldKey="label.text"
                  value={text}
                  problem={problem}
                  onChange={setText}
                />
              </FormRow>
              <FormRow label="Cor do texto">
                <ColorField label="Cor do texto" fieldKey="label.color" value={color} onChange={setColor} />
              </FormRow>
            </DialogContent>
            <DialogActions>
              <Button type="submit" appearance="primary" disabled={!!problem} data-testid="label-edit-ok">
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

/** Janela "Cor do Texto" (botão direito no Rótulo de Variável / Campo de Texto). */
function TextColorDialog({ state }: { state: TextColorDialogState }) {
  const env = useEditorEnv();
  const styles = useStyles();
  const doc = useEditor((s) => s.doc);
  useEffect(() => env.store.getState().openModal('components.textColor'), [env]);
  const close = (): void => openTextColorDialog(env.store, null);
  if (!doc) return null;
  const current = textColorOf(readObject(doc, state.slide, state.ids[0] as ObjectId));
  const pick = (c: Color): void => {
    close();
    const st = env.store.getState();
    // a seleção é a do menu (os controles): o mesmo comando da Cor da Fonte
    if (st.selection.slide !== state.slide || st.selection.objects.join() !== state.ids.join())
      st.select({ slide: state.slide, objects: [...state.ids] });
    applyRunChange(env, { kind: 'patch', set: { color: c } }, 'Cor do Texto');
  };
  return (
    <Dialog open modalType="modal" onOpenChange={(_, d) => (d.open ? undefined : close())}>
      <DialogSurface className={styles.surface} aria-label="Cor do Texto" onKeyDown={closeOnEscape(close)}>
        <DialogBody>
          <DialogTitle>Cor do Texto</DialogTitle>
          <DialogContent>
            <ColorPalette label="Cor do Texto" value={current} onPick={pick} />
          </DialogContent>
          <DialogActions>
            <Button type="button" onClick={close}>
              Cancelar
            </Button>
          </DialogActions>
        </DialogBody>
      </DialogSurface>
    </Dialog>
  );
}

function LabelOverlays() {
  const labelEdit = useEditor((s) => componentsExt(s.view).labelEdit);
  const textColor = useEditor((s) => componentsExt(s.view).textColor);
  return (
    <>
      <DoubleClickListener />
      {labelEdit ? <LabelEditDialog key={`${labelEdit.slide}:${labelEdit.id}`} state={labelEdit} /> : null}
      {textColor ? <TextColorDialog key={textColor.ids.join()} state={textColor} /> : null}
    </>
  );
}

export const OVERLAYS: readonly OverlayDef[] = [{ id: 'components.labels', order: 48, component: LabelOverlays }];

/**
 * Sobreposição da ÁREA DE TRANSFERÊNCIA (dono: E06), montada sempre pelo App (`*.overlay.tsx`):
 *
 * - ouvintes dos eventos NATIVOS `copy`/`cut`/`paste` do documento (Ctrl+C/X/V — os comandos deixam
 *   a tecla com o navegador): com o foco no palco/miniaturas, põe/lê o pacote do VNbobo no
 *   `clipboardData` (sem pedir permissão ao navegador). Num campo de texto (Anotações, texto em
 *   edição, caixas) ou com texto da página selecionado, o navegador copia/cola o texto normalmente;
 * - o PINCEL DE FORMATAÇÃO ligado: o próximo objeto selecionado recebe a formatação (uma entrada);
 *   fixo (dois cliques no botão) continua até Esc; cursor de pincel no palco;
 * - os SEMELHANTES selecionados em todos os slides: ir a outro slide do conjunto seleciona os dele;
 *   selecionar outra coisa encerra o conjunto;
 * - as GUIAS fixas do projeto aberto (lidas do navegador ao abrir);
 * - a janela COLAR ESPECIAL (Ctrl+Alt+V): com a formatação de origem ou só o texto.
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
  Radio,
  RadioGroup,
  tokens,
} from '@fluentui/react-components';
import type { ObjectId } from '@vnbobo/format';
import { useEffect, useState } from 'react';
import { useEditor, useEditorEnv, type EditorEnv } from '../app/env.tsx';
import type { OverlayDef } from '../app/extensions.tsx';
import { loadStoredGuides } from '../canvas/guides/view.ts';
import { isTypingTarget } from '../commands-ui/shortcuts.ts';
import { formatObjects } from '../doc/commands/arrange.ts';
import type { Selection } from '../doc/selection.ts';
import type { EditorStore } from '../doc/store.ts';
import {
  copySelection,
  cutSelection,
  fillClipboardData,
  pasteFromButton,
  pasteFromData,
  pastePlainText,
} from './actions.ts';
import { clipboardExt, clipOf, openPasteSpecial, setPainter, setSimilarSet, similarSet } from './state.ts';

/** Há texto da PÁGINA selecionado (o usuário quer copiar esse texto, não o objeto)? */
function pageTextSelected(): boolean {
  try {
    const sel = typeof document !== 'undefined' ? document.getSelection() : null;
    return !!sel && !sel.isCollapsed && sel.toString().trim() !== '';
  } catch {
    return false;
  }
}

/** O editor (e não um campo, uma janela ou a prévia) fica com este evento de área de transferência? */
function ours(store: EditorStore, e: ClipboardEvent): boolean {
  if (e.defaultPrevented) return false;
  if (isTypingTarget(e.target) || isTypingTarget(typeof document !== 'undefined' ? document.activeElement : null))
    return false;
  const v = store.getState().view;
  return !!store.getState().doc && !v.modals.length && v.preview === null && !v.editingText;
}

/** Liga os ouvintes `copy`/`cut`/`paste` no documento. Devolve o "desligar". */
export function installClipboardListeners(env: EditorEnv, target: Document = document): () => void {
  const copyOrCut = (cut: boolean) => (e: ClipboardEvent) => {
    if (!ours(env.store, e) || pageTextSelected() || !e.clipboardData) return;
    const pkg = cut ? cutSelection(env) : copySelection(env);
    if (!pkg) return;
    e.preventDefault();
    fillClipboardData(e.clipboardData, pkg);
  };
  const onCopy = copyOrCut(false);
  const onCut = copyOrCut(true);
  const onPaste = (e: ClipboardEvent): void => {
    if (!ours(env.store, e)) return;
    e.preventDefault();
    // o `clipboardData` só vale DURANTE o evento: `pasteFromData` lê tudo antes do 1º `await`
    void pasteFromData(env, e.clipboardData);
  };
  target.addEventListener('copy', onCopy);
  target.addEventListener('cut', onCut);
  target.addEventListener('paste', onPaste);
  return () => {
    target.removeEventListener('copy', onCopy);
    target.removeEventListener('cut', onCut);
    target.removeEventListener('paste', onPaste);
  };
}

const sameIds = (a: readonly ObjectId[], b: readonly ObjectId[]): boolean =>
  a.length === b.length && a.every((x) => b.includes(x));

/**
 * Pincel e semelhantes acompanham a SELEÇÃO (assinatura do store). Devolve o "desligar".
 * - Pincel ligado: a seleção mudou para outro(s) objeto(s) = pinta (uma entrada); sem fixar,
 *   desliga; seleção vazia sem fixar = desliga (Esc).
 * - Semelhantes: foi para outro slide do conjunto (seleção vazia) = seleciona os dele; selecionou
 *   outra coisa = o conjunto acaba.
 */
export function watchPainterAndSimilar(env: EditorEnv): () => void {
  let prev: Selection = env.store.getState().selection;
  let busy = false;
  return env.store.subscribe((s) => {
    const sel = s.selection;
    if (sel === prev || busy) return;
    const before = prev;
    prev = sel;
    busy = true;
    try {
      const painter = clipboardExt(s.view).painter;
      if (painter && sel.slide) {
        const fresh = sel.objects.filter(
          (id) => !(sel.slide === painter.source.slide && painter.source.ids.includes(id)),
        );
        if (sel.objects.length && fresh.length && !sameIds(sel.objects, before.objects)) {
          s.dispatch(formatObjects, {
            targets: [{ slide: sel.slide, ids: fresh }],
            format: painter.format,
            label: 'Pincel de Formatação',
          });
          if (!painter.sticky) setPainter(env, null);
        } else if (!sel.objects.length && !painter.sticky) setPainter(env, null);
      }
      const set = similarSet(env.store.getState().view);
      if (set) {
        const here = sel.slide ? set.hits.find((h) => h.slide === sel.slide) : undefined;
        if (sel.slide !== before.slide && !sel.objects.length) {
          // navegando: no slide do conjunto, os semelhantes dele ficam selecionados; nos outros, nada muda
          if (here) env.store.getState().select({ objects: [...here.ids] });
        } else if (!here || !sameIds(sel.objects, here.ids)) setSimilarSet(env, null);
      }
    } finally {
      busy = false;
      prev = env.store.getState().selection;
    }
  });
}

/** Cursor de pincel no palco enquanto o Pincel de Formatação está ligado. */
const BRUSH_CURSOR =
  "url(\"data:image/svg+xml;utf8,<svg xmlns='http://www.w3.org/2000/svg' width='24' height='24' viewBox='0 0 24 24'><path d='M3 21c3 0 5-1 5-4 0-1.7-1.3-3-3-3s-2 1.3-2 3c0 1.2-.5 2-1 2.5' fill='%23C43E1C' stroke='white'/><path d='M7 13 18 2l4 4-11 11z' fill='white' stroke='black'/></svg>\") 2 22, copy";

function PainterCursor() {
  const on = useEditor((s) => clipboardExt(s.view).painter !== null);
  if (!on) return null;
  return (
    <style data-nv-format-painter="">{`[data-testid="slide-canvas"], [data-testid="slide-canvas"] * { cursor: ${BRUSH_CURSOR} !important; }`}</style>
  );
}

const useStyles = makeStyles({
  hint: { fontSize: tokens.fontSizeBase200, color: tokens.colorNeutralForeground3 },
});

/** Colar Especial (Ctrl+Alt+V). */
function PasteSpecialDialog() {
  const env = useEditorEnv();
  const styles = useStyles();
  const mem = clipOf(env.store);
  const [choice, setChoice] = useState<'vnbobo' | 'text'>(mem ? 'vnbobo' : 'text');
  useEffect(() => env.store.getState().openModal('clipboard.pasteSpecial'), [env]);
  // o foco vai para a opção marcada (setas trocam, Enter = OK, como no PowerPoint). O Fluent foca o
  // 1º focável no mesmo quadro em que monta; se o modo modal do tabster ainda não pegou a janela,
  // ela fica `aria-hidden` e o foco cai na própria superfície (medido no happy-dom, intermitente):
  // focar a opção DEPOIS liga o modo modal na janela certa.
  useEffect(() => {
    const t = setTimeout(() => {
      // (a superfície do Fluent não aceita `ref` tipado: o `DialogSurfaceElement` é `never`)
      const el = document.querySelector<HTMLElement>('[data-testid="paste-special"]');
      if (!el || (el.contains(document.activeElement) && document.activeElement !== el)) return;
      el.querySelector<HTMLInputElement>('input[type="radio"]:checked:not(:disabled)')?.focus();
    }, 0);
    return () => clearTimeout(t);
  }, []);
  const close = (): void => openPasteSpecial(env, false);
  const ok = (): void => {
    close();
    void (choice === 'vnbobo' ? pasteFromButton(env) : pastePlainText(env));
  };
  const what = mem
    ? mem.pkg.kind === 'slides'
      ? `${mem.pkg.slides?.length ?? 0} slide(s) de "${mem.pkg.source.projectTitle}"`
      : `${mem.pkg.objects?.length ?? 0} objeto(s) de "${mem.pkg.source.projectTitle}"`
    : 'o conteúdo da área de transferência';
  return (
    <Dialog open modalType="modal" onOpenChange={(_, d) => (d.open ? undefined : close())}>
      <DialogSurface aria-label="Colar Especial" data-testid="paste-special">
        <DialogBody>
          <DialogTitle>Colar Especial</DialogTitle>
          <DialogContent>
            <p className={styles.hint}>Origem: {what}</p>
            <RadioGroup value={choice} onChange={(_, d) => setChoice(d.value as 'vnbobo' | 'text')}>
              <Radio value="vnbobo" label="Objetos do VNbobo (manter a formatação de origem)" disabled={!mem} />
              <Radio value="text" label="Texto sem formatação" />
            </RadioGroup>
          </DialogContent>
          <DialogActions>
            <Button appearance="primary" onClick={ok}>
              OK
            </Button>
            <Button onClick={close}>Cancelar</Button>
          </DialogActions>
        </DialogBody>
      </DialogSurface>
    </Dialog>
  );
}

function ClipboardOverlay() {
  const env = useEditorEnv();
  const open = useEditor((s) => clipboardExt(s.view).pasteSpecial === true);
  const projectId = useEditor((s) => s.doc?.project.id ?? null);
  useEffect(() => installClipboardListeners(env), [env]);
  useEffect(() => watchPainterAndSimilar(env), [env]);
  // guias fixas do projeto aberto (guardadas no navegador) e nada de Pincel/semelhantes de outro projeto
  useEffect(() => {
    if (!projectId) return;
    loadStoredGuides(env);
    setPainter(env, null);
    setSimilarSet(env, null);
  }, [env, projectId]);
  return (
    <>
      <PainterCursor />
      {open ? <PasteSpecialDialog /> : null}
    </>
  );
}

export const OVERLAYS: readonly OverlayDef[] = [{ id: 'clipboard', order: 40, component: ClipboardOverlay }];

/**
 * ARRASTAR slides para reordenar (faixa de miniaturas e Classificação de Slides — E04): ponteiro
 * com limiar (abaixo dele é clique), arrasta a seleção inteira (ou só o slide, se não estava
 * selecionado), linha indicadora, rolagem automática perto das bordas, Esc cancela, soltar no
 * lugar não muda nada. No fim, UM comando (`moveSlides`) = um desfazer; o aviso dos links
 * relativos que mudaram de destino (com "Fixar destino antigo") sai do store. O destino vem de
 * `targetAt` (linhas virtualizadas — nunca dos elementos montados: a linha arrastada sai da tela
 * durante a rolagem).
 *
 * Ponteiro próprio em vez do dnd-kit (desvio do PLANO_F4, registrado no CONTRACT): o dnd-kit
 * acha o destino pelos retângulos dos elementos MONTADOS, e numa lista virtualizada as linhas
 * entram e saem do DOM durante a rolagem automática; aqui o destino é uma conta pura sobre as
 * linhas (`drag.ts`, testada sem DOM).
 */
import type { SlideId } from '@vnbobo/format';
import {
  useEffect,
  useRef,
  useState,
  type DragEvent as ReactDragEvent,
  type PointerEvent as ReactPointerEvent,
  type RefObject,
} from 'react';
import { useEditorEnv } from '../app/env.tsx';
import { moveSlides } from '../doc/commands/slides.ts';
import type { EditorDoc } from '../doc/model.ts';
import { autoScrollStep, dragSet, wouldChange, type DropTarget } from './drag.ts';

/** Distância (px) que o ponteiro precisa andar para virar arrasto (senão é clique). */
export const DRAG_THRESHOLD = 6;

export interface SlideDrag<T extends DropTarget> {
  ids: SlideId[];
  target: T | null;
  clientX: number;
  clientY: number;
}

export function useSlideDrag<T extends DropTarget>(opts: {
  container: RefObject<HTMLElement | null>;
  /** Destino com o ponteiro em (clientX, clientY). */
  targetAt: (clientX: number, clientY: number) => T | null;
  /** A rolagem automática mexeu no `scrollTop` (o componente atualiza a janela visível). */
  onAutoScroll: (scrollTop: number) => void;
}) {
  const env = useEditorEnv();
  const [drag, setDragState] = useState<SlideDrag<T> | null>(null);
  // a FONTE do arrasto é a ref, atualizada na hora (o estado só redesenha): antes a ref vinha do
  // último render, e o quadro da rolagem automática regravava o arrasto com o ponteiro VELHO por
  // cima do `pointermove` mais novo — parado na borda, a rolagem andava 1 px por quadro (Edge, E04)
  const dragRef = useRef<SlideDrag<T> | null>(null);
  const setDrag = (next: SlideDrag<T> | null): void => {
    dragRef.current = next;
    setDragState(next);
  };
  const pending = useRef<{ id: SlideId; x: number; y: number; pointerId: number } | null>(null);
  const suppressClick = useRef(false);
  /**
   * Engole SÓ o clique que o navegador manda junto com o soltar do arrasto (mesma tarefa de entrada) e
   * libera logo depois: com a captura no contêiner, soltar fora de uma miniatura não gera clique de
   * item, e o próximo clique de verdade não pode ser engolido.
   */
  const suppressClickOnce = (): void => {
    suppressClick.current = true;
    setTimeout(() => (suppressClick.current = false), 0);
  };
  const latest = useRef(opts);
  latest.current = opts;
  const dragging = drag !== null;

  // rolagem automática perto das bordas
  useEffect(() => {
    if (!dragging) return;
    let raf = 0;
    const tick = (): void => {
      const el = latest.current.container.current;
      const d = dragRef.current;
      if (el && d) {
        const r = el.getBoundingClientRect();
        const dy = autoScrollStep(d.clientY, r.top, r.bottom);
        if (dy) {
          const before = el.scrollTop;
          el.scrollTop = Math.max(0, Math.min(el.scrollHeight - el.clientHeight, before + dy));
          if (el.scrollTop !== before) {
            latest.current.onAutoScroll(el.scrollTop);
            setDrag({ ...d, target: latest.current.targetAt(d.clientX, d.clientY) });
          }
        }
      }
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [dragging]);

  // Esc cancela (antes do "limpar seleção" do atalho global)
  useEffect(() => {
    if (!dragging) return;
    const onKey = (e: KeyboardEvent): void => {
      if (e.key !== 'Escape') return;
      e.preventDefault();
      e.stopPropagation();
      pending.current = null;
      setDrag(null);
      // o botão continua apertado: o clique que vier com o soltar não seleciona (e só ele)
      suppressClick.current = true;
      window.addEventListener('pointerup', suppressClickOnce, { once: true, capture: true });
    };
    window.addEventListener('keydown', onKey, { capture: true });
    return () => window.removeEventListener('keydown', onKey, { capture: true });
  }, [dragging]);

  const onItemPointerDown = (e: ReactPointerEvent, id: SlideId): void => {
    if (e.button !== 0 || e.ctrlKey || e.shiftKey || e.metaKey || e.altKey) return;
    pending.current = { id, x: e.clientX, y: e.clientY, pointerId: e.pointerId };
  };

  const onPointerMove = (e: ReactPointerEvent): void => {
    const d = dragRef.current;
    if (d) {
      setDrag({ ...d, clientX: e.clientX, clientY: e.clientY, target: opts.targetAt(e.clientX, e.clientY) });
      return;
    }
    const p = pending.current;
    if (!p || p.pointerId !== e.pointerId) return;
    if (Math.hypot(e.clientX - p.x, e.clientY - p.y) < DRAG_THRESHOLD) return;
    const st = env.store.getState();
    const doc = st.doc;
    if (!doc) return;
    st.setView({ focus: 'slides' });
    const ids = dragSet(doc.project, st.selection.slides, p.id);
    if (!st.selection.slides.includes(p.id)) st.select({ slide: p.id, slides: [p.id] });
    try {
      opts.container.current?.setPointerCapture(e.pointerId);
    } catch {
      // happy-dom / ponteiro já solto
    }
    setDrag({ ids, target: opts.targetAt(e.clientX, e.clientY), clientX: e.clientX, clientY: e.clientY });
  };

  const finish = (e: ReactPointerEvent, commit: boolean): void => {
    const d = dragRef.current;
    pending.current = null;
    if (!d) return;
    suppressClickOnce();
    try {
      opts.container.current?.releasePointerCapture(e.pointerId);
    } catch {
      // já solto
    }
    setDrag(null);
    const to = commit ? opts.targetAt(e.clientX, e.clientY) : null;
    const st = env.store.getState();
    const before = st.doc as EditorDoc | null;
    if (!to || !before) return;
    const move = { chapter: to.chapter, section: to.section, index: to.index };
    if (!wouldChange(before.project, d.ids, move)) return;
    st.dispatch(moveSlides, { ids: d.ids, to: move });
  };

  return {
    drag,
    onItemPointerDown,
    /** O clique que segue um arrasto não seleciona (devolve `true` = ignore este clique). */
    consumeClick(): boolean {
      if (!suppressClick.current) return false;
      suppressClick.current = false;
      return true;
    },
    containerHandlers: {
      onPointerMove,
      onPointerUp: (e: ReactPointerEvent) => finish(e, true),
      onPointerCancel: (e: ReactPointerEvent) => finish(e, false),
      // arrasto NATIVO do navegador (texto selecionado, imagem) cancelaria o ponteiro no meio
      onDragStart: (e: ReactDragEvent) => e.preventDefault(),
    },
  };
}

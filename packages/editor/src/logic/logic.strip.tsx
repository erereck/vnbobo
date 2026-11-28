/**
 * SELOS DA LÓGICA na faixa de miniaturas e na Classificação de Slides (dono: L06 — PLANO_F6 regra 8 e L06 (h);
 * F6_DESENHO §D5.7; ponto de extensão `STRIP_LAYERS` da W9): o que dispara sozinho nunca é invisível — cada slide
 * mostra os ícones da lógica dele, com a FRASE de cada um na dica (e no leitor de tela):
 *
 * - **ƒ** objeto com condição (Visível/Habilitado quando…, Trocar imagem conforme…);
 * - **⏱** temporizador (o "Avançar após N s para: Slide…/Fazer ações…" e os das Regras do Slide);
 * - **↷** "Mostrar na sequência só quando…" (também em seção ainda não carregada — a cópia `Section.conditional`);
 * - **⛔** "Só deixar avançar quando…";
 * - **✦** Regras do Slide.
 *
 * Barato por desenho: o selo de cada slide é memoizado pela referência do slide e do projeto (`slideLogicBadge`).
 */
import type { SlideId } from '@vnbobo/format';
import { useCallback } from 'react';
import { useEditor } from '../app/env.tsx';
import type { StripBadge, StripLayerDef } from '../thumbnails/ext.ts';
import { slideLogicBadge } from './model.ts';

function useLogicBadges(): ((slide: SlideId) => StripBadge | null) | null {
  const doc = useEditor((s) => s.doc);
  const fn = useCallback(
    (slide: SlideId): StripBadge | null => {
      if (!doc) return null;
      const b = slideLogicBadge(doc, slide);
      return b ? { label: b.label, tip: b.phrases.join(' · '), tone: 'neutral' } : null;
    },
    [doc],
  );
  return doc ? fn : null;
}

export const STRIP_LAYERS: readonly StripLayerDef[] = [{ id: 'logic.badges', order: 40, useBadges: useLogicBadges }];

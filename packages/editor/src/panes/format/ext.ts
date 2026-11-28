/**
 * Ponto de extensão do painel FORMATAR (contrato do arquiteto do editor — esqueleto da F5, W9;
 * docs/PLANO_F5.md §2). PURO: só tipos e a regra de recolher.
 *
 * Seções de OUTRAS tarefas dentro das guias do Formatar, sem editar `FormatPane.tsx`:
 *
 * - `panes/format/pose.tsx` (dono: V04) — **Pose ▾** de um sprite do palco cuja imagem é de um
 *   personagem (grava `overrides.image` com o alcance da V02);
 * - `src/<área>/<nome>.format.tsx` de qualquer tarefa (ex. `src/link/inheritance.format.tsx`, V02 —
 *   as propriedades sobrescritas nesta fala com **Restaurar herança**).
 *
 * Cada módulo exporta `FORMAT_SECTIONS: readonly FormatSectionDef[]`. O painel (`FormatPane.tsx`)
 * desenha a seção com o MESMO título/estilo das dele, na guia pedida (`tabs`), antes (`start`) ou depois
 * (`end`, padrão) das seções da guia; `when` decide se ela aparece (puro, barato: roda a cada render do
 * painel). A seção monta de novo quando a seleção, o slide ou a guia mudam (como as do painel), então
 * estado local (um menu aberto) não vaza entre objetos. Mudança no documento: só por comando
 * (`dispatch`); campo digitado: `PendingInput` de `ui.tsx` (edição pendente).
 *
 * Importe daqui só TIPOS: o painel recolhe o seu arquivo; o seu arquivo não importa o painel.
 */
import type { ComponentType } from 'react';
import type { Slide, SlideId } from '@vnbobo/format';
import type { EditorEnv } from '../../app/env.tsx';
import { collectContributions } from '../../app/collect.ts';
import type { EditorDoc } from '../../doc/model.ts';
import type { ReadonlyObject } from '../../doc/slide-view.ts';
import type { FormatTab } from './view.ts';

/** O que o painel sabe da seleção (o mesmo que ele usa para as seções dele). */
export interface FormatSectionContext {
  readonly env: EditorEnv;
  readonly doc: EditorDoc;
  readonly slideId: SlideId;
  /** O slide VISTO (`viewSlide`). */
  readonly slide: Slide;
  /** Objetos selecionados (vistos, congelados), na ordem da seleção; [] no modo Plano de Fundo. */
  readonly objects: readonly ReadonlyObject[];
  /** O painel mostra o PLANO DE FUNDO (sem seleção ou Design › Formatar Plano de Fundo). */
  readonly background: boolean;
  /** Guia aberta. */
  readonly tab: FormatTab;
}

export interface FormatSectionProps {
  readonly ctx: FormatSectionContext;
}

export interface FormatSectionDef {
  /** ID estável (`character.pose`, `link.inheritance`). */
  readonly id: string;
  readonly order: number;
  /** Título da seção, como as do painel ("Pose", "Herança"). */
  readonly title: string;
  /** Guias em que a seção pode aparecer (`picture` = Imagem; `fill` também é a do Plano de Fundo). */
  readonly tabs: readonly FormatTab[];
  /** Antes (`start`) ou depois (`end`, padrão) das seções da guia. */
  readonly placement?: 'start' | 'end';
  /** Aparece? Padrão: sempre (nas guias pedidas). */
  when?(ctx: FormatSectionContext): boolean;
  readonly component: ComponentType<FormatSectionProps>;
}

/** Módulo `pose.tsx` / `*.format.tsx`. */
export interface FormatSectionsModule {
  readonly FORMAT_SECTIONS: readonly FormatSectionDef[];
}

export function collectFormatSections(modules: Readonly<Record<string, unknown>>): FormatSectionDef[] {
  return collectContributions<FormatSectionDef>(modules, 'FORMAT_SECTIONS', 'Formatar');
}

/** As seções que valem na guia `ctx.tab`, separadas por lugar (na ordem). */
export function formatSectionsFor(
  defs: readonly FormatSectionDef[],
  ctx: FormatSectionContext,
): { start: FormatSectionDef[]; end: FormatSectionDef[] } {
  const on = defs.filter((d) => d.tabs.includes(ctx.tab) && (d.when ? d.when(ctx) : true));
  return {
    start: on.filter((d) => d.placement === 'start'),
    end: on.filter((d) => d.placement !== 'start'),
  };
}

/**
 * Ponto de extensão do PAINEL DE ANIMAÇÃO (contrato do arquiteto do editor — esqueleto da F5, W9;
 * docs/EDITOR.md §12.1, docs/PLANO_F5.md §2). PURO: só tipos e a regra de recolher.
 *
 * O arquivo `panes/animation/typewriter-row.tsx` (dono: V02 — PLANO_F5 §3) exporta
 * `ANIMATION_EXTENSIONS: readonly AnimationPaneExtension[]`, recolhido por `import.meta.glob` em
 * `AnimationPane.tsx` (ausente = nada muda). Sem editar o painel, a tarefa:
 *
 * - **`fixed`**: mostra SEÇÕES FIXAS — a "Máquina de escrever do layout" e as entradas do layout que o
 *   resolvedor ACRESCENTA à timeline do slide visto. As linhas fixas têm o mesmo desenho das outras
 *   (família, objeto, efeito, barra de tempo), mas NÃO são selecionáveis, arrastáveis nem apagáveis
 *   (Delete/setas/Shift só andam nas linhas da timeline); a dica diz onde mudar e o botão opcional da
 *   seção roda um comando de interface pelo ID (ex. `view.master` — "Editar no Slide Mestre");
 * - **`timelineSlide`**: escolhe DE QUAL SLIDE o painel lista a timeline editável (padrão: `viewSlide`).
 *   Com o slide visto RESOLVIDO (V02, marco 1) a resposta certa é o CRU (`rawSlide`): a lista mostra só
 *   as animações gravadas no slide e as sintetizadas aparecem só nas seções fixas. O 1º que responder
 *   (não `undefined`) vence.
 *
 * O resto da área de animação (`animation/view.ts` — `activeEffects`, a faixa Animações, os comandos de
 * `doc/commands/animation.ts`) continua lendo o que lia: trocar para o cru é a AUDITORIA dos
 * consumidores de `viewSlide` do marco 1 da V02 (pedidos ao arquiteto do editor).
 *
 * Importe daqui só TIPOS (`import type`): o painel recolhe o seu arquivo; o seu arquivo não importa o
 * painel.
 */
import type { Slide, SlideId } from '@vnbobo/format';
import type { PresetFamily } from '../../animation/presets.ts';
import { collectContributions } from '../../app/collect.ts';
import type { EditorDoc } from '../../doc/model.ts';

/** Uma linha FIXA (não editável) — o desenho é o das linhas da timeline. */
export interface AnimationFixedRow {
  /** Chave estável dentro da seção (`typewriter`, `entrance:<objeto>`). */
  readonly key: string;
  /** Família (cor e símbolo, como na galeria): `entr` para a máquina de escrever e as entradas. */
  readonly family: PresetFamily | 'custom';
  /** Nome do objeto animado (a vaga `dialogue`, o ▶). */
  readonly objectName: string;
  /** Efeito, como as outras linhas ("Máquina de escrever (por letra)", "Zoom"). */
  readonly label: string;
  /** Início e fim na prévia (ms), como `AnimationRow.start/end` (a barra usa a escala do painel). */
  readonly start: number;
  readonly end: number;
  /** Dica da linha (de onde vem e onde se muda: "Do layout Caixa ADV — muda-se no Slide Mestre"). */
  readonly tip?: string;
}

/** Botão de uma seção fixa: um comando de INTERFACE pelo ID (planejado aparece desabilitado). */
export interface AnimationFixedCommand {
  readonly id: string;
  /** Rótulo do botão ("Editar no Slide Mestre"). */
  readonly label: string;
}

/** Uma seção fixa da lista. */
export interface AnimationFixedSection {
  /** Título ("Do layout: Caixa ADV"). */
  readonly title: string;
  readonly rows: readonly AnimationFixedRow[];
  /** Antes (`start`, padrão — o que o layout faz vem no começo da fala) ou depois da timeline. */
  readonly placement?: 'start' | 'end';
  readonly command?: AnimationFixedCommand;
}

/** O que o painel passa a `fixed`. */
export interface AnimationRowsContext {
  readonly doc: EditorDoc;
  readonly slideId: SlideId;
  /** O slide cuja timeline o painel LISTA (o de `timelineSlide`, senão o visto). */
  readonly slide: Slide;
  /** O slide VISTO (`viewSlide` — na F5, o resolvido, com a máquina de escrever sintetizada). */
  readonly viewed: Slide;
}

export interface AnimationPaneExtension {
  /** ID estável (`layout.typewriter`). */
  readonly id: string;
  readonly order: number;
  /**
   * Seções fixas do slide (`null`/[] = nada). Chamado com o documento e o slide da vez — memoizado pelo
   * painel por (`doc`, slide): barato, sem efeito colateral.
   */
  fixed?(ctx: AnimationRowsContext): AnimationFixedSection | readonly AnimationFixedSection[] | null;
  /** Slide cuja timeline o painel lista e edita (`undefined` = não opina; `null` = sem slide). */
  timelineSlide?(doc: EditorDoc, slideId: SlideId): Slide | null | undefined;
}

/** Módulo `panes/animation/typewriter-row.tsx`. */
export interface AnimationExtensionsModule {
  readonly ANIMATION_EXTENSIONS: readonly AnimationPaneExtension[];
}

/** As extensões dos módulos recolhidos (ordem, ID único). */
export function collectAnimationExtensions(modules: Readonly<Record<string, unknown>>): AnimationPaneExtension[] {
  return collectContributions<AnimationPaneExtension>(modules, 'ANIMATION_EXTENSIONS', 'Painel de Animação');
}

/** As seções fixas de todas as extensões, na ordem (cada `fixed` pode devolver uma ou várias). */
export function fixedSections(
  exts: readonly AnimationPaneExtension[],
  ctx: AnimationRowsContext,
): AnimationFixedSection[] {
  return exts.flatMap((e) => {
    const r = e.fixed?.(ctx) ?? null;
    if (!r) return [];
    const list = Array.isArray(r) ? (r as readonly AnimationFixedSection[]) : [r as AnimationFixedSection];
    return list.filter((s) => s.rows.length > 0);
  });
}

/** O slide que o painel lista: o 1º `timelineSlide` que responder, senão `fallback` (o visto). */
export function listedTimelineSlide(
  exts: readonly AnimationPaneExtension[],
  doc: EditorDoc | null,
  slideId: SlideId | null,
  fallback: Slide | null,
): Slide | null {
  if (!doc || !slideId) return fallback;
  for (const e of exts) {
    const s = e.timelineSlide?.(doc, slideId);
    if (s !== undefined) return s;
  }
  return fallback;
}

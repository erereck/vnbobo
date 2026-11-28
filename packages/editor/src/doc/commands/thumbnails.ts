/**
 * Comandos da FAIXA DE MINIATURAS que não são do núcleo (dono: E04 — docs/EDITOR.md §3.3):
 *
 * - **Renomear Slide** (`Slide.name`): o nome aparece na miniatura, no `SlidePicker`, nas frases
 *   da lista de ações, no Localizar e no Verificar. O número de um slide muda quando se insere
 *   outro antes; o nome e o ID, não.
 *
 * O resto usa o núcleo (E01) direto: mover (arrastar, Ctrl+↑/↓) = `moveSlides` (o destino é
 * calculado na interface — `thumbnails/drag.ts`); "Excluir e Redirecionar…" = `deleteSlides` com
 * `retargetTo` (links e saves vão para o slide escolhido no `SlidePicker`); seções =
 * `commands/sections.ts`. O aviso dos links relativos que mudaram de destino (com "Fixar destino
 * antigo") sai do próprio store depois de qualquer comando que muda a sequência.
 */
import type { Draft } from 'immer';
import type { Slide, SlideId } from '@vnbobo/format';
import { CommandError, defineCommand, requireLoaded, type ContractSamples } from '../command.ts';

/** Tamanho máximo de um nome de slide (cabe numa linha da miniatura e numa frase). */
export const SLIDE_NAME_MAX = 80;

export interface RenameSlideArgs {
  slide: SlideId;
  /** Nome novo; vazio = tirar o nome. Espaços repetidos viram um só. */
  name: string;
}

export const renameSlide = defineCommand<RenameSlideArgs>({
  id: 'slide.rename',
  label: 'Renomear slide',
  apply(draft, args) {
    requireLoaded(draft, args.slide);
    const name = args.name.replace(/\s+/g, ' ').trim();
    if (name.length > SLIDE_NAME_MAX) {
      throw new CommandError(`O nome do slide pode ter até ${SLIDE_NAME_MAX} caracteres.`);
    }
    const s = draft.slides[args.slide] as Draft<Slide>;
    if ((s.name ?? '') === name) return;
    if (name) s.name = name;
    else delete s.name;
  },
});

// ---------------------------------------------------------------------------
// Amostras do teste de contrato (test/doc-contract.test.ts)
// ---------------------------------------------------------------------------

export const CONTRACT_SAMPLES: ContractSamples = {
  'slide.rename': (f) => [
    { slide: f.slide, name: 'Parque (hub)' },
    { slide: f.slide, name: '' },
  ],
};

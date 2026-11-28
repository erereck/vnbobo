/**
 * Mensagens entre a página e o Worker do MAPA DO JOGO (F6, L09) — o MESMO desenho do Worker do Verificar (E13,
 * `verify/protocol.ts`): a página manda só o que MUDOU (slide com outra referência = mudou), em LOTES pequenos; o
 * Worker guarda o projeto e os slides por ID e, no `run`, monta as seções pela ordem do `project.json`, o grafo
 * (`buildMapGraph`) e o layout em camadas (`layout.ts`) do capítulo/seção pedidos. O grafo fica em cache até chegar
 * projeto ou slide novo; o layout, por (capítulo, seção).
 */
import type { ChapterId, Project, SectionId, Slide } from '@vnbobo/format';
import type { MapResult } from './model.ts';

/** Da página para o Worker. */
export type ToMapWorker =
  /** Esquece tudo (outro projeto, ou a página perdeu a conta do que mandou). */
  | { readonly type: 'reset' }
  | { readonly type: 'project'; readonly project: Project }
  /** Slides novos ou mudados (por ID; o mesmo ID substitui). */
  | { readonly type: 'slides'; readonly slides: readonly Slide[] }
  /** Grafo + layout com o que já recebeu, para o capítulo/seção (`null` = todos). */
  | {
      readonly type: 'run';
      readonly id: number;
      readonly chapter: ChapterId | null;
      readonly section: SectionId | null;
    };

/** Do Worker para a página. */
export type FromMapWorker =
  | { readonly type: 'result'; readonly id: number; readonly result: MapResult }
  | { readonly type: 'error'; readonly id: number; readonly message: string };

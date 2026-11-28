/**
 * Depois da F8 (PE53, S0 do plantão — `docs/CONTRATO_MUDANCAS.md`, "Pedidos da adoção da 90f5214 (PE51–PE53)"): A
 * CONTA de imagens de um slide RESOLVIDO, a MESMA para o plano do "Baixar capítulo" (`player/src/offline.ts`) e para o
 * planejador dos pacotes de mídia (`deploy/src/media-packs.ts`: o uso por capítulo e o `MediaPackInfo.sections`).
 *
 * - `shown`: o que montar o slide pode pedir (`collectAssetIds` do resolvido — objetos, os do layout, fundo, ações,
 *   sobrescritas) MAIS o retrato de cada fala visível (`ResolvedLine.portrait`: o `line.portrait` explícito, senão a
 *   pose de `line.expression`, senão o `icon`) — mesmo quando o layout não tem vaga de retrato (a fala CITA a pose; um
 *   jogador sem rede não pode ficar sem ela se outra versão do layout a mostrar). Superconjunto do `mountAssetIds` do
 *   runtime (que não leva o mundo daqui).
 * - `dynamic`: as imagens que podem aparecer por expressão (`collectDynamicAssetIds`) — cada consumidor tem a política
 *   dele (o offline baixa; o planejador deixa soltas com o motivo `expressao`).
 */
import type { AssetId } from './types/common.ts';
import type { Project } from './types/project.ts';
import type { ResolvedSlide } from './resolve.ts';
import { collectAssetIds, collectDynamicAssetIds } from './walk.ts';

export interface PlayAssets {
  readonly shown: Set<AssetId>;
  readonly dynamic: Set<AssetId>;
}

export function playAssetIds(
  r: Pick<ResolvedSlide, 'slide' | 'lines'>,
  project: Pick<Project, 'assets' | 'chapters'>,
): PlayAssets {
  const shown = collectAssetIds(r.slide);
  for (const l of r.lines) if (l.portrait) shown.add(l.portrait);
  return { shown, dynamic: collectDynamicAssetIds(r.slide, project) };
}

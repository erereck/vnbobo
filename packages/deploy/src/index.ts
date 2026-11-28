/**
 * @vnbobo/deploy — publicação com 1 clique (F7): `publish.json`, plano → confirmação → envio (GitHub Pages por git
 * HTTP inteligente, Cloudflare Workers com estáticos, Vercel, pacote do itch.io, .zip), cofre de credenciais (DPAPI),
 * transporte com hosts fixos e redator. Node. Entradas: `.` (este barril), `./limits` (PURO: limites das hospedagens)
 * e `./testing` (hospedagens FALSAS em `127.0.0.1` e o canário).
 *
 * Desenho normativo: `docs/F7_DESENHO.md`. Plano e donos: `docs/PLANO_F7.md`, `packages/deploy/CONTRACT.md`.
 *
 * Este barril é do ARQUITETO DA F7: agentes não acrescentam exports aqui (API pública nova = pedido no CONTRACT).
 */
export * from './types.ts';
export * from './config.ts';
export * from './errors.ts';
export * from './guards.ts';
export * from './publish-file.ts';
export * from './redact.ts';
export * from './credentials.ts';
export * from './transport.ts';
export * from './driver.ts';
// W14 (arquiteto da F7, pedido 1 do D1): as regras sem passar pelo motorista (B1: retenção; D2: "o que fica de fora")
export { planDeploy, limitRefusals, type PlanDeployInput, type RemoteState, type PublishedState } from './plan.ts';
export {
  exclusionReason,
  partitionForTarget,
  citedPaths,
  parseBuildManifest,
  retainedPaths,
  KIT_FILES,
} from './rules.ts';
export { targetHash, gitBlobSha, cloudflareAssetHash, listSiteFiles } from './site.ts';
export { defaultPagesUrl } from './github.ts';
// Depois da F8 (PE43, plantão — pedido da trilha PACK): o resumo do agrupamento de mídia no plano do itch.io (a CLI e o
// Publicar do editor mostram "Imagens agrupadas: …")
export { mediaPacksLine, planMediaPacksData, type MediaPacksPlanData } from './packages.ts';
// PE48–PE50 (plantão, pedido da trilha PACKER): a linha das soltas, o `retained.json` vazio do export e os motivos
export { mediaPacksLooseLine, RETAINED_EMPTY } from './packages.ts';
export { LOOSE_REASONS, type LooseReason, type LooseImages } from './media-packs.ts';

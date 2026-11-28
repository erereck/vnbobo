/**
 * Assets: toda referência (imagens, rasters, mídia, sons, `setImage`, faixas, faces de fonte)
 * precisa existir no manifesto `project.assets`; com a lista de arquivos (`VerifyOptions.files`),
 * o arquivo de cada asset referenciado também precisa existir no disco.
 *
 * F5: cada asset é conferido onde está GRAVADO — no slide CRU (objetos próprios e as imagens/
 * preenchimentos/textos SOBRESCRITOS, `collectAssetIds`), no LAYOUT de jogo (`collectLayoutAssetIds`)
 * e no PERSONAGEM (`icon`/`sprites`, que viram retrato e pose). Um objeto herdado aparece em toda a
 * cadeia, mas o asset dele é citado uma vez, no slide que o define. Rede de segurança: o que o slide
 * RESOLVIDO usa e nada acima citou é conferido nele.
 *
 * W19 (fechamento; pedido 1 do grupo pipeline): `asset.unsupportedFormat` — o objeto (imagem, mídia, pôster) ou a ação
 * ("Tocar som…", "Trocar imagem…") que cita um asset que EXISTE mas que o navegador não mostra/toca (`kind: 'other'`),
 * onde ele está GRAVADO (o slide cru e o layout). As frases são as do formato (`webFormatIssue`/`webActionIssue`).
 */
import {
  collectAssetIds,
  collectLayoutAssetIds,
  forEachAction,
  forEachLayoutAction,
  forEachObject,
  webActionIssue,
  webFormatIssue,
  type AssetId,
  type SlideId,
} from '@vnbobo/format';
import { VERIFY_CODES } from './config.ts';
import type { ProjectModel } from './model.ts';
import type { VerifyIssue } from './types.ts';

const SEVERITY = VERIFY_CODES['asset.missing'].severity;
const FORMAT_SEVERITY = VERIFY_CODES['asset.unsupportedFormat'].severity;

export function checkAssets(model: ProjectModel, files?: ReadonlySet<string>): VerifyIssue[] {
  const { project } = model;
  const issues: VerifyIssue[] = [];
  const checkedFiles = new Set<AssetId>();
  /** Assets já conferidos em algum lugar (para a rede de segurança do resolvido). */
  const seen = new Set<AssetId>();
  const check = (asset: AssetId, where: string, at: { slideId?: SlideId; path?: string } = {}): void => {
    seen.add(asset);
    const entry = project.assets[asset];
    if (!entry) {
      issues.push({
        code: 'asset.missing',
        severity: SEVERITY,
        message: `asset inexistente no manifesto: ${asset} (${where})`,
        ...at,
      });
      return;
    }
    if (!files || checkedFiles.has(asset)) return;
    checkedFiles.add(asset);
    if (!files.has(entry.file.replace(/\\/g, '/')))
      issues.push({
        code: 'asset.missing',
        severity: SEVERITY,
        message: `arquivo do asset ${asset} não existe na pasta do projeto: ${entry.file} (${where})`,
        path: `project.json#$.assets.${asset}.file`,
        ...(at.slideId !== undefined ? { slideId: at.slideId } : {}),
      });
  };
  for (const slide of model.raw.values())
    for (const asset of collectAssetIds(slide)) check(asset, 'slide', { slideId: slide.id });
  project.tracks.forEach((t) => check(t.asset, `faixa ${t.id}`));
  (project.fonts.faces ?? []).forEach((f) => check(f.asset, `face ${f.family}`));
  for (const c of project.characters) {
    if (c.icon !== undefined) check(c.icon, `personagem ${c.id}`);
    for (const a of Object.values(c.sprites ?? {})) check(a, `personagem ${c.id}`);
  }
  (project.layouts ?? []).forEach((l, i) => {
    for (const asset of collectLayoutAssetIds(l))
      check(asset, `layout ${l.id}`, { path: `project.json#$.layouts[${i}]` });
  });
  // W19 (fechamento): o que o navegador não mostra/toca — aviso no objeto (o build não publica o arquivo)
  const unsupported = (message: string | null, at: { slideId?: SlideId; objectId?: string; path?: string }): void => {
    if (message) issues.push({ code: 'asset.unsupportedFormat', severity: FORMAT_SEVERITY, message, ...at });
  };
  for (const slide of model.raw.values()) {
    forEachObject(slide.objects, (o) =>
      unsupported(webFormatIssue(o, project.assets), { slideId: slide.id, objectId: o.id }),
    );
    forEachAction(slide, (a, site) =>
      unsupported(webActionIssue(a, project.assets), {
        slideId: slide.id,
        ...(site.objectId !== undefined ? { objectId: site.objectId } : {}),
      }),
    );
  }
  (project.layouts ?? []).forEach((l, i) => {
    const path = `project.json#$.layouts[${i}]`;
    forEachObject(l.objects ?? [], (o) => unsupported(webFormatIssue(o, project.assets), { objectId: o.id, path }));
    forEachLayoutAction(l, (a, site) =>
      unsupported(webActionIssue(a, project.assets), {
        ...(site.objectId !== undefined ? { objectId: site.objectId } : {}),
        path,
      }),
    );
  });
  // rede de segurança: o resolvido não deveria usar nada que os lugares acima não citem
  for (const [id, r] of model.resolutions)
    for (const asset of collectAssetIds(r.slide))
      if (!seen.has(asset)) check(asset, 'slide resolvido', { slideId: id });
  return issues;
}

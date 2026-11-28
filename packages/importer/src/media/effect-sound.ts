/**
 * W19 (PPTX-04): o "Som" das Opções de Efeito do PowerPoint (Animações › Opções de Efeito › Aprimoramentos › Som:
 * `p:subTnLst/p:audio/p:cMediaNode/p:tgtEl/p:sndTgt r:embed`) é um som do PACOTE, não um objeto do slide — e o formato
 * não tem campo de som no efeito. Sem mudar o formato (nem o runtime), ele vira o que o PowerPoint faria com um áudio
 * inserido: um objeto `media` de ÁUDIO, FORA do palco (à esquerda, como o ícone de som que os autores arrastam para
 * fora do slide), sem pôster, transparente ao toque e oculto parado, que o efeito toca com `cmd playFrom(0.0)` (a
 * timeline já faz isso com os vídeos/sons do slide — `mediaCommand` do runtime). No editor ele aparece como "Som da
 * animação: <arquivo>" (dá para trocar ou apagar). Um objeto por (arquivo, volume) no slide.
 *
 * Som num formato que o navegador não toca → `media.unsupportedFormat` (o efeito fica sem som); sem dados no
 * arquivo → `media.external`.
 *
 * Dono: grupo pipeline (W19).
 */
import { forEachObject, parseObjectId, type MediaObject, type ObjectId, type SceneObject } from '@vnbobo/format';
import type { SlideContext } from '../context.ts';
import { slideAssetOfRel } from '../shapes/paint.ts';
import type { EffectSoundHook } from '../timing/timing.ts';
import { isPlayableMedia, mediaFileName, mediaFormatName } from './playable.ts';

/** Caixa do objeto de som da animação (pt): o tamanho do ícone de som do PowerPoint, fora do palco à esquerda. */
export const EFFECT_SOUND_BOX = { w: 32, h: 32, gap: 8 } as const;

/**
 * Gancho para o `convertTiming` (`TimingOptions.effectSound`) e a lista dos objetos criados — o orquestrador junta
 * `objects` aos do slide depois da timeline. Os IDs continuam a numeração local do slide (depois do maior shape).
 */
export function effectSoundObjects(
  sctx: SlideContext,
  existing: readonly SceneObject[],
): { hook: EffectSoundHook; objects: MediaObject[] } {
  const objects: MediaObject[] = [];
  const byKey = new Map<string, ObjectId>();
  let last = 0;
  forEachObject(existing, (o) => {
    const n = parseObjectId(o.id)?.shapeId ?? 0;
    if (n > last) last = n;
  });
  const hook: EffectSoundHook = ({ rId, name, volume }) => {
    const asset = slideAssetOfRel(sctx, rId);
    const entry = asset ? sctx.file.ctx.assets.get(asset) : undefined;
    const file = mediaFileName(name, entry?.originalName ?? 'som');
    if (!asset || !entry) {
      sctx.warn('media.external', `som da animação "${file}" sem dados no arquivo: o efeito toca sem som`);
      return null;
    }
    if (!isPlayableMedia(entry)) {
      sctx.warn(
        'media.unsupportedFormat',
        `som da animação "${file}" em ${mediaFormatName(entry)}, que o navegador não toca: o efeito toca sem som — troque por um MP3`,
        { data: { asset, mime: entry.mime } },
      );
      return null;
    }
    const key = `${asset}|${volume}`;
    const known = byKey.get(key);
    if (known) return known;
    const id = sctx.objectId(++last);
    const i = objects.length;
    objects.push({
      id,
      name: `Som da animação: ${file}`,
      kind: 'media',
      x: -(EFFECT_SOUND_BOX.w + EFFECT_SOUND_BOX.gap),
      y: i * (EFFECT_SOUND_BOX.h + EFFECT_SOUND_BOX.gap),
      w: EFFECT_SOUND_BOX.w,
      h: EFFECT_SOUND_BOX.h,
      hit: 'none',
      media: { asset, type: 'audio', ...(volume !== 1 ? { volume } : {}), hideWhenStopped: true },
    });
    byKey.set(key, id);
    return id;
  };
  return { hook, objects };
}

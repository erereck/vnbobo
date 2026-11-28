/**
 * `a:hlinkClick`/`a:hlinkHover` (em shape ou trecho de texto) → ações.
 *
 *   `ppaction://hlinkshowjump?jump=nextslide|previousslide|firstslide|lastslide|endshow|lastslideviewed`
 *     → next/prev/first/last/endShow/lastViewed;
 *   `ppaction://hlinksldjump` + r:id → goto (SlideId pela parte);
 *   `ppaction://macro?name=Mod.Proc` → regras do perfil (`applyMacroRules`);
 *   `ppaction://media` → media toggle (DESCARTADO, com `anim.triggerMediaDropped`, quando o
 *   objeto é gatilho de sequência interativa); URL externa → url; `hlinkfile`/`program`/
 *   `ole`/`hlinkpres` → unsupported + aviso `action.external`; W19: `customshow` → `call`/`goto` para o 1º slide da
 *   apresentação personalizada e o Zoom com "Voltar ao Zoom" → `call` (a volta no fim — `zoom.ts`); `a:snd` → `{ do: 'sound', asset }` ANTES da
 *   ação (W19, PPTX-04: a mídia do slide já foi pré-carregada — `slideAssetOfRel`; antes virava `unsupported`, o
 *   jogador via "Disponível numa próxima versão" e o relatório dizia "convertido"); `endSnd` → `{ do: 'sound',
 *   stopAll: true }` antes ("Parar o som anterior"); formato que o navegador não toca → nada + `media.unsupportedFormat`.
 * Links nativos passam antes pelas pseudo-macros `jump:*` do perfil (ver `macros.ts`).
 *
 * Dono: agente IMPORTER-LOGIC (T05).
 */
import type { Action } from '@vnbobo/format';
import type { ShapeContext, ShapeInfo, SlideContext, WarningLocation } from '../context.ts';
import { isPlayableMedia, mediaFileName, mediaFormatName } from '../media/playable.ts';
import { NS, attr, attrBool, child, type XElement } from '../pkg/xml.ts';
import { slideAssetOfRel } from '../shapes/paint.ts';
import { resolveMacro } from './macros.ts';
import { interactiveTriggerSpids, macroNameOf } from './xmlshapes.ts';
import { customShowActions, parseCustomShow, zoomJump } from './zoom.ts';

const JUMPS: Readonly<Record<string, Action['do']>> = {
  nextslide: 'next',
  previousslide: 'prev',
  firstslide: 'first',
  lastslide: 'last',
  endshow: 'endShow',
  lastslideviewed: 'lastViewed',
};

/** Classe do hyperlink (para pseudo-macros e diagnóstico). */
export interface HyperlinkKind {
  kind: 'jump' | 'sldjump' | 'macro' | 'media' | 'url' | 'customshow' | 'external' | 'none';
  /** `nextslide`… (jump), nome da macro (macro), URL (url), ação crua (external). */
  value?: string;
  /** Destino resolvido (sldjump: SlideId; url: href). */
  target?: string;
}

/** Classifica um `a:hlinkClick`/`a:hlinkHover` sem converter. */
export function classifyHyperlink(hlink: XElement, sctx: ShapeContext): HyperlinkKind {
  const action = (attr(hlink, 'action') ?? '').trim();
  const rid = attr(hlink, 'id', NS.r);
  const rel = rid ? sctx.slide.rels.get(rid) : undefined;
  const macro = macroNameOf(hlink);
  if (macro !== null) return { kind: 'macro', value: macro };
  const jump = /^ppaction:\/\/hlinkshowjump\?jump=([a-z]+)/i.exec(action);
  if (jump) return { kind: 'jump', value: (jump[1] as string).toLowerCase() };
  if (/^ppaction:\/\/hlinksldjump/i.test(action)) {
    const target = rel && !rel.external ? (sctx.slide.file.slideIdByPart(rel.target) ?? undefined) : undefined;
    return { kind: 'sldjump', ...(rel ? { value: rel.target } : {}), ...(target ? { target } : {}) };
  }
  if (/^ppaction:\/\/media/i.test(action)) return { kind: 'media' };
  if (/^ppaction:\/\/noaction/i.test(action)) return { kind: 'none' };
  if (action === '' || /^ppaction:\/\/hlinkfile/i.test(action)) {
    if (rel?.external) {
      const href = rel.target;
      if (/^(https?:|mailto:)/i.test(href)) return { kind: 'url', value: href, target: href };
      return { kind: 'external', value: action || href };
    }
    if (action === '') return { kind: 'none' };
  }
  // W19 (PPTX-10): apresentação personalizada (antes "arquivo ou programa do computador")
  if (/^ppaction:\/\/customshow/i.test(action)) return { kind: 'customshow', value: action };
  return { kind: 'external', value: action };
}

/** Nome de pseudo-macro (`jump:*`) para um link nativo, ou null. */
export function pseudoMacroOf(k: HyperlinkKind): string | null {
  if (k.kind === 'jump') return `jump:${k.value}`;
  if (k.kind === 'sldjump' || k.kind === 'media' || k.kind === 'url') return `jump:${k.kind}`;
  return null;
}

/**
 * W19 (PPTX-04): o som do hyperlink (`a:snd`, "Tocar som" das Configurações de Ação) e o "Parar o som anterior"
 * (`endSnd`) — as ações que vêm ANTES da do link (o PowerPoint toca o som e então salta; o som continua no slide
 * seguinte, como o canal de efeitos do runtime).
 */
export function hyperlinkSound(
  hlink: XElement,
  trigger: 'click' | 'hover',
  slide: SlideContext,
  where: Omit<WarningLocation, 'chapter' | 'slideId'>,
): Action[] {
  const out: Action[] = [];
  const snd = child(hlink, NS.a, 'snd');
  if (attrBool(hlink, 'endSnd') && !snd) out.push({ do: 'sound', stopAll: true });
  if (!snd) return out;
  const verb = trigger === 'click' ? 'clicar' : 'passar o mouse';
  const rid = attr(snd, 'embed', NS.r);
  const asset = slideAssetOfRel(slide, rid);
  const entry = asset ? slide.file.ctx.assets.get(asset) : undefined;
  const name = mediaFileName(attr(snd, 'name'), entry?.originalName ?? 'som');
  if (!asset || !entry) {
    // parte ausente: o `pkg.partMissing` da pré-leitura já disse qual; relação externa/sem dados: este aviso
    slide.warn('media.external', `som ao ${verb} "${name}" sem dados no arquivo: o clique fica sem som`, where);
    return out;
  }
  if (!isPlayableMedia(entry)) {
    slide.warn(
      'media.unsupportedFormat',
      `som ao ${verb} "${name}" em ${mediaFormatName(entry)}, que o navegador não toca: o clique fica sem som — troque por um MP3`,
      { ...where, data: { asset, mime: entry.mime } },
    );
    return out;
  }
  slide.warn('action.sound', `som ao ${verb} "${name}" convertido (toca antes da ação)`, where);
  out.push({ do: 'sound', asset });
  return out;
}

/** Converte `a:hlinkClick`/`a:hlinkHover` em ações (undefined = sem ação). */
export function convertHyperlink(
  hlink: XElement,
  trigger: 'click' | 'hover',
  shape: ShapeInfo,
  sctx: ShapeContext,
): Action[] | undefined {
  const slide = sctx.slide;
  const where = { objectId: shape.objectId, shapeName: shape.name };
  const k = classifyHyperlink(hlink, sctx);
  const out: Action[] = [];

  out.push(...hyperlinkSound(hlink, trigger, slide, where));

  if (k.kind === 'macro') {
    const r = resolveMacro(k.value as string, trigger, shape, sctx.ancestors, slide);
    out.push(...r.actions);
    return out.length ? out : undefined;
  }

  const pseudo = pseudoMacroOf(k);
  if (pseudo) {
    const r = resolveMacro(pseudo, trigger, shape, sctx.ancestors, slide, k.target ? { target: k.target } : {});
    if (r.rule) {
      out.push(...r.actions);
      return out.length ? out : undefined;
    }
  }

  switch (k.kind) {
    case 'jump': {
      const op = JUMPS[k.value ?? ''];
      if (op) out.push({ do: op } as Action);
      else {
        slide.warn('action.external', `salto nativo desconhecido: jump=${k.value}`, where);
        out.push({ do: 'unsupported', macro: `jump=${k.value}`, reason: 'salto nativo desconhecido' });
      }
      break;
    }
    case 'sldjump':
      // W19 (PPTX-05): o Zoom com "Voltar ao Zoom" (o Fallback do `mc:AlternateContent`) chama e volta
      if (k.target) out.push(zoomJump(hlink, slide, k.target) ?? { do: 'goto', slide: k.target });
      else {
        slide.warn('action.deadLink', `hyperlink para slide inexistente (${k.value ?? 'sem r:id'})`, where);
        slide.file.ctx.unresolved.push({
          kind: 'slide',
          chapter: slide.file.chapter,
          slideId: slide.slideId,
          objectId: shape.objectId,
          shapeName: shape.name,
          detail: `hlinksldjump → ${k.value ?? '?'}`,
        });
        out.push({ do: 'unsupported', macro: 'ppaction://hlinksldjump', reason: 'slide de destino inexistente' });
      }
      break;
    case 'media':
      if (interactiveTriggerSpids(slide).has(shape.shapeId)) {
        slide.warn(
          'anim.triggerMediaDropped',
          `ppaction://media de "${shape.name}" descartado (gatilho de sequência interativa)`,
          where,
        );
      } else out.push({ do: 'media', target: shape.objectId, op: 'toggle' });
      break;
    case 'url':
      out.push({ do: 'url', href: k.target as string });
      break;
    case 'customshow': {
      const show = parseCustomShow(k.value ?? '');
      if (show) out.push(...customShowActions(show, slide, where));
      break;
    }
    case 'external':
      slide.warn('action.external', `ação externa sem equivalente web: ${k.value}`, where);
      out.push({ do: 'unsupported', macro: k.value ?? 'external', reason: 'arquivo/programa externo' });
      break;
    default:
      break;
  }
  return out.length ? out : undefined;
}

/**
 * `p:transition` → `Transition` + `Advance`. Implementa `convertTransition` (`timing.ts`).
 *
 * - O `p:transition` costuma vir em `mc:AlternateContent` (`p14`/`p15`/`p159` no `mc:Choice`,
 *   `p:fade` no `mc:Fallback`): resolvido pelo ramo que o importador entende.
 * - Tipo: `p:fade`/`p:push`/`p:wipe`/`p:cover`/`p:pull`/`p:split`/`p:zoom`/`p:dissolve`/`p:circle`/
 *   `p:cut`, `p14:flash`, `p159:morph` (opção → `morph`); o resto é EXÓTICO: `type: 'other'` +
 *   `original` (`p14:honeycomb`, `p15:prstTrans`…) + aviso `transition.approx`. Opções sem campo
 *   (ex. `prst`, `orient`) vão em `raw` (o orquestrador grava em `SlideOrigin.raw`).
 * - Duração com ORIGEM (FORMATO §5, `transitionDurationMs`): `p14:dur` → `explicit`; senão tipo
 *   NOVO (elemento `p14:*`/`p15:*`/`p159:*`) → `typeDefault` (`TRANSITION_DEFAULT_MS`, ou o `spd`
 *   como valor do import); senão `spd` (ausente = `fast`) → `speed`. `speed` guarda o `spd` bruto.
 *   Os 6 originais indicam que, sem `p14:dur`, o PowerPoint usa o `spd` em QUALQUER tipo (Morph
 *   inclusive): nenhum dos 1.985 `p14:dur` explícitos vale 500/750/1.000. A precedência acima é a
 *   do formato congelado até a decisão do Pedido 9 (seção T04 do `CONTRACT.md`).
 * - Sem elemento de tipo (só `advClick`/`advTm`, o caso de 1.929 slides) = corte: sem `transition`.
 * - `advClick` (padrão 1) → `onClick` (o quiosque é do player: `PlayerSettings.kiosk`); `advTm` →
 *   `afterMs`. `tapAnywhere`/`tapActions` são das regras de macro (T05).
 * - Som (`p:sndAc/p:stSnd/p:snd`): a leitura dos bytes é assíncrona, então o resultado traz
 *   `pendingSound` e o orquestrador chama `resolveTransitionSound` (registra o asset e preenche
 *   `transition.sound`). Aviso `transition.sound` sempre; parte de mídia ausente ou ilegível →
 *   aviso e transição sem som (a importação segue).
 *
 * Dono: agente IMPORTER-TIMING.
 */
import {
  ORIGIN_RAW_MAX_CHARS,
  TRANSITION_DEFAULT_MS,
  TRANSITION_SPEED_MS,
  type Advance,
  type Transition,
  type TransitionDir,
  type TransitionType,
} from '@vnbobo/format';
import type { SlideContext } from '../context.ts';
import { registerAssetAsync } from '../media/media.ts';
import { isPlayableMedia, mediaFormatName } from '../media/playable.ts';
import { NS, attr, attrBool, child, elementsResolved, is, serializeXml, type XElement } from '../pkg/xml.ts';
import type { PendingSound, TransitionResult } from './timing.ts';
import { parseNumber } from './values.ts';

/** Transições do PresentationML 2006 com tipo próprio no formato. */
const LEGACY_TYPES: Readonly<Record<string, TransitionType>> = {
  cut: 'cut',
  fade: 'fade',
  push: 'push',
  wipe: 'wipe',
  cover: 'cover',
  pull: 'pull',
  split: 'split',
  zoom: 'zoom',
  dissolve: 'dissolve',
  circle: 'circle',
};

/** Transições novas (Office 2010+) com tipo próprio no formato. */
const NEW_TYPES: Readonly<Record<string, TransitionType>> = { 'p14:flash': 'flash', 'p159:morph': 'morph' };

/** Direção padrão do esquema OOXML quando o atributo `dir` falta. */
const DEFAULT_DIR: Readonly<Partial<Record<TransitionType, TransitionDir>>> = {
  push: 'l',
  wipe: 'l',
  cover: 'l',
  pull: 'l',
  split: 'out',
  zoom: 'out',
};

const DIRS: ReadonlySet<string> = new Set<TransitionDir>([
  'l',
  'r',
  'u',
  'd',
  'lu',
  'ru',
  'ld',
  'rd',
  'in',
  'out',
  'horz',
  'vert',
]);

/** Atributos do elemento de tipo que têm campo no formato (o resto vai para `raw`). */
const REPRESENTED_ATTRS: Readonly<Record<string, readonly string[]>> = {
  'p:cut': ['thruBlk'],
  'p:fade': ['thruBlk'],
  'p:push': ['dir'],
  'p:wipe': ['dir'],
  'p:cover': ['dir'],
  'p:pull': ['dir'],
  'p:split': ['dir'],
  'p:zoom': ['dir'],
  'p159:morph': ['option'],
};

const MORPH_OPTION: Readonly<Record<string, NonNullable<Transition['morph']>>> = {
  byObject: 'object',
  byWord: 'word',
  byChar: 'char',
};

const SPEEDS: ReadonlySet<string> = new Set(['slow', 'med', 'fast']);

/** Prefixo canônico por namespace (independe do prefixo usado no documento). */
function qname(el: XElement): string {
  const prefix =
    el.uri === NS.p ? 'p' : el.uri === NS.p14 ? 'p14' : el.uri === NS.p15 ? 'p15' : el.uri === NS.p159 ? 'p159' : '';
  return prefix ? `${prefix}:${el.local}` : el.name;
}

/** Nome de arquivo sem caminho (privacidade: `snd@name` pode trazer pasta local). */
function baseName(name: string): string {
  return name.split(/[\\/]/).pop() ?? name;
}

/** `p:transition` do slide (inclusive dentro de `mc:AlternateContent`), se houver. */
export function findTransition(sld: XElement): XElement | undefined {
  return elementsResolved(sld).find((e) => is(e, NS.p, 'transition'));
}

export function convertTransitionImpl(sctx: SlideContext): TransitionResult {
  const tr = findTransition(sctx.xml);
  // Sem `p:transition`: valores padrão do PowerPoint (avança no clique, sem tempo, corte).
  if (!tr) return { advance: { onClick: true } };

  const advTm = parseNumber(attr(tr, 'advTm'));
  const advance: Advance = {
    onClick: attrBool(tr, 'advClick', true),
    ...(advTm !== undefined ? { afterMs: Math.max(0, advTm) } : {}),
  };

  const typeEls = elementsResolved(tr).filter((e) => !is(e, NS.p, 'sndAc') && !is(e, NS.p, 'extLst'));
  const raw: Record<string, string> = {};
  const typeEl = typeEls[0];
  for (const extra of typeEls.slice(1)) {
    sctx.warn('transition.approx', `elemento de transição extra ${qname(extra)} ignorado`);
    putRaw(raw, extra);
  }

  const pendingSound = readSound(sctx, tr);
  let transition: Transition | undefined;
  if (typeEl) transition = convertType(sctx, tr, typeEl, raw);
  else if (pendingSound) transition = { type: 'cut', ms: 0, msSource: 'explicit' };

  return {
    ...(transition ? { transition } : {}),
    advance,
    ...(Object.keys(raw).length ? { raw } : {}),
    ...(pendingSound && transition ? { pendingSound } : {}),
  };
}

function convertType(sctx: SlideContext, tr: XElement, el: XElement, raw: Record<string, string>): Transition {
  const name = qname(el);
  const legacy = el.uri === NS.p;
  const type: TransitionType = (legacy ? LEGACY_TYPES[el.local] : NEW_TYPES[name]) ?? 'other';

  // Duração com origem (precedência normativa).
  const explicit = parseNumber(attr(tr, 'dur', NS.p14));
  const spdRaw = attr(tr, 'spd');
  const speed = spdRaw !== undefined && SPEEDS.has(spdRaw) ? (spdRaw as 'slow' | 'med' | 'fast') : undefined;
  const bySpeed = TRANSITION_SPEED_MS[speed ?? 'fast'];
  let ms: number;
  let msSource: NonNullable<Transition['msSource']>;
  if (explicit !== undefined) {
    ms = Math.max(0, explicit);
    msSource = 'explicit';
  } else if (!legacy) {
    ms = TRANSITION_DEFAULT_MS[type] ?? bySpeed;
    msSource = 'typeDefault';
  } else {
    ms = bySpeed;
    msSource = 'speed';
  }

  const dirAttr = attr(el, 'dir');
  const defaultDir = DEFAULT_DIR[type];
  const dir = defaultDir && dirAttr !== undefined && DIRS.has(dirAttr) ? (dirAttr as TransitionDir) : defaultDir;
  let morph: Transition['morph'];
  if (type === 'morph') {
    morph = MORPH_OPTION[attr(el, 'option') ?? 'byObject'];
    if (!morph) {
      morph = 'object';
      sctx.warn('transition.approx', `opção de Morph "${attr(el, 'option') ?? ''}" desconhecida (usado por objeto)`);
    }
  }
  const t: Transition = {
    type,
    ms,
    msSource,
    ...(speed ? { speed } : {}),
    ...(dir ? { dir } : {}),
    ...(attrBool(el, 'thruBlk') ? { throughBlack: true } : {}),
    ...(morph ? { morph } : {}),
    ...(type === 'other' ? { original: name } : {}),
  };

  // Opções sem campo → `raw` (nada se perde: versões futuras migram sem o .pptm). Tipo exótico
  // sem opções já fica inteiro em `original`.
  const represented = REPRESENTED_ATTRS[name] ?? [];
  const lost = el.attrs.filter((a) => a.uri !== '' || !represented.includes(a.local));
  if (lost.length || elementsResolved(el).length) putRaw(raw, el);
  if (type === 'other')
    sctx.warn('transition.approx', `transição ${name} aproximada por esmaecer`, {
      data: { transition: name, ...Object.fromEntries(el.attrs.map((a) => [a.name, a.value])) },
    });
  else if (lost.length)
    sctx.warn('transition.approx', `opções de ${name} sem campo guardadas em origin.raw`, {
      data: { transition: name, attrs: lost.map((a) => `${a.name}=${a.value}`).join(' ') },
    });
  return t;
}

function putRaw(raw: Record<string, string>, el: XElement): void {
  const xml = serializeXml(el);
  if (xml.length <= ORIGIN_RAW_MAX_CHARS) raw[qname(el)] = xml;
}

function readSound(sctx: SlideContext, tr: XElement): PendingSound | undefined {
  const sndAc = child(tr, NS.p, 'sndAc');
  if (!sndAc) return undefined;
  const st = child(sndAc, NS.p, 'stSnd');
  const snd = child(st, NS.p, 'snd');
  const rid = attr(snd, 'embed', NS.r);
  const rel = rid ? sctx.rels.get(rid) : undefined;
  if (!st || !rel || rel.external) {
    sctx.warn(
      'transition.sound',
      child(sndAc, NS.p, 'endSnd')
        ? 'som de transição "parar o som anterior" (endSnd) sem campo no formato'
        : 'som de transição sem mídia embutida ignorado',
    );
    return undefined;
  }
  const name = baseName(attr(snd, 'name') ?? rel.target);
  // Rel para uma parte que não está no pacote (arquivo corrompido/editado à mão): o som sai com
  // aviso e a importação segue — nunca derruba o slide (`resolveTransitionSound` não lê o vazio).
  if (!sctx.file.pkg.has(rel.target)) {
    sctx.warn('transition.sound', `mídia do som de transição "${name}" ausente no pacote (som ignorado)`, {
      data: { part: rel.target, name, dropped: 'sound' },
    });
    return undefined;
  }
  const loop = attrBool(st, 'loop');
  sctx.warn('transition.sound', `som de transição "${name}"${loop ? ' (em loop)' : ''}`, {
    data: { part: rel.target, name },
  });
  return { part: rel.target, name, ...(loop ? { loop: true } : {}) };
}

/**
 * Lê os bytes do som pendente (`TransitionResult.pendingSound`), registra o asset e devolve o
 * resultado com `transition.sound` preenchido. Chamado pelo orquestrador (`convertSlide`, T02),
 * que é assíncrono; `convertTransition` não pode ser (assinatura do contrato). Nunca lança: falha
 * na leitura da parte → aviso `transition.sound` e a transição segue sem som.
 */
export async function resolveTransitionSound(sctx: SlideContext, result: TransitionResult): Promise<TransitionResult> {
  const p = result.pendingSound;
  if (!p || !result.transition) return result;
  const rest = { advance: result.advance, ...(result.raw ? { raw: result.raw } : {}) };
  let bytes: Uint8Array;
  try {
    bytes = await sctx.file.pkg.read(p.part);
  } catch (e) {
    sctx.warn(
      'transition.sound',
      `falha ao ler o som de transição "${p.name}" (som ignorado): ${(e as Error).message}`,
      {
        data: { part: p.part, name: p.name, dropped: 'sound' },
      },
    );
    return { transition: result.transition, ...rest };
  }
  // ponto ASSÍNCRONO: SHA-256 pelo `crypto.subtle` no Worker e contrapressão do sink (F7, I1)
  const asset = await registerAssetAsync(
    sctx.file.ctx.assets,
    bytes,
    { file: sctx.file.pkg.fileName, part: p.part },
    p.name,
  );
  // W19 (PPTX-04): som num formato que o navegador não toca (MIDI, WMA…) não vira `transition.sound` (o build não o
  // publicaria e o player pediria um arquivo que não existe): a transição segue sem som, com o aviso do formato
  const entry = sctx.file.ctx.assets.get(asset);
  if (entry && !isPlayableMedia(entry)) {
    sctx.warn(
      'media.unsupportedFormat',
      `som de transição "${p.name}" em ${mediaFormatName(entry)}, que o navegador não toca: a transição fica sem som — troque por um MP3`,
      { data: { part: p.part, name: p.name, asset, mime: entry.mime, dropped: 'sound' } },
    );
    return { transition: result.transition, ...rest };
  }
  return {
    transition: { ...result.transition, sound: { asset, ...(p.loop ? { loop: true } : {}) } },
    ...rest,
  };
}

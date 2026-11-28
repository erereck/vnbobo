/**
 * Diretivas da vitrine (F8.03d; `docs/ROTEIRO_VITRINE.md` §3–§8): cada uma compila SÓ pelo contrato de extensão
 * (`CompileContext`: palco do quadro corrente, resolvedores, `addEffect`, `setTransition`, `breakSlide`,
 * `hideBoxFor`) para primitivas que o formato JÁ tem — nenhum tipo novo no runtime. O que o palco do núcleo não sabe
 * dizer vai anotado na sessão (`session.ts`) e o pós-passo (`finalize.ts`) aplica. Puro. Dono: F8.03d.
 */
import type { Behavior, Fill, Rect, Transition } from '@vnbobo/format';
import { TRANSITIONS } from '../../constants.ts';
import type { CompileContext, DirectiveDef, StageItem } from '../../extension.ts';
import { translateExpr } from '../../expr.ts';
import { placeCharacter } from '../../stage.ts';
import type { SourceLocation } from '../../types.ts';
import {
  CARD_PRESETS,
  LIGHT_PRESETS,
  presetsFrom,
  STAMP_PRESETS,
  TEXT_STYLES,
  type CardPreset,
  type LightPreset,
  type VitrineTextStyle,
} from './presets.ts';
import { nextInstance, sessionOf, type ItemSpec, type VitrineSession } from './session.ts';
import {
  boxFromPercent,
  checkNode,
  CURVES,
  isMsWord,
  parseColor,
  parseFraction,
  parseLength,
  parseMs,
  parseNum,
  r6,
  readNode,
  regionProblem,
  seededRng,
  VITRINE_CONFIG,
  vitrineIdentity,
  withAlpha,
  type VitrineNode,
} from './util.ts';

const OWNER = 'F8.03d (vitrine)';

// ---------------------------------------------------------------------------------------------------------------
// apoio
// ---------------------------------------------------------------------------------------------------------------

/** Acha um item do palco pelo nome usado no roteiro: código de personagem, instância (`como=`), alias ou grupo. */
export function findItems(ctx: CompileContext, name: string): StageItem[] {
  const st = ctx.stage;
  if (/^[A-Z][A-Z0-9_]*$/.test(name)) {
    const it = st.get(st.characterIdentity(name));
    if (it) return [it];
  }
  const group = sessionOf(ctx).groups.get(`${ctx.scene}|${name}`);
  if (group) {
    const items = group.map((id) => st.get(id)).filter((i): i is StageItem => !!i);
    if (items.length) return items;
  }
  for (const prefix of ['img:', 'fx:', 'texto:', 'botao:', 'tela:']) {
    const it = st.get(`${prefix}${name}`);
    if (it) return [it];
  }
  const all = st.list();
  // itens da vitrine pelo nome dado no roteiro (`@quadro <nome>`, `@carimbo … como=<nome>`)
  const own = all.filter((i) => i.identity.startsWith('vitrine-') && i.identity.endsWith(`:${ctx.scene}:${name}`));
  if (own.length) return own;
  const byName = all.filter((i) => i.name === name && i.kind !== 'character');
  if (byName.length) return byName;
  return all.filter((i) => i.alias === name && i.kind !== 'character');
}

function findOne(ctx: CompileContext, name: string | undefined, directive: string, at?: SourceLocation): StageItem[] {
  if (!name) {
    ctx.error(`@${directive} sem o item (personagem, instância ou alias no palco)`, at);
    return [];
  }
  const found = findItems(ctx, name);
  if (!found.length) ctx.error(`@${directive}: "${name}" não está no palco`, at);
  return found;
}

/** Duração posicional (a 1ª palavra que é ms depois de `skip` posicionais) ou o padrão. */
function msOf(node: VitrineNode, skip: number, dflt: number): number {
  const w = node.words.slice(skip).find((t) => isMsWord(t));
  return w ? (parseMs(w.value) as number) : dflt;
}

const curveOf = (ctx: CompileContext, node: VitrineNode): { accel?: number; decel?: number } => {
  const tok = node.named.get('curva');
  if (!tok) return {};
  const c = CURVES[tok.value];
  if (!c) {
    ctx.error(`curva desconhecida "${tok.value}" (conhecidas: ${Object.keys(CURVES).join(', ')})`, tok.at);
    return {};
  }
  return c;
};

const stageOf = (ctx: CompileContext): { w: number; h: number } => ctx.resolve.stageSize;

/** Fade de entrada/saída (primitivas do núcleo, com a regra de entrada/saída dele). */
const fadeIn = (ms: number, delay = 0) => ({ primitiva: 'fade', de: 0, para: 1, ms, atraso: delay });
const fadeOut = (ms: number, delay = 0) => ({ primitiva: 'fade', de: 1, para: 0, ms, atraso: delay });

/** Põe um item da vitrine no palco, com a anotação do pós-passo. */
function addItem(ctx: CompileContext, item: Omit<StageItem, 'at'>, spec?: ItemSpec): void {
  ctx.stage.add({ ...item, at: ctx.at });
  if (spec) sessionOf(ctx).items.set(item.identity, spec);
}

/** Item de texto vazio que o pós-passo transforma (véu, controle, contador). */
function blankItem(identity: string, name: string, layer: string, box: Rect): Omit<StageItem, 'at'> {
  return { identity, kind: 'text', layer, name, text: '', box };
}

const fullStage = (ctx: CompileContext): Rect => ({ x: 0, y: 0, w: stageOf(ctx).w, h: stageOf(ctx).h });

/** Escala dos tamanhos de texto da vitrine (medidos no palco 960 × 540), como os estilos embutidos do núcleo. */
const textScale = (ctx: CompileContext): number => stageOf(ctx).h / 540;

function textSpec(ctx: CompileContext, st: VitrineTextStyle): ItemSpec {
  const k = textScale(ctx);
  return {
    type: 'texto',
    font: st.fonte,
    size: r6(st.tamanho * k),
    color: st.cor,
    ...(st.negrito ? { bold: true } : {}),
    ...(st.italico ? { italic: true } : {}),
    // sem fundo no estilo = caixa transparente (o padrão legível do núcleo põe uma caixa escura no texto sem estilo)
    fill: st.fundo ? { type: 'solid', color: st.fundo.toUpperCase() } : { type: 'none' },
    ...(st.borda ? { line: { color: st.borda.toUpperCase(), width: st.larguraBorda ?? 1.5 } } : {}),
    ...(st.rot ? { rot: st.rot } : {}),
    at: ctx.at,
  };
}

// ---------------------------------------------------------------------------------------------------------------
// @move — anda pelo Morph
// ---------------------------------------------------------------------------------------------------------------

const move: DirectiveDef = {
  name: 'move',
  owner: OWNER,
  parse: readNode,
  compile(ctx, raw) {
    const node = raw as VitrineNode;
    if (!checkNode(ctx, 'move', node, [])) return;
    const [who, where] = node.words;
    const items = findOne(ctx, who?.value, 'move', who?.at ?? node.at);
    if (!items.length) return;
    if (!where || isMsWord(where)) {
      ctx.error('@move espera o destino: uma vaga (personagem) ou x%,y% (outro item)', node.at);
      return;
    }
    const ms = msOf(node, 2, VITRINE_CONFIG.moveMs);
    const session = sessionOf(ctx);
    const updates: { identity: string; patch: Partial<StageItem> }[] = [];
    for (const item of items) {
      if (item.kind === 'character') {
        const slot = ctx.resolve.slot(where.value);
        if (!slot) {
          ctx.error(`@move: vaga desconhecida "${where.value}"`, where.at);
          return;
        }
        const img = item.alias ? ctx.resolve.asset(item.alias) : undefined;
        if (!img) {
          ctx.error(`@move: a imagem de ${item.code ?? item.name} não está no catálogo`, who?.at);
          return;
        }
        const box = placeCharacter(img, slot);
        const dy = item.offsetY ?? session.offsets.get(`${ctx.scene}|${item.identity}`) ?? 0;
        updates.push({ identity: item.identity, patch: { slot: where.value, box: { ...box, y: r6(box.y + dy) } } });
      } else {
        const b = /,/.test(where.value) ? boxFromPercent(`${where.value},1,1`, stageOf(ctx)) : null;
        if (!b) {
          ctx.error(`@move: destino "${where.value}" — use x%,y% (o canto de cima à esquerda)`, where.at);
          return;
        }
        updates.push({ identity: item.identity, patch: { box: { ...item.box, x: r6(b.x), y: r6(b.y) } } });
      }
    }
    const transition: Transition = { type: 'morph', ms, msSource: 'explicit' };
    ctx.breakSlide({ transition });
    for (const u of updates) ctx.stage.update(u.identity, u.patch);
  },
};

// ---------------------------------------------------------------------------------------------------------------
// @anima — ênfase num objeto existente
// ---------------------------------------------------------------------------------------------------------------

const anima: DirectiveDef = {
  name: 'anima',
  owner: OWNER,
  parse: readNode,
  compile(ctx, raw) {
    const node = raw as VitrineNode;
    if (!checkNode(ctx, 'anima', node, ['rotacao', 'escala', 'desloca', 'opacidade', 'curva', 'repetir', 'vaivem']))
      return;
    const items = findOne(ctx, node.words[0]?.value, 'anima', node.words[0]?.at ?? node.at);
    if (!items.length) return;
    const ms = msOf(node, 1, VITRINE_CONFIG.animaMs);
    const curve = curveOf(ctx, node);
    const rep = node.named.get('repetir');
    const repeat =
      rep === undefined ? undefined : rep.value === 'sempre' ? ('indefinite' as const) : (parseNum(rep.value) ?? 1);
    const back = node.named.get('vaivem');
    const base = {
      delay: 0,
      dur: ms,
      ...curve,
      ...(repeat !== undefined && repeat !== 1 ? { repeat } : {}),
      ...(back && back.value !== 'nao' ? { autoReverse: true } : {}),
    };
    const behaviors: Behavior[] = [];
    let motion = false;
    const rot = node.named.get('rotacao');
    if (rot) {
      const g = parseNum(rot.value);
      if (g === null) ctx.error(`rotacao= espera graus (veio "${rot.value}")`, rot.at);
      else {
        behaviors.push({ type: 'animRot', by: g, ...base });
        motion = true;
      }
    }
    const esc = node.named.get('escala');
    if (esc) {
      const f = parseNum(esc.value);
      if (f === null || f <= 0) ctx.error(`escala= espera um fator > 0 (veio "${esc.value}")`, esc.at);
      else {
        behaviors.push({ type: 'animScale', from: [1, 1], to: [f, f], ...base });
        motion = true;
      }
    }
    const des = node.named.get('desloca');
    if (des) {
      const [dx, dy] = des.value.split(',').map((p) => parseFraction(p));
      if (dx === null || dy === null || dx === undefined || dy === undefined)
        ctx.error(`desloca= espera dx%,dy% (veio "${des.value}")`, des.at);
      else {
        behaviors.push({
          type: 'animMotion',
          path: `M 0 0 L ${r6(dx)} ${r6(dy)}`,
          origin: 'layout',
          pathEditMode: 'relative',
          ...base,
        });
        motion = true;
      }
    }
    const op = node.named.get('opacidade');
    if (op) {
      const a = parseFraction(op.value);
      if (a === null) ctx.error(`opacidade= espera 0..1 (veio "${op.value}")`, op.at);
      else behaviors.push({ type: 'anim', attr: 'style.opacity', from: 1, to: a, ...base });
    }
    if (!behaviors.length) {
      ctx.error('@anima sem animação (rotacao=, escala=, desloca=, opacidade=)', node.at);
      return;
    }
    for (const it of items)
      ctx.addEffect({
        identity: it.identity,
        behaviors,
        effectClass: 'emph',
        ...(motion ? { intensity: 'motion' as const } : {}),
        at: node.at,
      });
  },
};

// ---------------------------------------------------------------------------------------------------------------
// @troca / @texto — a MESMA instância com outra imagem ou outro texto
// ---------------------------------------------------------------------------------------------------------------

function transitionWord(ctx: CompileContext, node: VitrineNode, from: number): Transition | undefined {
  const words = node.words.slice(from);
  const name = words.find((t) => !isMsWord(t) && !t.quoted);
  if (!name) return undefined;
  const tr = TRANSITIONS[name.value];
  if (!tr) {
    ctx.error(`transição desconhecida "${name.value}" (conhecidas: ${Object.keys(TRANSITIONS).join(', ')})`, name.at);
    return undefined;
  }
  const msTok = words.find((t) => isMsWord(t));
  const ms = msTok ? (parseMs(msTok.value) as number) : tr.type === 'morph' ? 600 : 400;
  return { type: tr.type, ms, msSource: 'explicit', ...(tr.throughBlack ? { throughBlack: true } : {}) };
}

const troca: DirectiveDef = {
  name: 'troca',
  owner: OWNER,
  parse: readNode,
  compile(ctx, raw) {
    const node = raw as VitrineNode;
    if (!checkNode(ctx, 'troca', node, [])) return;
    const [who, alias] = node.words;
    const items = findOne(ctx, who?.value, 'troca', who?.at ?? node.at);
    if (!items.length) return;
    if (!alias) {
      ctx.error('@troca espera a imagem nova (alias)', node.at);
      return;
    }
    if (!ctx.resolve.asset(alias.value)) {
      ctx.error(`alias fora do catálogo: ${alias.value}`, alias.at);
      return;
    }
    if (items.some((i) => i.kind === 'character')) {
      ctx.error('@troca não vale para personagem: use @expr (a expressão do elenco)', who?.at);
      return;
    }
    if (items.some((i) => !i.alias)) {
      ctx.error(`@troca: "${who?.value}" não é uma imagem (texto/botão: use @texto)`, who?.at);
      return;
    }
    const tr = transitionWord(ctx, node, 2) ?? { type: 'morph', ms: 600, msSource: 'explicit' };
    ctx.setTransition(tr);
    for (const it of items) ctx.stage.update(it.identity, { alias: alias.value });
  },
};

const texto: DirectiveDef = {
  name: 'texto',
  owner: OWNER,
  parse: readNode,
  compile(ctx, raw) {
    const node = raw as VitrineNode;
    if (!checkNode(ctx, 'texto', node, [])) return;
    const [who, txt] = node.words;
    const items = findOne(ctx, who?.value, 'texto', who?.at ?? node.at);
    if (!items.length) return;
    if (!txt?.quoted) {
      ctx.error('@texto espera o texto novo entre aspas', node.at);
      return;
    }
    if (items.some((i) => i.kind !== 'text' && i.kind !== 'button')) {
      ctx.error(`@texto: "${who?.value}" não é um texto (@objeto texto ou @botao)`, who?.at);
      return;
    }
    const tr = transitionWord(ctx, node, 2);
    if (tr) ctx.setTransition(tr);
    for (const it of items) ctx.stage.update(it.identity, { text: txt.value });
  },
};

// ---------------------------------------------------------------------------------------------------------------
// @camera — zoom e passeio dentro de uma imagem que cobre o palco, sem mostrar borda
// ---------------------------------------------------------------------------------------------------------------

/**
 * Caixa final da câmera: a região `r` (pt do palco, dentro da caixa `b` do item) enche o palco (o lado que couber),
 * e a imagem continua COBRINDO o palco (a posição é empurrada para dentro). Exportada para o teste da borda.
 */
export function cameraBox(b: Rect, r: Rect, stage: { w: number; h: number }): Rect {
  const s0 = Math.min(stage.w / Math.max(1e-6, r.w), stage.h / Math.max(1e-6, r.h));
  const cover = Math.max(stage.w / b.w, stage.h / b.h);
  const s = Math.max(s0, cover, 1e-6);
  const w = b.w * s;
  const h = b.h * s;
  // o centro da região vai ao centro do palco: x tal que (cx − b.x)·s + x = W/2
  const cx = r.x + r.w / 2;
  const cy = r.y + r.h / 2;
  let x = stage.w / 2 - (cx - b.x) * s;
  let y = stage.h / 2 - (cy - b.y) * s;
  // continua cobrindo: x ≤ 0 e x + w ≥ W (idem y)
  x = Math.min(0, Math.max(stage.w - w, x));
  y = Math.min(0, Math.max(stage.h - h, y));
  return { x: r6(x), y: r6(y), w: r6(w), h: r6(h) };
}

/** Comportamentos que levam a caixa `a` à caixa `b` (escala pelo centro + movimento do centro; frações do slide). */
export function cameraBehaviors(
  a: Rect,
  b: Rect,
  stage: { w: number; h: number },
  ms: number,
  curve: { accel?: number; decel?: number },
): Behavior[] {
  const s = b.w / a.w;
  const dx = b.x + b.w / 2 - (a.x + a.w / 2);
  const dy = b.y + b.h / 2 - (a.y + a.h / 2);
  return [
    { type: 'animScale', from: [1, 1], to: [r6(s), r6(s)], delay: 0, dur: ms, fill: 'hold', ...curve },
    {
      type: 'animMotion',
      path: `M 0 0 L ${r6(dx / stage.w)} ${r6(dy / stage.h)}`,
      origin: 'layout',
      pathEditMode: 'relative',
      delay: 0,
      dur: ms,
      fill: 'hold',
      ...curve,
    },
  ];
}

const coversStage = (b: Rect, stage: { w: number; h: number }): boolean =>
  b.x <= 0.01 && b.y <= 0.01 && b.x + b.w >= stage.w - 0.01 && b.y + b.h >= stage.h - 0.01;

const camera: DirectiveDef = {
  name: 'camera',
  owner: OWNER,
  parse: readNode,
  compile(ctx, raw) {
    const node = raw as VitrineNode;
    if (!checkNode(ctx, 'camera', node, ['ate', 'curva'])) return;
    const who = node.words[0];
    const items = who ? findItems(ctx, who.value) : [];
    if (!items.length) {
      ctx.error(
        `@camera: "${who?.value ?? ''}" não é item do palco (o fundo de @fundo não é item — use @tela)`,
        who?.at ?? node.at,
      );
      return;
    }
    if (items.length > 1 || items[0]?.kind === 'character' || !items[0]?.alias) {
      ctx.error(
        '@camera vale para UMA imagem no palco (@tela, @objeto imagem); o fundo de @fundo não é item — use @tela',
        who?.at,
      );
      return;
    }
    const item = items[0];
    const stage = stageOf(ctx);
    const session = sessionOf(ctx);
    const key = `${ctx.scene}|${item.identity}`;
    const volta = node.words[1]?.value === 'volta';
    const ms = msOf(node, 1, VITRINE_CONFIG.cameraMs);
    const curve = curveOf(ctx, node);
    let target: Rect;
    if (volta) {
      const orig = session.cameras.get(key);
      if (!orig) {
        ctx.error(`@camera ${who?.value} volta: não houve @camera antes neste item`, node.at);
        return;
      }
      target = orig;
      session.cameras.delete(key);
    } else {
      const ate = node.named.get('ate');
      const frac = ate ? boxFromPercent(ate.value, { w: 1, h: 1 }) : null;
      if (!ate || !frac) {
        ctx.error(
          '@camera espera ate=x%,y%,l%,a% (a região da IMAGEM que enche o palco) ou "volta"',
          ate?.at ?? node.at,
        );
        return;
      }
      const bad = regionProblem(frac);
      if (bad) {
        ctx.error(`@camera ate=${ate.value}: ${bad}`, ate.at);
        return;
      }
      if (!coversStage(item.box, stage))
        ctx.warn(`@camera: "${who?.value}" não cobre o palco inteiro — a borda dele pode aparecer`, who?.at);
      const orig = session.cameras.get(key) ?? item.box;
      // a região é da IMAGEM (frações da imagem inteira) → pt do palco pela caixa ORIGINAL do item
      const r: Rect = {
        x: orig.x + frac.x * orig.w,
        y: orig.y + frac.y * orig.h,
        w: frac.w * orig.w,
        h: frac.h * orig.h,
      };
      target = cameraBox(orig, r, stage);
      if (!session.cameras.has(key)) session.cameras.set(key, item.box);
    }
    ctx.addEffect({
      identity: item.identity,
      behaviors: cameraBehaviors(item.box, target, stage, ms, curve),
      effectClass: 'emph',
      intensity: 'motion',
      at: node.at,
    });
    // o passeio vira um passo próprio; depois dele a imagem FICA no enquadramento novo
    ctx.breakSlide();
    ctx.stage.update(item.identity, { box: target });
  },
};

// ---------------------------------------------------------------------------------------------------------------
// @lampejo — tela cheia de lembrança (sépia + vinheta), sem galeria, sem parar o Auto
// ---------------------------------------------------------------------------------------------------------------

/** Véu radial: transparente no foco (`fx`, `fy`: frações) e `color` nas bordas. */
export function radialVeil(color: string, alpha: number, fx = 0.5, fy = 0.5): Fill {
  return {
    type: 'gradient',
    kind: 'radial',
    focus: { l: r6(fx), t: r6(fy), r: r6(1 - fx), b: r6(1 - fy) },
    stops: [
      { pos: 0, color: withAlpha(color, 0) },
      { pos: 0.45, color: withAlpha(color, 0) },
      { pos: 1, color: withAlpha(color, alpha) },
    ],
  };
}

const lampejo: DirectiveDef = {
  name: 'lampejo',
  owner: OWNER,
  parse: readNode,
  compile(ctx, raw) {
    const node = raw as VitrineNode;
    if (!checkNode(ctx, 'lampejo', node, ['tom'])) return;
    const alias = node.words[0];
    if (!alias || isMsWord(alias)) {
      ctx.error('@lampejo espera a imagem (alias)', node.at);
      return;
    }
    if (!ctx.resolve.asset(alias.value)) {
      ctx.error(`alias fora do catálogo: ${alias.value}`, alias.at);
      return;
    }
    const ms = Math.max(2 * VITRINE_CONFIG.lampejoFadeMs + 1, msOf(node, 1, VITRINE_CONFIG.lampejoMs));
    const tom = node.named.get('tom')?.value ?? 'sepia';
    if (tom !== 'sepia' && tom !== 'cinza') {
      ctx.error(`tom= desconhecido "${tom}" (sepia, cinza)`, node.named.get('tom')?.at);
      return;
    }
    const session = sessionOf(ctx);
    const n = nextInstance(session, ctx.scene, 'lampejo');
    const img = vitrineIdentity('lampejo', ctx.scene, n);
    const veil = vitrineIdentity('lampejo-vinheta', ctx.scene, n);
    addItem(
      ctx,
      {
        identity: img,
        kind: 'image',
        layer: 'tela',
        name: `Lampejo ${alias.value}`,
        alias: alias.value,
        box: fullStage(ctx),
      },
      {
        type: 'imagem',
        colorOps:
          tom === 'sepia'
            ? [{ op: 'duotone', dark: VITRINE_CONFIG.lampejoDark, light: VITRINE_CONFIG.lampejoLight }]
            : [{ op: 'grayscale' }],
        at: ctx.at,
      },
    );
    addItem(ctx, blankItem(veil, `Vinheta ${alias.value}`, 'tela', fullStage(ctx)), {
      type: 'veu',
      fill: radialVeil(VITRINE_CONFIG.vignette, VITRINE_CONFIG.vignetteOpacity),
      at: ctx.at,
    });
    const f = VITRINE_CONFIG.lampejoFadeMs;
    for (const identity of [img, veil])
      ctx.addEffect({
        identity,
        primitives: [fadeIn(f), fadeOut(f, ms - f)],
        intensity: 'flash',
        at: node.at,
      });
    ctx.breakSlide();
    ctx.stage.remove(img);
    ctx.stage.remove(veil);
  },
};

// ---------------------------------------------------------------------------------------------------------------
// @luz / @foco — véu de cor sobre o fundo e o cenário, ABAIXO dos personagens
// ---------------------------------------------------------------------------------------------------------------

/** Camada do véu: a da multidão (entre o cenário e os personagens — ROTEIRO.md §10.2). */
const VEIL_LAYER = 'multidao';

function swapVeil(
  ctx: CompileContext,
  kind: 'luz' | 'foco',
  node: VitrineNode,
  next: { fill: Fill; name: string } | null,
  ms: number,
): void {
  const session = sessionOf(ctx);
  const key = `${ctx.scene}|${kind}`;
  const cur = session.current.get(key);
  const curOn = cur ? ctx.stage.get(cur) : undefined;
  if (!next && !curOn) {
    ctx.warn(`@${kind} fim: não há ${kind} no palco`, node.at);
    return;
  }
  let id: string | undefined;
  if (next) {
    id = vitrineIdentity(kind, ctx.scene, nextInstance(session, ctx.scene, kind));
    const layer = node.named.get('camada')?.value ?? VEIL_LAYER;
    addItem(ctx, blankItem(id, next.name, layer, fullStage(ctx)), { type: 'veu', fill: next.fill, at: ctx.at });
    ctx.addEffect({ identity: id, primitives: [fadeIn(ms)], at: node.at });
  }
  if (curOn && cur) {
    ctx.addEffect({ identity: cur, primitives: [fadeOut(ms)], at: node.at });
    // a troca (ou o fim) é um passo próprio: o véu velho sai DEPOIS de esmaecer
    ctx.breakSlide();
    ctx.stage.remove(cur);
  }
  if (id) session.current.set(key, id);
  else session.current.delete(key);
}

const luz: DirectiveDef = {
  name: 'luz',
  owner: OWNER,
  parse: readNode,
  compile(ctx, raw) {
    const node = raw as VitrineNode;
    if (!checkNode(ctx, 'luz', node, ['opacidade', 'camada'])) return;
    const what = node.words[0];
    if (!what || isMsWord(what)) {
      ctx.error('@luz espera o nome da luz, uma cor #RRGGBB ou "fim"', node.at);
      return;
    }
    const ms = msOf(node, 1, VITRINE_CONFIG.veuMs);
    if (what.value === 'fim') return swapVeil(ctx, 'luz', node, null, ms);
    const presets = presetsFrom<LightPreset>(LIGHT_PRESETS, ctx.resolve.stageData('luzes'));
    const preset = presets[what.value];
    const color = preset?.cor ?? parseColor(what.value);
    if (!color) {
      ctx.error(
        `luz desconhecida "${what.value}" (conhecidas: ${Object.keys(presets).join(', ')}; ou #RRGGBB)`,
        what.at,
      );
      return;
    }
    const opTok = node.named.get('opacidade');
    const op = opTok ? parseFraction(opTok.value) : (preset?.opacidade ?? VITRINE_CONFIG.luzOpacity);
    if (op === null || op < 0 || op > 1) {
      ctx.error(`opacidade= espera 0..1 (veio "${opTok?.value}")`, opTok?.at);
      return;
    }
    swapVeil(ctx, 'luz', node, { fill: { type: 'solid', color: withAlpha(color, op) }, name: `Luz ${what.value}` }, ms);
  },
};

const foco: DirectiveDef = {
  name: 'foco',
  owner: OWNER,
  parse: readNode,
  compile(ctx, raw) {
    const node = raw as VitrineNode;
    if (!checkNode(ctx, 'foco', node, ['forca', 'cor', 'camada'])) return;
    const what = node.words[0];
    const named = what && !isMsWord(what) ? what : undefined;
    const ms = msOf(node, named ? 1 : 0, VITRINE_CONFIG.veuMs);
    if (named?.value === 'fim') return swapVeil(ctx, 'foco', node, null, ms);
    const stage = stageOf(ctx);
    let fx = 0.5;
    let fy = 0.5;
    if (named) {
      const items = findOne(ctx, named.value, 'foco', named.at);
      if (!items.length) return;
      const b = items[0]?.box as Rect;
      fx = Math.min(1, Math.max(0, (b.x + b.w / 2) / stage.w));
      fy = Math.min(1, Math.max(0, (b.y + b.h * 0.3) / stage.h));
    }
    const fTok = node.named.get('forca');
    const force = fTok ? parseFraction(fTok.value) : VITRINE_CONFIG.focoOpacity;
    if (force === null || force < 0 || force > 1) {
      ctx.error(`forca= espera 0..1 (veio "${fTok?.value}")`, fTok?.at);
      return;
    }
    const cTok = node.named.get('cor');
    const color = cTok ? parseColor(cTok.value) : '#000000';
    if (!color) {
      ctx.error(`cor= inválida "${cTok?.value}" (#RRGGBB)`, cTok?.at);
      return;
    }
    swapVeil(
      ctx,
      'foco',
      node,
      { fill: radialVeil(color, force, fx, fy), name: `Foco ${named?.value ?? 'centro'}` },
      ms,
    );
  },
};

// ---------------------------------------------------------------------------------------------------------------
// @quadro / @medidor — controles da F6 (rótulo com template, barra)
// ---------------------------------------------------------------------------------------------------------------

/** Template do roteiro (`{expr}` com os nomes do roteiro) → template do formato. Devolve `null` com erro. */
export function translateTemplate(ctx: CompileContext, template: string, at: SourceLocation): string | null {
  let out = '';
  let ok = true;
  let i = 0;
  while (i < template.length) {
    const c = template[i] as string;
    if (c === '{' && template[i + 1] === '{') {
      out += '{{';
      i += 2;
      continue;
    }
    if (c === '}' && template[i + 1] === '}') {
      out += '}}';
      i += 2;
      continue;
    }
    if (c !== '{') {
      out += c;
      i++;
      continue;
    }
    const end = template.indexOf('}', i);
    if (end < 0) {
      ctx.error('template com "{" sem "}"', at);
      return null;
    }
    const src = template.slice(i + 1, end);
    const r = translateExpr(src, { slideOf: () => null, hasFunction: () => true }, at);
    for (const issue of r.issues) {
      if (issue.severity === 'error') {
        ok = false;
        ctx.error(`{${src}}: ${issue.message}`, at);
      } else ctx.warn(`{${src}}: ${issue.message}`, at);
    }
    out += `{${r.source}}`;
    i = end + 1;
  }
  return ok ? out : null;
}

const quadro: DirectiveDef = {
  name: 'quadro',
  owner: OWNER,
  parse: readNode,
  compile(ctx, raw) {
    const node = raw as VitrineNode;
    if (!checkNode(ctx, 'quadro', node, ['em', 'modelo', 'camada'])) return;
    const [name, tpl] = node.words;
    if (!name || name.quoted) {
      ctx.error('@quadro espera o nome do quadro e o texto entre aspas (ou "fim")', node.at);
      return;
    }
    const id = vitrineIdentity('quadro', ctx.scene, name.value);
    if (tpl?.value === 'fim' && !tpl.quoted) {
      if (!ctx.stage.get(id)) ctx.warn(`@quadro ${name.value} fim: o quadro não está no palco`, node.at);
      else ctx.stage.remove(id);
      return;
    }
    if (!tpl?.quoted) {
      ctx.error('@quadro espera o texto entre aspas ("Moedas: {moedas}")', node.at);
      return;
    }
    const template = translateTemplate(ctx, tpl.value, tpl.at);
    if (template === null) return;
    const em = node.named.get('em');
    const box = em ? boxFromPercent(em.value, stageOf(ctx)) : boxFromPercent('70%,3%,27%,9%', stageOf(ctx));
    if (!box) {
      ctx.error(`em= espera x%,y%,l%,a% (veio "${em?.value}")`, em?.at);
      return;
    }
    const style = textStyleOf(ctx, node.named.get('modelo')?.value ?? 'datilografado', node);
    if (!style) return;
    const layer = node.named.get('camada')?.value ?? 'interface';
    ctx.stage.add({
      identity: id,
      kind: 'text',
      layer,
      name: `Quadro ${name.value}`,
      text: tpl.value,
      box,
      at: ctx.at,
    });
    const t = textSpec(ctx, style);
    sessionOf(ctx).items.set(id, { type: 'quadro', template, at: ctx.at });
    sessionOf(ctx).items.set(`${id}#estilo`, t);
  },
};

const medidor: DirectiveDef = {
  name: 'medidor',
  owner: OWNER,
  parse: readNode,
  compile(ctx, raw) {
    const node = raw as VitrineNode;
    if (
      !checkNode(ctx, 'medidor', node, ['max', 'min', 'em', 'cor', 'fundo', 'segmentos', 'rotulo', 'direcao', 'camada'])
    )
      return;
    const [v, fim] = node.words;
    if (!v || v.quoted) {
      ctx.error('@medidor espera a variável (ou expressão sem espaços) e max=', node.at);
      return;
    }
    const id = vitrineIdentity('medidor', ctx.scene, v.value);
    if (fim?.value === 'fim') {
      if (!ctx.stage.get(id)) ctx.warn(`@medidor ${v.value} fim: o medidor não está no palco`, node.at);
      else ctx.stage.remove(id);
      return;
    }
    const expr = (src: string, at: SourceLocation): string | null => {
      const r = translateExpr(src, { slideOf: () => null, hasFunction: () => true }, at);
      for (const i of r.issues)
        if (i.severity === 'error') ctx.error(`${src}: ${i.message}`, at);
        else ctx.warn(`${src}: ${i.message}`, at);
      return r.issues.some((i) => i.severity === 'error') ? null : r.source;
    };
    const maxTok = node.named.get('max');
    if (!maxTok) {
      ctx.error('@medidor sem max=', node.at);
      return;
    }
    const value = expr(v.value, v.at);
    const max = expr(maxTok.value, maxTok.at);
    const minTok = node.named.get('min');
    const min = minTok ? expr(minTok.value, minTok.at) : '0';
    if (value === null || max === null || min === null) return;
    const color = parseColor(node.named.get('cor')?.value ?? '#F2C14E');
    const track = parseColor(node.named.get('fundo')?.value ?? '#00000080');
    if (!color || !track) {
      ctx.error('cor=/fundo= inválidos (#RRGGBB[AA])', node.at);
      return;
    }
    const segTok = node.named.get('segmentos');
    const segments = segTok ? parseNum(segTok.value) : null;
    if (segTok && (segments === null || segments < 1 || !Number.isInteger(segments))) {
      ctx.error(`segmentos= espera um inteiro ≥ 1 (veio "${segTok.value}")`, segTok.at);
      return;
    }
    const dirTok = node.named.get('direcao');
    const DIRS: Record<string, 'right' | 'left' | 'up' | 'down'> = {
      direita: 'right',
      esquerda: 'left',
      cima: 'up',
      baixo: 'down',
    };
    const direction = dirTok ? DIRS[dirTok.value] : undefined;
    if (dirTok && !direction) {
      ctx.error(`direcao= desconhecida "${dirTok.value}" (direita, esquerda, cima, baixo)`, dirTok.at);
      return;
    }
    const rotTok = node.named.get('rotulo');
    const label = rotTok ? translateTemplate(ctx, rotTok.value, rotTok.at) : undefined;
    if (label === null) return;
    const em = node.named.get('em');
    const box = boxFromPercent(em?.value ?? '3%,3%,25%,5%', stageOf(ctx));
    if (!box) {
      ctx.error(`em= espera x%,y%,l%,a% (veio "${em?.value}")`, em?.at);
      return;
    }
    const layer = node.named.get('camada')?.value ?? 'interface';
    ctx.stage.add({ identity: id, kind: 'text', layer, name: `Medidor ${v.value}`, text: '', box, at: ctx.at });
    sessionOf(ctx).items.set(id, {
      type: 'medidor',
      meter: {
        type: 'meter',
        value,
        max,
        ...(min !== '0' ? { min } : {}),
        ...(direction ? { direction } : {}),
        fill: { type: 'solid', color },
        track: { type: 'solid', color: track },
        radius: r6(box.h / 2),
        ...(segments ? { segments } : {}),
        ...(label ? { label } : {}),
      },
      at: ctx.at,
    });
  },
};

/** Estilo da biblioteca da vitrine (`modelo=`), com os do `palco*.json > estilosVitrine` por cima. */
export function textStyleOf(ctx: CompileContext, name: string, node?: VitrineNode): VitrineTextStyle | null {
  const lib = presetsFrom<VitrineTextStyle>(TEXT_STYLES, ctx.resolve.stageData('estilosVitrine'));
  const st = lib[name];
  if (!st) {
    ctx.error(`modelo de texto desconhecido "${name}" (conhecidos: ${Object.keys(lib).join(', ')})`, node?.at);
    return null;
  }
  return st;
}

// ---------------------------------------------------------------------------------------------------------------
// @alvo — pontos clicáveis (point-and-click), com teclado, toque ≥ 44 px, saída e contador
// ---------------------------------------------------------------------------------------------------------------

/** Cresce a caixa em volta do centro até o mínimo do alvo de toque, sem sair do palco. */
export function minTarget(b: Rect, stage: { w: number; h: number }, min = VITRINE_CONFIG.minTargetPt): Rect {
  const w = Math.max(b.w, min);
  const h = Math.max(b.h, min);
  const x = Math.min(Math.max(0, b.x + b.w / 2 - w / 2), stage.w - w);
  const y = Math.min(Math.max(0, b.y + b.h / 2 - h / 2), stage.h - h);
  return { x: r6(x), y: r6(y), w: r6(w), h: r6(h) };
}

const alvo: DirectiveDef = {
  name: 'alvo',
  owner: OWNER,
  parse: readNode,
  compile(ctx, raw) {
    const node = raw as VitrineNode;
    if (!checkNode(ctx, 'alvo', node, ['rotulo', 'aro', 'em'])) return;
    const session = sessionOf(ctx);
    const stage = stageOf(ctx);
    const [where, arrow, target] = node.words;
    if (where?.value === 'contador') {
      const em = node.named.get('em');
      const box = boxFromPercent(em?.value ?? '78%,3%,19%,8%', stage);
      if (!box) {
        ctx.error(`em= espera x%,y%,l%,a% (veio "${em?.value}")`, em?.at);
        return;
      }
      const id = vitrineIdentity('alvo-contador', ctx.scene, nextInstance(session, ctx.scene, 'alvo-contador'));
      addItem(
        ctx,
        { identity: id, kind: 'text', layer: 'interface', name: 'Contador dos pontos', text: '', box },
        {
          type: 'contador',
          at: ctx.at,
        },
      );
      session.items.set(`${id}#estilo`, textSpec(ctx, TEXT_STYLES.datilografado as VitrineTextStyle));
      return;
    }
    if (!where || arrow?.value !== '->' || !target) {
      ctx.error('@alvo espera "<região> -> <alvo>" (região: alias:nome ou x%,y%,l%,a%; ou "sair -> <alvo>")', node.at);
      return;
    }
    if (!/^(#[a-z0-9_][a-z0-9_-]*|[A-Za-z0-9][A-Za-z0-9_-]*(#[a-z0-9_][a-z0-9_-]*)?)$/.test(target.value)) {
      ctx.error(`alvo inválido "${target.value}" (#rotulo, CENA ou CENA#rotulo)`, target.at);
      return;
    }
    const n = nextInstance(session, ctx.scene, 'alvo');
    const rotulo = node.named.get('rotulo')?.value;
    if (where.value === 'sair') {
      const em = node.named.get('em');
      // padrão: canto de cima à esquerda (embaixo fica a caixa de fala; em cima à direita, o contador)
      const box = boxFromPercent(em?.value ?? '3%,3%,20%,11%', stage);
      if (!box) {
        ctx.error(`em= espera x%,y%,l%,a% (veio "${em?.value}")`, em?.at);
        return;
      }
      const id = vitrineIdentity('alvo', ctx.scene, n);
      addItem(
        ctx,
        {
          identity: id,
          kind: 'button',
          layer: 'interface',
          name: rotulo ?? 'Sair',
          text: rotulo ?? 'Sair',
          action: `ir:${target.value}`,
          box: minTarget(box, stage),
        },
        { type: 'alvoSair', box: minTarget(box, stage), at: ctx.at },
      );
      return;
    }
    let region: Rect | null = null;
    const m = /^([A-Za-z0-9_.-]+):([A-Za-z0-9_.-]+)$/.exec(where.value);
    if (m) {
      const [, alias, reg] = m as unknown as [string, string, string];
      if (!ctx.resolve.asset(alias)) {
        ctx.error(`alias fora do catálogo: ${alias}`, where.at);
        return;
      }
      const r = ctx.resolve.region(alias, reg);
      const img = ctx.resolve.asset(alias);
      const raw = img?.regions[reg];
      if (!r || !raw) {
        ctx.error(`região desconhecida "${reg}" em ${alias} (catalogo.json > regioes)`, where.at);
        return;
      }
      // o resolvedor dá pt do palco com a imagem no palco (item ou fundo de @fundo) e px da imagem fora dele
      const placed =
        ctx.stage.list().some((i) => i.alias === alias) ||
        r.x !== raw.x ||
        r.y !== raw.y ||
        r.w !== raw.w ||
        r.h !== raw.h ||
        (img.w === stage.w && img.h === stage.h);
      if (!placed) {
        ctx.error(`@alvo ${where.value}: a imagem ${alias} não está no palco (nem como fundo)`, where.at);
        return;
      }
      region = r;
    } else {
      const frac = boxFromPercent(where.value, { w: 1, h: 1 });
      const bad = frac && regionProblem(frac);
      if (bad) {
        ctx.error(`@alvo ${where.value}: ${bad}`, where.at);
        return;
      }
      region = boxFromPercent(where.value, stage);
    }
    if (!region) {
      ctx.error(`região inválida "${where.value}" (alias:nome ou x%,y%,l%,a%)`, where.at);
      return;
    }
    const aro = node.named.get('aro');
    if (aro && aro.value !== 'sim' && aro.value !== 'nao') {
      ctx.error(`aro= espera sim ou nao (veio "${aro.value}")`, aro.at);
      return;
    }
    const id = vitrineIdentity('alvo', ctx.scene, n);
    addItem(
      ctx,
      {
        identity: id,
        kind: 'button',
        layer: 'interface',
        name: rotulo ?? `Ponto ${n}`,
        text: '',
        action: `ir:${target.value}`,
        box: minTarget(region, stage),
      },
      { type: 'alvo', ring: aro?.value !== 'nao', box: minTarget(region, stage), at: ctx.at },
    );
  },
};

// ---------------------------------------------------------------------------------------------------------------
// @cartao / @carimbo — texto com predefinição e animação de entrada
// ---------------------------------------------------------------------------------------------------------------

const cartao: DirectiveDef = {
  name: 'cartao',
  owner: OWNER,
  parse: readNode,
  compile(ctx, raw) {
    const node = raw as VitrineNode;
    if (!checkNode(ctx, 'cartao', node, ['sub', 'modelo'])) return;
    const title = node.words[0];
    if (!title?.quoted) {
      ctx.error('@cartao espera o título entre aspas', node.at);
      return;
    }
    const presets = presetsFrom<CardPreset>(CARD_PRESETS, ctx.resolve.stageData('cartoes'));
    const name = node.named.get('modelo')?.value ?? 'padrao';
    const p = presets[name];
    if (!p) {
      ctx.error(`cartão desconhecido "${name}" (conhecidos: ${Object.keys(presets).join(', ')})`, node.at);
      return;
    }
    const ms = Math.max(2 * VITRINE_CONFIG.cartaoFadeMs + 1, msOf(node, 1, VITRINE_CONFIG.cartaoMs));
    const stage = stageOf(ctx);
    const session = sessionOf(ctx);
    const n = nextInstance(session, ctx.scene, 'cartao');
    const bandH = stage.h * p.faixa.altura;
    const bandY = (stage.h - bandH) / 2;
    const ids: string[] = [];
    const band = vitrineIdentity('cartao-faixa', ctx.scene, n);
    addItem(ctx, blankItem(band, 'Cartão (faixa)', 'tela', { x: 0, y: bandY, w: stage.w, h: bandH }), {
      type: 'veu',
      fill: { type: 'solid', color: p.faixa.cor.toUpperCase() },
      at: ctx.at,
    });
    ids.push(band);
    const sub = node.named.get('sub');
    const tid = vitrineIdentity('cartao-titulo', ctx.scene, n);
    addItem(
      ctx,
      {
        identity: tid,
        kind: 'text',
        layer: 'tela',
        name: 'Cartão (título)',
        text: title.value,
        box: { x: stage.w * 0.08, y: bandY + bandH * 0.12, w: stage.w * 0.84, h: bandH * (sub ? 0.5 : 0.76) },
      },
      textSpec(ctx, p.titulo),
    );
    ids.push(tid);
    if (sub) {
      const sid = vitrineIdentity('cartao-sub', ctx.scene, n);
      addItem(
        ctx,
        {
          identity: sid,
          kind: 'text',
          layer: 'tela',
          name: 'Cartão (subtítulo)',
          text: sub.value,
          box: { x: stage.w * 0.08, y: bandY + bandH * 0.62, w: stage.w * 0.84, h: bandH * 0.26 },
        },
        textSpec(ctx, p.sub),
      );
      ids.push(sid);
    }
    const f = VITRINE_CONFIG.cartaoFadeMs;
    for (const identity of ids) ctx.addEffect({ identity, primitives: [fadeIn(f), fadeOut(f, ms - f)], at: node.at });
    ctx.breakSlide();
    for (const identity of ids) ctx.stage.remove(identity);
  },
};

const carimbo: DirectiveDef = {
  name: 'carimbo',
  owner: OWNER,
  parse: readNode,
  compile(ctx, raw) {
    const node = raw as VitrineNode;
    if (!checkNode(ctx, 'carimbo', node, ['em', 'modelo', 'como', 'camada'])) return;
    const [txt, fim] = node.words;
    if (txt && !txt.quoted && fim?.value === 'fim') {
      const id = vitrineIdentity('carimbo', ctx.scene, txt.value);
      if (!ctx.stage.get(id)) ctx.warn(`@carimbo ${txt.value} fim: o carimbo não está no palco`, node.at);
      else ctx.stage.remove(id);
      return;
    }
    if (!txt?.quoted) {
      ctx.error('@carimbo espera o texto entre aspas (ou "<como> fim")', node.at);
      return;
    }
    const presets = presetsFrom<VitrineTextStyle>(STAMP_PRESETS, ctx.resolve.stageData('carimbos'));
    const name = node.named.get('modelo')?.value ?? 'padrao';
    const st = presets[name];
    if (!st) {
      ctx.error(`carimbo desconhecido "${name}" (conhecidos: ${Object.keys(presets).join(', ')})`, node.at);
      return;
    }
    const em = node.named.get('em');
    const box = boxFromPercent(em?.value ?? '30%,35%,40%,18%', stageOf(ctx));
    if (!box) {
      ctx.error(`em= espera x%,y%,l%,a% (veio "${em?.value}")`, em?.at);
      return;
    }
    const como = node.named.get('como')?.value ?? String(nextInstance(sessionOf(ctx), ctx.scene, 'carimbo'));
    const id = vitrineIdentity('carimbo', ctx.scene, como);
    const layer = node.named.get('camada')?.value ?? 'insertos';
    addItem(
      ctx,
      { identity: id, kind: 'text', layer, name: `Carimbo ${como}`, text: txt.value, box },
      textSpec(ctx, st),
    );
    ctx.addEffect({
      identity: id,
      behaviors: [
        { type: 'set', attr: 'style.visibility', to: 'visible', delay: 0, dur: 1, fill: 'hold' },
        { type: 'animEffect', transition: 'in', filter: 'fade', delay: 0, dur: 180 },
        { type: 'animScale', from: [1.6, 1.6], to: [1, 1], delay: 0, dur: 220, decel: 0.6 },
      ],
      effectClass: 'entr',
      intensity: 'motion',
      at: node.at,
    });
  },
};

// ---------------------------------------------------------------------------------------------------------------
// @multidao / @enxame — N instâncias com semente (determinísticas), um nome para mostrar/animar/tirar
// ---------------------------------------------------------------------------------------------------------------

function crowd(kind: 'multidao' | 'enxame'): DirectiveDef {
  return {
    name: kind,
    owner: OWNER,
    parse: readNode,
    compile(ctx, raw) {
      const node = raw as VitrineNode;
      if (!checkNode(ctx, kind, node, ['area', 'n', 'semente', 'como', 'altura', 'tamanho', 'camada'])) return;
      const session = sessionOf(ctx);
      const [list, fim] = node.words;
      if (list && fim?.value === 'fim') {
        const key = `${ctx.scene}|${list.value}`;
        const ids = session.groups.get(key);
        if (!ids) {
          ctx.warn(`@${kind} ${list.value} fim: o grupo não está no palco`, node.at);
          return;
        }
        for (const id of ids) ctx.stage.remove(id);
        session.groups.delete(key);
        return;
      }
      if (!list) {
        ctx.error(`@${kind} espera a(s) imagem(ns): alias ou a,b,c`, node.at);
        return;
      }
      const aliases = list.value
        .split(',')
        .map((a) => a.trim())
        .filter(Boolean);
      for (const a of aliases)
        if (!ctx.resolve.asset(a)) {
          ctx.error(`alias fora do catálogo: ${a}`, list.at);
          return;
        }
      const stage = stageOf(ctx);
      const areaTok = node.named.get('area');
      const area = boxFromPercent(
        areaTok?.value ?? (kind === 'multidao' ? '0%,45%,100%,30%' : '0%,0%,100%,60%'),
        stage,
      );
      const nTok = node.named.get('n');
      const n = nTok ? parseNum(nTok.value) : 8;
      const sTok = node.named.get('semente');
      const seed = sTok ? parseNum(sTok.value) : 1;
      if (!area || n === null || !Number.isInteger(n) || n < 1 || n > 200 || seed === null) {
        ctx.error(`@${kind}: area=x%,y%,l%,a%, n=1..200 e semente=<inteiro>`, node.at);
        return;
      }
      const como = node.named.get('como')?.value ?? `${kind}${nextInstance(session, ctx.scene, kind)}`;
      const key = `${ctx.scene}|${como}`;
      if (session.groups.has(key)) for (const id of session.groups.get(key) ?? []) ctx.stage.remove(id);
      const rnd = seededRng(seed);
      const layer = node.named.get('camada')?.value ?? (kind === 'multidao' ? 'multidao' : 'efeitos');
      const placed: { y: number; item: Omit<StageItem, 'at'> }[] = [];
      for (let i = 0; i < n; i++) {
        const alias = aliases[Math.floor(rnd() * aliases.length)] as string;
        const img = ctx.resolve.asset(alias);
        if (!img) continue;
        const u = rnd();
        const v = rnd();
        const extra = rnd();
        let box: Rect;
        let rot = 0;
        if (kind === 'multidao') {
          const hTok = node.named.get('altura');
          const front = hTok ? parseLength(hTok.value, stage.h) : VITRINE_CONFIG.crowdHeight * (stage.h / 540);
          const [s0, s1] = VITRINE_CONFIG.crowdScale;
          const feet = area.y + v * area.h; // pé do figurante
          const s = s0 + (s1 - s0) * v; // perspectiva: mais embaixo = mais perto = maior
          const h = (front ?? VITRINE_CONFIG.crowdHeight) * s;
          const w = h * (img.w / Math.max(1, img.h));
          const cx = area.x + u * area.w;
          box = { x: r6(cx - w / 2), y: r6(feet - h), w: r6(w), h: r6(h) };
        } else {
          const tTok = node.named.get('tamanho');
          const size = tTok ? parseLength(tTok.value, stage.h) : 24 * (stage.h / 540);
          const [s0, s1] = VITRINE_CONFIG.swarmScale;
          const w = (size ?? 24) * (s0 + (s1 - s0) * extra);
          const h = w * (img.h / Math.max(1, img.w));
          box = { x: r6(area.x + u * area.w - w / 2), y: r6(area.y + v * area.h - h / 2), w: r6(w), h: r6(h) };
          rot = r6((rnd() * 2 - 1) * VITRINE_CONFIG.swarmRotation);
        }
        placed.push({
          y: box.y + box.h,
          item: {
            identity: vitrineIdentity(kind, ctx.scene, `${como}:${i + 1}`),
            kind: 'image',
            layer,
            name: `${como} ${i + 1}`,
            alias,
            box,
            ...(rot ? { rot } : {}),
          },
        });
      }
      // de trás para a frente (o de cima é o mais longe): a ordem de inclusão é a ordem de desenho na camada
      if (kind === 'multidao') placed.sort((a, b) => a.y - b.y);
      const ids: string[] = [];
      for (const p of placed) {
        ctx.stage.add({ ...p.item, at: ctx.at });
        ids.push(p.item.identity);
      }
      session.groups.set(key, ids);
    },
  };
}

// ---------------------------------------------------------------------------------------------------------------
// @recorte — uma região de uma imagem vira objeto do palco
// ---------------------------------------------------------------------------------------------------------------

const recorte: DirectiveDef = {
  name: 'recorte',
  owner: OWNER,
  parse: readNode,
  compile(ctx, raw) {
    const node = raw as VitrineNode;
    if (!checkNode(ctx, 'recorte', node, ['regiao', 'como', 'em', 'camada'])) return;
    const alias = node.words[0];
    const img = alias ? ctx.resolve.asset(alias.value) : undefined;
    if (!alias || !img) {
      ctx.error(
        alias ? `alias fora do catálogo: ${alias.value}` : '@recorte espera a imagem (alias)',
        alias?.at ?? node.at,
      );
      return;
    }
    const regTok = node.named.get('regiao');
    const comoTok = node.named.get('como');
    if (!regTok || !comoTok) {
      ctx.error('@recorte espera regiao=<nome>|x%,y%,l%,a% e como=<nome>', node.at);
      return;
    }
    const named = img.regions[regTok.value];
    const frac = named
      ? { x: named.x / img.w, y: named.y / img.h, w: named.w / img.w, h: named.h / img.h }
      : boxFromPercent(regTok.value, { w: 1, h: 1 });
    if (!frac || frac.w <= 0 || frac.h <= 0) {
      ctx.error(`regiao= desconhecida ou inválida "${regTok.value}"`, regTok.at);
      return;
    }
    const stage = stageOf(ctx);
    const em = node.named.get('em');
    // sem em=: no lugar dela na imagem do palco (ou no fundo), senão no centro
    const placed = ctx.resolve.region(alias.value, regTok.value);
    const fallbackW = (frac.w * img.w * stage.w) / Math.max(1, img.w);
    const box = em
      ? boxFromPercent(em.value, stage)
      : named && placed && placed.w <= stage.w
        ? placed
        : {
            x: (stage.w - fallbackW) / 2,
            y: stage.h * 0.2,
            w: fallbackW,
            h: (fallbackW * frac.h * img.h) / (frac.w * img.w),
          };
    if (!box) {
      ctx.error(`em= espera x%,y%,l%,a% (veio "${em?.value}")`, em?.at);
      return;
    }
    const id = `img:${comoTok.value}`;
    addItem(
      ctx,
      {
        identity: id,
        kind: 'image',
        layer: node.named.get('camada')?.value ?? 'insertos',
        name: comoTok.value,
        alias: alias.value,
        box,
      },
      {
        type: 'imagem',
        crop: { l: r6(frac.x), t: r6(frac.y), r: r6(1 - frac.x - frac.w), b: r6(1 - frac.y - frac.h) },
        at: ctx.at,
      },
    );
  },
};

// ---------------------------------------------------------------------------------------------------------------
// @impacto — a caixa de fala aparece depois
// ---------------------------------------------------------------------------------------------------------------

const impacto: DirectiveDef = {
  name: 'impacto',
  owner: OWNER,
  parse: readNode,
  compile(ctx, raw) {
    const node = raw as VitrineNode;
    if (!checkNode(ctx, 'impacto', node, [])) return;
    const tok = node.words[0];
    const ms = tok ? parseMs(tok.value) : 600;
    if (ms === null || ms <= 0) {
      ctx.error(`@impacto espera a demora da caixa em ms (veio "${tok?.value}")`, tok?.at);
      return;
    }
    ctx.hideBoxFor(ms);
  },
};

/** As diretivas da vitrine, na ordem do `ROTEIRO_VITRINE.md`. */
export const VITRINE_DIRECTIVES: readonly DirectiveDef[] = [
  alvo,
  move,
  camera,
  luz,
  foco,
  quadro,
  medidor,
  troca,
  texto,
  lampejo,
  anima,
  cartao,
  carimbo,
  crowd('multidao'),
  crowd('enxame'),
  recorte,
  impacto,
];

export type { VitrineSession };

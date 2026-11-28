/**
 * As três regras ADIADAS da F4 que a F6 traz para o verificador (PLANO_F6, lista de entrada: E11 (1),
 * E12 (6), editor (10); F6_DESENHO §D4.2) — e, desde o fechamento da W18, o gatilho sem "Recebe Toque" —, sobre o
 * slide RESOLVIDO:
 *
 * | Código | Severidade | Quando |
 * |---|---|---|
 * | `flow.tapAnywhereMenu` | aviso | slide "tocar em qualquer lugar" com `choices` ou com 2+ objetos navegando por clique para 2+ destinos diferentes |
 * | `anim.clickGroupInDialogue` | aviso | grupo "Ao Clicar" (`trigger: 'click'`) da timeline num slide `tapAnywhere` sem `afterMs` |
 * | `anim.triggerNotUi` | aviso | gatilho de sequência interativa sem "Recebe Toque" (`ui`) num slide `tapAnywhere` (W18) |
 * | `text.smallOnPhone` | info (1 por slide) | texto com menos de 12 px CSS no celular de referência 800×360 |
 *
 * Os modelos são as regras LOCAIS do editor: `flow.tapAnywhereMenu` = `editor/src/actions/lint.ts` +
 * `isTapAnywhereMenu`/`navKey` de `editor/src/doc/commands/actions.ts` (destinos de CLIQUE de cada objeto: a
 * ação dele e os links de trecho, com as listas aninhadas) — com UMA diferença: aqui só conta o objeto que
 * RECEBE o toque no slide de fala (`ui`, a regra do grafo); o clique sem `ui` já é `flow.inertNav`;
 * `text.smallOnPhone` = `editor/src/preview/legibility.ts` (`fitStage` no quadro do celular; tamanho
 * EFETIVO com o `fontScale` do "Reduzir o texto quando houver excesso"; texto-dado e forma desenhada como
 * imagem não contam) — aqui também os Rótulos de Variável e o texto das barras com `style.size`.
 * "Tocar em qualquer lugar" EFETIVO = `advance.tapAnywhere` e `player.dialogueTapAdvance` ligado (o
 * desligado tira o toque de todos os slides).
 */
import {
  childActionLists,
  fitStage,
  forEachObject,
  resolveSequential,
  type Action,
  type ObjectId,
  type SceneObject,
  type Slide,
  type SlideId,
} from '@vnbobo/format';
import { interactionReachable, interactiveTriggers, isActiveRasterGroup } from './actions.ts';
import { VERIFY_CONFIG, VERIFY_CODES } from './config.ts';
import type { ProjectModel } from './model.ts';
import type { VerifyCode, VerifyIssue } from './types.ts';

function issue(code: VerifyCode, message: string, slideId: SlideId, objectId?: ObjectId): VerifyIssue {
  return {
    code,
    severity: VERIFY_CODES[code].severity,
    message,
    slideId,
    ...(objectId !== undefined ? { objectId } : {}),
  };
}

function listText(items: readonly string[]): string {
  const max = VERIFY_CONFIG.maxListedInMessage;
  return items.length <= max ? items.join(', ') : `${items.slice(0, max).join(', ')} e mais ${items.length - max}`;
}

/** Chave comparável de um destino (a MESMA do `navKey` do editor); `null` = sem destino. */
function navKey(model: ProjectModel, a: Action, from: SlideId): string | null {
  switch (a.do) {
    case 'goto':
    case 'call':
      return `slide:${a.slide}`;
    case 'next':
    case 'prev':
    case 'first':
    case 'last': {
      const to = resolveSequential(model.index, from, a.do);
      return to ? `slide:${to}` : a.do === 'next' ? '@end' : null;
    }
    case 'randomGoto':
      return `random:${[...a.slides].sort().join(',')}`;
    case 'gameOver':
      return a.slide ? `slide:${a.slide}` : '@gameOver';
    case 'startChapter':
      return `@chapter:${a.chapter}`;
    case 'lastViewed':
    case 'endShow':
    case 'return':
    case 'retry':
    case 'load':
    case 'newGame':
      return `@${a.do}`;
    default:
      return null;
  }
}

/**
 * Destinos de clique de um objeto que RECEBE o toque num slide "tocar em qualquer lugar" (a mesma regra do
 * grafo — `interactionReachable` com `ui`): a ação dele e os links de trecho
 * (forma com `ui`), inclusive as listas aninhadas. Um clique sem `ui` não é botão ali — é o
 * `flow.inertNav` (o toque nele avança), não um menu.
 */
function clickDestinations(
  model: ProjectModel,
  o: SceneObject,
  ancestors: readonly SceneObject[],
  from: SlideId,
  triggers: () => ReadonlySet<string>,
): Set<string> | null {
  const textLinks = o.kind === 'shape' && o.ui === true && o.text !== undefined;
  if (!o.on?.click?.length && !textLinks) return null; // a maioria dos objetos: nada a olhar
  let out: Set<string> | null = null;
  const visit = (list: readonly Action[] | undefined): void => {
    for (const a of list ?? []) {
      const k = navKey(model, a, from);
      if (k) (out ??= new Set()).add(k);
      for (const child of childActionLists(a)) visit(child);
    }
  };
  if (o.on?.click?.length && interactionReachable(o, ancestors, 'click', { uiOnly: true, triggers: triggers() }))
    visit(o.on.click);
  if (textLinks && o.hit !== 'none' && !ancestors.some((x) => x.hit === 'none' || isActiveRasterGroup(x)))
    for (const p of o.text?.paragraphs ?? []) for (const r of p.runs) visit(r.link?.click);
  return out;
}

/** Destino (chave do `navKey`) no texto da mensagem: o ID do slide ou o que ele faz, em pt-BR. */
function destinationText(k: string): string {
  if (k.startsWith('slide:')) return k.slice('slide:'.length);
  if (k.startsWith('@chapter:')) return `capítulo ${k.slice('@chapter:'.length)}`;
  if (k.startsWith('random:')) return 'sorteio';
  const fixed: Readonly<Record<string, string>> = {
    '@end': 'fim do capítulo',
    '@gameOver': 'fim de jogo',
    '@lastViewed': 'último slide visto',
    '@endShow': 'finalizar',
    '@return': 'voltar',
    '@retry': 'tentar de novo',
    '@load': 'carregar',
    '@newGame': 'novo jogo',
  };
  return fixed[k] ?? k;
}

function tapAnywhereOn(model: ProjectModel, slide: Slide): boolean {
  return slide.advance.tapAnywhere === true && model.project.player.dialogueTapAdvance !== false;
}

/** `flow.tapAnywhereMenu` de um slide (ou `null`). */
function tapAnywhereMenu(model: ProjectModel, id: SlideId, slide: Slide): VerifyIssue | null {
  if (!tapAnywhereOn(model, slide)) return null;
  if (slide.choices?.items.length)
    return issue(
      'flow.tapAnywhereMenu',
      `slide "tocar em qualquer lugar" com escolhas (${slide.choices.items.length}): tocar fora dos botões avança em silêncio — desligue o "tocar em qualquer lugar"`,
      id,
    );
  const owners: ObjectId[] = [];
  const destinations = new Set<string>();
  let triggers: ReadonlySet<string> | null = null;
  const lazyTriggers = (): ReadonlySet<string> => (triggers ??= interactiveTriggers(slide));
  forEachObject(slide.objects, (o, ancestors) => {
    const d = clickDestinations(model, o, ancestors, id, lazyTriggers);
    if (!d?.size) return;
    owners.push(o.id);
    for (const k of d) destinations.add(k);
  });
  if (owners.length < 2 || destinations.size < 2) return null;
  const shown = [...destinations].map(destinationText);
  return issue(
    'flow.tapAnywhereMenu',
    `slide "tocar em qualquer lugar" com ${owners.length} objetos que navegam para ${destinations.size} destinos diferentes (${listText(shown)}): tocar fora dos botões avança em silêncio — desligue o "tocar em qualquer lugar"`,
    id,
  );
}

/** `anim.clickGroupInDialogue` de um slide (ou `null`). */
function clickGroupInDialogue(model: ProjectModel, id: SlideId, slide: Slide): VerifyIssue | null {
  if (!tapAnywhereOn(model, slide) || slide.advance.afterMs !== undefined) return null;
  const groups = (slide.timeline?.main ?? []).filter((g) => g.trigger === 'click').length;
  if (groups === 0) return null;
  return issue(
    'anim.clickGroupInDialogue',
    `${groups === 1 ? '1 grupo' : `${groups} grupos`} "Ao Clicar" na animação de um slide "tocar em qualquer lugar" sem avanço automático: o toque não dispara grupos de clique (a animação nunca toca)`,
    id,
  );
}

/**
 * `anim.triggerNotUi` de um slide (W18, fechamento — pedido 3 do grupo editor): o gatilho de uma sequência interativa
 * ("Gatilho › Ao Clicar em") num slide "tocar em qualquer lugar" EFETIVO que não RECEBE o toque (sem `ui` nele nem num
 * grupo ancestral — a regra do grafo e do `hitTest` com `uiOnly`): o toque nele avança o slide e a animação nunca toca.
 * O editor liga o "Recebe Toque" ao criar o gatilho (`animation.trigger`); sobra o slide que virou de toque DEPOIS, o
 * "Recebe Toque" tirado à mão e o importado. Gatilho transparente ao toque (`hit: 'none'`) não é deste código.
 */
function triggersNotUi(model: ProjectModel, id: SlideId, slide: Slide): VerifyIssue[] {
  const seqs = slide.timeline?.interactive ?? [];
  if (seqs.length === 0 || !tapAnywhereOn(model, slide)) return [];
  const triggers = interactiveTriggers(slide);
  const out: VerifyIssue[] = [];
  forEachObject(slide.objects, (o, ancestors) => {
    if (!triggers.has(o.id)) return;
    if (!interactionReachable(o, ancestors, 'click', { uiOnly: false, triggers })) return;
    if (interactionReachable(o, ancestors, 'click', { uiOnly: true, triggers })) return;
    out.push(
      issue(
        'anim.triggerNotUi',
        `«${o.name}» dispara uma animação ao ser tocado ("Gatilho › Ao Clicar em"), mas este slide avança com um toque em qualquer lugar e ele não tem "Recebe Toque": o toque nele avança o slide e a animação nunca toca`,
        id,
        o.id,
      ),
    );
  });
  return out;
}

const NON_BLANK = /\S/;

/**
 * Menor tamanho EFETIVO (pt) ABAIXO de `limitPt` entre os trechos com texto de um objeto; `null` = nenhum
 * (ou o objeto não conta). Só olha o texto do trecho quando o tamanho já está abaixo (custo do SUB inteiro).
 */
function smallTextPt(o: SceneObject, limitPt: number): number | null {
  if (o.kind === 'shape') {
    if (!o.text || o.raster || o.text.role === 'data') return null;
    const factor = o.text.autofit === 'normal' ? (o.text.fontScale ?? 1) : 1;
    let min = Infinity;
    for (const p of o.text.paragraphs)
      for (const r of p.runs) {
        const pt = r.size * factor;
        if (pt < limitPt && pt < min && NON_BLANK.test(r.text)) min = pt;
      }
    return Number.isFinite(min) ? min : null;
  }
  if (o.kind === 'control') {
    const c = o.control;
    const size = c.type === 'label' || c.type === 'meter' ? c.style?.size : undefined;
    if (size === undefined || size >= limitPt) return null;
    const text = c.type === 'label' ? c.text : c.type === 'meter' ? c.label : undefined;
    return text !== undefined && NON_BLANK.test(text) ? size : null;
  }
  return null;
}

/** `text.smallOnPhone` de um slide (ou `null`): um achado por slide, citando o menor texto. */
function smallOnPhone(id: SlideId, slide: Slide, scale: number): VerifyIssue | null {
  const min = VERIFY_CONFIG.minPhoneTextPx;
  const limitPt = min / scale;
  let count = 0;
  let smallest: SceneObject | null = null;
  let smallestPt = Infinity;
  forEachObject(slide.objects, (o) => {
    const pt = smallTextPt(o, limitPt);
    if (pt === null) return;
    count++;
    if (pt < smallestPt) {
      smallestPt = pt;
      smallest = o;
    }
  });
  const s = smallest as SceneObject | null;
  if (!s) return null;
  const px = Math.round(smallestPt * scale * 10) / 10;
  const frame = VERIFY_CONFIG.phoneFramePx;
  return issue(
    'text.smallOnPhone',
    `${count === 1 ? '1 texto' : `${count} textos`} com menos de ${min} px no celular de referência (${frame.w}×${frame.h}): o menor tem ${px} px — «${s.name}»`,
    id,
    s.id,
  );
}

/** As regras deste arquivo, em todos os slides (resolvidos). */
export function checkSlideRules(model: ProjectModel): VerifyIssue[] {
  const out: VerifyIssue[] = [];
  const frame = VERIFY_CONFIG.phoneFramePx;
  const scale = fitStage(frame.w, frame.h, model.project.stage).scale;
  for (const [id, slide] of model.slides) {
    const menu = tapAnywhereMenu(model, id, slide);
    if (menu) out.push(menu);
    const anim = clickGroupInDialogue(model, id, slide);
    if (anim) out.push(anim);
    out.push(...triggersNotUi(model, id, slide));
    const small = smallOnPhone(id, slide, scale);
    if (small) out.push(small);
  }
  return out;
}

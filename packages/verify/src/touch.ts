/**
 * Alvos de toque (FORMATO §6, "Teste de toque"): o player amplia alvos de CLIQUE menores que o
 * mínimo, mas SÓ onde nenhum outro objeto pintado estiver no ponto (hover nunca é ampliado).
 * Um alvo pequeno cuja área ampliada (centrada, `min × min`) encosta em outro objeto que impede a
 * ampliação continua pequeno no celular → `touch.smallTarget`.
 *
 * Alvo = objeto cujo clique o toque alcança pela MESMA regra do grafo (`interactionReachable`:
 * `hit: 'none'` nele ou num grupo ancestral = transparente; filho de grupo com `raster` ativo não
 * é acertado; no `tapAnywhere`, `ui` entre a folha e o dono do clique). Aproximação documentada:
 * caixas alinhadas aos eixos no estado BASE (`worldBounds`; sem animação, sem máscara de
 * geometria); objetos ocultos na base e transparentes não bloqueiam.
 *
 * Campo de texto (`control textInput`): é um `<input>` NATIVO (`render/src/node.ts`
 * `buildControl`, `pointer-events: auto`) — recebe o toque direto, sem passar pelo teste de toque
 * (`ui`/`hit` não valem para ele), e NUNCA é ampliado (a ampliação de `render/src/hit.ts` só
 * considera objetos com clique/gatilho e links de trecho). Menor que o mínimo = aviso, sempre.
 */
import { forEachObject, worldBounds, type Rect, type SceneObject, type Slide } from '@vnbobo/format';
import { interactionReachable, interactiveTriggers, isActiveRasterGroup } from './actions.ts';
import { VERIFY_CODES } from './config.ts';
import type { VerifyIssue } from './types.ts';

export interface TouchCheckOptions {
  /**
   * Slide `tapAnywhere` efetivo: só objetos `ui` recebem clique (os outros não são alvo; o campo
   * de texto nativo é alvo mesmo sem `ui`). Padrão: `slide.advance.tapAnywhere`.
   */
  uiOnly?: boolean;
  /**
   * Considerar a ampliação automática do player (padrão true). `false` = qualquer alvo pequeno conta.
   * (O campo de texto nunca é ampliado: pequeno conta sempre.)
   */
  amplification?: boolean;
  /**
   * Quem impede a ampliação. `aboveOrInteractive` (padrão): só objetos pintados POR CIMA do alvo
   * ou com clique próprio — a interpretação que `render/src/hit.ts` (o player) implementa.
   * `any` (modo ESTRITO, leitura literal de FORMATO §6): qualquer outro objeto pintado no ponto —
   * inclusive um fundo-imagem que cobre o slide inteiro. O arquiteto decide a regra (Pedido 2).
   */
  blockers?: 'any' | 'aboveOrInteractive';
  /**
   * O MUNDO pode mostrar este objeto OCULTO? Um alvo com um objeto oculto na cadeia (ele ou um grupo acima)
   * que o mundo não alcança nunca aparece — não é alvo de toque (FORMATO §6: só o mundo tira o `hidden` base).
   * Ausente = qualquer oculto pode aparecer (a regra de antes). W9, fim da onda 2 (pedido 3 da V07a / 2 da V07).
   */
  worldReaches?: (o: SceneObject) => boolean;
}

/** Alvo de clique que passa pelo teste de toque: `on.click`, link de texto ou gatilho de sequência interativa. */
function isClickTarget(o: SceneObject, triggers: ReadonlySet<string>): boolean {
  if (o.on?.click?.length || triggers.has(o.id)) return true;
  return o.kind === 'shape' && !!o.text?.paragraphs.some((p) => p.runs.some((r) => r.link?.click?.length));
}

/** Campo de texto: `<input>` nativo (toque direto, sem ampliação). */
function isNativeField(o: SceneObject): boolean {
  return o.kind === 'control' && o.control.type === 'textInput';
}

function activeRaster(o: SceneObject): boolean {
  return (o.kind === 'shape' || o.kind === 'group') && o.raster !== undefined && o.raster.stale !== true;
}

/**
 * Folha que o teste de toque enxerga no estado base (pintada, visível, não transparente): `hit:
 * 'none'` nele ou num ancestral é transparente; grupo com `raster` ativo é pintado inteiro (e os
 * filhos dele não são desenhados).
 */
function isPainted(o: SceneObject, ancestors: readonly SceneObject[]): boolean {
  if (o.hit === 'none' || o.hidden === true) return false;
  if (ancestors.some((a) => a.hidden === true || a.hit === 'none' || (a.kind === 'group' && activeRaster(a))))
    return false;
  if (o.kind === 'group') return activeRaster(o);
  if (o.kind === 'shape')
    return o.fill.type !== 'none' || o.line !== undefined || o.text !== undefined || activeRaster(o);
  return true;
}

function intersects(a: Rect, b: Rect): boolean {
  return a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h;
}

function fmt(n: number): string {
  return String(Math.round(n * 10) / 10);
}

interface Entry {
  id: string;
  bounds: Rect;
  /** IDs da cadeia (ancestrais + o próprio). */
  chain: readonly string[];
  /** Ação de clique EFETIVA (a do objeto ou do grupo ancestral mais próximo), serializada; '' = nenhuma. */
  action: string;
  /** Ordem de desenho (pré-ordem) e o fim da subárvore: `p.order > t.end` = p está POR CIMA de t. */
  order: number;
  end: number;
}

function subtreeSize(o: SceneObject): number {
  return o.kind === 'group' ? o.children.reduce((n, c) => n + subtreeSize(c), 1) : 1;
}

/**
 * Clique efetivo de uma cadeia: o hit test procura no objeto e depois nos grupos ancestrais (o
 * gatilho de sequência interativa também é clique — `render/src/hit.ts`).
 */
function clickKey(chain: readonly SceneObject[], triggers: ReadonlySet<string>): string {
  for (let i = chain.length - 1; i >= 0; i--) {
    const x = chain[i];
    const click = x?.on?.click;
    if (click?.length) return JSON.stringify(click);
    if (x && triggers.has(x.id)) return `trigger:${x.id}`;
  }
  return '';
}

/** Retângulo com pelo menos `min` de cada lado, centrado no original. */
function grow(b: Rect, min: number): Rect {
  const w = Math.max(b.w, min);
  const h = Math.max(b.h, min);
  return { x: b.x + b.w / 2 - w / 2, y: b.y + b.h / 2 - h / 2, w, h };
}

/** Folga para considerar duas folhas "encostadas" (pt). */
const TWIN_GAP_PT = 2;

function inflate(b: Rect, d: number): Rect {
  return { x: b.x - d, y: b.y - d, w: b.w + 2 * d, h: b.h + 2 * d };
}

function union(a: Rect, b: Rect): Rect {
  const x = Math.min(a.x, b.x);
  const y = Math.min(a.y, b.y);
  return { x, y, w: Math.max(a.x + a.w, b.x + b.w) - x, h: Math.max(a.y + a.h, b.y + b.h) - y };
}

/** Alvos clicáveis menores que o mínimo (após a ampliação automática do player, se houver). */
export function checkTouchTargets(slide: Slide, minTouchPt: number, opts: TouchCheckOptions = {}): VerifyIssue[] {
  const uiOnly = opts.uiOnly ?? slide.advance.tapAnywhere === true;
  const amplification = opts.amplification ?? true;
  const anyBlocks = (opts.blockers ?? 'aboveOrInteractive') === 'any';
  const painted: Entry[] = [];
  /** Alvos na ordem de desenho; `field` = campo de texto nativo (regra própria, sem ampliação). */
  const targets: (Entry & { o: SceneObject; field: boolean })[] = [];
  const triggers = interactiveTriggers(slide);

  let order = 0;
  forEachObject(slide.objects, (o, ancestors) => {
    const chain = [...ancestors, o];
    const entry: Entry = {
      id: o.id,
      bounds: worldBounds(chain),
      chain: chain.map((x) => x.id),
      action: clickKey(chain, triggers),
      order,
      end: order + subtreeSize(o) - 1,
    };
    order++;
    if (isPainted(o, ancestors)) painted.push(entry);
    // campo de texto nativo: alvo sempre (menos dentro de grupo-raster, que não desenha os filhos);
    // a regra dele é outra (sem ampliação), então não entra também como alvo de clique
    if (isNativeField(o)) {
      if (!ancestors.some(isActiveRasterGroup)) targets.push({ ...entry, o, field: true });
      return;
    }
    if (!isClickTarget(o, triggers)) return;
    // oculto que o mundo nunca mostra nunca aparece: não é alvo
    if (opts.worldReaches && chain.some((x) => x.hidden === true && !opts.worldReaches?.(x))) return;
    // mesma regra do grafo: transparente (hit none na cadeia, filho de grupo-raster) ou, no
    // tapAnywhere, sem `ui` entre a folha e o dono do clique → não é alvo
    if (!interactionReachable(o, ancestors, 'click', { uiOnly, triggers })) return;
    targets.push({ ...entry, o, field: false });
  });

  const issues: VerifyIssue[] = [];
  const push = (o: SceneObject, what: string, b: Rect, why: string): void => {
    issues.push({
      code: 'touch.smallTarget',
      severity: VERIFY_CODES['touch.smallTarget'].severity,
      message: `${what} de ${fmt(b.w)}×${fmt(b.h)} pt (mínimo ${fmt(minTouchPt)} pt) ${why}`,
      slideId: slide.id,
      objectId: o.id,
    });
  };
  for (const t of targets) {
    if (t.field) {
      if (t.bounds.w < minTouchPt || t.bounds.h < minTouchPt)
        push(t.o, 'campo de texto', t.bounds, 'que o player não amplia (<input> nativo)');
      continue;
    }
    // folhas pintadas vizinhas com a MESMA ação de clique formam um alvo só (ex. a seta "Next"
    // feita de seta + triângulo): a caixa efetiva é a união delas
    let b = t.bounds;
    const twins = painted.filter(
      (p) => t.action !== '' && p.action === t.action && intersects(p.bounds, inflate(b, TWIN_GAP_PT)),
    );
    for (const p of twins) b = union(b, p.bounds);
    if (b.w >= minTouchPt && b.h >= minTouchPt) continue;
    const grown = grow(b, minTouchPt);
    // o próprio alvo, ancestrais, descendentes e gêmeos (mesma ação) não bloqueiam a ampliação
    const blockers = amplification
      ? painted.filter(
          (p) =>
            !t.chain.includes(p.id) &&
            !p.chain.includes(t.id) &&
            !(t.action !== '' && p.action === t.action) &&
            (anyBlocks || p.order > t.end || p.action !== '') &&
            intersects(p.bounds, grown),
        )
      : [];
    if (amplification && blockers.length === 0) continue;
    const why = amplification
      ? `sem espaço livre para a ampliação (encosta em ${blockers
          .slice(0, 3)
          .map((p) => p.id)
          .join(', ')}${blockers.length > 3 ? '…' : ''})`
      : 'ampliação desligada';
    push(t.o, 'alvo de clique', b, why);
  }
  return issues;
}

/**
 * LABIRINTO DE HOVER (SUB ep3 139–147; também os "desvie" do JANTAR) — a REGRA DE
 * DADOS da G5 (`docs/PLANO_F2.md` §G5; DIRECAO #22; DECISOES #8, #19). Dona: G5. Puro (dados do formato).
 *
 * DECISÃO (CONTRACT dos módulos, seção G5): NÃO é módulo. O runtime já faz "passar o mouse = arrastar o dedo
 * desde a zona de início" (`Slide.touch.startZone`, hover reavaliado a cada quadro) com o teste de toque
 * NORMATIVO do render (retângulos girados, elipses, o caminho INVISÍVEL com alfa 0 do 142 — o atalho para
 * o final bom), e o labirinto continua jogável sem registrar módulo e no modo história. O defeito era só o
 * ALVO: um botão de CLIQUE, que o dedo acerta DIRETO, sem percorrer o caminho (DIRECAO #22). A regra: o
 * clique do alvo vira HOVER com `hoverTouch: 'drag'` —
 * - no toque, o alvo só dispara quando o dedo CHEGA nele arrastando desde a zona de início (um gesto que não
 *   começa na zona não faz hover; tocar direto não faz nada); encostar numa parede no caminho volta como antes;
 * - no mouse, conta ao passar por cima (as paredes como antes; o clique final do original some — mesma
 *   finalidade, DECISOES #19).
 * Quem aplica nos projetos é o PERFIL do importador (pedido à G8: `params.slides[cap][n].hoverGoals`, regex de
 * nome); `applyHoverGoals` é a referência (testes, roteiro do Edge e contorno local até a G8 reimportar).
 * Idempotente: num projeto já reimportado com a regra, não muda nada.
 */
import type { Action, ObjectId, Rect, SceneObject, Slide, StartZone } from '@vnbobo/format';
import { forEachActionIn, forEachObject, isNavigationAction } from '@vnbobo/format';

/** Objeto do alvo: ID exato (`ep3.s2745/32`) ou NOME (RegExp — a convenção do perfil, `^Elipse 31$`). */
export type GoalMatcher = string | RegExp;

/**
 * Destinos de navegação de uma lista (inclusive aninhadas: `if`, resultados de desafio…): o slide de
 * `goto`/`call`, os de `randomGoto` e o nome da ação nas outras (`next`, `prev`, `gameOver`…).
 */
export function navDestinations(list: readonly Action[] | undefined): string[] {
  const out: string[] = [];
  forEachActionIn(list, { where: 'hovermaze' }, (a) => {
    if (!isNavigationAction(a)) return;
    if (a.do === 'goto' || a.do === 'call') out.push(a.slide);
    else if (a.do === 'randomGoto') out.push(...a.slides);
    else out.push(a.do);
  });
  return out;
}

/** A lista navega (troca de slide)? */
export function hasNavigation(list: readonly Action[] | undefined): boolean {
  return navDestinations(list).length > 0;
}

/**
 * O alvo de labirinto de hover: o `click` vira `hover` (`hoverTouch: 'drag'`). Sem clique, devolve o PRÓPRIO
 * objeto (idempotente). Um `hover` que já existisse fica antes (o alvo do original não tem).
 */
export function asHoverGoal<T extends SceneObject>(o: T): T {
  const click = o.on?.click;
  if (!click || click.length === 0) return o;
  const { click: _drop, ...rest } = o.on ?? {};
  void _drop;
  return { ...o, on: { ...rest, hover: [...(o.on?.hover ?? []), ...click], hoverTouch: 'drag' } };
}

/**
 * `search` e não `test`: uma RegExp com `g`/`y` (o perfil compila a regex de nome) guarda `lastIndex` entre
 * chamadas no `test`, e o 2º objeto de mesmo nome deixaria de casar; `search` sempre começa do início.
 */
function matches(o: SceneObject, m: GoalMatcher): boolean {
  return typeof m === 'string' ? o.id === m : o.name.search(m) !== -1;
}

function mapObjects(list: readonly SceneObject[], fn: (o: SceneObject) => SceneObject): SceneObject[] {
  return list.map((o) => {
    const n = fn(o);
    return n.kind === 'group' ? { ...n, children: mapObjects(n.children, fn) } : n;
  });
}

export interface HoverGoalsResult {
  /** Cópia do slide com a regra (o original não é tocado). */
  slide: Slide;
  /** Alvos cujo clique virou hover nesta chamada. */
  changed: ObjectId[];
  /** Alvos encontrados (com ou sem mudança — já reimportado = encontrado e sem mudança). */
  found: ObjectId[];
  /** Matchers que não acharam objeto nenhum (perfil desatualizado — o importador avisa). */
  unmatched: GoalMatcher[];
}

/** Aplica a regra nos alvos (`goals`, em qualquer nível de grupo) de um slide. */
export function applyHoverGoals(slide: Slide, goals: readonly GoalMatcher[]): HoverGoalsResult {
  const changed: ObjectId[] = [];
  const found: ObjectId[] = [];
  const hit = new Set<GoalMatcher>();
  const objects = mapObjects(slide.objects, (o) => {
    const ms = goals.filter((m) => matches(o, m));
    if (ms.length === 0) return o;
    for (const m of ms) hit.add(m);
    found.push(o.id);
    const n = asHoverGoal(o);
    if (n !== o) changed.push(o.id);
    return n;
  });
  return { slide: { ...slide, objects }, changed, found, unmatched: goals.filter((m) => !hit.has(m)) };
}

/** Slide de labirinto de hover: tem zona de início do arrasto E algum objeto cujo hover navega (as paredes). */
export function isHoverMazeSlide(slide: Slide): boolean {
  if (slide.touch?.startZone === undefined) return false;
  let walls = false;
  forEachObject(slide.objects, (o) => {
    if (hasNavigation(o.on?.hover)) walls = true;
  });
  return walls;
}

/** Objetos cujo HOVER navega (paredes e, depois da regra, os alvos), na ordem de desenho. */
export function hoverNavObjects(slide: Slide): SceneObject[] {
  const out: SceneObject[] = [];
  forEachObject(slide.objects, (o) => {
    if (hasNavigation(o.on?.hover)) out.push(o);
  });
  return out;
}

/** Objetos cujo CLIQUE navega (no labirinto: os alvos do original e os botões de sair). */
export function clickNavObjects(slide: Slide): SceneObject[] {
  const out: SceneObject[] = [];
  forEachObject(slide.objects, (o) => {
    if (hasNavigation(o.on?.click)) out.push(o);
  });
  return out;
}

/**
 * Caixas da zona de início (`Slide.touch.startZone`): objeto(s) pela caixa MEDIDA (`boundsOf` — no
 * navegador, `measuredBounds()`; sem layout, a caixa do formato) ou o retângulo dado.
 */
export function startZoneRects(zone: StartZone, boundsOf: (id: ObjectId) => Rect | null): Rect[] {
  if (typeof zone === 'object' && !Array.isArray(zone)) return [zone];
  const ids = Array.isArray(zone) ? zone : [zone];
  return ids.map(boundsOf).filter((r): r is Rect => r !== null);
}

/** O ponto (pt do palco) está na zona? Bordas incluídas — a mesma regra do `pointInStartZone` do runtime. */
export function inZone(rects: readonly Rect[], x: number, y: number): boolean {
  return rects.some((r) => x >= r.x && x <= r.x + r.w && y >= r.y && y <= r.y + r.h);
}

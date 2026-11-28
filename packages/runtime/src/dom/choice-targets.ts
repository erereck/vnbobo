/**
 * PE16 — TOQUE NO MENU DE ESCOLHA: os itens de `Slide.choices` com altura mínima de `PlayerSettings.minTouchPx` (44 px
 * CSS) NA TELA, em qualquer viewport (regra mobile-first do VNbobo: alvo de toque ≥ 44 px).
 *
 * O palco é escalado por inteiro (`render/src/stage.ts`, 1 pt = `scale` px): um botão de 52 pt (o padrão do gerador,
 * `screenplay` `SCREENPLAY_CONFIG.options`) mede 34,7 px num celular deitado de 360 px de altura (escala 2/3). O
 * runtime, ANTES do render (`GameRuntime#mount`), devolve um slide com os itens do menu mais altos, em pt, quanto a
 * escala da montagem pede (`minTouchPx / scale`):
 *
 * - **Quem cresce:** só itens de `Slide.choices.items` que são FORMAS na raiz do slide (fora de grupo), sem rotação. O
 *   resto (imagem, grupo, objeto girado) fica como está — o teste de toque já amplia o ALVO deles
 *   (`HitTestOptions.minTargetPt`); só não dá para redesenhar a caixa sem distorcer a arte.
 * - **Só projeto NÃO importado** (`Project.import` ausente): nos jogos importados do PowerPoint vale a fidelidade
 *   (o menu é arte do autor, desenhada em volta); o teste de toque continua ampliando o alvo deles. O build PUBLICADO
 *   tira o `import` (`cli` `publishedProject`, F7 B1): por isso vale também o SLIDE vindo do PowerPoint (ID local =
 *   sldId em dígitos, `parseSlideId` — o ID diz onde o slide nasceu); slide criado no VNbobo (ULID) é ajustado
 *   (`choiceFitApplies`).
 * - **Como:** os itens viram LINHAS (itens cuja faixa vertical se sobrepõe ficam na mesma linha — uma grade 2×2 são
 *   duas linhas); cada item ganha a altura mínima (crescendo em volta do PRÓPRIO centro dentro da linha); as linhas
 *   são reempilhadas mantendo a ordem, os vãos originais (encolhidos por igual se não couber) e o CENTRO do menu,
 *   preso dentro do palco com `CHOICE_TARGETS.marginPt`. Se nem com vão zero couber, a altura vira a que cabe (o
 *   máximo possível — com 4 opções a 360 px de altura sobra folga).
 * - **Caixas de texto:** o menu fica na faixa livre entre as formas com TEXTO e as vagas do layout
 *   (`ResolvedSlide.layoutObjects`: a caixa de fala, o nome) que o menu ORIGINAL não tocava; se não couber nem com
 *   vão zero, vale o palco todo e os itens passam a ser desenhados POR CIMA de tudo (o fim da lista de objetos) — uma
 *   caixa de fala desenhada depois nunca tapa uma opção (o teste de toque daria a caixa).
 * - **Nada a fazer = o MESMO objeto** (`Slide` idêntico por referência): escala grande (PC), itens já altos ou menu
 *   fora da regra — zero custo e nenhum byte diferente.
 * - **Escala:** a do `host` do palco na montagem (`fitStage`). Celular EM PÉ (`(orientation: portrait) and (pointer:
 *   coarse)`) com jogo de paisagem: o slide de escolha fica sob o "Gire o celular" (player) — vale a escala do
 *   aparelho DEITADO (a tela que o jogador vai ver), para que o menu não nasça gigante ao girar.
 * - **PE23 — só as VISÍVEIS na pilha:** o gerador põe as opções pelo número TOTAL escrito; a opção com condição falsa
 *   (`visibleWhen`) ou escondida pelo mundo some e deixaria um buraco. As linhas com algum item visível são
 *   reempilhadas (mesma ordem, os mesmos vãos, centradas onde a pilha INTEIRA estava, na mesma faixa); o piso de
 *   altura é o que cabe das VISÍVEIS (2–3 de 5 cabem com ≥ 44 px onde as 5 não caberiam). Vale em qualquer escala (no PC as alturas ficam as do
 *   autor; só os buracos somem). Todas visíveis e altas = o mesmo slide. O `hidden` base não conta (opção que entra
 *   por animação já tem o lugar dela).
 * - **PE33 — onde as visíveis se empilham (`ChoiceMenu.align`):** `top` = a 1ª visível no topo da pilha INTEIRA (o
 *   lugar da 1ª opção escrita); `bottom` = a última visível no pé dela; `center`/ausente = centradas onde a pilha
 *   inteira estava (o PE23). Só muda alguma coisa com opção escondida.
 * - **Com o menu aberto (`ChoiceRefit`):** variável trocada, `show`/`hide`, girar o celular ou redimensionar a janela
 *   refazem o menu MONTADO sem remontar o slide (estado, animações, sons e ações de entrada ficam): as posições
 *   sempre; as alturas pelo `setSize` do render (`ObjectHandle.setSize`, desde o fechamento do PE23). Sem ele
 *   (handle sem o método), o vão entre as opções cresce (se preciso) até os centros ficarem a `minPx / escala` pt: o ALVO ampliado
 *   do teste de toque (`HitTestOptions.minTargetPt`, que lê a escala na hora; o mais próximo vence) dá ≥ 44 px a cada
 *   uma, ainda que a arte fique menor. A ordem de desenho fica a da montagem.
 *
 * **PE37 — alvo de toque dos botões `ui` (telas desenhadas):** um objeto `ui: true` com clique (o "Continuar", o
 * "Voltar" de uma tela desenhada) fica do tamanho da arte; o teste de toque do render já amplia o alvo dele para
 * `minTargetPt`, mas CENTRADO — com um vizinho perto (dois botões a 30 pt), cada um fica com metade do vão e o alvo
 * não chega a 44 px. `uiTouchRects` dá a cada botão `ui` um retângulo de alvo de `minTargetPt` (o mínimo do toque na
 * escala do host, em pt) crescendo para os lados LIVRES: cada direção vai no máximo até o MEIO do vão até o alvo
 * vizinho (outro objeto com clique ou passar do mouse na mesma faixa) ou até a borda do palco; o que não cabe de um
 * lado vai para o outro. A arte não muda (nenhum objeto se move ou cresce); vale só no TOQUE e só onde o teste do
 * render deu `null` (`uiTouchView`, ligada no `attachInput` do `GameRuntime`): o ponto dentro do retângulo é
 * conferido de novo pelo render (`hitTest` com ampliação ilimitada — o candidato mais próximo ACIMA do objeto pintado
 * no ponto) e só vale se der o MESMO botão (nada pintado por cima dele, nenhum alvo mais perto). Só projeto não
 * importado e slide criado no VNbobo (`uiTargetsApply`, a mesma regra do menu de escolha): os slides do PowerPoint
 * ficam como antes.
 *
 * Puro (sem DOM) exceto `choiceTargetScale`, que lê o `host` e o `matchMedia`, `ChoiceRefit`, que move os handles, e
 * `uiTouchView`, que embrulha o teste de toque de uma visão montada.
 */
import {
  effectiveOverrideOf,
  fitStage,
  parseSlideId,
  type Action,
  type Project,
  type Rect,
  type SceneObject,
  type Slide,
  type WorldState,
} from '@vnbobo/format';
import type { HitResult, HitTestOptions, ObjectHandle, SlideView } from '@vnbobo/render';

/** Constantes do ajuste (pt do palco). */
export const CHOICE_TARGETS = Object.freeze({
  /** Margem mínima entre o menu ajustado e a borda do palco (pt). */
  marginPt: 6,
  /** Folga somada à altura mínima (pt): arredondamentos do navegador não deixam o botão em 43,99 px. */
  epsilonPt: 0.05,
});

/** Opções de `fitChoiceTargets`. */
export interface ChoiceTargetOptions {
  /** Escala do palco (px CSS por pt). */
  scale: number;
  /** Alvo mínimo em px CSS (`PlayerSettings.minTouchPx`). */
  minPx: number;
  /** Tamanho do palco (pt). */
  stage: { w: number; h: number };
  /** IDs que o menu evita cobrir além das formas com texto (`ResolvedSlide.layoutObjects`: a caixa, a fala, o nome). */
  avoid?: ReadonlySet<string>;
  /**
   * PE23: o item do menu está VISÍVEL agora (mundo `visible:false` ou `visibleWhen` falso = não; ausente = todos)?
   * Só os visíveis entram na pilha; os outros ficam onde a pilha inteira os poria.
   */
  visible?: (o: SceneObject) => boolean;
  /**
   * PE23/PE16 (reajuste com o menu aberto): alturas FIXAS por ID (as já montadas — o render não redimensiona um objeto
   * montado); com elas, só as posições são refeitas.
   */
  heights?: ReadonlyMap<string, number>;
}

interface Item {
  index: number;
  obj: SceneObject;
  /** Visível agora (PE23). */
  vis: boolean;
}

interface Row {
  top: number;
  bottom: number;
  items: Item[];
}

/** O item é elegível para crescer (forma na raiz, sem rotação, caixa finita)? */
function eligible(o: SceneObject): boolean {
  if (o.kind !== 'shape') return false;
  if (o.rot !== undefined && Math.abs(o.rot) > 1e-6) return false;
  return [o.x, o.y, o.w, o.h].every((v) => Number.isFinite(v)) && o.h > 0;
}

/** Caixa nova (pt) de cada item ajustado, por índice em `slide.objects`; `onTop` = desenhar o menu por cima. */
interface ChoicePlan {
  boxes: Map<number, { y: number; h: number }>;
  onTop: boolean;
}

/**
 * O plano do menu (regra no topo): alturas pela escala (ou as fixas de `opts.heights`), o piso pelo que cabe das
 * linhas VISÍVEIS; posições: a pilha das linhas visíveis (PE23), centrada onde a pilha inteira estava (as escondidas
 * ficam onde a pilha inteira as poria). `null` = nada a fazer.
 */
function planChoices(slide: Slide, opts: ChoiceTargetOptions): ChoicePlan | null {
  const ids = slide.choices?.items;
  if (!ids?.length) return null;
  const { scale, minPx, stage } = opts;
  if (!(scale > 0) || !(minPx > 0) || !(stage.h > 0)) return null;
  const minPt = minPx / scale + CHOICE_TARGETS.epsilonPt;
  const wanted = new Set<string>(ids);
  const found: Item[] = [];
  slide.objects.forEach((o, index) => {
    if (wanted.has(o.id) && eligible(o)) found.push({ index, obj: o, vis: opts.visible ? opts.visible(o) : true });
  });
  if (!found.length) return null;
  const fixed = opts.heights;
  if (!fixed && found.every((it) => it.obj.h >= minPt) && found.every((it) => it.vis)) return null;

  // linhas: itens com faixa vertical sobreposta (ordem de cima para baixo), pela geometria ORIGINAL
  found.sort((a, b) => a.obj.y - b.obj.y || a.obj.x - b.obj.x);
  const rows: Row[] = [];
  for (const it of found) {
    const top = it.obj.y;
    const bottom = it.obj.y + it.obj.h;
    const last = rows[rows.length - 1];
    if (last && top < last.bottom - 1e-6) {
      last.items.push(it);
      last.bottom = Math.max(last.bottom, bottom);
    } else rows.push({ top, bottom, items: [it] });
  }
  /** `gaps[i]` = vão original ANTES da linha `i` (0 na primeira). */
  const gaps: number[] = rows.map((r, i) => (i === 0 ? 0 : Math.max(0, r.top - (rows[i - 1] as Row).bottom)));
  const oldTop = (rows[0] as Row).top;
  const oldBottom = Math.max(...rows.map((r) => r.bottom));
  const center = (oldTop + oldBottom) / 2;

  const margin = Math.min(CHOICE_TARGETS.marginPt, stage.h / 20);
  // a faixa livre: entre as caixas com TEXTO (a fala, o nome, as vagas do layout) que o menu original não tocava
  const mx0 = Math.min(...found.map((it) => it.obj.x));
  const mx1 = Math.max(...found.map((it) => it.obj.x + it.obj.w));
  let bandTop = margin;
  let bandBottom = stage.h - margin;
  for (const o of slide.objects) {
    if (wanted.has(o.id) || o.hidden === true || !(opts.avoid?.has(o.id) || hasText(o))) continue;
    if (o.w * o.h >= (stage.w * stage.h) / 2 || o.x >= mx1 || o.x + o.w <= mx0) continue;
    if (o.y < oldBottom && o.y + o.h > oldTop) continue; // o autor pôs o menu sobre ela: fica
    if (o.y + o.h / 2 >= center) bandBottom = Math.min(bandBottom, o.y - margin);
    else bandTop = Math.max(bandTop, o.y + o.h + margin);
  }
  /** Altura do item com o piso `floor` (ou a fixa). */
  const itemH = (it: Item, floor: number): number => fixed?.get(it.obj.id) ?? Math.max(it.obj.h, floor);
  const rowH = (r: Row, floor: number): number =>
    Math.max(fixed ? 0 : r.bottom - r.top, ...r.items.map((it) => itemH(it, floor)));
  // PE23: o tamanho vem das linhas VISÍVEIS na montagem (todas, se nenhuma): com 2–3 de 5 opções cabe ≥ 44 px
  const shown = rows.filter((r) => r.items.some((it) => it.vis));
  const sizing = shown.length ? shown : rows;
  const minSum = sizing.reduce((a, r) => a + rowH(r, minPt), 0);
  // não cabe nem com vão zero entre as caixas de texto: o palco todo, e o menu passa a ser desenhado POR CIMA
  const inBand = bandBottom - bandTop >= minSum;
  const lo = inBand ? bandTop : margin;
  const hi = inBand ? bandBottom : stage.h - margin;
  const avail = Math.max(0, hi - lo);
  let floor = minPt;
  if (!fixed && sizing.reduce((a, r) => a + rowH(r, floor), 0) > avail) {
    // nem com vão zero cabe no palco: a maior altura que cabe (as linhas já mais altas ficam como estão)
    let a = 0;
    let b = minPt;
    for (let k = 0; k < 40; k++) {
      const m = (a + b) / 2;
      if (sizing.reduce((acc, r) => acc + rowH(r, m), 0) <= avail) a = m;
      else b = m;
    }
    floor = a;
  }

  const boxes = new Map<number, { y: number; h: number }>();
  /**
   * Empilha `list` (linhas) e grava as caixas dos itens delas; devolve o topo e o pé da pilha. `anchor` ausente =
   * centrada em `center` (a pilha inteira e o `align: 'center'`); PE33: `top`/`bottom` = o topo/pé dados.
   */
  const stack = (list: Row[], anchor?: { top?: number; bottom?: number }): { top: number; bottom: number } => {
    const heights = list.map((r) => rowH(r, floor));
    const sumH = heights.reduce((a, b) => a + b, 0);
    // alturas FIXAS (reajuste com o menu aberto, handle sem `setSize`): o vão cresce até os CENTROS ficarem a
    // `minPt` um do outro — o alvo ampliado do teste de toque (o mais próximo vence) dá ≥ `minPx` a cada opção
    const between = list.map((r, i) => {
      if (i === 0) return 0;
      const g = gaps[rows.indexOf(r)] as number;
      return fixed ? Math.max(g, minPt - ((heights[i - 1] as number) + (heights[i] as number)) / 2) : g;
    });
    const sumGaps = between.reduce((a, b) => a + b, 0);
    const gapScale = sumGaps > 0 ? Math.min(1, Math.max(0, (avail - sumH) / sumGaps)) : 0;
    const total = sumH + sumGaps * gapScale;
    const want =
      anchor?.top !== undefined
        ? anchor.top
        : anchor?.bottom !== undefined
          ? anchor.bottom - total
          : center - total / 2;
    let y = Math.min(Math.max(want, lo), Math.max(lo, hi - total));
    const top = y;
    list.forEach((r, i) => {
      if (i > 0) y += (between[i] as number) * gapScale;
      const h = heights[i] as number;
      for (const it of r.items) {
        const o = it.obj;
        const nh = fixed ? itemH(it, floor) : Math.max(o.h, Math.min(floor, h));
        // dentro da linha, o item fica no lugar relativo dele (centro da faixa original da linha → centro da nova)
        const rel = o.y + o.h / 2 - (r.top + r.bottom) / 2;
        const cy = y + h / 2 + rel;
        const ny = Math.min(Math.max(cy - nh / 2, y), y + h - nh);
        boxes.set(it.index, { y: round(ny), h: round(nh) });
      }
      y += h;
    });
    return { top, bottom: y };
  };
  // todas as linhas (as escondidas ficam onde a pilha inteira as poria); depois só as visíveis (PE23), com o
  // alinhamento do menu (PE33: `top` a partir do alto da pilha inteira, `bottom` encostadas no pé dela)
  const whole = stack(rows);
  if (shown.length && shown.length < rows.length) {
    const align = slide.choices?.align;
    stack(shown, align === 'top' ? { top: whole.top } : align === 'bottom' ? { bottom: whole.bottom } : undefined);
  }
  return { boxes, onTop: !inBand };
}

/**
 * O slide com os itens do menu de escolha com pelo menos `minPx / scale` pt de altura e só os VISÍVEIS empilhados
 * (regra no topo). Devolve o MESMO `slide` quando nada muda.
 */
export function fitChoiceTargets(slide: Slide, opts: ChoiceTargetOptions): Slide {
  const plan = planChoices(slide, opts);
  if (!plan) return slide;
  let changed = false;
  const objects = slide.objects.map((o, i) => {
    const b = plan.boxes.get(i);
    if (!b || (b.y === o.y && b.h === o.h)) return o;
    changed = true;
    return { ...o, y: b.y, h: b.h } as SceneObject;
  });
  if (!changed) return slide;
  if (!plan.onTop) return { ...slide, objects };
  // por cima de tudo (na ordem original entre eles): uma caixa desenhada depois não tapa uma opção
  const moved = new Set(plan.boxes.keys());
  return { ...slide, objects: [...objects.filter((_, i) => !moved.has(i)), ...objects.filter((_, i) => moved.has(i))] };
}

/**
 * As caixas novas (pt) dos itens do menu, por ID, no slide ORIGINAL `slide` (PE23 e o reajuste com o menu aberto):
 * a mesma regra de `fitChoiceTargets`. `null` = nada a fazer.
 */
export function choiceBoxes(slide: Slide, opts: ChoiceTargetOptions): Map<string, { y: number; h: number }> | null {
  const plan = planChoices(slide, opts);
  if (!plan) return null;
  const out = new Map<string, { y: number; h: number }>();
  for (const [i, b] of plan.boxes) out.set((slide.objects[i] as SceneObject).id, b);
  return out;
}

/** Forma com texto visível (a caixa de fala, o nome — o que o menu não deve cobrir). */
function hasText(o: SceneObject): boolean {
  if (o.kind !== 'shape' || !o.text) return false;
  return o.text.paragraphs.some((p) =>
    p.runs.some((r) => 'text' in r && typeof r.text === 'string' && r.text.trim() !== ''),
  );
}

function round(v: number): number {
  return Math.round(v * 1000) / 1000;
}

/** Media query do celular em pé (a mesma do aviso "Gire o celular" do player). */
export const PORTRAIT_TOUCH_QUERY = '(orientation: portrait) and (pointer: coarse)';

/**
 * Escala do palco que vale para o menu (regra "Escala" no topo): a do `host` agora; num aparelho de toque EM PÉ com
 * jogo de paisagem, a do aparelho deitado.
 */
export function choiceTargetScale(
  host: { clientWidth: number; clientHeight: number },
  project: Pick<Project, 'stage' | 'player'>,
  win: { matchMedia?: (q: string) => { matches: boolean } } | null,
): number {
  const { w, h } = project.stage;
  const hw = host.clientWidth || w;
  const hh = host.clientHeight || h;
  let portraitTouch = false;
  try {
    portraitTouch =
      project.player.orientation === 'landscape' && hh > hw && !!win?.matchMedia?.(PORTRAIT_TOUCH_QUERY).matches;
  } catch {
    portraitTouch = false;
  }
  return portraitTouch ? fitStage(hh, hw, { w, h }).scale : fitStage(hw, hh, { w, h }).scale;
}

/**
 * O slide a montar no jogo (`GameRuntime#mount`): o menu ajustado num projeto não importado, no modo `player`; o
 * mesmo slide nos outros casos. `visible` (PE23): a visibilidade de cada item na montagem (`choiceVisibility`).
 */
/**
 * A regra do menu vale para este slide? Tem menu, o projeto não é importado e o slide não nasceu no PowerPoint (ID
 * local em dígitos = sldId — a marca que sobrevive ao build publicado, que tira `Project.import`).
 */
export function choiceFitApplies(slide: Slide, project: Pick<Project, 'import'>): boolean {
  if (!slide.choices?.items.length || project.import) return false;
  return parseSlideId(slide.id)?.sldId === undefined;
}

export function choiceTargetSlide(
  slide: Slide,
  project: Pick<Project, 'stage' | 'player' | 'import'>,
  host: { clientWidth: number; clientHeight: number },
  win: { matchMedia?: (q: string) => { matches: boolean } } | null,
  avoid?: ReadonlySet<string>,
  visible?: (o: SceneObject) => boolean,
): Slide {
  if (!choiceFitApplies(slide, project)) return slide;
  return fitChoiceTargets(slide, {
    scale: choiceTargetScale(host, project, win),
    minPx: project.player.minTouchPx ?? 44,
    stage: project.stage,
    ...(avoid ? { avoid } : {}),
    ...(visible ? { visible } : {}),
  });
}

/**
 * PE23: a visibilidade de um item do menu como o render a avalia SEM a timeline — mundo `visible:false` (pela
 * linhagem, `effectiveOverrideOf`) ou `visibleWhen` falso escondem. O `hidden` base NÃO conta: uma opção que entra
 * por animação ocupa o lugar dela desde o começo (nada a refazer quando ela aparece).
 */
export function choiceVisibility(
  world: WorldState | undefined,
  evaluate: ((expr: string) => boolean) | undefined,
): (o: SceneObject) => boolean {
  return (o) => {
    if (world && effectiveOverrideOf(world, o)?.visible === false) return false;
    if (o.visibleWhen === undefined || !evaluate) return true;
    try {
      return evaluate(o.visibleWhen);
    } catch {
      return true;
    }
  };
}

/** O que o reajuste com o menu aberto usa de um objeto montado (`ObjectHandle` do render). */
export interface ChoiceHandle {
  readonly object: SceneObject;
  baseBounds(): { x: number; y: number; w: number; h: number };
  setPosition(x: number, y: number): void;
  /**
   * `ObjectHandle.setSize` do render (PE23): redimensionar o objeto montado. Handle sem o método: o reajuste refaz só
   * as POSIÇÕES (as alturas ficam as da montagem).
   */
  setSize?(w: number, h: number): void;
}

/**
 * PE23 + PE16 (limite): refaz o menu JÁ MONTADO quando a visibilidade das opções ou a escala mudam (variável trocada
 * com o menu aberto, `show`/`hide`, girar o celular, redimensionar a janela) — sem remontar o slide: o estado, as
 * animações, os sons e as ações de entrada ficam. Uma instância por slide montado com menu (projeto não importado).
 */
export class ChoiceRefit {
  /** O slide ORIGINAL (o do formato, antes do ajuste da montagem). */
  readonly base: Slide;
  private readonly avoid: ReadonlySet<string> | undefined;
  private key: string;

  constructor(
    base: Slide,
    avoid: ReadonlySet<string> | undefined,
    scale: number,
    visible: (o: SceneObject) => boolean,
  ) {
    this.base = base;
    this.avoid = avoid;
    this.key = this.keyOf(scale, visible);
  }

  private keyOf(scale: number, visible: (o: SceneObject) => boolean): string {
    const ids = new Set(this.base.choices?.items ?? []);
    const bits = this.base.objects.filter((o) => ids.has(o.id)).map((o) => (visible(o) ? '1' : '0'));
    return `${scale.toFixed(5)}|${bits.join('')}`;
  }

  /**
   * Reaplica a regra com a escala e a visibilidade de agora; devolve os objetos MOVIDOS (o runtime invalida as caches
   * de geometria deles). Nada mudou desde a última vez = nada feito. `pinned`: objeto que o mundo já moveu (fica).
   */
  update(
    project: Pick<Project, 'stage' | 'player'>,
    host: { clientWidth: number; clientHeight: number },
    win: { matchMedia?: (q: string) => { matches: boolean } } | null,
    visible: (o: SceneObject) => boolean,
    handle: (id: string) => ChoiceHandle | undefined,
    pinned: (o: SceneObject) => boolean = () => false,
  ): ChoiceHandle[] {
    const scale = choiceTargetScale(host, project, win);
    const key = this.keyOf(scale, visible);
    if (key === this.key) return [];
    this.key = key;
    const ids = this.base.choices?.items ?? [];
    const handles = ids.map((id) => handle(id)).filter((h): h is ChoiceHandle => !!h);
    if (!handles.length) return [];
    const resize = handles.every((h) => typeof h.setSize === 'function');
    const heights = resize ? undefined : new Map(handles.map((h) => [h.object.id, h.object.h] as const));
    const opts: ChoiceTargetOptions = {
      scale,
      minPx: project.player.minTouchPx ?? 44,
      stage: project.stage,
      visible,
      ...(this.avoid ? { avoid: this.avoid } : {}),
      ...(heights ? { heights } : {}),
    };
    // nada a fazer pela regra (PC, todas visíveis): a caixa do autor
    const boxes =
      choiceBoxes(this.base, opts) ??
      new Map(this.base.objects.filter((o) => ids.includes(o.id)).map((o) => [o.id, { y: o.y, h: o.h }] as const));
    const moved: ChoiceHandle[] = [];
    for (const h of handles) {
      const b = boxes.get(h.object.id);
      if (!b || pinned(h.object)) continue;
      const now = h.baseBounds();
      const sized = resize && Math.abs(now.h - b.h) > 1e-3;
      if (sized) h.setSize?.(h.object.w, b.h);
      if (sized || Math.abs(now.y - b.y) > 1e-3) {
        h.setPosition(now.x, b.y);
        moved.push(h);
      }
    }
    return moved;
  }
}

// ---------------------------------------------------------------------------
// PE37 — alvo de toque dos botões `ui` (regra no topo)
// ---------------------------------------------------------------------------

/** Uma caixa (pt do palco) com o ID do objeto. */
export interface TouchBox extends Rect {
  readonly id: string;
  /** A posição na ordem de desenho (`SlideView.objects`, DFS); ausente = desconhecida. */
  readonly order?: number;
}

/** A lista de ações tem alguma ação de verdade (não só `unsupported`)? */
function acts(list: readonly Action[] | undefined): boolean {
  return !!list?.some((a) => a.do !== 'unsupported');
}

/** O objeto é um botão `ui` com clique (o candidato do PE37)? */
export function isUiButton(o: SceneObject): boolean {
  return o.ui === true && acts(o.on?.click);
}

/** O objeto é um ALVO (tem clique ou passar do mouse) — o vizinho que o alvo ampliado não invade? */
function isTarget(o: SceneObject): boolean {
  return acts(o.on?.click) || acts(o.on?.hover);
}

/** A regra do PE37 vale para este slide? Projeto não importado e slide criado no VNbobo (não sldId). */
export function uiTargetsApply(slide: Pick<Slide, 'id'>, project: Pick<Project, 'import'>): boolean {
  if (project.import) return false;
  return parseSlideId(slide.id)?.sldId === undefined;
}

const overlaps = (a0: number, a1: number, b0: number, b1: number): boolean => a0 < b1 - 1e-6 && b0 < a1 - 1e-6;

/**
 * Cresce o intervalo [`lo`, `hi`] até `min` de comprimento sem passar de [`floor`, `ceil`]: metade para cada lado; o
 * que um lado não comporta vai para o outro. Já com `min` (ou mais) = o mesmo.
 */
function growSpan(lo: number, hi: number, min: number, floor: number, ceil: number): [number, number] {
  const need = min - (hi - lo);
  if (!(need > 0)) return [lo, hi];
  const freeLo = Math.max(0, lo - floor);
  const freeHi = Math.max(0, ceil - hi);
  let a = need / 2;
  let b = need / 2;
  if (a > freeLo) {
    b += a - freeLo;
    a = freeLo;
  }
  if (b > freeHi) {
    a = Math.min(freeLo, a + (b - freeHi));
    b = freeHi;
  }
  return [lo - a, hi + b];
}

/**
 * PE37: o retângulo de alvo (pt) de cada botão de `buttons` com pelo menos `minPt` de largura e de altura, crescendo
 * para os lados livres (regra no topo). `targets` = TODOS os alvos do slide (os botões também): cada direção para no
 * MEIO do vão até o alvo mais perto naquela faixa; um alvo que toca o botão (o grupo que o contém, um filho) não conta.
 * Botão já com `minPt` nas duas dimensões = a própria caixa.
 *
 * `obstacles` = a arte SEM ação pintada (título, moldura, rótulo perto do botão): uma que vem DEPOIS do botão na
 * ordem de desenho (`order`) TAPA o toque nele (o render recusa o ponto), então aquela direção para na BORDA dela e o
 * que falta vai para o lado livre. A que fica por baixo (o cenário) não conta; a que toca o botão também não.
 */
export function uiTouchRects(
  buttons: readonly TouchBox[],
  targets: readonly TouchBox[],
  stage: { w: number; h: number },
  minPt: number,
  obstacles: readonly TouchBox[] = [],
): Map<string, Rect> {
  const out = new Map<string, Rect>();
  for (const b of buttons) {
    const bx1 = b.x + b.w;
    const by1 = b.y + b.h;
    let left = 0;
    let right = stage.w;
    let up = 0;
    let down = stage.h;
    for (const o of targets) {
      if (o.id === b.id) continue;
      const ox1 = o.x + o.w;
      const oy1 = o.y + o.h;
      const xs = overlaps(b.x, bx1, o.x, ox1);
      const ys = overlaps(b.y, by1, o.y, oy1);
      if (xs && ys) continue; // toca o botão (o grupo dele, um filho): não é vizinho
      if (xs) {
        if (oy1 <= b.y) up = Math.max(up, (oy1 + b.y) / 2);
        else if (o.y >= by1) down = Math.min(down, (by1 + o.y) / 2);
      } else if (ys) {
        if (ox1 <= b.x) left = Math.max(left, (ox1 + b.x) / 2);
        else if (o.x >= bx1) right = Math.min(right, (bx1 + o.x) / 2);
      }
    }
    for (const o of obstacles) {
      if (o.id === b.id || o.order === undefined || b.order === undefined || o.order <= b.order) continue;
      const ox1 = o.x + o.w;
      const oy1 = o.y + o.h;
      const xs = overlaps(b.x, bx1, o.x, ox1);
      const ys = overlaps(b.y, by1, o.y, oy1);
      if (xs && ys) continue;
      if (xs) {
        if (oy1 <= b.y) up = Math.max(up, oy1);
        else if (o.y >= by1) down = Math.min(down, o.y);
      } else if (ys) {
        if (ox1 <= b.x) left = Math.max(left, ox1);
        else if (o.x >= bx1) right = Math.min(right, o.x);
      }
    }
    const [x0, x1] = growSpan(b.x, bx1, minPt, Math.min(left, b.x), Math.max(right, bx1));
    const [y0, y1] = growSpan(b.y, by1, minPt, Math.min(up, b.y), Math.max(down, by1));
    out.set(b.id, { x: x0, y: y0, w: x1 - x0, h: y1 - y0 });
  }
  return out;
}

/** "Sem limite" para a ampliação do render na conferência (maior que qualquer palco). */
const UNBOUNDED_PT = 1e6;

const inRect = (r: Rect, x: number, y: number): boolean => x >= r.x && x <= r.x + r.w && y >= r.y && y <= r.y + r.h;

/**
 * A arte do handle está pintada agora? Grupo (sem `raster`) não é pintado; `hit: 'none'` é transparente. A
 * visibilidade e a opacidade da cadeia vêm do nó do render quando ele as expõe (`visibleInChain`/`opacityInChain`,
 * fora do contrato `ObjectHandle`): sem elas, conta como pintada (conservador — o alvo só fica menor).
 */
function paintedNow(h: ObjectHandle): boolean {
  const o = h.object;
  if (o.hit === 'none') return false;
  if (o.kind === 'group' && !(o as { raster?: unknown }).raster) return false;
  const n = h as unknown as { visibleInChain?: () => boolean; opacityInChain?: () => number };
  if (typeof n.visibleInChain === 'function' && !n.visibleInChain()) return false;
  if (typeof n.opacityInChain === 'function' && !(n.opacityInChain() > 0.001)) return false;
  return true;
}

/**
 * Os alvos do slide montado (caixa MEDIDA agora, com animação), entre eles os botões `ui`, e a arte sem ação pintada
 * (os obstáculos), com a ordem de desenho (a do `SlideView.objects`, DFS).
 */
function measuredTargets(view: SlideView): { buttons: TouchBox[]; targets: TouchBox[]; obstacles: TouchBox[] } {
  const buttons: TouchBox[] = [];
  const targets: TouchBox[] = [];
  const obstacles: TouchBox[] = [];
  let order = 0;
  view.objects.forEach((h: ObjectHandle) => {
    const i = order++;
    const target = isTarget(h.object);
    if (!target && !paintedNow(h)) return;
    const r = h.measuredBounds();
    if (![r.x, r.y, r.w, r.h].every((v) => Number.isFinite(v)) || r.w <= 0 || r.h <= 0) return;
    const box: TouchBox = { id: h.id, x: r.x, y: r.y, w: r.w, h: r.h, order: i };
    if (!target) {
      obstacles.push(box);
      return;
    }
    targets.push(box);
    if (isUiButton(h.object)) buttons.push(box);
  });
  return { buttons, targets, obstacles };
}

/**
 * PE37: o toque que o render não acertou (`null`) DENTRO do retângulo de alvo de um botão `ui` (`uiTouchRects`) vira o
 * toque nele — se o render, com ampliação ilimitada no mesmo ponto, também der esse botão (regra no topo).
 */
export function uiTouchHit(
  view: SlideView,
  stage: { w: number; h: number },
  x: number,
  y: number,
  opts: HitTestOptions,
  hit: (x: number, y: number, o: HitTestOptions) => HitResult | null,
): HitResult | null {
  const min = opts.minTargetPt ?? 0;
  if (!opts.touch || (opts.interaction ?? 'click') !== 'click' || !(min > 0)) return null;
  const { buttons, targets, obstacles } = measuredTargets(view);
  const small = buttons.filter((b) => b.w < min || b.h < min);
  if (!small.length) return null;
  const rects = uiTouchRects(small, targets, stage, min + CHOICE_TARGETS.epsilonPt, obstacles);
  const inside = new Set<string>();
  for (const [id, r] of rects) if (inRect(r, x, y)) inside.add(id);
  if (!inside.size) return null;
  const r = hit(x, y, { ...opts, minTargetPt: UNBOUNDED_PT });
  return r && !r.link && inside.has(r.target.id) ? r : null;
}

const touchViews = new WeakMap<SlideView, SlideView>();

/**
 * PE37: a visão montada com o teste de toque dos botões `ui` (regra no topo) — a MESMA visão embrulhada para a mesma
 * montagem (memória fraca: o `attachInput` compara visões por identidade). Slide fora da regra (`uiTargetsApply`) = a
 * própria visão.
 */
export function uiTouchView(view: SlideView, project: Pick<Project, 'import' | 'stage'>): SlideView {
  const known = touchViews.get(view);
  if (known) return known;
  if (!uiTargetsApply(view.slide, project)) {
    touchViews.set(view, view);
    return view;
  }
  const own = view.hitTest.bind(view);
  const hitTest = (x: number, y: number, o: HitTestOptions = {}): HitResult | null =>
    own(x, y, o) ?? uiTouchHit(view, project.stage, x, y, o, own);
  const wrapped = new Proxy(view, {
    get(t, k) {
      if (k === 'hitTest') return hitTest;
      const v: unknown = Reflect.get(t, k, t);
      return typeof v === 'function' ? (v as (...a: unknown[]) => unknown).bind(t) : v;
    },
  });
  touchViews.set(view, wrapped);
  return wrapped;
}

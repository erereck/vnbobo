/**
 * @vnbobo/render — renderizador DOM/SVG/CSS de slides, COMPARTILHADO por player, editor
 * e ferramenta de fidelidade ("o que você vê no editor é o que o celular mostra").
 *
 * Responsabilidade: montar a árvore DOM de um slide (estático) e expor HANDLES por objeto
 * para o runtime animar e o editor manipular. Não conhece navegação, ações nem tempo.
 * Contrato completo: CONTRACT.md.
 *
 * Convenções:
 * - O palco é um elemento de 960×540 px CSS (1 px CSS = 1 pt do formato), escalado como
 *   um todo por `transform: scale()` (ver `createStage`). Tamanhos de fonte em pt viram px.
 * - Geometria via SVG (`@vnbobo/geometry`), texto via HTML (com as fontes web livres),
 *   imagens via `<img>` com recorte/máscara; efeitos via CSS/filtros SVG.
 * - Operações de cor de imagem NÃO são aplicadas aqui: o `AssetResolver` devolve a variante
 *   já assada (`imageVariantKey`).
 * - Animações só mexem em transform/opacity/visibility/clip-path (baratos no celular).
 * - `raster` (imagem pronta) não `stale` substitui geometria + pintura + texto do objeto.
 * - `scene3d` (câmera de forma, grupo ou texto) vira CSS 3D (afim nas ortográficas/
 *   isométricas; `perspective()` nas de perspectiva).
 * - `ImageObject.fill` é pintado POR BAIXO da imagem, recortado pela geometria;
 *   `stretchInsets` posiciona a imagem esticada dentro da caixa.
 * - Ladrilhos: `ImageTile` já vem em pt; texto com `fill` usa o retângulo de texto da forma.
 * - `Paragraph.tabSize` → `tab-size` em px (= pt do palco); padrão 72.
 * - `Line.width = 0` = linha fina de 1 px de TELA.
 */
import {
  type AssetId,
  type ImageRef,
  type ObjectId,
  type PlayerSettings,
  type Project,
  type Rect,
  type SceneObject,
  type Slide,
  type StageFit,
  type WorldState,
} from '@vnbobo/format';
import type { RunLinkHit } from './hit.ts';
import { renderSlide as mountSlide } from './slide.ts';

// ---------------------------------------------------------------------------
// Dependências injetadas
// ---------------------------------------------------------------------------

/** Resolve URLs de assets. Player: a partir do `BuildManifest`; prévia: servidor de dev. */
export interface AssetResolver {
  /**
   * URL da imagem (variante com `colorOps` assados). `displayPt` = tamanho em que vai
   * aparecer, em pt do PALCO (a caixa da imagem/ladrilho/raster, sem a escala do palco) — dica
   * para escolher resolução; pode ser ignorado. Para px de tela, multiplique pela escala do
   * palco × `devicePixelRatio`. (Doc corrigida no fim da onda 1: antes dizia "px de tela".)
   */
  imageUrl(ref: ImageRef, displayPt?: { w: number; h: number }): string;
  /** URL de áudio/vídeo/outros. */
  mediaUrl(asset: AssetId): string;
  /**
   * Depois da F8 (PE43 — aditivo e opcional): GARANTE que `imageUrl`/`mediaUrl` destes assets devolvem URLs que
   * carregam (ex.: o player com pacotes de mídia baixa os pacotes e cria as URLs `blob:` dos recortes). O runtime chama
   * ANTES de montar um slide carregado (`loadResolved`: entrada, pausa desenhada, HUD, captura) e na pré-carga, com os
   * assets do slide RESOLVIDO (`collectAssetIds`, mais os objetos do layout) e as imagens do mundo. Rejeitar = o slide
   * não carrega (o mesmo caminho de um pedaço que não veio: falha de rede sai como o erro da rede). Ausente = as URLs já
   * valem sempre (todo resolvedor de antes).
   */
  prepare?(assets: ReadonlySet<AssetId>, signal?: AbortSignal, opts?: PrepareOptions): Promise<void>;
}

/**
 * Depois da F8 (PE47 — aditivo e opcional): como um `prepare` concorre pela rede. Ausente = `{}` (o de antes).
 */
export interface PrepareOptions {
  /**
   * `true` = pedido de FUNDO (a pré-carga dos próximos slides): o resolvedor só começa a buscar o que ele pede depois
   * que nenhum `prepare` de primeiro plano (o slide que ENTRA) estiver pendente — o slide que entra nunca divide a rede
   * com a pré-carga. Os pacotes já em andamento não são cancelados.
   */
  background?: boolean;
}

export interface RenderContext {
  /**
   * O projeto (o render lê o palco e as fontes). F8.07 (aditivo): com `player.autoFitSpeech`, no modo `player`, a fala
   * que não cabe na vaga ENCOLHE até caber também no tamanho 1 (o mesmo reajuste de `textScale ≠ 1` — `renderSlide`).
   */
  project: Pick<Project, 'stage' | 'fonts'> & { player?: Pick<PlayerSettings, 'autoFitSpeech'> };
  assets: AssetResolver;
  /**
   * `player`: interativo; `editor`: sem interatividade, com ids nos elementos;
   * `still`: estático para captura de fidelidade (sem animações, sem cursores).
   */
  mode: 'player' | 'editor' | 'still';
  /**
   * Estado do mundo aplicado na montagem (visível/texto/posição/imagem), com precedência
   * `effectiveOverride` (ObjectId > identidade > base). Regra de visibilidade (normativa,
   * `ObjectBase.visibleWhen`): mundo `visible:false` ou `visibleWhen` falso escondem e a
   * timeline NÃO mostra; mundo `visible:true` tira o `hidden` base (um efeito de entrada
   * ainda começa oculto).
   */
  world?: WorldState;
  /** Avalia `visibleWhen`/`enabledWhen` (o runtime fornece; ausente = verdadeiro). */
  evaluate?: (expr: string) => boolean;
  /** Interpola textos com `{expr}` (ausente = texto literal). */
  interpolate?: (template: string) => string;
  /** Documento (testes com happy-dom). Padrão `globalThis.document`. */
  document?: Document;
  /**
   * Monta o slide como SOBREPOSIÇÃO (pausa, FORMATO §5.6 — `Chapter.pauseSlide`): sem o fundo
   * do slide e com a raiz transparente, por cima do slide congelado. Aditivo (fim da onda 1).
   */
  overlay?: boolean;
  /**
   * Escala do texto de FALA do jogador (F5, P01 — o "tamanho do texto" da P02). Vale só para formas
   * com `text.role` `dialogue` ou `speaker` e, depois da F8 (PE32), as de `TextBody.readingScale: true` (qualquer
   * papel, texto horizontal) — multiplica a escala do corpo. Com `textScale ≠ 1` o
   * render REAJUSTA a caixa medindo no DOM, como o "Reduzir o texto" do editor (E09): encolhe a fonte
   * até caber — nunca transborda (o que já transbordava em 1 também encolhe). Sem layout (happy-dom)
   * fica a escala pedida. Ausente/1 = nada muda. `SlideView.setTextScale` troca depois de montado.
   */
  textScale?: number;
  /**
   * Efeitos Artísticos (arquiteto, 27/10/2026 — docs/EFEITOS_ARTISTICOS.md §2; aditivo): `reduced` = sem animação
   * decorativa do Filtro do Slide (`Slide.filter`: a granulação fica ESTÁTICA). O player passa `reduced` com
   * `PlayerPrefs.reduceMotion` ou celular fraco; ausente = segue `prefers-reduced-motion` do navegador. F8.07: ausente
   * e o contêiner dentro de um elemento `[data-nv-motion="reduced"]` (`MOTION_ATTR` — a raiz do player com "Reduzir
   * movimento") = `reduced`.
   */
  motion?: 'full' | 'reduced';
}

// ---------------------------------------------------------------------------
// Estado visual (produzido pelo sampler de timeline do runtime)
// ---------------------------------------------------------------------------

/**
 * Estado visual de animação aplicado por cima da pose base de um alvo.
 * `tx/ty` em pt do palco; `sx/sy` fatores; `rot` graus (soma à rotação base);
 * `visible: null` = usar a visibilidade base; `clip` = valor CSS `clip-path` ou null.
 */
export interface VisualState {
  tx: number;
  ty: number;
  sx: number;
  sy: number;
  rot: number;
  opacity: number;
  visible: boolean | null;
  clip: string | null;
}

export const NEUTRAL_VISUAL: Readonly<VisualState> = Object.freeze({
  tx: 0,
  ty: 0,
  sx: 1,
  sy: 1,
  rot: 0,
  opacity: 1,
  visible: null,
  clip: null,
});

/** Partes de texto para animação por letra/palavra/parágrafo (`Effect.iterate`, `target.paragraphs`). */
export interface TextParts {
  /** Uma por caractere visível, agrupadas por palavra no DOM (a quebra de linha não muda). */
  letters: HTMLElement[];
  words: HTMLElement[];
  paragraphs: HTMLElement[];
  /** Fundo da forma (para `BuildInfo.animBg`). */
  background: HTMLElement | null;
}

/** Handle de um objeto montado. */
export interface ObjectHandle {
  readonly id: ObjectId;
  readonly object: SceneObject;
  /** Elemento externo (posicionado no referencial do pai). */
  readonly el: HTMLElement;
  /** Divide o texto em partes (sob demanda; idempotente). `null` se não houver texto. */
  textParts(): TextParts | null;
  /** Aplica estado de animação ao objeto (ou a uma parte de texto/fundo). */
  setVisual(state: VisualState, part?: HTMLElement): void;
  /** Volta ao estado base (sem animação). */
  resetVisual(): void;
  /** Caixa base no palco (pt), sem animação — derivada do formato (`worldBounds`). */
  baseBounds(): Rect;
  /** Caixa medida agora (pt), com animação — para colisão e para o hit test. */
  measuredBounds(): Rect;
  /** Geometria base de uma parte de texto (pt), para fórmulas `#ppt_*` por letra. */
  partBounds(part: HTMLElement): Rect;
  // --- mutações de estado do mundo (as ações chamam via runtime) ---
  setVisible(visible: boolean): void;
  setText(text: string): void;
  setImage(asset: AssetId): void;
  setPosition(x: number, y: number): void;
  /**
   * PE23: nova caixa (pt) do objeto montado (caixa, geometria, pintura e texto refeitos; `object` passa a ser uma
   * cópia com `w`/`h` novos). Grupo, medida inválida ou igual: nada. Usado pelo reajuste do menu de escolha.
   */
  setSize(w: number, h: number): void;
  setEnabled(enabled: boolean): void;
  /** Elemento de mídia, se for objeto de mídia. */
  media(): HTMLMediaElement | null;
}

/**
 * Opções do teste de toque. A REGRA (normativa, topo de `@vnbobo/format/src/types/objects.ts`):
 * o alvo é o objeto-folha PINTADO mais de cima no ponto, com a pose ANIMADA atual;
 * invisíveis e `hit: 'none'` são transparentes; a interação pedida é procurada nele e
 * nos grupos ancestrais — se nenhum a tiver, o resultado é `null` (o de cima TAPA os de
 * baixo). `hit: 'auto'`: imagem/mídia = geometria ignorando o alfa; forma com preenchimento
 * (inclusive alfa 0) = geometria; forma sem preenchimento = contorno + texto.
 */
export interface HitTestOptions {
  /**
   * Toque: amplia alvos de CLIQUE menores que `minTargetPt` só quando o toque normal deu `null`.
   * Impedem a ampliação: um objeto pintado no ponto com interação própria (dele ou de um grupo
   * ancestral, mesmo desabilitado ou filtrado por `uiOnly`) e qualquer objeto pintado POR CIMA
   * do candidato; um objeto pintado SEM interação POR BAIXO do candidato (o cenário em tela
   * cheia) não impede. Se a folha pintada no ponto tem trechos com link (e nenhuma interação
   * própria), só os trechos dela podem ser ampliados (regra relaxada, FORMATO §6). Campos de
   * texto nativos (`control textInput`) nunca passam por aqui.
   */
  touch?: boolean;
  /** Tamanho mínimo de alvo em pt (o player converte `minTouchPx` pela escala). */
  minTargetPt?: number;
  /** Interação procurada (padrão `click`). `hover` nunca é ampliado. */
  interaction?: 'click' | 'hover';
  /**
   * Slide `tapAnywhere`: só objetos `ui` são alvo de clique (o `ui` entre a folha e o dono do
   * clique; também na ampliação); o resto devolve null ("qualquer lugar").
   */
  uiOnly?: boolean;
}

/** Resultado do teste de toque: o objeto pintado no ponto e o dono da interação (ele ou um grupo ancestral). */
export interface HitResult {
  /** Objeto-folha pintado mais de cima. */
  painted: ObjectHandle;
  /** Quem tem a interação pedida (o próprio ou um grupo ancestral). */
  target: ObjectHandle;
  /**
   * Trecho com `Run.link` atingido (então `target` = `painted` = a forma): rode `link.actions`,
   * NÃO `target.object.on`. O runtime recebe `{ paragraph, run }` no evento `click`/`hoverEnter`.
   * (Aditivo, fim da onda 1.)
   */
  link?: RunLinkHit;
}

export type { LinkedHitResult, RunLinkHit } from './hit.ts';

/** Slide montado. */
export interface SlideView {
  readonly slide: Slide;
  /** Raiz do slide (960×540 CSS px), filha do contêiner passado. */
  readonly root: HTMLElement;
  /** Todos os objetos (inclusive filhos de grupos). */
  readonly objects: ReadonlyMap<ObjectId, ObjectHandle>;
  get(id: ObjectId): ObjectHandle | undefined;
  /** Por nome (pode haver repetidos). */
  byName(name: string): ObjectHandle[];
  /**
   * Teste de toque no ponto (pt do palco) pela regra de `HitTestOptions`; `null` = nada com a
   * interação pedida (no `tapAnywhere`, conta como "tocar em qualquer lugar"). Objetos com
   * `enabledWhen` falso não são alvo.
   */
  hitTest(x: number, y: number, opts?: HitTestOptions): HitResult | null;
  /**
   * Reavalia `visibleWhen`/`enabledWhen` (via `RenderContext.evaluate`) e os rótulos com
   * template (`interpolate`). O runtime chama quando variáveis mudam (ADITIVO, T08).
   */
  refresh(): void;
  /** Resolve quando imagens e fontes do slide estiverem decodificadas. */
  ready(): Promise<void>;
  /**
   * Depois da F8 (PE46 — aditivo e opcional; a trilha REVEAL implementa em `slide.ts`): o teto do `ready()` venceu e o
   * slide vai entrar assim mesmo — cada imagem do slide AINDA NÃO DECODIFICADA (`<img>` e as imagens dos padrões SVG:
   * fundo, preenchimentos) fica INVISÍVEL e aparece só depois do `decode()` dela, com um fade de `fadeMs`. Nunca mostra
   * imagem baixada pela metade. Devolve quantas imagens ficaram seguradas (0 = todas prontas). Idempotente; o `dispose`
   * cancela o que faltar. Ausente = o comportamento de antes (a imagem pinta como chegar).
   */
  holdUndecoded?(opts: { fadeMs: number }): number;
  /**
   * Depois da F8 (PE47 — aditivo e opcional; a trilha LOAD implementa em `slide.ts`): pede de novo ao `AssetResolver` a
   * URL de cada imagem do slide (`<img>` e as imagens dos padrões SVG: fundo, preenchimentos) e troca as que MUDARAM —
   * o slide entrou antes de o `prepare` acabar (teto vencido) com a URL provisória (PNG 1×1 transparente) e o pacote
   * chegou. Cada imagem trocada segue a regra do `holdUndecoded` (invisível até o `decode()`, depois o fade de
   * `fadeMs`). Devolve quantas trocou (0 = nada mudou). Idempotente; depois do `dispose`, nada.
   */
  rebindImages?(opts: { fadeMs: number }): number;
  /** Remove do DOM e libera recursos (ciclo de vida com limpeza total). */
  dispose(): void;
  /**
   * F5 (P01, aditivo): troca a escala do texto de fala (`RenderContext.textScale`) do slide montado,
   * reconstruindo e reajustando as caixas `dialogue`/`speaker` (e as de `readingScale`, PE32). Devolve os IDs reconstruídos (as partes
   * de texto antigas deles — `textParts()` — não valem mais: o runtime invalida o que guardou).
   */
  setTextScale?(scale: number): ObjectId[];
}

/** F8.07: atributo de um ancestral do palco que pede `motion: 'reduced'` (`data-nv-motion="reduced"`). */
export const MOTION_ATTR = 'data-nv-motion';

/**
 * F8.07 (`autoFitSpeech`): a escala da fala que o render usa no lugar de 1 para REAJUSTAR também no tamanho 1. Um
 * décimo de milésimo acima de 1 — invisível — liga o reajuste de `textScale ≠ 1` (`node.ts#fitSpeech`): coube, fica
 * nela; não coube, o piso é 1 quando cabe em 1, senão encolhe até caber (nunca transborda).
 */
export const AUTO_FIT_SCALE = 1.0001;

/**
 * Monta um slide (estado base + mundo) dentro de `container`. Implementação: `slide.ts`. F8.07 (aditivo): o
 * `motion` pelo `MOTION_ATTR` de um ancestral e o `autoFitSpeech` do projeto (`AUTO_FIT_SCALE` no lugar de 1, também
 * no `SlideView.setTextScale(1)`). Sem os dois, o mesmo de sempre.
 */
export function renderSlide(container: HTMLElement, slide: Slide, ctx: RenderContext): SlideView {
  let c = ctx;
  if (
    c.motion === undefined &&
    typeof container.closest === 'function' &&
    container.closest(`[${MOTION_ATTR}="reduced"]`)
  )
    c = { ...c, motion: 'reduced' };
  const autoFit = c.mode === 'player' && c.project.player?.autoFitSpeech === true;
  if (autoFit && (c.textScale === undefined || c.textScale === 1)) c = { ...c, textScale: AUTO_FIT_SCALE };
  const view = mountSlide(container, slide, c);
  if (autoFit && view.setTextScale) {
    const set = view.setTextScale.bind(view);
    view.setTextScale = (scale: number): ObjectId[] => set(scale === 1 ? AUTO_FIT_SCALE : scale);
  }
  return view;
}
/** Critério do ESCOPO do Filtro do Slide e a classe do contêiner (o Morph do runtime usa — fechamento dos Efeitos Artísticos). */
export { FILTER_CLASS, inFilterScope } from './filter.ts';

// ---------------------------------------------------------------------------
// Palco
// ---------------------------------------------------------------------------

export interface Stage {
  /** Elemento que ocupa a viewport (faixas pretas). */
  readonly host: HTMLElement;
  /** Camada 960×540 escalada, onde os slides são montados. */
  readonly layer: HTMLElement;
  /** Reencaixa na viewport (chame em resize/orientationchange). */
  fit(viewportW: number, viewportH: number): StageFit;
  /** Converte coordenada de tela (clientX/Y) para pt do palco. */
  toStage(clientX: number, clientY: number): { x: number; y: number };
  destroy(): void;
}

/**
 * Cria o palco escalado dentro de `host` (`createStage(host, project, { letterboxColor })`).
 * Implementação: `stage.ts`.
 */
export { createStage } from './stage.ts';

// ---------------------------------------------------------------------------
// Fontes
// ---------------------------------------------------------------------------

/**
 * `installFontCss(doc, url)`: injeta o CSS de `@font-face` (do build) no documento, idempotente
 * por URL. `waitForSlideFonts(doc, slide, project)`: espera as famílias usadas por um slide
 * carregarem (`document.fonts.load`). Implementação: `fonts.ts`.
 */
export { installFontCss, waitForSlideFonts } from './fonts.ts';

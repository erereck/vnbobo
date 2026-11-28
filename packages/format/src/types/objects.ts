/**
 * Objetos de cena (a árvore de shapes de um slide).
 *
 * CONVENÇÃO DE COORDENADAS E GRUPOS (normativa; a matemática está em `transform.ts`)
 * --------------------------------------------------------------------------------
 * - `x, y, w, h` estão em pt no REFERENCIAL DO PAI: para objetos de topo, o slide
 *   (origem no canto superior esquerdo do palco); para filhos de grupo, a CAIXA DO
 *   GRUPO (origem no canto superior esquerdo do grupo, eixos do grupo antes da rotação).
 * - O importador resolve `chOff/chExt` do DrawingML na conversão:
 *     sx = ext.cx / chExt.cx,   sy = ext.cy / chExt.cy   (1 se chExt = 0)
 *     filho.x = (xFilhoOOXML - chOff.x) · sx      filho.w = wFilhoOOXML · sx
 *     filho.y = (yFilhoOOXML - chOff.y) · sy      filho.h = hFilhoOOXML · sy
 *   (convertidos de EMU para pt). A rotação do filho NÃO muda com sx/sy (o PowerPoint
 *   não inclina), e tamanhos de fonte NÃO escalam com o grupo.
 *   Grupo ANINHADO: `ext` é a caixa do grupo JÁ convertida (com a escala dos ancestrais), ou
 *   seja, a escala COMPÕE: sx = ext.cx · sx_pai / chExt.cx (idem y), com `ext/chExt` em EMU
 *   do próprio `grpSpPr` — assim os filhos preenchem 0..w × 0..h do grupo (o protótipo
 *   esquecia a escala do pai e encolhia o conteúdo de grupos dentro de grupos escalados).
 * - Transformação local de qualquer objeto (pontos da sua caixa 0..w × 0..h para o
 *   referencial do pai), aplicada da direita para a esquerda:
 *     M = T(x + w/2, y + h/2) · R(rot) · S(flipH ? -1 : 1, flipV ? -1 : 1) · T(-w/2, -h/2)
 *   ou seja: espelha em torno do centro, depois gira (horário) em torno do centro,
 *   depois posiciona. A transformação no slide é o produto das matrizes dos ancestrais.
 * - Um grupo espelhado/girado leva os filhos junto (DOM aninhado reproduz isso).
 * - TEXTO não é espelhado: o PowerPoint não espelha texto em flipH, e flipV vira
 *   rotação de 180°. O renderer aplica um contra-espelho no texto pela paridade
 *   acumulada de flips dos ancestrais + próprio.
 * - Ordem de desenho = ordem do array (primeiro = fundo).
 * - Coordenadas NEGATIVAS e filhos que saem da caixa do grupo são válidos (ex.: filho
 *   girado 90°, cuja caixa sem rotação sai do grupo — a caixa do grupo é a dos filhos JÁ
 *   girados).
 *
 * TESTE DE TOQUE/CLIQUE (normativo; o render implementa, o runtime consome)
 * -------------------------------------------------------------------------
 * - O alvo num ponto é o objeto-folha PINTADO mais de cima (ordem de desenho), usando a
 *   transformação ANIMADA atual. Objetos invisíveis e `hit: 'none'` são transparentes.
 * - A interação pedida (`click`/`hover`) é procurada nesse objeto e depois nos grupos
 *   ancestrais (do mais próximo ao topo — hyperlink de grupo vale para os filhos). Se
 *   nenhum tiver, NADA dispara: o objeto de cima tapa os de baixo (é o que torna seguro o
 *   caminho dos labirintos de hover, que fica por cima e não tem ação).
 * - `hit: 'auto'` por tipo: `image`/`media` = geometria (máscara) ou caixa, IGNORANDO o
 *   alfa dos pixels; `shape` com preenchimento (qualquer alfa, inclusive 0) = geometria;
 *   `shape` com `fill: none` = só contorno + área do texto; `group` não é pintado (os
 *   filhos são); `control`/`hotspot` = caixa. Um `raster` usa a sua caixa (`box`).
 * - Ampliação no toque (alvo mínimo `PlayerSettings.minTouchPx`): SÓ para `click`, nunca
 *   para `hover`, e só quando o toque normal deu `null`. Impedem a ampliação: um objeto
 *   pintado no ponto com interação própria (dele ou de um grupo ancestral, mesmo desabilitado
 *   por `enabledWhen` ou filtrado por `uiOnly`) e QUALQUER objeto pintado POR CIMA do
 *   candidato. Um objeto pintado SEM interação POR BAIXO do candidato (ex. a imagem de cenário
 *   em tela cheia do SUB) NÃO impede — senão a ampliação nunca aconteceria. Se a folha pintada
 *   no ponto tem trechos com link (e nenhuma interação própria), só os trechos DELA podem ser
 *   ampliados. Regra relaxada (fim da onda 1): `render/src/hit.ts` e o padrão
 *   `aboveOrInteractive` do verificador.
 * - Campo de texto (`control` `textInput`) é um campo NATIVO do navegador: recebe o toque
 *   DIRETO (fora deste teste, com ou sem `ui`, inclusive num slide `tapAnywhere`, onde tocar
 *   nele NÃO conta como "tocar em qualquer lugar") e nunca é ampliado.
 * - Num slide `advance.tapAnywhere`, só objetos com `ui: true` recebem clique; tocar em
 *   qualquer outro ponto conta como "tocar em qualquer lugar" (fim da trava `Dial`). O `ui`
 *   precisa estar ENTRE a folha tocada e o dono do clique (ela, o dono ou um grupo no meio);
 *   `ui` num grupo ACIMA do dono não vale. A ampliação usa a mesma regra.
 * - Link de TRECHO (`Run.link`, texto): se o ponto cai sobre um trecho com link da interação
 *   pedida, ele vence a ação da forma e a dos grupos (como no PowerPoint). O resultado do
 *   teste de toque traz `link` (parágrafo, trecho, ações) e o jogo roda ESSAS ações (evento
 *   `click`/`hoverEnter` com `link` no runtime).
 */
import type { Action, ConfirmKind } from './actions.ts';
import type {
  AssetId,
  Deg,
  ExprSource,
  Fraction,
  Insets,
  JsonPrimitive,
  Ms,
  ObjectId,
  Pt,
  Rect,
  TemplateString,
  VariableName,
} from './common.ts';
import type { Geometry } from './geometry.ts';
import type { Effects, Fill, ImageRef, Line } from './paint.ts';
import type { RunStyle, TextBody } from './text.ts';

export type ObjectKind = 'shape' | 'image' | 'group' | 'media' | 'control' | 'hotspot';

/**
 * Tags com significado definido (o resto é livre):
 * - `advance-button`: botão que o importador promoveu a "tocar em qualquer lugar"
 *   (`MacroRule.advance`); continua `ui` e clicável.
 * - `choice`: opção de um menu de escolha (o importador monta `Slide.choices` com elas).
 * - `hint-chart`: dica visual da ação de entrada `chart` (Salve, tecla G).
 */
export const RESERVED_TAGS = ['advance-button', 'choice', 'hint-chart'] as const;

/** Interações de um objeto. */
export interface Interactions {
  /** Ao clicar/tocar. */
  click?: Action[];
  /** Ao passar o mouse (no toque: arrastar o dedo por cima — ver `hoverTouch`). */
  hover?: Action[];
  /**
   * Política de toque para `hover`: `drag` (padrão: com o dedo/mouse PRESSIONADO, o hover é
   * reavaliado a CADA QUADRO — alvos em movimento disparam com o dedo parado; exige que o
   * gesto tenha começado na `Slide.touch.startZone`, se houver; trocar de slide encerra o
   * gesto), `tap` (tocar dispara o hover), `none` (hover ignorado no toque).
   */
  hoverTouch?: 'drag' | 'tap' | 'none';
  /**
   * Depois da F8 (PE38): ANTES de rodar `click`, o jogo pergunta (diálogo NATIVO do player, `GameUi.confirm` com este
   * tipo — o texto é o do tipo); Não = o clique não faz nada (nenhuma ação de `click` roda); Sim = `click` inteiro,
   * como sem a pergunta. Sem interface que pergunte = segue sem perguntar. Para o botão que leva a um começo de jogo
   * por OUTRA cena (ex.: um aviso que termina em `newGame`): a pergunta vem no toque, antes de tudo. Não combine com a
   * `confirm` de uma ação da lista (`menu`, `newGame`): seriam duas perguntas (o compilador do roteiro grava uma só).
   * Ausente = sem pergunta (como antes).
   */
  confirm?: ConfirmKind;
}

/** Rastro de origem (importação). Nunca contém caminhos locais ou dados privados. */
export interface ObjectOrigin {
  /** `cNvPr id` do PowerPoint. */
  shapeId: number;
  /** Nome original do shape. */
  name: string;
  /** Elemento OOXML de origem. */
  element?: 'sp' | 'pic' | 'grpSp' | 'cxnSp' | 'graphicFrame' | 'control' | 'contentPart';
  /** Macro de clique original (ex. `PassarDlg`). */
  macro?: string;
  /** Macro de hover original. */
  hoverMacro?: string;
  /** Recursos descartados/aproximados no import (ex. `sp3d`, `perspectiveShadow`). */
  lost?: string[];
  /**
   * XML ORIGINAL (minificado e canônico — `serializeXml` do importador) dos elementos
   * descartados ou aproximados, por nome do elemento (ex. `{ "a:sp3d": "<a:sp3d …/>",
   * "a:prstShdw": "…" }`). Permite que versões futuras implementem o recurso por MIGRAÇÃO,
   * sem o `.pptm` (a migração é só de ida — DECISOES #3). Nunca contém caminhos nem texto
   * privado além do que já está no objeto. Limite por entrada: `ORIGIN_RAW_MAX_CHARS`.
   */
  raw?: Record<string, string>;
  /**
   * Candidato a imagem pronta (`raster`) ainda SEM imagem: o importador marca o motivo
   * (fonte decorativa, fonte de símbolos sem mapeamento, texto/forma 3D, WordArt) e a
   * ferramenta de rasterização (F1) gera o `RasterImage`. Substitui a convenção antiga
   * `lost: ['raster:<motivo>']`. Aditivo (fim da onda 1).
   */
  rasterCandidate?: RasterReason;
}

/** Motivo de uma imagem pronta (`RasterImage.reason`, `ObjectOrigin.rasterCandidate`). */
export type RasterReason = 'decorativeFont' | 'symbolFont' | 'text3d' | 'shape3d' | 'warp' | 'manual';

/**
 * Imagem PRONTA que substitui o desenho vetorial (geometria + pintura + texto) de um objeto,
 * mantendo a fonte editável (análise §3, §4.1; DECISOES #7: "títulos decorativos viram imagem").
 * O renderer desenha o raster no lugar do vetor; `setText`/edição marcam `stale` e o
 * objeto volta a ser desenhado pelo vetor até a imagem ser refeita.
 */
export interface RasterImage {
  asset: AssetId;
  /**
   * Caixa da imagem em pt no REFERENCIAL LOCAL do objeto (0..w × 0..h). Pode passar da
   * caixa (sombra, 3D, brilho). Ausente = a caixa do objeto.
   */
  box?: Rect;
  reason: RasterReason;
  /** O vetor mudou depois que a imagem foi feita: o renderer ignora o raster. */
  stale?: boolean;
}

export interface ObjectBase {
  id: ObjectId;
  name: string;
  kind: ObjectKind;
  /** Posição/tamanho em pt no referencial do pai (ver convenção no topo). */
  x: Pt;
  y: Pt;
  w: Pt;
  h: Pt;
  /** Rotação em graus, horária, em torno do centro. Padrão 0. */
  rot?: Deg;
  flipH?: boolean;
  flipV?: boolean;
  /** Oculto no estado inicial (`cNvPr hidden="1"` ou objeto com animação de entrada não conta). Padrão false. */
  hidden?: boolean;
  /**
   * Identidade compartilhada entre slides (o "mesmo" objeto em vários slides):
   * casa objetos no Morph e permite ocultar "em todo lugar" (`{ identity }` em ações).
   * Espaço de nomes GLOBAL do projeto: o importador usa `<capítulo>:<nome>` (ex. `ep1:A12`).
   */
  identity?: string;
  /**
   * F5 — LINHAGEM de uma cópia congelada (Desvincular, `unlinkSlide`): os IDs dos objetos de que
   * esta cópia descende, do MAIS PRÓXIMO para a raiz (`[original.id, ...original.aliases]`). O
   * estado do mundo gravado por ID num deles (`world.objects[alias]`, o que `show`/`hide`/
   * `setText`/`setImage`/`setPos` por ID escrevem) continua valendo para a cópia
   * (`effectiveOverride`), e a raiz é a identidade efetiva no Morph (`effectiveIdentity`). NÃO é
   * referência (`forEachReference` não visita; copiar/colar não remapeia): os IDs podem nem existir
   * mais. Só o formato grava; o editor não oferece.
   */
  aliases?: ObjectId[];
  /**
   * Tags livres. Reservadas (ver `RESERVED_TAGS`): `advance-button`, `choice`, `hint-chart`.
   */
  tags?: string[];
  on?: Interactions;
  /**
   * Elemento de interface (pausa, escolhas, botões de diálogo, campos): num slide
   * `advance.tapAnywhere`, SÓ objetos `ui` recebem clique; o resto conta como "tocar em
   * qualquer lugar". Fora desses slides não muda nada. Padrão false.
   */
  ui?: boolean;
  /**
   * Visível só quando a expressão for verdadeira (reavaliada quando variáveis mudam).
   * PRECEDÊNCIA (normativa): mundo `visible:false` OU `visibleWhen` falso escondem o objeto
   * e a timeline NÃO o mostra; mundo `visible:true` tira o `hidden` base, mas um efeito de
   * ENTRADA continua começando oculto até o seu instante.
   */
  visibleWhen?: ExprSource;
  /** Interativo só quando verdadeira; senão aparece desabilitado (cinza) e ignora cliques. */
  enabledWhen?: ExprSource;
  /**
   * Teste de clique (regra completa no topo do arquivo): `auto` (padrão: área pintada por
   * tipo), `bounds` (caixa inteira), `none` (transparente ao toque: o de baixo recebe).
   */
  hit?: 'auto' | 'bounds' | 'none';
  /** Texto alternativo (acessibilidade), já higienizado (sem caminhos locais). */
  alt?: string;
  /** Travado no editor. */
  locked?: boolean;
  origin?: ObjectOrigin;
  /**
   * F6 — componente do editor (INERTE no jogo, sem guarda; FORMATO §5.9.6): o runtime IGNORA e joga os
   * objetos/ações gerados como quaisquer outros. Só serve para o editor reabrir o formulário.
   */
  component?: ComponentMark;
}

/**
 * Marca de componente (F6, FORMATO §5.9.6). Na RAIZ (normalmente um grupo): `type`, `version` do
 * gerador e `params` (SÓ o que não dá para ler das partes: quantidades, disposição, escolhas do
 * formulário sem objeto visível), sem `part`. Nas PARTES (filhos): `type`/`version` REPETIDOS da raiz
 * (obrigatórios em toda marca) + `part` (`key-1`, `display`, `ok`…); `params` só na raiz. NORMATIVO: toda
 * referência (slide, objeto, variável, tabela, asset, faixa), todo TEXTO e toda COR moram nos dados
 * gerados (ações, expressões, controles, a própria forma) — nunca em `params` —, para que renomear,
 * excluir com redirecionamento, colar e editar no palco continuem certos sem caso especial.
 * "Converter em Formas" tira a marca e deixa os objetos comuns.
 */
export interface ComponentMark {
  /** Tipo do componente (`choice`, `keypad`, `meter`, `inventory`…). Na raiz E repetido nas partes. */
  type: string;
  /** Versão do gerador (inteiro ≥ 1). Na raiz E repetida nas partes. */
  version: number;
  /** Só na raiz. */
  params?: ComponentParams;
  /** Papel desta parte (nos filhos). */
  part?: string;
}

/**
 * Parâmetros de um componente (`ComponentMark.params`): valores JSON PRIMITIVOS ou listas de
 * primitivos, sem aninhar (quantidades, disposição, escolhas do formulário — nunca referências, textos
 * nem cores). Plano de propósito (desvio do `JsonObject` do F6_DESENHO §D2.5, registrado no FORMATO
 * §5.9.6): um tipo RECURSIVO dentro de `SceneObject` estoura o `Immutable<SceneObject>` do editor
 * (TS2589, "instanciação profunda demais").
 */
export type ComponentParams = { [key: string]: ComponentParamValue };
/** Valor de um parâmetro de componente. */
export type ComponentParamValue = JsonPrimitive | JsonPrimitive[];

export interface ShapeObject extends ObjectBase {
  kind: 'shape';
  geometry: Geometry;
  fill: Fill;
  line?: Line;
  effects?: Effects;
  text?: TextBody;
  /** Imagem pronta no lugar do vetor (fonte decorativa, texto 3D…). Ver `RasterImage`. */
  raster?: RasterImage;
}

export interface ImageObject extends ObjectBase {
  kind: 'image';
  image: ImageRef;
  /** Máscara (forma da imagem). Ausente = retângulo. */
  geometry?: Geometry;
  /**
   * Preenchimento PRÓPRIO do `p:pic` (`spPr/solidFill|gradFill…`), pintado POR BAIXO da
   * imagem e recortado pela `geometry` (aparece nas áreas transparentes do PNG). Ausente =
   * nenhum.
   */
  fill?: Fill;
  /**
   * `blipFill/a:stretch/a:fillRect` em frações da caixa (onde a imagem — já recortada por
   * `image.crop` — é esticada; positivo = para dentro, negativo = para fora). Padrão 0.
   * Mesma semântica de `ImageFill.stretchInsets`.
   */
  stretchInsets?: Insets;
  line?: Line;
  effects?: Effects;
  /**
   * F6 — "Trocar imagem conforme…" (FORMATO §5.9.5): expressão (contexto `game`) que dá um `AssetId`
   * (16 hex). `null`/`""`/inválido/asset inexistente = a `image` base (+ log 1×). Reavaliada como o
   * `visibleWhen`; com `slideTime()`, a cada quadro. Troca a imagem como o `setImage` (fica só o `alpha`
   * da base; recorte e operações de cor eram da imagem base). Precedência (normativa): `imageExpr`
   * válida > imagem do MUNDO (`setImage`) > `image` base. As imagens possíveis para o build/offline:
   * `collectDynamicAssetIds` (a norma do `setImage {assetExpr}`). Guarda da F6 (`F6_OBJECT_FIELDS`).
   */
  imageExpr?: ExprSource;
  /**
   * F8 (S0 marco 1; F8.15 — inerte até lá): imagem marcada como SENSÍVEL. Com a opção do jogo `role: 'sensitive'`
   * ligada, o slide RESOLVIDO troca a imagem pelo `alt` (na mesma caixa) ou, sem `alt`, a oculta — antes do render; o
   * texto do jogo não muda. Integridade: `alt` existe e é imagem. Ausente = não sensível.
   */
  sensitive?: SensitiveImage;
}

/** F8 — `ImageObject.sensitive`. */
export interface SensitiveImage {
  /** A imagem alternativa (menos explícita). Ausente = a imagem some com a opção ligada. */
  alt?: AssetId;
}

export interface GroupObject extends ObjectBase {
  kind: 'group';
  /** Filhos no referencial da caixa do grupo (ver convenção). */
  children: SceneObject[];
  /** Efeitos do grupo (`grpSpPr`), inclusive `scene3d` (câmera do grupo, ex. cartas da batalha). */
  effects?: Effects;
  /** Imagem pronta no lugar do grupo inteiro (ex. grupo com extrusão). Ver `RasterImage`. */
  raster?: RasterImage;
}

/**
 * Mídia embutida. "TOCAR ENTRE SLIDES" (`playAcrossSlides` = `numSld`, normativo):
 * - N = número de slides em que o áudio toca, CONTANDO o slide de origem (1 = para ao sair,
 *   o padrão do PowerPoint; 999 = até o fim da apresentação).
 * - Ao sair do slide com a mídia TOCANDO e N > 1, o áudio passa para o canal "carry" do
 *   runtime (fora do DOM do slide) e continua; cada ENTRADA de slide (qualquer navegação:
 *   next/goto/call/return/lastViewed/retry/gameOver, inclusive ocultos; abrir/fechar a
 *   pausa NÃO conta) decrementa o contador; ao chegar a 0, para (com `fadeOutMs`).
 * - Também para em `endShow`, `startChapter`, `newGame`, `load` e ao terminar (sem `loop`).
 * - É independente da BGM (toca POR CIMA, como no PowerPoint): `music`/`bgm` não o param;
 *   `sound { stopAll }` para. NÃO entra no save nem no checkpoint. Ao CARREGAR um save (não no voltar
 *   fala), o runtime o reconstrói pelo histórico salvo: o áudio em `loop` que o slide k entradas atrás
 *   toca sozinho e com N − 1 ≥ k volta, pelas N − 1 − k entradas que faltam (W17, J05; FORMATO §6).
 * - O importador NÃO converte `numSld` em faixa de BGM (preserva a sobreposição do original).
 * - W19 (PPTX-02): o carry tem UMA cópia por ARQUIVO — a mídia de um slide que começa a tocar o MESMO arquivo que já
 *   segue no carry (voltar ao slide que a inicia, "Jogar de novo") para a cópia do carry; levar outra cópia do mesmo
 *   arquivo troca a antiga. A mídia de uma pausa sobreposta não cala a do carry.
 */
export interface MediaSpec {
  asset: AssetId;
  type: 'audio' | 'video';
  /** Recorte (`p14:trim@st`): ms cortados do INÍCIO (a reprodução começa aqui). */
  trimStartMs?: Ms;
  /**
   * Recorte (`p14:trim@end`): ms cortados do FIM — NÃO é o instante final. Fim absoluto =
   * duração − `trimEndMs` (ex. ep1: `st=6965 end=1336` num áudio de 14,8 s toca de 6,965 s a
   * 13,46 s). O player do protótipo lia como instante final e silenciaria o áudio.
   */
  trimEndMs?: Ms;
  fadeInMs?: Ms;
  fadeOutMs?: Ms;
  /** Volume 0..1 (`cMediaNode vol`). Padrão 1. */
  volume?: Fraction;
  loop?: boolean;
  /** "Tocar entre slides" (`numSld`): ver regra acima. Padrão 1. */
  playAcrossSlides?: number;
  /**
   * Num VÍDEO: ocultar quando não estiver tocando. Num ÁUDIO (W19, PPTX-11 — o "Ocultar durante a apresentação" do
   * PowerPoint): o ícone NUNCA aparece no jogo nem recebe toque (tocando ou parado).
   */
  hideWhenStopped?: boolean;
  fullscreen?: boolean;
}

export interface MediaObject extends ObjectBase {
  kind: 'media';
  media: MediaSpec;
  /** Imagem de pôster/ícone (o `blip` do `p:pic` de mídia). */
  poster?: ImageRef;
  geometry?: Geometry;
  /** Preenchimento próprio, por baixo do pôster (mesma regra de `ImageObject.fill`). */
  fill?: Fill;
  /** `fillRect` do pôster (mesma regra de `ImageObject.stretchInsets`). */
  stretchInsets?: Insets;
  line?: Line;
  effects?: Effects;
}

export type ControlSpec =
  /** Campo de texto (TextBox ActiveX → `<input>`), ligado a uma variável. */
  | {
      type: 'textInput';
      variable: VariableName;
      placeholder?: string;
      maxLength?: number;
      password?: boolean;
      numeric?: boolean;
      style?: RunStyle;
      /** Ao confirmar (Enter/OK). */
      onSubmit?: Action[];
    }
  /** Rótulo que mostra o valor de uma expressão (ex. `"{money} C"` como template). */
  | { type: 'label'; text: TemplateString; style?: RunStyle }
  /**
   * F6 — Contador/Barra (vida, tempo, progresso; FORMATO §5.9.5). Fração (normativa) =
   * `clamp((value − min) / (max − min), 0, 1)`; `max ≤ min` = 0 (o verificador avisa
   * `logic.meterRange`); `segments` arredonda para BAIXO por segmento (`floor(fração × N) / N`). O
   * render desenha `track` (o fundo inteiro), `fill` recortado na fração para o lado de `direction`
   * e `label` por cima. Expressões no contexto `game` (`slideTime()` vale: a barra do QTE). Guarda da F6.
   */
  | MeterControl;

/** Contador/Barra (`control.type: 'meter'`, F6). Ver `ControlSpec`. */
export interface MeterControl {
  type: 'meter';
  value: ExprSource;
  max: ExprSource;
  /** Padrão `0`. */
  min?: ExprSource;
  /** Para onde a barra cresce. Padrão `right`. */
  direction?: 'right' | 'left' | 'up' | 'down';
  fill: Fill;
  /** Fundo da barra (a parte vazia). Ausente = nenhum. */
  track?: Fill;
  /** Raio dos cantos (pt). Padrão 0. */
  radius?: Pt;
  /** N segmentos (corações, pílulas); ausente = contínua. Inteiro ≥ 1. */
  segments?: number;
  /** Texto por cima (`"{Vida}/{VidaMax}"`). */
  label?: TemplateString;
  style?: RunStyle;
}

export interface ControlObject extends ObjectBase {
  kind: 'control';
  control: ControlSpec;
}

/** Área interativa invisível (editor; ou botão invisível normalizado pelo importador). */
export interface HotspotObject extends ObjectBase {
  kind: 'hotspot';
}

export type SceneObject = ShapeObject | ImageObject | GroupObject | MediaObject | ControlObject | HotspotObject;

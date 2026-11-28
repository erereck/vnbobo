/**
 * Projeto VNbobo em PASTA (pensado para git):
 *
 *   <projeto>/
 *     project.json                    ← `Project` (este arquivo)
 *     chapters/<capítulo>/<seção>.json ← `SectionFile` (um por seção, com os slides)
 *     data/<tabela>.json              ← tabelas de dados (`TableDef.file`)
 *     assets/<assetId>.<ext>          ← mídia original por hash (`AssetEntry.file`)
 *     scripts/                        ← módulos de script (F2b+)
 *     patches/*.json                  ← correções reaplicadas a cada reimportação
 *     import/report.json, report.html ← relatório da última importação
 *
 * Projetos importados ficam em `local/projects/<id>/` (privado, fora do git da engine).
 */
import type { FormatId } from '../constants.ts';
import type {
  AssetId,
  ChapterId,
  CharacterId,
  Color,
  ExprSource,
  Fraction,
  JsonObject,
  JsonValue,
  LayoutId,
  ModuleId,
  Ms,
  ObjectId,
  Pt,
  Rect,
  SectionId,
  SlideId,
  TableId,
  TrackId,
  VariableName,
} from './common.ts';
import type { SceneObject } from './objects.ts';
import type { Slide, Watch } from './slide.ts';
import type { PlayerTheme } from './theme.ts';
import type { Effect } from './timeline.ts';

export type VariableType = 'number' | 'string' | 'boolean' | 'list';

/**
 * Variável tipada. `scope`:
 * - `series`: atravessa capítulos (dinheiro, cartas do SUB TESTE — DECISOES #9);
 * - `chapter`: pertence ao capítulo `chapter` e volta ao `initial` quando ELE é iniciado do
 *   começo (`startChapter mode=start`);
 * - `section` (F8, F8_DESENHO §2 — runtime da F8.14; até lá o runtime a trata como `series`: só o Novo Jogo a
 *   zera): "variável local da seção" — pertence à seção `section` do capítulo `chapter` e volta ao `initial` a cada
 *   PASSAGEM nova por ela (FORMATO §4.2); lida fora da seção vale `initial`.
 * "Novo Jogo" zera TODAS para `initial`.
 */
export interface VariableDef {
  name: VariableName;
  type: VariableType;
  /** Valor inicial (tipo compatível com `type`; lista = array de string/número). */
  initial: JsonValue;
  scope: 'series' | 'chapter' | 'section';
  /** Capítulo dono — OBRIGATÓRIO quando `scope = 'chapter'` ou `'section'`, proibido em `series`. */
  chapter?: ChapterId;
  /** F8: seção dona (do capítulo `chapter`) — OBRIGATÓRIA quando `scope = 'section'`, proibida nos outros. */
  section?: SectionId;
  /**
   * Nomes antigos (renomeada no editor ou entre versões do jogo): `restoreSave` lê o valor de
   * um save antigo pelo alias. Nunca reutilize um alias como nome de outra variável.
   */
  aliases?: VariableName[];
  description?: string;
  /** Para listas: capacidade máxima (ex. deck de 7 cartas). */
  max?: number;
  /**
   * F6 (INERTE no jogo, sem guarda): só em variável `list` — "os itens desta lista são as CHAVES da
   * tabela X" (o Inventário grava; a grade mostra "Itens de"). Deixa o editor oferecer "Dar item"/
   * "Tirar item"/"tem o item" como seletor (sem digitar entre aspas) e o verificador acusar item que
   * não é chave da tabela (`logic.itemUnknown`). Integridade: tabela existente. FORMATO §5.9.7.
   */
  itemTable?: TableId;
  /** De onde veio (ex. `Data/Stats.lab#Dinheiro`, `Label1.Caption`). */
  origin?: string;
}

/**
 * F6 — coluna tipada de uma tabela (`TableDef.columns`; INERTE para o runtime, sem guarda). O
 * verificador confere os tipos (`logic.tableType`); a integridade, quando recebe os dados
 * (`IntegrityOptions.tables`), as referências das colunas `slide`/`asset`/`track` (aviso). FORMATO §5.9.7.
 */
export interface TableColumn {
  name: string;
  type: 'number' | 'string' | 'boolean' | 'list' | 'asset' | 'slide' | 'track';
  description?: string;
}

/**
 * Tabela de dados somente leitura (ex. os `.lab` do SUB TESTE). Formas normativas do arquivo (as duas
 * existem no SUB): objeto por chave (`{ "<chave>": { "<campo>": valor } }`) ou lista de objetos com o
 * campo `key`. Tabelas são SOMENTE LEITURA no jogo (estado mutável = variáveis).
 */
export interface TableDef {
  id: TableId;
  /** Caminho relativo à pasta do projeto, ex. `data/cartas.json`. */
  file: string;
  /** Campo-chave das linhas (se a tabela for uma lista de objetos). */
  key?: string;
  description?: string;
  origin?: string;
  /** F6: colunas tipadas (ordem = a da grade do editor; nomes únicos). Ausente = sem tipos (como antes). */
  columns?: TableColumn[];
}

/** Faixa de música (canal BGM). Referenciada por nome estável, não por hash. */
export interface TrackDef {
  id: TrackId;
  asset: AssetId;
  title?: string;
  /** Volume da faixa 0..1 (o VBA tinha volumes por faixa). Padrão 1. */
  volume?: Fraction;
  /** Padrão true. */
  loop?: boolean;
  origin?: string;
}

/**
 * Personagem (Fala v0 na F4; F5: ligado à fala). Trocar o falante de uma fala troca nome, cor,
 * retrato e lado nas vagas do layout sozinho (`resolveSlide`).
 */
export interface Character {
  id: CharacterId;
  name: string;
  /** Cor do falante: a "tinta" das vagas do layout (`LayoutSlot.tint`). */
  color?: Color;
  /** Retrato/ícone padrão (vaga `portrait` quando a fala não pede expressão). */
  icon?: AssetId;
  /**
   * Imagens do personagem por ARCO e EXPRESSÃO. Chave `"<arco>/<expressão>"`, `"<arco>"` ou
   * `"<expressão>"` (ex. `ep2/bravo`, `ep2`, `feliz`). `DialogueLine.expression` escolhe; sem a
   * chave exata vale a do arco (o prefixo antes da última `/`), depois o `icon` — `characterImage`.
   * O editor também oferece estas imagens como POSES do sprite no palco (`overrides.image`).
   */
  sprites?: Record<string, AssetId>;
  /** Lado padrão (retrato, nome e chat). Ausente = `left`. */
  side?: 'left' | 'right';
}

/**
 * Comportamento de um layout de jogo (FORMATO §5.3, "Layouts"):
 * - `adv`: uma fala por vez na caixa (padrão);
 * - `nvl`: as falas da MESMA página se acumulam na caixa, um parágrafo por fala ("Nome: fala");
 *   a página é a cadeia de herança (cada fala herda da anterior) até uma fala com `clear`;
 * - `chat`: conversa de celular — cada fala da página vira um balão (cópia da vaga `dialogue`),
 *   empilhados de baixo para cima na `area`, os do lado direito espelhados nela;
 * - `balloon`: balão sobre o personagem — a vaga `dialogue` vai para cima de `DialogueLine.anchor`
 *   (e o rabicho do balão aponta para ele);
 * - `inline`: "Nome: fala" no próprio texto da caixa (sem etiqueta de nome).
 */
export type LayoutBehavior = 'adv' | 'nvl' | 'chat' | 'balloon' | 'inline';

/**
 * Papel de um objeto do layout:
 * - `dialogue`: recebe o TEXTO da fala (forma com texto: o texto gravado nela é o modelo de estilo);
 * - `speaker`: recebe o NOME do falante (forma com texto);
 * - `portrait`: recebe o RETRATO (imagem; ou forma com preenchimento de imagem);
 * - `box`: decoração que só recebe a tinta (a caixa, quando o texto é outro objeto);
 * - `advance`: o indicador de avanço (▶), que aparece quando a máquina de escrever termina.
 * Sem fala (`Slide.line`), TODAS as vagas somem; sem falante, `speaker` e `portrait` somem.
 */
export type LayoutSlotRole = 'dialogue' | 'speaker' | 'portrait' | 'box' | 'advance';

export interface LayoutSlot {
  role: LayoutSlotRole;
  /** Objeto do layout (`layout:<id>/<local>`). */
  object: ObjectId;
  /** Propriedade que recebe a cor do falante (`Character.color`): preenchimento, contorno ou texto. */
  tint?: 'fill' | 'line' | 'text';
  /** Só vale quando o lado da fala é este (ex. dois retratos, à esquerda e à direita). */
  side?: 'left' | 'right';
  /**
   * Depois da F8 (PE29) — só na vaga `portrait`: como a imagem do retrato ENCAIXA na caixa do objeto, sem distorcer.
   * `contain` = inteira dentro da caixa (sobra transparente nos lados ou em cima/embaixo); `cover` = cobre a caixa e
   * corta o que sobra, centrada no foco da imagem (`AssetEntry.focus`, senão o centro). O resolvedor grava o
   * `ImageRef.crop` (negativo em `contain`) a partir de `AssetEntry.w/h` (`ResolveContext.assets`); sem as
   * dimensões, estica como antes. Ausente = esticar (como antes).
   */
  fit?: 'contain' | 'cover';
}

/**
 * Máquina de escrever da caixa de fala (uma configuração no layout em vez de 2.084 à mão): o
 * resolvedor acrescenta à timeline do slide um efeito de entrada por LETRA na vaga `dialogue`
 * (no 1º grupo automático, ou num grupo automático novo no começo). A velocidade do jogador
 * (`PlayerPrefs.typewriterSpeed`) vale como em qualquer slide de fala.
 */
export interface LayoutTypewriter {
  /** Intervalo entre letras em ms (velocidade 1). */
  letterMs: Ms;
  /** `appear` (padrão: a letra aparece) ou `fade` (a letra esmaece em `fadeMs`). */
  effect?: 'appear' | 'fade';
  /** Duração do esmaecer de cada letra (`fade`). Padrão `TYPEWRITER_FADE_MS`. */
  fadeMs?: Ms;
  /** Atraso do início, desde o começo do grupo automático. Padrão 0. */
  delayMs?: Ms;
  /**
   * Efeito de CADA LETRA no lugar de `appear`/`fade` — os estilos medidos nos jogos: "Expandir" de
   * 250 ms a 10 % (Salve), "Zoom" de 100 ms (SUB A), "Revelar" da esquerda (SUB E). Um modelo
   * completo (`LayoutEffect`, montado pelo editor com a MESMA biblioteca de animações do Painel de
   * Animação); vence `effect`/`fadeMs`. A letra seguinte começa `letterMs` depois (o efeito pode
   * durar mais: as letras se sobrepõem, como o intervalo "10 %" do PowerPoint).
   */
  custom?: LayoutEffect;
}

/**
 * Modelo de efeito de um layout (F5): um `Effect` do formato SEM alvo nem tempo — o resolvedor
 * põe o alvo (a vaga ou o objeto), o início (`with`, no 1º grupo automático), o atraso e, na
 * máquina de escrever, o `iterate` por letra. Os comportamentos são as primitivas de sempre
 * (`set`, `anim`, `animEffect`…): nada de preset novo no runtime.
 */
export type LayoutEffect = Omit<Effect, 'id' | 'target' | 'start' | 'delay' | 'iterate'>;

/**
 * Entrada animada de um objeto do layout a CADA fala (a cascata do Class Trial: retrato e nome em
 * 0/250/500/750 ms; o "Z" do Salve esmaecendo 500 ms depois do texto; o ▶ com efeito próprio). Só
 * em slide com fala (`Slide.line`) e com o objeto visível no resolvido. Alvo: o objeto; na vaga
 * `dialogue` do NVL, o parágrafo novo; no chat, a mensagem nova. Uma entrada para o objeto da vaga
 * `advance` substitui o "aparecer" padrão do fim da máquina de escrever.
 */
export interface LayoutEntrance {
  /** Objeto do TOPO do layout (`layout:<id>/<local>`). */
  object: ObjectId;
  effect: LayoutEffect;
  /** `start` (padrão): desde o começo do grupo automático; `text`: desde o fim da máquina de escrever. */
  after?: 'start' | 'text';
  /** Atraso (ms) a partir do `after`. Padrão 0. */
  delayMs?: Ms;
}

/**
 * Layout de jogo = o "Slide Mestre de VN" (Exibir › Slide Mestre): objetos desenhados POR CIMA do
 * palco de todo slide que usa o layout (mesmos IDs em todos — o Morph não mexe na caixa entre
 * falas), com vagas por papel onde a fala entra. Reestilizar a caixa = editar o layout (1 edição
 * para todas as falas). IDs dos objetos: `layout:<layoutId>/<local>` (FORMATO §3).
 */
export interface LayoutDef {
  id: LayoutId;
  name: string;
  /** Padrão `adv`. */
  behavior?: LayoutBehavior;
  objects?: SceneObject[];
  /** Onde a fala entra: objeto do layout por papel. */
  slots?: LayoutSlot[];
  /** Máquina de escrever da vaga `dialogue`. Ausente = o texto aparece inteiro. */
  typewriter?: LayoutTypewriter;
  /** Entradas animadas dos objetos do layout a cada fala (cascata, ▶/Z com efeito próprio). */
  entrances?: LayoutEntrance[];
  /** `chat`: região das mensagens (empilham de baixo para cima e o lado direito espelha nela). Padrão: o palco. */
  area?: Rect;
  /** `chat`: espaço entre mensagens (pt). Padrão `CHAT_GAP_PT`. */
  gap?: Pt;
}

/**
 * Substituição de fonte: família autorada (ex. `Comic Sans MS`) → família web livre.
 * As fontes da Microsoft NUNCA são hospedadas (DECISOES #7).
 */
export interface FontSubstitution {
  /** Família web (arquivos fornecidos por `@vnbobo/fonts` ou por `faces`). */
  family: string;
  /** A substituta tem a mesma métrica (quebras de linha iguais). */
  metricCompatible: boolean;
  /** Ajuste fino de tamanho (1 = igual). */
  sizeAdjust?: Fraction;
  /** Peso a usar quando a original só existe em um peso (ex. Arial Rounded MT **Bold**). */
  weight?: number;
  /**
   * Fonte decorativa sem equivalente livre: os objetos com ela recebem `raster` (imagem
   * pronta, `reason: 'decorativeFont'`), feita pela ferramenta de rasterização (F1) com a
   * fonte instalada no PC do autor — a fonte nunca é publicada.
   */
  decorative?: boolean;
  note?: string;
}

/** Fonte própria do projeto (arquivo em `assets`). */
export interface FontFaceDef {
  family: string;
  asset: AssetId;
  weight?: number;
  style?: 'normal' | 'italic';
  license?: string;
}

export interface FontSettings {
  substitutions: Record<string, FontSubstitution>;
  faces?: FontFaceDef[];
}

/** Configurações do player (padrões em `@vnbobo/runtime` config). */
export interface PlayerSettings {
  /** Modo quiosque: clique no fundo não avança (padrão true; todos os jogos usam). */
  kiosk: boolean;
  /** Em slides de fala, tocar em qualquer lugar avança (DECISOES #8). */
  dialogueTapAdvance: boolean;
  /** Multiplicador de velocidade do typewriter (1 = tempos do PowerPoint). */
  typewriterSpeed: number;
  /** Pausa disponível em todo lugar (DECISOES #8). */
  pauseEverywhere: boolean;
  /** Número de slots manuais (0..`MAX_SAVE_SLOTS` = 99; F8: era até 9 — `SAVE_SLOT_RE` aceita `1`..`99`). */
  saveSlots: number;
  /**
   * Autosave na ENTRADA de slides elegíveis (instantâneo tirado antes do `onEnter`), no slot
   * `auto:<capítulo>`. Não elegíveis: `kind` `system`/`minigame`, capítulos `launcher`,
   * entradas via `gameOver`/`retry`/`load`, e a sobreposição de pausa.
   */
  autosave: boolean;
  orientation: 'landscape' | 'any';
  /** Alvo de toque mínimo em px CSS. */
  minTouchPx: number;
  /** Reduzir flashes (fotossensibilidade). */
  reduceFlashes: boolean;
  /**
   * Valor PADRÃO da preferência do jogador "pular minigames" (modo história,
   * `PlayerProfile.prefs.storyMode`): ligada, todo módulo vira o cartão "Vencer/Perder/Pular".
   * Módulos não registrados no runtime viram cartão sempre (DECISOES #5).
   */
  storyMode: boolean;
  /** Pré-carga: slides à frente e limite de imagem decodificada (MB). */
  preload?: { slidesAhead: number; maxDecodedMB: number };
  /** Cor das faixas (letterbox). Padrão preto. */
  letterboxColor?: Color;

  // ---- F8 (S0 marco 1; F8_DESENHO §1 — todos opcionais e INERTES até a tarefa consumidora) ----
  /**
   * F8 (F8.04) — fim de um capítulo cujo `endShow` não tem `returnTo` (FORMATO §5.2, "Fim do capítulo"): `'title'` =
   * QUALQUER capítulo vai à tela de título (o `Project.titleSlide`, senão a nativa); `'start'` = a regra da F0 (o
   * capítulo de `project.start` vai à tela de título, os outros a `project.start`). Ausente = `'start'` num projeto
   * IMPORTADO (`Project.import`) e `'title'` nos outros (decisão do Erick, W19) — `lastChapterEndOf`.
   */
  lastChapterEnd?: 'title' | 'start';
  /** F8 (F8.05) — tema das telas nativas e do menu rápido (`PlayerTheme`, FORMATO §4.4). Ausente = a aparência de hoje. */
  theme?: PlayerTheme;
  /**
   * F8 (F8.07) — opacidade MÍNIMA que o jogador pode dar à caixa de fala (`PlayerPrefs.boxOpacity`), 0..1. Ausente =
   * `DEFAULT_MIN_BOX_OPACITY` (0,7).
   */
  minBoxOpacity?: Fraction;
  /**
   * F8 (F8.07, F8.15) — opções PRÓPRIAS do jogo nas Configurações ("Reduzir intensidade", "Reduzir conteúdo sensível"),
   * gravadas como flags de PERFIL (`flag(id)` nas condições). IDs únicos; no máximo uma com `role: 'sensitive'`.
   */
  options?: GameOption[];
  /**
   * F8 (F8.07) — a fala que não cabe na vaga encolhe até caber também no tamanho de texto 1 (o mesmo ajuste de
   * `PlayerPrefs.textScale ≠ 1`): fala gerada fora do editor (sem `DialogueLine.fit`) nunca transborda. Ausente = `false`.
   */
  autoFitSpeech?: boolean;
  /** F8 (F8.07) — num passo SEM caixa de fala, o ▶ discreto aparece depois de `idleHintMs`. Ausente = nunca aparece. */
  idleHintMs?: Ms;
  /**
   * Depois da F8 (PE30) — o alcance PADRÃO da revisita (`StartChapterAction.until`) para quem não diz o seu: as ações
   * `startChapter` `replay` sem `until` e o "Revisitar" da lista nativa de Capítulos. Ausente = o de antes (F8.09).
   */
  replayUntil?: 'section' | 'chapter';
}

/**
 * F8 (F8.07, F8.15) — opção do jogo nas Configurações do jogador (`PlayerSettings.options`). Ligada/desligada pelo
 * jogador e gravada como FLAG DE PERFIL `id` (`flag("<id>")` lê; vale para todos os saves). As flags dividem o espaço de
 * nomes com o `setFlag` do jogo: use um nome próprio para cada opção.
 */
export interface GameOption {
  /** Nome da flag de perfil (único entre as opções). */
  id: string;
  /** Texto do controle nas Configurações. */
  label: string;
  /** Grupo nas Configurações (ex. "Leitura", "Conteúdo"). Ausente = o grupo do jogo. */
  group?: string;
  /** Valor quando o jogador nunca mexeu (a flag ainda não existe no perfil). */
  default: boolean;
  /**
   * `sensitive` = "Reduzir conteúdo sensível" (F8.15): ligada, cada `ImageObject.sensitive` troca pelo `alt` (ou some)
   * no slide resolvido, antes do render. No máximo UMA opção com este papel.
   */
  role?: 'sensitive';
}

/**
 * Ligação de uma ação de entrada a teclas/botões. Cada tecla pertence a UMA ação. Com um
 * campo de texto focado, nenhuma ligação de tecla dispara.
 */
export interface InputBinding {
  keys: string[];
  label?: string;
  /**
   * Mostrar botão na tela em dispositivos de toque — só enquanto o slide atual
   * (`Slide.input`) ou o módulo ativo trata a ação.
   */
  touchButton?: boolean;
}

export interface InputSettings {
  /** Ex. `{ "chart": { "keys": ["KeyG"], "label": "Ficha", "touchButton": true } }`. */
  bindings: Record<string, InputBinding>;
}

/** Módulo de script/minigame do projeto. */
export interface ModuleDecl {
  id: ModuleId;
  /** `builtin:<nome>` (módulos da engine) ou caminho relativo, ex. `scripts/heli.ts`. */
  entry: string;
  title?: string;
  /**
   * Configuração do módulo (balanceamento, variante `original` — DECISOES #10). O módulo lê
   * em `ModuleContext.config`; `PlayerProfile.prefs.modules[id]` sobrescreve chaves.
   */
  config?: JsonObject;
}

export type AssetKind = 'image' | 'audio' | 'video' | 'font' | 'data' | 'other';

export interface AssetOrigin {
  /** Arquivo de origem (sem caminho), ex. `Capitulo 1.pptm` ou `Musicas/tema.mp3`. */
  file: string;
  /** Parte dentro do pacote, ex. `ppt/media/image38.png`. */
  part?: string;
}

/** O que gerou uma imagem DERIVADA (`AssetEntry.derivedFrom`, F7 — FORMATO §6.3). */
export type AssetDerivationOp = 'removeBackground' | 'transparentColor' | 'replace';

/**
 * De onde um asset DERIVADO saiu (F7, W15 — G13; aditivo e opcional). O editor grava ao criar a imagem nova
 * (Remover Plano de Fundo, Definir Cor Transparente com tolerância, Trocar por versões melhores…) e o "Redefinir
 * Imagem" volta a `asset`. Regra de USO (FORMATO §6.3, `withDerivationSources`): enquanto a derivada é usada, a
 * ORIGEM conta como usada (o "Limpar mídia não usada" não a apaga). A integridade AVISA de origem que não existe
 * (`derivedFrom` órfão); o build IGNORA o campo (sai do `project.json` publicado, como `origin`).
 */
export interface AssetDerivation {
  /** O asset de onde a imagem saiu (o "original" do Redefinir Imagem). */
  asset: AssetId;
  op: AssetDerivationOp;
  /** Quando (ISO 8601) — informativo. */
  at?: string;
}

/** Entrada do manifesto de assets (chave = `AssetId`). */
export interface AssetEntry {
  kind: AssetKind;
  /** MIME do arquivo guardado (detectado pelos bytes, não pela extensão). */
  mime: string;
  /** Caminho relativo à pasta do projeto, ex. `assets/9c1e04d2a3f9c2e1.png`. */
  file: string;
  bytes: number;
  /** Dimensões em px (imagens/vídeos). */
  w?: number;
  h?: number;
  /**
   * Resolução gravada no arquivo (pHYs/JFIF/EXIF), em pontos por polegada. Ausente = sem
   * metadado (o PowerPoint usa 96). Necessária para entender ladrilhos (`ImageTile`).
   */
  dpi?: { x: number; y: number };
  durationMs?: Ms;
  /** GIF/WebP animado. */
  animated?: boolean;
  /**
   * O arquivo DECLARA canal alfa (PNG RGBA/LA ou com `tRNS`, GIF com transparência, BMP 32 bpp
   * com máscara…) — não quer dizer que algum pixel seja transparente. O build mede a opacidade
   * real ao converter (alfa todo opaco é removido).
   */
  hasAlpha?: boolean;
  /** Maior tamanho em que aparece no palco, em pt (para o pipeline redimensionar). */
  displayMax?: { w: number; h: number };
  /** Nome original (ex. `image38.png`). */
  originalName: string;
  /** Todas as origens (após dedupe por hash). */
  origin: AssetOrigin[];
  /** F7 (W15, G13): imagem DERIVADA de outro asset do projeto (`AssetDerivation`; FORMATO §6.3). */
  derivedFrom?: AssetDerivation;
  /**
   * Depois da F8 (PE29): o ponto de interesse da imagem (o rosto), em frações da largura e da altura (0..1, do canto
   * de cima à esquerda). O encaixe `cover` da vaga `portrait` (`LayoutSlot.fit`) centra o recorte nele. Ausente = o
   * centro da imagem.
   */
  focus?: { x: Fraction; y: Fraction };
}

export interface ImportSource {
  chapter: ChapterId;
  /** Nome do arquivo (sem caminho). */
  file: string;
  bytes: number;
  sha256?: string;
}

/**
 * Informação da importação. A DATA fica em `import/report.json` (não aqui), para que
 * reimportar o mesmo arquivo não mude o `project.json` (diffs limpos no git).
 */
export interface ImportInfo {
  /** Perfil de regras usado (`subteste`, `salve`, `generic`). */
  profile: string;
  importerVersion: string;
  sources: ImportSource[];
}

export interface Section {
  id: SectionId;
  title: string;
  /** Caminho relativo do `SectionFile`, ex. `chapters/ep1/prologo.json`. */
  file: string;
  /** Ordem dos slides (fonte da verdade da ordem). */
  slides: SlideId[];
  /**
   * Slides ocultos desta seção (cópia de `Slide.hidden`, mantida pelo importador/editor).
   * Permite resolver `next`/`prev` sem carregar todas as seções. Ausente = nenhum oculto.
   */
  hidden?: SlideId[];
  /**
   * F6 — CÓPIA de `Slide.showWhen` dos slides desta seção (como `hidden`): a navegação sequencial
   * decide sem carregar o pedaço. A integridade confere que bate EXATAMENTE; quem muda slides mantém
   * pela `syncSectionCopies`. Ausente = nenhum. Guarda da F6 (`F6_PROJECT_FIELDS`).
   */
  conditional?: Record<SlideId, ExprSource>;
}

/** F6 — HUD do capítulo (FORMATO §5.9.4): um slide comum montado como camada fixa por cima dos slides. */
export interface ChapterHud {
  /**
   * Slide do HUD (normalmente oculto, `kind: 'system'`, numa seção própria). Nunca o `pauseSlide`.
   * Montado por cima de todo slide do capítulo menos os com `Slide.hud = 'hide'` e os com `module` sem
   * `Slide.hud = 'show'`; por baixo da pausa/menus. Só objetos dele COM interação recebem toque.
   */
  slide: SlideId;
}

export interface Chapter {
  id: ChapterId;
  title: string;
  /** Slide inicial do capítulo. */
  start: SlideId;
  sections: Section[];
  /**
   * `story` (padrão) ou `launcher` (menu que abre os outros capítulos: sem autosave, não é
   * alvo de "Continuar"). No SUB, o capítulo `menu`.
   */
  kind?: 'story' | 'launcher';
  /**
   * Liberado no launcher quando verdadeira. Avaliada contra o PERFIL do jogador (não há jogo
   * carregado na tela de título): só as funções `completed(capítulo)` e `flag(nome)`.
   * Ausente = sempre.
   */
  unlockWhen?: ExprSource;
  /**
   * Slide de PAUSA do capítulo, montado como SOBREPOSIÇÃO por cima do slide congelado (fora
   * do histórico, sem autosave, sem `onExit` no slide de baixo). Ausente = pausa nativa do
   * player. Ver as ações `pause`/`resume`. Na sobreposição o AVANÇO do próprio slide de pausa
   * (`afterMs`, `tapAnywhere`/`tapActions`) não roda; uma navegação pedida nela fecha a pausa e
   * é resolvida a partir do slide de BAIXO (`next`, `lastViewed`, `return`…) com a MESMA regra
   * de pilha de qualquer navegação (só `call`/`return` mexem nela: um `goto` da pausa dentro de
   * uma região chamada mantém o quadro). Alcançado normalmente (ex. `goto`), é um slide comum.
   */
  pauseSlide?: SlideId;
  /**
   * O que `next` faz no ÚLTIMO slide: `endShow` (padrão; volta a quem abriu o capítulo) ou
   * `loop` (vai ao `start` do capítulo, como o "repetir até Esc" do PowerPoint — JANTAR).
   */
  onEnd?: 'endShow' | 'loop';
  /**
   * F6 — Regras do Capítulo: valem em TODOS os slides dele (ex.: "quando Vida ≤ 0 → Game over"),
   * avaliadas ANTES das regras do slide. IDs únicos no capítulo. Guarda da F6 (`F6_PROJECT_FIELDS`).
   */
  watches?: Watch[];
  /** F6 — HUD do capítulo (placar, vida, mochila — sem copiar slide). Guarda da F6. */
  hud?: ChapterHud;
  /**
   * F8 (F8.09): o nome mostrado na lista NATIVA de capítulos enquanto o capítulo está BLOQUEADO (`unlockWhen` falsa) —
   * sem spoiler. Ausente = "Capítulo N" (N = a posição na lista). Um player de antes da F8 mostra o título.
   */
  lockedTitle?: string;
  /**
   * F8 (F8.15): aviso de conteúdo mostrado na 1ª entrada do capítulo (não entrega o acontecimento); o jogador desliga
   * nas Configurações (`PlayerPrefs.contentWarnings`) e não o vê de novo depois de visto (`PlayerProfile.warningsSeen`).
   * Ausente = sem aviso.
   */
  contentWarning?: string;
  /**
   * Depois da F8 (PE40): o jogo GRAVA com o jogo neste capítulo? (save manual, gravação rápida — F5, ≡ —, ação `save`
   * com slot, Salvar da pausa nativa; o autosave segue `isAutosaveEligible`). `false` = nada é gravado aqui (recusa
   * com o evento `saveRefused` `reason: 'place'`) e um save antigo que caiu aqui não é alvo do Continuar (`load
   * latest`, `hasSave()`). Ausente = a regra de `isChapterSaveable`: um `launcher` num projeto com `Project.titleSlide`
   * (as telas de menu de um jogo com título desenhado) NÃO grava; todo o resto grava (como antes — todo importado).
   * `true` num `launcher` = grava (como antes). O próprio `titleSlide` nunca grava (PE36).
   */
  saveable?: boolean;
}

/** Correção de conteúdo aplicada a saves antigos (`Project.saveFixups`). */
export type SaveFixupOp =
  /** Renomeia um valor dentro de uma variável-lista (ex. nome de carta corrigido). */
  | { op: 'renameValue'; variable: VariableName; from: string | number; to: string | number }
  /** Define o valor de uma variável (ex. corrigir balanceamento salvo). */
  | { op: 'setVar'; variable: VariableName; value: JsonValue };

export interface SaveFixup {
  /** Aplica-se a saves com `contentVersion` < `before` (ausente no save = 0). */
  before: number;
  description?: string;
  ops: SaveFixupOp[];
}

/**
 * Capa do jogo na prévia de link (Open Graph) e no manifesto do PWA, escolhida pelo autor.
 * `image` (imagem do projeto) vence `slide` (a maior imagem publicada desse slide). Ausente = o build
 * escolhe sozinho (a primeira imagem com conteúdo na ordem em que o jogador vê os slides).
 */
export interface ProjectCover {
  slide?: SlideId;
  image?: AssetId;
}

export interface Project {
  format: FormatId;
  /** Slug, ex. `subteste`. Também prefixa as chaves de armazenamento do navegador. */
  id: string;
  title: string;
  /**
   * Descrição curta do jogo (prévia de link, `<meta name="description">`, loja de apps). Ausente =
   * o build gera uma a partir do título e dos capítulos.
   */
  description?: string;
  /** Capa da prévia de link (ver `ProjectCover`). */
  cover?: ProjectCover;
  /** Versão do jogo (semver), para o CHANGELOG e a tela de título. */
  version?: string;
  authors?: string[];
  /** Idioma principal, ex. `pt-BR`. */
  locale?: string;
  /** Palco em pt. Padrão 960 × 540. */
  stage: { w: number; h: number };
  /** Primeiro slide após "toque para começar" (título/launcher). */
  start: SlideId;
  /**
   * F8 (F8.04) — TÍTULO DESENHADO: este slide substitui a tela de título nativa (ela nunca aparece com ele). Integridade:
   * o slide existe (erro) e é de um capítulo `launcher` (aviso `title.notLauncher`). Ausente = o título nativo.
   */
  titleSlide?: SlideId;
  chapters: Chapter[];
  variables: VariableDef[];
  tables: TableDef[];
  tracks: TrackDef[];
  /** Personagens (IDs únicos). F5: falante das falas (`DialogueLine.speaker`). */
  characters: Character[];
  /** Layouts de jogo (Slide Mestre de VN; F5). IDs únicos. */
  layouts?: LayoutDef[];
  fonts: FontSettings;
  player: PlayerSettings;
  input?: InputSettings;
  modules?: ModuleDecl[];
  assets: Record<AssetId, AssetEntry>;
  import?: ImportInfo;
  /**
   * Versão do CONTEÚDO do jogo (inteiro crescente; o editor incrementa ao publicar mudanças
   * que afetam saves). Gravada no save; `saveFixups` usam. Ausente = 0.
   */
  contentVersion?: number;
  /**
   * Redirecionamentos de IDs apagados/fundidos (o editor grava ao apagar ou fundir):
   * `restoreSave` aplica a `slideId`, pilha, histórico, visitados, checkpoint e mundo. SÓ nos saves:
   * a navegação do jogo (`goto`, `call`, `randomGoto`…) NÃO segue `redirects` — o editor redireciona os
   * links ao apagar, e um link que sobrar quebrado é acusado pelo verificador, nunca escondido
   * (Pedido 9 do editor, decidido na T13).
   */
  redirects?: { slides?: Record<SlideId, SlideId>; objects?: Record<ObjectId, ObjectId> };
  /** Correções de conteúdo para saves antigos, em ordem crescente de `before`. */
  saveFixups?: SaveFixup[];
}

/** Arquivo de seção: `chapters/<capítulo>/<seção>.json`. */
export interface SectionFile {
  format: FormatId;
  chapter: ChapterId;
  section: SectionId;
  /** Na mesma ordem de `Section.slides`. */
  slides: Slide[];
}

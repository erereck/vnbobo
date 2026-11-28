/**
 * Parâmetros do perfil (`MacroRuleProfile.params`) com consumidor no importador (T05).
 * O formato só garante que `params` é um objeto JSON; aqui cada chave conhecida é lida com
 * tipo e defaults. Chave malformada é ignorada (o teste de perfis embutidos garante a forma).
 *
 * Chaves (CONTRACT do importador, seção T05):
 * - `pauseSlideByChapter`, `gameOverSlideByChapter`, `chapterKind`, `onEnd` (tabela geral);
 * - `slides`: o `Select Case CurrentSlide` do VBA, por capítulo e número de slide (VBA);
 * - `advanceLock`: trava de diálogo (`Dial` do SUB) — objetos de navegação ficam sem clique;
 * - `challengeCheckpoints`: checkpoint padrão por módulo (template de slide);
 * - `music`: zonas do VBA, faixa de batalha, game over, capítulos em silêncio, volumes;
 * - `data`: tabelas `.lab` → `data/` e variáveis; imagens por linha (`images`, com
 *   `imageAliases`) e tabelas de imagens por pasta (`imageTables`);
 * - `modules`: `Project.modules` (configuração/balanceamento, DECISOES #10);
 * - `textInputs`: convenção do nome da variável dos campos de texto ActiveX;
 * - (G8, F2b) `moduleControlled`: objetos que o MÓDULO controla (overlays de vitória/morte do original)
 *   perdem a ação de clique própria e a navegação do overlay de vitória vira a do `onWin`;
 * - (G8, F2b) `mazes`: a estrutura dos labirintos de convenção do VBA (salas como slides de módulo,
 *   portais/encontros como resultados, entradas e setas do sorteio) — passo de projeto `maze.ts`;
 * - (W19) `projectMarks`: a MARCA de cada jogo de um perfil compartilhado — o que no ARQUIVO diz que ele é aquele
 *   jogo (procedimentos do VBA). As regras com `projects` (`MacroRule`/`ShapeRule`/`slides.<cap>.<n>`) valem pela
 *   marca, não pelo ID da importação (`project-marks.ts`).
 *
 * Dono: agente IMPORTER-LOGIC (T05); chaves da G8 marcadas.
 */
import type {
  ActionTemplate,
  ChapterId,
  JsonObject,
  InputSettings,
  JsonValue,
  MacroRuleProfile,
  ModuleDecl,
  Rect,
  ShapeRule,
  SlideKind,
} from '@vnbobo/format';

/** Ajustes de um slide pelo número (VBA), equivalentes ao `Select Case CurrentSlide`. */
export interface SlideParam {
  /**
   * W19 (PPTX-13): só nestes jogos — o ajuste de UM jogo num perfil compartilhado. Reconhecido pela marca do arquivo
   * (`projectMarks`) quando o perfil declara uma; senão pelo `ImportSettings.projectId` (`project-marks.ts`).
   */
  projects?: string[];
  kind?: SlideKind;
  tags?: string[];
  onEnter?: ActionTemplate[];
  advance?: { tapAnywhere?: boolean; tapActions?: ActionTemplate[] };
  /** Desafio do slide; `description` (G8) = texto de JOGADOR do cartão do modo história. */
  challenge?: NonNullable<ShapeRule['slideChallenge']> & { checkpoint?: string; description?: string };
  /**
   * (G8) Módulo do slide (`Slide.module`; ex. `deck` no `pauseSlide`, que roda na SOBREPOSIÇÃO). Os
   * campos são templates (`$slide(#N)`…) como os do desafio.
   */
  module?: SlideModuleParam;
  /** Regex de nome: objetos (em qualquer nível) que começam ocultos. */
  hide?: string[];
  /** Regex de nome: objetos do NÍVEL DE CIMA removidos (clones e lixo de estado). */
  remove?: string[];
  /** Regex de nome: opções só do Windows (WinLib, tela cheia…) — ocultas + aviso `action.windowsOnly`. */
  windowsOnly?: string[];
  /** Nome → ações de clique (substitui as do objeto). */
  click?: Record<string, ActionTemplate[]>;
  /**
   * Regex de nome: objetos cujo clique do original SAI (clique acidental — ex. DECISOES #18c,
   * o submarino que reiniciava o Bird); o objeto fica, sem a ação (e não vira `ui` por ela).
   */
  dropClick?: string[];
  /** Menu de escolha montado com os objetos nomeados (na ordem dada). */
  choices?: { items: string[]; wrap?: boolean; initial?: number; selectedColor?: string; disabledColor?: string };
  /**
   * Zona onde o arrasto de hover precisa começar (`Slide.touch.startZone` — labirintos de
   * hover; DIRECAO #22): regex de nome dos objetos (do nível de cima) que a formam, ou um
   * retângulo em pt do palco (quando nenhum shape marca a entrada — ex. o ponto onde o
   * cursor estava ao clicar para entrar).
   */
  touchStartZone?: string[] | Rect;
  /**
   * (G8; pedido 1 da G5) Regex de NOME: os ALVOS de um labirinto de hover (objetos em qualquer nível). Em
   * cada um, o clique vira HOVER (acrescentado ao hover que existir) com `hoverTouch: 'drag'` — no toque o
   * alvo só dispara quando o cursor/dedo CHEGA nele arrastando desde a zona de início; tocar direto não faz
   * nada (DIRECAO #22) — e o objeto não vira `ui` pelo clique que saiu. Regex sem objeto → aviso
   * `action.badParameter`. Só faz sentido junto com `touchStartZone` (o cursor de toque do runtime).
   */
  hoverGoals?: string[];
  note?: string;
}

/** (G8) `Slide.module` por número de slide (templates expandidos no slide). */
export interface SlideModuleParam {
  module: string;
  params?: JsonObject;
  onWin?: ActionTemplate[];
  onLose?: ActionTemplate[];
  outcomes?: Record<string, ActionTemplate[]>;
  checkpoint?: string;
}

/**
 * (G8) Objetos que um módulo CONTROLA, por módulo (`ModuleDecl.id` usado em `Slide.module`/`challenge.module`):
 * o módulo mostra os overlays de vitória/morte do original e termina com `go.win()`/`go.lose()`; a ação de
 * clique própria deles navegaria e descartaria o módulo SEM resultado (a recompensa sumiria — PLANO_F2 §1.7).
 */
export interface ModuleControlledParam {
  /** Regex de nome: objetos (e a SUBÁRVORE dos grupos que casarem) cujo clique sai (`action.dropped`). */
  dropClick: string[];
  /**
   * Regex de nome do overlay de VITÓRIA: o clique do objeto mais de CIMA da subárvore dele (o que o toque do
   * original acertava: o "pegador" de tela inteira) é a navegação depois da vitória — substitui a navegação do
   * `onWin` do desafio/módulo (as outras ações, como a recompensa, ficam). Ex.: o `Assassinar` das batalhas da
   * casa assombrada (`hide` da identidade + `goto`) passa a valer também no cartão (Vencer/Pular).
   */
  winFrom?: string;
}

/** (G8) Texto de JOGADOR do cartão do modo história de um labirinto. */
export interface MazeCardParam {
  title: string;
  description?: string;
}

/**
 * (G8) Labirinto por convenção de nomes do VBA (`LabirintoCore`; contrato do módulo `maze`, seção G2 do
 * `packages/modules/CONTRACT.md`, bloco "Para a G8"). Passo de projeto `applyMazeStructure` (`maze.ts`).
 */
export interface MazeParam {
  chapter: ChapterId;
  /** `network` = salas ligadas por portais `N.M` (sala de posição N, ponto `$M`); `random` = sala sorteada. */
  variant: 'network' | 'random';
  /** Faixa de posições (numeração do VBA, contando ocultos) das salas: `[primeira, última]`. */
  rooms: [number, number];
  /** Chance de armar um encontro `*` por visita (rede: 1 = fixo; sorteadas: 0,5). */
  encounterChance: number;
  card: MazeCardParam;
  /** Salas sem `bgm` herdam a música do mapa das setas (`random`; padrão true). */
  bgmFromArrows?: boolean;
  /** Nomes das variáveis do estado (padrão: os do `MAZE_DEFAULTS.vars` + `maze_dest`). */
  vars?: { spawn?: string; returnPoint?: string; dest?: string };
}

export interface MusicParams {
  /** Procedimento VBA com o `Select Case CurrentSlide` (padrão `TocarMusicas`). */
  procedure: string;
  /** Tags de slide em que o VBA sai sem trocar a música (batalhas): herdam a faixa do slide anterior. */
  holdTags: string[];
  /** Shape cujo texto é a faixa do próprio slide (`BattleMusic`). */
  cueShape?: string;
  /** Faixa dos slides de game over (`gameOverSlideByChapter`). */
  gameOverTrack?: string;
  /** Capítulos sem música própria (ex. launcher): `bgm: null` em todos os slides. */
  silentChapters: ChapterId[];
  /** Faixas tocadas sem repetição (`PlayMusic` com `LoopSound = False`). */
  noLoop: string[];
  /** Volume padrão do `SoundManager` (MCI 0..100; o SUB usa 21). */
  defaultVolume: number;
  /** Pasta das faixas dentro de `dataDir` (padrão `Musicas`). */
  dir: string;
}

export interface DataTableParam {
  /** Arquivo relativo a `dataDir` (ex. `Cartas.lab`). */
  file: string;
  id: string;
  /** Linhas que são listas → objetos com estes campos (`...resto` junta o restante). */
  fields?: string[];
  /** Tabela que é LISTA de linhas: campo-chave (vira objeto por chave). */
  key?: string;
  description?: string;
  /**
   * Imagem por linha: `<dir>/<nome>.<png|jpg|…>` vira asset e o AssetId vai no campo `field`
   * (padrão `image`). Nome = chave da linha (tabela-objeto) ou o campo `key` (tabela-lista),
   * trocado por `DataParams.imageAliases` quando o arquivo tem outro nome (DECISOES #10).
   * `approx` (padrão 0 = desligado): sem arquivo exato nem alias, aceita o ÚNICO arquivo da
   * pasta a até N edições do nome (sem maiúsculas/acentos) que nenhuma outra linha usa — os
   * nomes divergentes do jogo não precisam ficar escritos no perfil.
   */
  images?: { dir: string; field?: string; approx?: number };
}

/** Tabela montada a partir de uma pasta de imagens (ex. `Tipos/` → ícones dos tipos de carta). */
export interface DataImageTableParam {
  id: string;
  /** Pasta relativa a `dataDir`. */
  dir: string;
  /** Campo do AssetId em cada linha (padrão `image`). */
  field?: string;
  description?: string;
}

export interface DataVariableParam {
  file: string;
  /** Arquivo inteiro numa variável (ex. `Inv.lab` → `cards`). */
  name?: string;
  /** Chaves do objeto → variáveis (ex. `{ "Dinheiro": "Dinheiro" }`). */
  fields?: Record<string, string>;
}

export interface DataParams {
  tables: DataTableParam[];
  variables: DataVariableParam[];
  /** Arquivos conhecidos e ignorados de propósito (saves do jogador, estado vivo). */
  ignore: string[];
  /** Nome da linha → nome do arquivo de imagem, quando diferem (ex. `CartaX` → `CartaXx`). */
  imageAliases: Record<string, string>;
  /** Tabelas de imagens por pasta (ex. ícones dos tipos). */
  imageTables: DataImageTableParam[];
}

export interface ProfileParams {
  pauseSlideByChapter: Record<ChapterId, number>;
  gameOverSlideByChapter: Record<ChapterId, number>;
  chapterKind: Record<ChapterId, 'launcher' | 'story'>;
  onEnd: Record<string, 'endShow' | 'loop'>;
  slides: Record<ChapterId, Record<string, SlideParam>>;
  advanceLock?: { shape: string; macros: string[] };
  challengeCheckpoints: Record<string, string>;
  music?: MusicParams;
  data?: DataParams;
  modules: ModuleDecl[];
  /** Nome da variável de um TextBox ActiveX: `{chapter}_{name}` (padrão). */
  textInputVariable: string;
  /** Ligações de entrada extras do projeto (`Project.input`, ex. tecla G = `chart` no Salve). */
  input?: InputSettings;
  /** (G8) Objetos controlados por módulo, por ID de módulo. */
  moduleControlled: Record<string, ModuleControlledParam>;
  /** (G8) Labirintos por convenção do VBA. */
  mazes: MazeParam[];
  /** (W19) Marca de cada jogo de um perfil compartilhado, por ID de jogo (`project-marks.ts`). */
  projectMarks: Record<string, ProjectMark>;
}

/**
 * (W19) O que no ARQUIVO (um capítulo) diz que ele é o jogo: TODOS estes procedimentos no VBA dele (`Modulo.Proc`
 * ou `Proc`, sem diferenciar maiúsculas — `hasProcedure`). Ex.: o JANTAR = `Slide215.Save`, `Slide215.Continuar`
 * e `Slide215.NovoJogo` (o hack de save que só ele tem).
 */
export interface ProjectMark {
  vba: string[];
  note?: string;
}

const isObj = (v: JsonValue | undefined): v is JsonObject => typeof v === 'object' && v !== null && !Array.isArray(v);
const strArr = (v: JsonValue | undefined): string[] =>
  Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : [];

function numRecord(v: JsonValue | undefined): Record<string, number> {
  const out: Record<string, number> = {};
  if (isObj(v)) for (const [k, x] of Object.entries(v)) if (typeof x === 'number') out[k] = x;
  return out;
}

const cache = new WeakMap<MacroRuleProfile, ProfileParams>();

/** Parâmetros tipados do perfil (com cache por objeto de perfil). */
export function profileParams(profile: MacroRuleProfile): ProfileParams {
  const hit = cache.get(profile);
  if (hit) return hit;
  const p = profile.params ?? {};
  const chapterKind: Record<string, 'launcher' | 'story'> = {};
  if (isObj(p['chapterKind']))
    for (const [k, x] of Object.entries(p['chapterKind'])) if (x === 'launcher' || x === 'story') chapterKind[k] = x;
  const onEnd: Record<string, 'endShow' | 'loop'> = {};
  if (isObj(p['onEnd']))
    for (const [k, x] of Object.entries(p['onEnd'])) if (x === 'endShow' || x === 'loop') onEnd[k] = x;
  const slides: Record<string, Record<string, SlideParam>> = {};
  if (isObj(p['slides']))
    for (const [ch, m] of Object.entries(p['slides']))
      if (isObj(m)) slides[ch] = Object.fromEntries(Object.entries(m).filter(([, s]) => isObj(s))) as never;
  const lock = p['advanceLock'];
  const music = p['music'];
  const data = p['data'];
  const out: ProfileParams = {
    pauseSlideByChapter: numRecord(p['pauseSlideByChapter']),
    gameOverSlideByChapter: numRecord(p['gameOverSlideByChapter']),
    chapterKind,
    onEnd,
    slides,
    ...(isObj(lock) && typeof lock['shape'] === 'string'
      ? { advanceLock: { shape: lock['shape'], macros: strArr(lock['macros']) } }
      : {}),
    challengeCheckpoints: isObj(p['challengeCheckpoints'])
      ? (Object.fromEntries(
          Object.entries(p['challengeCheckpoints']).filter(([, v]) => typeof v === 'string'),
        ) as Record<string, string>)
      : {},
    ...(isObj(music)
      ? {
          music: {
            procedure: typeof music['procedure'] === 'string' ? music['procedure'] : 'TocarMusicas',
            holdTags: strArr(music['holdTags']),
            ...(typeof music['cueShape'] === 'string' ? { cueShape: music['cueShape'] } : {}),
            ...(typeof music['gameOverTrack'] === 'string' ? { gameOverTrack: music['gameOverTrack'] } : {}),
            silentChapters: strArr(music['silentChapters']),
            noLoop: strArr(music['noLoop']),
            defaultVolume: typeof music['defaultVolume'] === 'number' ? music['defaultVolume'] : 100,
            dir: typeof music['dir'] === 'string' ? music['dir'] : 'Musicas',
          },
        }
      : {}),
    ...(isObj(data)
      ? {
          data: {
            tables: (Array.isArray(data['tables']) ? data['tables'] : []).filter(
              (t): t is JsonObject => isObj(t) && typeof t['file'] === 'string' && typeof t['id'] === 'string',
            ) as unknown as DataTableParam[],
            variables: (Array.isArray(data['variables']) ? data['variables'] : []).filter(
              (t): t is JsonObject => isObj(t) && typeof t['file'] === 'string',
            ) as unknown as DataVariableParam[],
            ignore: strArr(data['ignore']),
            imageAliases: isObj(data['imageAliases'])
              ? (Object.fromEntries(
                  Object.entries(data['imageAliases']).filter(([, v]) => typeof v === 'string'),
                ) as Record<string, string>)
              : {},
            imageTables: (Array.isArray(data['imageTables']) ? data['imageTables'] : []).filter(
              (t): t is JsonObject => isObj(t) && typeof t['id'] === 'string' && typeof t['dir'] === 'string',
            ) as unknown as DataImageTableParam[],
          },
        }
      : {}),
    modules: (Array.isArray(p['modules']) ? p['modules'] : []).filter(
      (m): m is JsonObject => isObj(m) && typeof m['id'] === 'string' && typeof m['entry'] === 'string',
    ) as unknown as ModuleDecl[],
    textInputVariable: typeof p['textInputVariable'] === 'string' ? p['textInputVariable'] : '{chapter}_{name}',
    ...(isObj(p['input']) && isObj(p['input']['bindings']) ? { input: p['input'] as unknown as InputSettings } : {}),
    moduleControlled: readModuleControlled(p['moduleControlled']),
    mazes: readMazes(p['mazes']),
    projectMarks: readProjectMarks(p['projectMarks']),
  };
  cache.set(profile, out);
  return out;
}

/** `projectMarks`: só marcas com pelo menos um procedimento (marca vazia reconheceria qualquer arquivo). */
function readProjectMarks(v: JsonValue | undefined): Record<string, ProjectMark> {
  const out: Record<string, ProjectMark> = {};
  if (!isObj(v)) return out;
  for (const [id, x] of Object.entries(v)) {
    if (!isObj(x)) continue;
    const vba = strArr(x['vba']).filter((s) => s.trim() !== '');
    if (!vba.length) continue;
    out[id] = { vba, ...(typeof x['note'] === 'string' ? { note: x['note'] } : {}) };
  }
  return out;
}

function readModuleControlled(v: JsonValue | undefined): Record<string, ModuleControlledParam> {
  const out: Record<string, ModuleControlledParam> = {};
  if (!isObj(v)) return out;
  for (const [mod, x] of Object.entries(v)) {
    if (!isObj(x)) continue;
    out[mod] = {
      dropClick: strArr(x['dropClick']),
      ...(typeof x['winFrom'] === 'string' ? { winFrom: x['winFrom'] } : {}),
    };
  }
  return out;
}

function readMazes(v: JsonValue | undefined): MazeParam[] {
  if (!Array.isArray(v)) return [];
  const out: MazeParam[] = [];
  for (const x of v) {
    if (!isObj(x)) continue;
    const rooms = x['rooms'];
    const card = x['card'];
    if (
      typeof x['chapter'] !== 'string' ||
      (x['variant'] !== 'network' && x['variant'] !== 'random') ||
      !Array.isArray(rooms) ||
      rooms.length !== 2 ||
      !rooms.every((n) => typeof n === 'number' && Number.isInteger(n) && n > 0) ||
      typeof x['encounterChance'] !== 'number' ||
      !isObj(card) ||
      typeof card['title'] !== 'string'
    )
      continue;
    const vars = isObj(x['vars']) ? x['vars'] : {};
    const name = (k: string): string | undefined => (typeof vars[k] === 'string' ? (vars[k] as string) : undefined);
    const spawn = name('spawn');
    const returnPoint = name('returnPoint');
    const dest = name('dest');
    out.push({
      chapter: x['chapter'],
      variant: x['variant'],
      rooms: [rooms[0] as number, rooms[1] as number],
      encounterChance: x['encounterChance'],
      card: {
        title: card['title'],
        ...(typeof card['description'] === 'string' ? { description: card['description'] } : {}),
      },
      ...(typeof x['bgmFromArrows'] === 'boolean' ? { bgmFromArrows: x['bgmFromArrows'] } : {}),
      ...(spawn || returnPoint || dest
        ? { vars: { ...(spawn ? { spawn } : {}), ...(returnPoint ? { returnPoint } : {}), ...(dest ? { dest } : {}) } }
        : {}),
    });
  }
  return out;
}

/**
 * Parâmetros do slide (capítulo + número VBA), se houver. `inProject` (W19) diz se o arquivo é de um dos jogos de
 * `projects` (`appliesToFile` de `project-marks.ts`); sem ele, o ajuste com `projects` não vale.
 */
export function slideParam(
  params: ProfileParams,
  chapter: ChapterId,
  index: number,
  inProject?: (projects: readonly string[]) => boolean,
): SlideParam | undefined {
  const sp = params.slides[chapter]?.[String(index)];
  // W19: o ajuste com `projects` só vale nesses jogos
  if (sp?.projects && !inProject?.(sp.projects)) return undefined;
  return sp;
}

/** Nome da variável de um campo de texto ActiveX (convenção do perfil; padrão `<capítulo>_<nome>`). */
export function textInputVariableName(params: ProfileParams, chapter: ChapterId, controlName: string): string {
  const safe = (s: string): string => s.replace(/[^A-Za-z0-9_]/g, '_');
  const name = params.textInputVariable.replace('{chapter}', safe(chapter)).replace('{name}', safe(controlName));
  return /^[A-Za-z_]/.test(name) ? name : `_${name}`;
}

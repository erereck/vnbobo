/**
 * Dados do roteiro normalizados (ROTEIRO.md §9, §10): `roteiro.json`, `elenco.json`, `catalogo.json` e `palco*.json`
 * com os PADRÕES do projeto mínimo. Um resolvedor de elenco só (compilador, regras e relatórios). Puro. Dono: F8.03a.
 */
import {
  isVariableName,
  slugify,
  type Color,
  type LayoutSlot,
  type PlayerSettings,
  type VariableDef,
} from '@vnbobo/format';
import { chapterPath, checkConfigKeys, contentWarningOf, saveableOf } from './config-keys.ts';
import { chapterPauseOf, playerSettingsOf, portraitFitOf, titleSceneOf, topPauseOf } from './screens-config.ts';
import {
  DEFAULT_ANIMS,
  DEFAULT_LAYERS,
  DEFAULT_SLOTS,
  LAYER_ROLES,
  SCREENPLAY_CONFIG,
  type LayerRole,
} from './constants.ts';
import type { ParsedScene } from './parse.ts';
import type {
  AnimPrimitiveConfig,
  ScreenplayCast,
  ScreenplayCatalog,
  ScreenplayCatalogEntry,
  ScreenplayConfig,
  ScreenplayDiagnostic,
  StageConfig,
  StageSlotConfig,
  TextStyleConfig,
} from './types.ts';

export interface NormalizedChapter {
  readonly id: string;
  readonly title: string;
  readonly lockedTitle?: string;
  readonly kind: 'story' | 'launcher';
  readonly generate: boolean;
  readonly unlockWhen?: string;
  readonly pause?: string;
  /** v0.6 (PE35): a `pause` veio da `pausa` do TOPO do `roteiro.json` (cena desconhecida = aviso, não erro). */
  readonly pauseInherited?: true;
  /** PE14: o `aoTerminar` declarado no capítulo (texto aparado; validado no `build`, que conhece os capítulos gerados). */
  readonly atEnd?: string;
  /** PE22: o aviso de conteúdo do capítulo (texto aparado) → `Chapter.contentWarning`. */
  readonly contentWarning?: string;
  /** ROTEIRO v0.7 (PE40): `capitulos[].gravar` → `Chapter.saveable` (ausente = a regra do formato). */
  readonly saveable?: boolean;
  /** Cenas (os `ParsedScene`), na ordem. */
  readonly scenes: readonly ParsedScene[];
}

export interface NormalizedConfig {
  readonly projectId: string;
  readonly title: string;
  readonly granularity: 'cena' | 'capitulo';
  readonly chapters: readonly NormalizedChapter[];
  readonly variables: readonly VariableDef[];
  readonly seen: Readonly<Record<string, string>>;
  readonly unlocks: Readonly<Record<string, string>>;
  readonly inventory: string;
  readonly options: readonly unknown[];
  readonly boxLimit?: number;
  /** `roteiro.json > inicio` (PE04): ID de capítulo ou de cena. */
  readonly start?: string;
  /** PE14: o `aoTerminar` do topo (padrão do projeto); ausente = `'titulo'` (o padrão da engine). */
  readonly atEnd: 'titulo' | 'proximo';
  /** v0.6 (PE27): `roteiro.json > titulo` — a cena cujo 1º slide é o título desenhado (`Project.titleSlide`). */
  readonly titleScene?: string;
  /** v0.6 (PE35): `roteiro.json > pausa` — a cena da pausa padrão dos capítulos story (já aplicada a eles). */
  readonly pause?: string;
  /** v0.6 (PE27): `roteiro.json > jogador` — os campos de `PlayerSettings` lidos (vazio = os de antes). */
  readonly player: Partial<PlayerSettings>;
}

const posix = (p: string): string => p.replace(/\\/g, '/').replace(/^\.\//, '');

/** Normaliza o `roteiro.json` (ou os padrões sem ele). */
export function normalizeConfig(
  config: ScreenplayConfig | undefined,
  scenes: readonly ParsedScene[],
  defaults: { readonly projectId?: string; readonly title?: string },
  diag: (d: ScreenplayDiagnostic) => void,
): NormalizedConfig {
  const byFile = new Map(scenes.map((s) => [posix(s.file), s]));
  const used = new Set<ParsedScene>();
  const chapters: NormalizedChapter[] = [];
  const at = { file: 'roteiro.json', line: 1, column: 1 };
  /** PE14: o `aoTerminar` lido (texto não vazio) ou nada — outro tipo = aviso. */
  const atEndOf = (v: unknown, where: string): { atEnd?: string } => {
    if (v === undefined || v === null) return {};
    if (typeof v === 'string' && v.trim()) return { atEnd: v.trim() };
    diag({
      severity: 'warning',
      code: 'roteiro.aoTerminar',
      message: `aoTerminar inválido (${where}): ${JSON.stringify(v)} — use "titulo", "proximo" ou o ID de um capítulo; ignorado`,
      at,
    });
    return {};
  };
  // PE22 (v0.5): chave desconhecida no roteiro.json = aviso com o caminho (antes: ignorada calada)
  checkConfigKeys(config, diag);
  // v0.6 (PE35): a pausa padrão dos capítulos story
  const topPause = topPauseOf(config?.pausa, diag);
  if (config?.capitulos?.length) {
    const ids = new Set<string>();
    for (const [index, c] of config.capitulos.entries()) {
      if (!c || typeof c.id !== 'string' || !/^[a-z0-9][a-z0-9_-]*$/.test(c.id)) {
        diag({
          severity: 'error',
          code: 'dados.capitulo',
          message: `capítulo com ID inválido: ${JSON.stringify(c?.id)}`,
          at,
        });
        continue;
      }
      if (ids.has(c.id))
        diag({ severity: 'error', code: 'dados.capitulo', message: `capítulo "${c.id}" repetido`, at });
      ids.add(c.id);
      const list: ParsedScene[] = [];
      for (const path of c.cenas ?? []) {
        const s = byFile.get(posix(path));
        if (!s) {
          // PE05 (F8.03a-fix): capítulo `gerar: false` fica fora da geração — a cena dele que não foi lida é só aviso
          diag({
            severity: c.gerar === false ? 'warning' : 'error',
            code: 'dados.cena',
            message: `capítulo ${c.id}: a cena "${path}" não foi lida (arquivo ausente ou com erro de sintaxe)${c.gerar === false ? ' — capítulo gerar: false, fora da geração' : ''}`,
            at,
          });
          continue;
        }
        if (used.has(s)) {
          diag({ severity: 'error', code: 'dados.cena', message: `a cena "${path}" aparece em mais de um lugar`, at });
          continue;
        }
        used.add(s);
        list.push(s);
      }
      chapters.push({
        id: c.id,
        title: c.titulo ?? c.id,
        ...(c.tituloBloqueado ? { lockedTitle: c.tituloBloqueado } : {}),
        kind: c.tipo === 'launcher' ? 'launcher' : 'story',
        generate: c.gerar !== false,
        ...(typeof c.unlockWhen === 'string' && c.unlockWhen.trim() ? { unlockWhen: c.unlockWhen } : {}),
        ...chapterPauseOf(c.pausa, c.tipo === 'launcher' ? 'launcher' : 'story', topPause),
        ...atEndOf(c.aoTerminar, `capítulo ${c.id}`),
        ...contentWarningOf(c.contentWarning, chapterPath(c, index), diag),
        ...saveableOf((c as { gravar?: unknown }).gravar, chapterPath(c, index), diag),
        scenes: list,
      });
    }
  } else {
    const list = [...scenes].sort((a, b) =>
      posix(a.file) < posix(b.file) ? -1 : posix(a.file) > posix(b.file) ? 1 : 0,
    );
    chapters.push({
      id: 'cap1',
      title: defaults.title ?? 'Capítulo 1',
      kind: 'story',
      generate: true,
      ...chapterPauseOf(undefined, 'story', topPause),
      scenes: list,
    });
    for (const s of list) used.add(s);
  }
  if (config?.capitulos?.length)
    for (const s of scenes)
      if (!used.has(s))
        diag({
          severity: 'warning',
          code: 'dados.cenaFora',
          message: `a cena ${s.id} (${s.file}) não está em nenhum capítulo do roteiro.json`,
          at: s.at,
        });
  const variables: VariableDef[] = [];
  for (const v of config?.variaveis ?? []) {
    if (!v || typeof v.name !== 'string' || !isVariableName(v.name)) {
      diag({
        severity: 'error',
        code: 'dados.variavel',
        message: `variável inválida no roteiro.json: ${JSON.stringify(v?.name)}`,
        at,
      });
      continue;
    }
    variables.push(v);
  }
  const limit = config?.convencoes?.['limiteCaixa'];
  const start = config?.inicio;
  if (start !== undefined && (typeof start !== 'string' || !start.trim()))
    diag({
      severity: 'warning',
      code: 'roteiro.inicio',
      message: `inicio inválido no roteiro.json: ${JSON.stringify(start)} (o ID de um capítulo ou de uma cena) — ignorado`,
      at,
    });
  // PE14: o padrão do projeto para o fim dos capítulos story (só `titulo`/`proximo`: um capítulo fixo para todos não
  // faz sentido — ele vai em cada capítulo)
  const topAtEnd = atEndOf(config?.aoTerminar, 'topo').atEnd;
  if (topAtEnd !== undefined && topAtEnd !== 'titulo' && topAtEnd !== 'proximo')
    diag({
      severity: 'warning',
      code: 'roteiro.aoTerminar',
      message: `aoTerminar "${topAtEnd}" no topo do roteiro.json: o padrão do projeto é "titulo" ou "proximo" (o ID de um capítulo vai no capítulo) — ignorado, fica "titulo"`,
      at,
    });
  // v0.6 (PE27): o título desenhado e as configurações do player
  const titleScene = titleSceneOf(config?.titulo, diag);
  const player = playerSettingsOf(config?.jogador, diag);
  const projectId = config?.projeto?.id ?? defaults.projectId ?? 'roteiro';
  return {
    projectId: /^[a-z0-9][a-z0-9_-]*$/.test(projectId) ? projectId : slugify(projectId),
    title: config?.projeto?.titulo ?? defaults.title ?? projectId,
    granularity: config?.granularidade === 'capitulo' ? 'capitulo' : 'cena',
    chapters,
    variables,
    seen: config?.marcarVistos ?? {},
    unlocks: config?.desbloqueios ?? {},
    inventory: config?.inventario ?? SCREENPLAY_CONFIG.inventory,
    options: config?.opcoes ?? [],
    ...(typeof limit === 'number' && limit > 0 ? { boxLimit: limit } : {}),
    ...(typeof start === 'string' && start.trim() ? { start: start.trim() } : {}),
    atEnd: topAtEnd === 'proximo' ? 'proximo' : 'titulo',
    ...(titleScene !== undefined ? { titleScene } : {}),
    ...(topPause !== undefined ? { pause: topPause } : {}),
    player,
  };
}

// ---------------------------------------------------------------------------------------------
// Palco
// ---------------------------------------------------------------------------------------------

export interface NormalizedStage {
  readonly w: number;
  readonly h: number;
  readonly slots: Readonly<Record<string, StageSlotConfig>>;
  /** Ordem das camadas (de baixo para cima), com as padrão que faltavam. */
  readonly layers: readonly string[];
  /** Papel → nome da camada. */
  readonly roleLayer: Readonly<Record<LayerRole, string>>;
  readonly layouts: Readonly<Record<string, unknown>>;
  readonly anims: Readonly<Record<string, readonly AnimPrimitiveConfig[]>>;
  readonly styles: Readonly<Record<string, TextStyleConfig>>;
  /** Chaves de topo desconhecidas (para a extensão). */
  readonly extra: Readonly<Record<string, unknown>>;
  /**
   * v0.4 (PE20): raio (pt) da borda suave dos bustos — `palco*.json > bustos > esfumar`. Ausente = sem efeito (os
   * bytes de antes).
   */
  readonly bustSoftEdge?: number;
  /**
   * v0.6 (PE29): o encaixe da vaga do retrato nos layouts `fala`/`pensamento` — `palco*.json > retrato`. Ausente =
   * sem vaga (os layouts de antes).
   */
  readonly portraitFit?: NonNullable<LayoutSlot['fit']>;
}

const STAGE_KEYS = new Set(['palco', 'vagas', 'camadas', 'layouts', 'anim', 'estilos', 'bustos', 'retrato', '_leia']);

/** Junta os `palco*.json` (chave repetida = erro) sobre os padrões. */
export function normalizeStage(
  files: readonly StageConfig[],
  diag: (d: ScreenplayDiagnostic) => void,
): NormalizedStage {
  const at = { file: 'palco.json', line: 1, column: 1 };
  let size: { w: number; h: number } | undefined;
  const slots: Record<string, StageSlotConfig> = {};
  const layouts: Record<string, unknown> = {};
  const anims: Record<string, readonly AnimPrimitiveConfig[]> = { ...DEFAULT_ANIMS };
  const styles: Record<string, TextStyleConfig> = {};
  const extra: Record<string, unknown> = {};
  let layers: string[] | undefined;
  let bustos: unknown;
  let retrato: unknown;
  const merge = <T>(
    target: Record<string, T>,
    src: Readonly<Record<string, T>> | undefined,
    what: string,
    defaults: object = {},
  ): void => {
    for (const [k, v] of Object.entries(src ?? {})) {
      if (Object.hasOwn(target, k) && !Object.hasOwn(defaults, k))
        diag({ severity: 'error', code: 'dados.palco', message: `${what} "${k}" repetido entre os palco*.json`, at });
      target[k] = v;
    }
  };
  const animDefaults = { ...DEFAULT_ANIMS };
  for (const f of files) {
    if (f.palco) {
      if (size)
        diag({
          severity: 'error',
          code: 'dados.palco',
          message: '"palco" (tamanho) repetido entre os palco*.json',
          at,
        });
      if (!(f.palco.w > 0 && f.palco.h > 0))
        diag({ severity: 'error', code: 'dados.palco', message: 'tamanho do palco inválido', at });
      else size = { w: f.palco.w, h: f.palco.h };
    }
    merge(slots, f.vagas, 'vaga');
    merge(layouts, f.layouts, 'layout');
    merge(anims, f.anim, 'animação', animDefaults);
    merge(styles, f.estilos, 'estilo');
    if (f['bustos'] !== undefined) {
      if (bustos !== undefined)
        diag({ severity: 'error', code: 'dados.palco', message: '"bustos" repetido entre os palco*.json', at });
      bustos = f['bustos'];
    }
    if (f['retrato'] !== undefined) {
      if (retrato !== undefined)
        diag({ severity: 'error', code: 'dados.palco', message: '"retrato" repetido entre os palco*.json', at });
      retrato = f['retrato'];
    }
    if (f.camadas) {
      if (layers)
        diag({ severity: 'error', code: 'dados.palco', message: '"camadas" repetido entre os palco*.json', at });
      layers = [...f.camadas];
    }
    for (const [k, v] of Object.entries(f))
      if (!STAGE_KEYS.has(k)) {
        if (Object.hasOwn(extra, k))
          diag({ severity: 'error', code: 'dados.palco', message: `chave "${k}" repetida entre os palco*.json`, at });
        extra[k] = v;
      }
  }
  for (const [name, s] of Object.entries(slots))
    if (!(Number.isFinite(s.x) && Number.isFinite(s.olhos) && s.alturaUtil > 0))
      diag({
        severity: 'error',
        code: 'dados.palco',
        message: `vaga "${name}" precisa de x, olhos e alturaUtil > 0`,
        at,
      });
  const w = size?.w ?? SCREENPLAY_CONFIG.stage.w;
  const h = size?.h ?? SCREENPLAY_CONFIG.stage.h;
  const sx = w / SCREENPLAY_CONFIG.stage.w;
  const sy = h / SCREENPLAY_CONFIG.stage.h;
  const finalSlots: Record<string, StageSlotConfig> = {};
  if (Object.keys(slots).length === 0)
    for (const [k, s] of Object.entries(DEFAULT_SLOTS))
      finalSlots[k] = { x: s.x * sx, olhos: s.olhos * sy, alturaUtil: s.alturaUtil * sy };
  else Object.assign(finalSlots, slots);
  // camadas: as padrão que faltam entram logo depois da padrão anterior presente
  const order = [...(layers ?? DEFAULT_LAYERS)];
  for (let k = 0; k < DEFAULT_LAYERS.length; k++) {
    const name = DEFAULT_LAYERS[k] as string;
    if (order.includes(name)) continue;
    let pos = 0;
    for (let j = k - 1; j >= 0; j--) {
      const idx = order.indexOf(DEFAULT_LAYERS[j] as string);
      if (idx >= 0) {
        pos = idx + 1;
        break;
      }
    }
    order.splice(pos, 0, name);
  }
  const roleLayer = { ...LAYER_ROLES };
  const bustSoftEdge =
    bustos === undefined
      ? undefined
      : bustSoftEdgeOf(bustos, h, (m) => diag({ severity: 'warning', code: 'dados.palco', message: m, at }));
  const portraitFit = portraitFitOf(retrato, (m) => diag({ severity: 'warning', code: 'dados.palco', message: m, at }));
  return {
    w,
    h,
    slots: finalSlots,
    layers: order,
    roleLayer,
    layouts,
    anims,
    styles,
    extra,
    ...(bustSoftEdge !== undefined ? { bustSoftEdge } : {}),
    ...(portraitFit !== undefined ? { portraitFit } : {}),
  };
}

/**
 * `bustos: { esfumar: <pt> | true | false | 0 }` (v0.4, PE20) → o raio da borda suave (pt); `false`/`0` = desligado; `true` = o padrão
 * (`SCREENPLAY_CONFIG.bustSoftEdge`, na escala da altura do palco). Inválido = aviso e sem efeito.
 */
function bustSoftEdgeOf(raw: unknown, stageH: number, warn: (message: string) => void): number | undefined {
  const v = raw && typeof raw === 'object' && !Array.isArray(raw) ? (raw as { esfumar?: unknown }).esfumar : undefined;
  if (v === false || v === 0 || (raw && typeof raw === 'object' && !Array.isArray(raw) && v === undefined))
    return undefined;
  if (v === true) return Math.round(SCREENPLAY_CONFIG.bustSoftEdge * (stageH / SCREENPLAY_CONFIG.stage.h) * 1e6) / 1e6;
  if (typeof v === 'number' && Number.isFinite(v) && v > 0 && v <= stageH / 2) return v;
  warn('"bustos" inválido: use { "esfumar": <pt> } ou { "esfumar": true } — sem efeito');
  return undefined;
}

// ---------------------------------------------------------------------------------------------
// Elenco (um resolvedor só)
// ---------------------------------------------------------------------------------------------

export interface CastCharacter {
  readonly code: string;
  /** ID do personagem no projeto (`Character.id`). */
  readonly id: string;
  readonly name: string;
  readonly color: Color;
  readonly side?: 'left' | 'right';
  readonly defaultArc?: string;
  /** chave (`arco/expr`, `arco`, `expr`) → alias. */
  readonly sprites: Readonly<Record<string, string>>;
  readonly icon?: string;
  /** Família de apoio (modelo de grupo). */
  readonly family?: string;
  /** `estatura` do `elenco.json` (pt somados à linha dos olhos da vaga; F8.03a-fix, PE08). */
  readonly stature?: number;
  /** Sem `elenco.json`: as expressões vêm dos aliases `<código>_<expr>` do catálogo. */
  readonly implicit: boolean;
}

export interface CastResolver {
  character(code: string): CastCharacter | undefined;
  /** Imagem (alias) da expressão `[arco/]nome` com o arco corrente; `null` = não achou. */
  sprite(code: string, expr: string, currentArc?: string): { alias: string; key: string; arc?: string } | null;
  /** Família e modelo de grupo de uma pessoa (para as regras: "a mesma pessoa duas vezes"). */
  familyOf(code: string): { readonly family: string; readonly model?: string } | undefined;
  readonly codes: readonly string[];
}

const PALETTE: readonly Color[] = [
  '#D2486C',
  '#2F6FDB',
  '#2E9E6A',
  '#C77D1A',
  '#8A4FD3',
  '#1F9BB0',
  '#B5446E',
  '#5C7A29',
];

const sideOf = (s: string | undefined): 'left' | 'right' | undefined =>
  s === 'left' || s === 'esquerda' ? 'left' : s === 'right' || s === 'direita' ? 'right' : undefined;

/** Resolvedor de elenco: `elenco.json` ou, sem ele, um personagem por código com os aliases `<código>_<expr>`. */
export function createCastResolver(
  cast: ScreenplayCast | undefined,
  catalog: CatalogAccess,
  codesInUse: readonly string[],
): CastResolver {
  const chars = new Map<string, CastCharacter>();
  const families = new Map<string, { family: string; model?: string }>();
  for (const [fam, f] of Object.entries(cast?.familias ?? {}))
    for (const code of f.individuos ?? [])
      families.set(code, { family: fam, ...(f.modelo ? { model: f.modelo } : {}) });
  const declared = cast?.personagens ?? {};
  const all = [...new Set([...Object.keys(declared), ...codesInUse])].sort();
  all.forEach((code, k) => {
    const d = declared[code];
    const fam = families.get(code);
    if (d) {
      const side = sideOf(d.lado);
      chars.set(code, {
        code,
        id: code.toLowerCase(),
        name: d.nome ?? code,
        color:
          typeof d.cor === 'string' && /^#[0-9A-Fa-f]{6}([0-9A-Fa-f]{2})?$/.test(d.cor)
            ? d.cor.toUpperCase()
            : (PALETTE[k % PALETTE.length] as Color),
        ...(side ? { side } : {}),
        ...(d.arcoPadrao ? { defaultArc: d.arcoPadrao } : {}),
        sprites: { ...(d.sprites ?? {}) },
        ...(d.icone ? { icon: d.icone } : {}),
        ...(fam ? { family: fam.family } : {}),
        ...(typeof d.estatura === 'number' && Number.isFinite(d.estatura) && d.estatura !== 0
          ? { stature: d.estatura }
          : {}),
        implicit: false,
      });
    } else {
      const prefix = `${code.toLowerCase()}_`;
      const sprites: Record<string, string> = {};
      for (const alias of catalog.aliases()) if (alias.startsWith(prefix)) sprites[alias.slice(prefix.length)] = alias;
      if (catalog.has(code.toLowerCase())) sprites[''] = code.toLowerCase();
      chars.set(code, {
        code,
        id: code.toLowerCase(),
        name: code,
        color: PALETTE[k % PALETTE.length] as Color,
        sprites,
        ...(fam ? { family: fam.family } : {}),
        implicit: true,
      });
    }
  });
  const arcsOf = (c: CastCharacter): string[] =>
    [
      ...new Set(
        Object.keys(c.sprites)
          .filter((k) => k.includes('/'))
          .map((k) => k.slice(0, k.lastIndexOf('/'))),
      ),
    ].sort();
  return {
    codes: [...chars.keys()],
    character: (code) => chars.get(code),
    familyOf: (code) => families.get(code),
    sprite(code, expr, currentArc) {
      const c = chars.get(code);
      if (!c) return null;
      if (c.implicit) {
        const key = expr.replace(/\//g, '_');
        const alias = c.sprites[key];
        if (alias) return { alias, key };
        if (catalog.has(expr)) return { alias: expr, key: expr };
        return null;
      }
      const slash = expr.lastIndexOf('/');
      if (slash >= 0) {
        const key = expr;
        const alias = c.sprites[key];
        if (alias) return { alias, key, arc: expr.slice(0, slash) };
        return null;
      }
      const arcs = arcsOf(c);
      const tryArcs = [currentArc, c.defaultArc, arcs.length === 1 ? arcs[0] : undefined, 'BASE'].filter(
        (a): a is string => !!a,
      );
      for (const arc of tryArcs) {
        const key = `${arc}/${expr}`;
        if (c.sprites[key]) return { alias: c.sprites[key], key, arc };
      }
      if (c.sprites[expr]) return { alias: c.sprites[expr], key: expr };
      // o nome é o alias inteiro da imagem
      for (const [key, alias] of Object.entries(c.sprites)) if (alias === expr) return { alias, key };
      if (catalog.has(expr)) return { alias: expr, key: expr };
      return null;
    },
  };
}

// ---------------------------------------------------------------------------------------------
// Catálogo
// ---------------------------------------------------------------------------------------------

/** Chaves que o catálogo conhece (o resto, de texto, vale como etiqueta). */
export const CATALOG_KEYS = new Set([
  'arquivo',
  'sha256',
  'largura',
  'altura',
  'alfa',
  'bytes',
  'arteUtil',
  'olhos',
  'ancoras',
  'regioes',
  'etiquetas',
  'ausente',
]);

export interface CatalogImage {
  readonly alias: string;
  readonly entry: ScreenplayCatalogEntry;
  readonly file?: string;
  readonly sha256?: string;
  readonly w: number;
  readonly h: number;
  readonly hasAlpha: boolean;
  /** Caixa da arte útil (px). */
  readonly art: { readonly x: number; readonly y: number; readonly w: number; readonly h: number };
  /** Linha dos olhos (px do topo da imagem), calibrada ou a padrão. */
  readonly eyes: number;
  readonly eyesCalibrated: boolean;
  readonly anchors: Readonly<Record<string, { readonly x: number; readonly y: number }>>;
  readonly regions: Readonly<
    Record<string, { readonly x: number; readonly y: number; readonly w: number; readonly h: number }>
  >;
  /** Etiquetas (as de `etiquetas` + chaves de texto desconhecidas). */
  readonly tags: Readonly<Record<string, string>>;
  readonly kind: 'image' | 'audio';
  readonly ext: string;
}

export interface CatalogAccess {
  has(alias: string): boolean;
  get(alias: string): CatalogImage | undefined;
  aliases(): readonly string[];
}

const AUDIO_EXT = new Set(['mp3', 'ogg', 'wav', 'm4a', 'oga', 'opus']);

function rectOf(v: unknown): { x: number; y: number; w: number; h: number } | undefined {
  if (Array.isArray(v) && v.length === 4 && v.every((n) => typeof n === 'number' && Number.isFinite(n)))
    return { x: v[0] as number, y: v[1] as number, w: v[2] as number, h: v[3] as number };
  if (v && typeof v === 'object' && !Array.isArray(v)) {
    const r = v as Record<string, unknown>;
    if ([r['x'], r['y'], r['w'], r['h']].every((n) => typeof n === 'number'))
      return r as unknown as { x: number; y: number; w: number; h: number };
  }
  return undefined;
}

/** Acesso ao catálogo, com a calibração padrão (ROTEIRO.md §10). */
export function catalogAccess(catalog: ScreenplayCatalog | undefined): CatalogAccess {
  const images = (catalog?.imagens ?? {}) as Readonly<Record<string, ScreenplayCatalogEntry>>;
  const cache = new Map<string, CatalogImage>();
  const get = (alias: string): CatalogImage | undefined => {
    const hit = cache.get(alias);
    if (hit) return hit;
    const e = images[alias];
    if (!e || typeof e !== 'object' || e.ausente === true) return undefined;
    const w = typeof e.largura === 'number' && e.largura > 0 ? e.largura : 1;
    const h = typeof e.altura === 'number' && e.altura > 0 ? e.altura : 1;
    const art = rectOf(e.arteUtil) ?? { x: 0, y: 0, w, h };
    const eyesRaw = Array.isArray(e.olhos) ? (e.olhos[1] as number | undefined) : e.olhos;
    const eyesCalibrated = typeof eyesRaw === 'number' && Number.isFinite(eyesRaw);
    const anchors: Record<string, { x: number; y: number }> = {};
    for (const [k, v] of Object.entries(e.ancoras ?? {}))
      if (Array.isArray(v) && v.length >= 2) anchors[k] = { x: v[0] as number, y: v[1] as number };
    const regions: Record<string, { x: number; y: number; w: number; h: number }> = {};
    for (const [k, v] of Object.entries(e.regioes ?? {})) {
      const r = rectOf(v);
      if (r) regions[k] = r;
    }
    const tags: Record<string, string> = {};
    for (const [k, v] of Object.entries(e)) if (!CATALOG_KEYS.has(k) && typeof v === 'string') tags[k] = v;
    for (const [k, v] of Object.entries(e.etiquetas ?? {})) if (typeof v === 'string') tags[k] = v;
    const ext =
      (typeof e.arquivo === 'string' ? /\.([A-Za-z0-9]+)$/.exec(e.arquivo)?.[1] : undefined)?.toLowerCase() ?? 'png';
    const img: CatalogImage = {
      alias,
      entry: e,
      ...(typeof e.arquivo === 'string' ? { file: e.arquivo } : {}),
      ...(typeof e.sha256 === 'string' ? { sha256: e.sha256.toLowerCase() } : {}),
      w,
      h,
      hasAlpha: e.alfa === true,
      art,
      eyes: eyesCalibrated ? (eyesRaw as number) : art.y + art.h * SCREENPLAY_CONFIG.eyeLineFraction,
      eyesCalibrated,
      anchors,
      regions,
      tags,
      kind: AUDIO_EXT.has(ext) ? 'audio' : 'image',
      ext: ext === 'jpeg' ? 'jpg' : ext,
    };
    cache.set(alias, img);
    return img;
  };
  return {
    has: (alias) => get(alias) !== undefined,
    get,
    aliases: () =>
      Object.keys(images)
        .filter((a) => get(a) !== undefined)
        .sort(),
  };
}

/** Papel de camada → nome efetivo. */
export function layerOf(stage: NormalizedStage, role: LayerRole): string {
  return stage.roleLayer[role];
}

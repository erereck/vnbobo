/**
 * Comandos de PERSONAGENS da F5 (dono: V04 — docs/PLANO_F5.md, V04; FORMATO §5.3.2 e §5.3.4; EDITOR §12.3).
 * Os básicos (nome, cor, ordem, excluir sem falas) continuam em `project.ts` e o ícone em `speech.ts`
 * (`setCharacterIcon`, que leva as imagens da Fala v0 junto); aqui:
 *
 * - **Imagens por arco e expressão** (`Character.sprites`, chave `"<arco>/<expressão>"`, `"<arco>"` ou
 *   `"<expressão>"`): a GRADE arco × expressão (`imageGrid`), importar várias de uma vez
 *   (`arco_expressão.png` → `arco/expressão` — `keyFromFileName`), usar uma imagem que JÁ está no projeto
 *   (`setCharacterImages` sem `entries`), renomear um arco/uma expressão (`renameCharacterImages`, que
 *   acompanha as falas que a citam);
 * - **lado padrão** (`Character.side`, `setCharacterSide`);
 * - **falante, expressão e lado de falas** (`assignSpeaker`, `setLineExpression`, `setLineSide`): numa fala
 *   da F5 só `line.speaker`/`expression`/`side` mudam — nome, cor, retrato e lado vêm do personagem pelo
 *   RESOLVEDOR (`resolveSlide`); numa fala da Fala v0 (sem `line`) o Falante de sempre (`setSpeaker`, E15);
 * - **Pose ▾** (`setPose`): a imagem de um sprite do palco que é de um personagem troca por outra dele
 *   (`patchObject` → `overrides.image` com o ALCANCE do seletor num vinculado — V02); na VAGA de retrato do
 *   layout, a pose é a EXPRESSÃO da fala (`line.expression` — o resolvedor escolhe a imagem);
 * - **excluir com falas** (`deleteCharacterWithLines`): reatribuir a outro ou virar narração, na MESMA
 *   entrada (sem isso a integridade avisaria `speaker.missing`);
 * - **criar a partir da fala** (`createCharacterFromLine`): nome da etiqueta, cor do contorno, imagem do
 *   retrato — imagens que JÁ estão no projeto (0 arquivo importado);
 * - **Atualizar falas já escritas** (`refreshSpokenLines`): na Fala v0 a etiqueta guarda o NOME escrito, então
 *   renomear/recolorir não muda as falas antigas (achado do E14) — este comando aplica o Falante de novo nas
 *   falas do personagem (achadas pelo nome de agora ou de antes; pela cor só quando a etiqueta não tem nome).
 *   Falas da F5 acompanham sozinhas.
 *
 * Textos de interface (avisos, recusas) sem "Fala v0" (nome de documento): "falas sem layout de jogo".
 *
 * Nada de campo novo da F5 num projeto que não usa a F5 (FORMATO §5.3.7): as falas só mudam onde `line`
 * já existe; personagens são do `project.json` (aceitos desde a F0). PURO (`src/doc/`).
 */
import type { Draft } from 'immer';
import {
  isAssetId,
  worldBounds,
  type AssetEntry,
  type AssetId,
  type Character,
  type CharacterId,
  type Color,
  type DialogueLine,
  type ObjectId,
  type Slide,
  type SlideId,
  type TextBody,
} from '@vnbobo/format';
import { baseDoc, CommandError, defineCommand, requireLoaded, type ContractSamples } from '../command.ts';
import { isFullyLoaded, orderedSlideIds, placeOf, type EditorDoc } from '../model.ts';
import {
  chainOf,
  layoutOfSlide,
  objectLink,
  patchObject,
  placeOfObject,
  readObject,
  resolvedOf,
  viewSlide,
  walkObjects,
  type ObjectPatch,
  type ReadonlyObject,
} from '../slide-view.ts';
import { ensureAsset } from './assets.ts';
import { usesF5 } from './link.ts';
import { addCharacter } from './project.ts';
import { setCharacterIcon, setSpeaker, speechPartsOf, type SpeechParts } from './speech.ts';

type DraftDoc = Draft<EditorDoc>;

// ---------------------------------------------------------------------------
// Chaves das imagens (arco × expressão)
// ---------------------------------------------------------------------------

/** Separador do arco na chave (`"ep2/bravo"`). */
export const ARC_SEPARATOR = '/';
/** Separador no NOME DO ARQUIVO (`ep2_bravo.png`). */
export const FILE_ARC_SEPARATOR = '_';
/** Nomes de arquivo que querem dizer "a imagem padrão" (o ícone). */
const DEFAULT_NAMES: ReadonlySet<string> = new Set(['padrao', 'icone', 'icon', 'default', 'retrato', 'portrait']);

/**
 * Parte de chave normalizada: sem espaços nas pontas, minúsculas, espaços internos viram `-` e a barra
 * (o separador do arco) também — `"Muito Bravo"` → `"muito-bravo"`. Acentos ficam (são do nome).
 */
export function normalizeKeyPart(s: string): string {
  return s
    .normalize('NFC')
    .trim()
    .toLowerCase()
    .replace(/[\s/\\]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

/** Chave normalizada (`"Ep2 / Bravo"` → `"ep2/bravo"`); `null` = inválida (parte vazia). */
export function normalizeImageKey(key: string): string | null {
  const parts = key.split(ARC_SEPARATOR).map(normalizeKeyPart);
  if (!parts.length || parts.some((p) => !p)) return null;
  // mais de um "/" = o arco é tudo antes do último (como `characterImage`)
  if (parts.length > 2) return `${parts.slice(0, -1).join('-')}${ARC_SEPARATOR}${parts[parts.length - 1]}`;
  return parts.join(ARC_SEPARATOR);
}

/** Chave da célula (arco, expressão) da grade; `null` = a imagem PADRÃO (o ícone). */
export function gridKey(arc: string | null, expression: string | null): string | null {
  if (arc && expression) return `${arc}${ARC_SEPARATOR}${expression}`;
  return arc ?? expression ?? null;
}

/**
 * Arco e expressão de uma chave. Sem `/`, a chave é o PADRÃO de um arco se esse arco existe (`arcs`), senão
 * uma expressão sem arco (`characterImage` usa as duas leituras: `"ep2"` vale para `ep2/<qualquer>` que
 * falte, `"feliz"` vale para a expressão `feliz`).
 */
export function splitImageKey(
  key: string,
  arcs: ReadonlySet<string>,
): { arc: string | null; expression: string | null } {
  const i = key.lastIndexOf(ARC_SEPARATOR);
  if (i > 0) return { arc: key.slice(0, i), expression: key.slice(i + 1) };
  return arcs.has(key) ? { arc: key, expression: null } : { arc: null, expression: key };
}

const COLLATOR = new Intl.Collator('pt-BR', { numeric: true, sensitivity: 'base' });
const sorted = (xs: Iterable<string>): string[] => [...new Set(xs)].sort(COLLATOR.compare);

/** A grade arco × expressão de um personagem. */
export interface ImageGrid {
  /** Arcos (linhas), na ordem natural (`ato2` antes de `ato10`). */
  readonly arcs: readonly string[];
  /** Expressões (colunas). */
  readonly expressions: readonly string[];
  /** A imagem da célula (`null, null` = o ícone). */
  cell(arc: string | null, expression: string | null): AssetId | undefined;
  /** Quantas imagens (sem o ícone). */
  readonly count: number;
}

/** A grade das imagens de `c`, com linhas/colunas a mais ainda VAZIAS (as que a pessoa acabou de criar). */
export function imageGrid(
  c: Pick<Character, 'icon' | 'sprites'>,
  extra: { arcs?: readonly string[]; expressions?: readonly string[] } = {},
): ImageGrid {
  const sprites = c.sprites ?? {};
  const keys = Object.keys(sprites);
  const arcs = new Set<string>(extra.arcs ?? []);
  for (const k of keys) {
    const i = k.lastIndexOf(ARC_SEPARATOR);
    if (i > 0) arcs.add(k.slice(0, i));
  }
  const expressions = new Set<string>(extra.expressions ?? []);
  for (const k of keys) {
    const { expression } = splitImageKey(k, arcs);
    if (expression) expressions.add(expression);
  }
  return {
    arcs: sorted(arcs),
    expressions: sorted(expressions),
    cell: (arc, expression) => {
      const key = gridKey(arc, expression);
      return key === null ? c.icon : sprites[key];
    },
    count: keys.length,
  };
}

/** Uma imagem do personagem (`key: null` = o ícone/padrão). */
export interface CharacterImage {
  readonly key: string | null;
  readonly asset: AssetId;
  readonly arc: string | null;
  readonly expression: string | null;
}

/** Todas as imagens de `c`: o ícone primeiro, depois por arco (sem arco antes) e expressão. */
export function characterImages(c: Pick<Character, 'icon' | 'sprites'>): CharacterImage[] {
  const grid = imageGrid(c);
  const arcSet = new Set(grid.arcs);
  const out: CharacterImage[] = c.icon ? [{ key: null, asset: c.icon, arc: null, expression: null }] : [];
  const rows: (string | null)[] = [null, ...grid.arcs];
  const cols: (string | null)[] = [null, ...grid.expressions];
  for (const arc of rows) {
    for (const expression of cols) {
      const key = gridKey(arc, expression);
      if (key === null) continue;
      const asset = c.sprites?.[key];
      if (asset) out.push({ key, asset, ...splitImageKey(key, arcSet) });
    }
  }
  return out;
}

/** Até quantas imagens a faixa da Pose/Expressão mostra TODAS (acima disso: o arco atual + um por arco). */
export const QUICK_ALL_MAX = 16;

/**
 * As imagens da FAIXA da Pose/Expressão (um clique troca). Até `QUICK_ALL_MAX`, todas — um personagem 3 arcos × 4
 * expressões troca para QUALQUER imagem com um clique. Acima disso: o padrão, as expressões sem arco, as do
 * arco ATUAL e, de cada outro arco, o padrão dele (ou a 1ª imagem, se o arco não tem padrão) — um clique muda de
 * arco e a faixa passa a mostrar as dele. A ordem é a de `characterImages`.
 */
export function quickImageKeys(
  c: Pick<Character, 'icon' | 'sprites'>,
  current: readonly (string | null)[],
  max = QUICK_ALL_MAX,
): (string | null)[] {
  const images = characterImages(c);
  if (images.length <= max) return images.map((i) => i.key);
  const now = images.find((i) => current.includes(i.key));
  const arc = now && now.key !== null ? now.arc : null;
  const others = new Set<string>();
  const out: (string | null)[] = [];
  for (const i of images) {
    if (i.key === null || i.arc === null || i.arc === arc) out.push(i.key);
    else if (!others.has(i.arc)) {
      others.add(i.arc);
      out.push(i.key);
    }
  }
  return out;
}

/** Nome curto de uma imagem do personagem ("Padrão", "feliz", "ep2 · bravo", "ep2 (padrão do arco)"). */
export function imageLabel(img: Pick<CharacterImage, 'key' | 'arc' | 'expression'>): string {
  if (img.key === null) return 'Padrão';
  if (img.arc && img.expression) return `${img.arc} · ${img.expression}`;
  if (img.arc) return `${img.arc} (padrão do arco)`;
  return img.expression ?? img.key;
}

/** Normaliza um nome para comparar (sem acento, sem caixa, sem espaço sobrando). */
export function nameKey(s: string): string {
  return s
    .normalize('NFD')
    .replace(/\p{M}+/gu, '')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
}

/**
 * Chave de uma imagem pelo NOME DO ARQUIVO (importar várias de uma vez): `ep2_bravo.png` → `ep2/bravo`,
 * `ato_1_feliz.png` → `ato_1/feliz` (o arco é tudo antes do ÚLTIMO `_`), `feliz.png` → `feliz`. Um prefixo
 * com o nome ou o ID do personagem sai (`ana_ep2_bravo.png` → `ep2/bravo`). `null` = a imagem PADRÃO (o
 * nome do personagem sozinho, `padrao`, `icone`, `default`…).
 */
export function keyFromFileName(file: string, c?: Pick<Character, 'id' | 'name'>): string | null {
  const base = file.split(/[\\/]/).pop() ?? file;
  let stem = base.replace(/\.[^.]+$/, '').trim();
  const plain = nameKey(stem).replace(/[\s-]+/g, '');
  const own = c ? [nameKey(c.name).replace(/[\s-]+/g, ''), c.id.replace(/-/g, '')] : [];
  if (DEFAULT_NAMES.has(plain) || own.includes(plain)) return null;
  if (c) {
    for (const prefix of [c.name, c.id]) {
      const n = prefix.length;
      if (stem.length > n + 1 && nameKey(stem.slice(0, n)) === nameKey(prefix) && /[_\s-]/.test(stem[n] ?? '')) {
        stem = stem.slice(n + 1);
        break;
      }
    }
  }
  const i = stem.lastIndexOf(FILE_ARC_SEPARATOR);
  if (i > 0 && i < stem.length - 1) {
    const arc = normalizeKeyPart(stem.slice(0, i));
    const expression = normalizeKeyPart(stem.slice(i + 1));
    if (arc && expression) return `${arc}${ARC_SEPARATOR}${expression}`;
  }
  const key = normalizeKeyPart(stem);
  return key || null;
}

/** Personagens que têm `asset` entre as imagens (ícone ou `sprites`). */
export function charactersOfAsset(characters: readonly Character[], asset: AssetId): Character[] {
  return characters.filter((c) => c.icon === asset || Object.values(c.sprites ?? {}).includes(asset));
}

/** Chaves de `c` cuja imagem é `asset` (`null` = o ícone). */
export function keysOfAsset(c: Pick<Character, 'icon' | 'sprites'>, asset: AssetId | undefined): (string | null)[] {
  if (!asset) return [];
  const out: (string | null)[] = c.icon === asset ? [null] : [];
  for (const [k, a] of Object.entries(c.sprites ?? {})) if (a === asset) out.push(k);
  return out;
}

// ---------------------------------------------------------------------------
// Falas de um personagem
// ---------------------------------------------------------------------------

/** Slides CARREGADOS, na ordem da faixa, cuja fala da F5 é de `id` (`line.speaker`). */
export function linesOf(doc: EditorDoc, id: CharacterId): SlideId[] {
  const out: SlideId[] = [];
  for (const s of orderedSlideIds(doc.project)) if (doc.slides[s]?.line?.speaker === id) out.push(s);
  return out;
}

const rgb = (c: string | undefined | null): string | null => (c ? c.slice(0, 7).toUpperCase() : null);

function plainOf(body: Readonly<TextBody> | undefined): string {
  return (body?.paragraphs ?? []).map((p) => p.runs.map((r) => r.text).join('')).join('\n');
}

/** O slide é uma fala da F5 (tem `line`, ou a cadeia tem layout — as vagas são do resolvedor)? */
function isF5Line(doc: EditorDoc, slide: SlideId): boolean {
  const raw = doc.slides[slide];
  if (!raw) return false;
  if (raw.line) return true;
  return raw.inherits !== undefined || raw.layout !== undefined
    ? (resolvedOf(doc, slide)?.layout ?? null) !== null
    : false;
}

/** Nome escrito na etiqueta e cores do kit da Fala v0 de um slide. */
interface KitLook {
  readonly name: string | null;
  readonly colors: ReadonlySet<string>;
}

function kitLook(doc: EditorDoc, slide: SlideId, parts: SpeechParts): KitLook {
  let name: string | null = null;
  const colors = new Set<string>();
  for (const id of parts.speaker) {
    const o = readObject(doc, slide, id);
    if (o?.kind !== 'shape') continue;
    const t = plainOf(o.text as TextBody | undefined).trim();
    if (t && name === null) name = t;
    if (o.fill.type === 'solid') colors.add(rgb(o.fill.color) as string);
  }
  for (const id of parts.dialogue) {
    const o = readObject(doc, slide, id);
    if (o?.kind === 'shape' && o.line?.fill.type === 'solid') colors.add(rgb(o.line.fill.color) as string);
  }
  return { name, colors };
}

/** Nome e cor de ANTES (renomear/recolorir) para achar as falas da Fala v0 que ainda os mostram. */
export interface PreviousLook {
  readonly name?: string;
  readonly color?: string;
}

/**
 * Slides da FALA v0 (sem `line` nem layout na cadeia) em que `id` fala, só os carregados, na ordem da faixa:
 *
 * - etiqueta COM nome: entra só se o nome é o dele — o de agora ou o de ANTES (`from`). Qualquer outro nome
 *   fica de fora, seja de outro personagem, de um falante que ainda não virou personagem ou o "???" do nome
 *   escondido. A cor nunca decide aqui: dois falantes podem ter a mesma cor (o cinza de vários figurantes);
 * - etiqueta VAZIA: fica de fora (de quem é? narração, nome escondido… "Atualizar" escreveria um nome nela);
 * - kit SEM etiqueta (só a caixa e o ▶): entra pela cor dele (de agora ou de antes) no contorno da caixa — é o
 *   único jeito de achar a fala, e o Falante ali só mexe nas cores e no ícone.
 */
export function v0LinesOf(doc: EditorDoc, id: CharacterId, from: PreviousLook = {}): SlideId[] {
  const c = doc.project.characters.find((x) => x.id === id);
  if (!c) return [];
  const mine = new Set([nameKey(c.name), ...(from.name ? [nameKey(from.name)] : [])].filter(Boolean));
  const colors = new Set([rgb(c.color), rgb(from.color)].filter((x): x is string => !!x));
  const out: SlideId[] = [];
  for (const slide of orderedSlideIds(doc.project)) {
    if (!doc.slides[slide] || isF5Line(doc, slide)) continue;
    const parts = speechPartsOf(doc, slide);
    if (!parts.dialogue.length && !parts.speaker.length) continue;
    const look = kitLook(doc, slide, parts);
    const key = look.name ? nameKey(look.name) : '';
    if (key) {
      if (mine.has(key)) out.push(slide);
      continue;
    }
    if (parts.speaker.length) continue;
    if ([...look.colors].some((x) => colors.has(x))) out.push(slide);
  }
  return out;
}

/** A fala da Fala v0 já mostra o personagem como o Falante deixaria (nome e cores)? */
function v0Current(doc: EditorDoc, slide: SlideId, c: Character): boolean {
  const parts = speechPartsOf(doc, slide);
  const look = kitLook(doc, slide, parts);
  if (parts.speaker.length && look.name !== c.name) return false;
  const want = rgb(c.color);
  if (!want) return true;
  for (const id of parts.speaker) {
    const o = readObject(doc, slide, id);
    if (o?.kind === 'shape' && o.fill.type === 'solid' && rgb(o.fill.color) !== want) return false;
  }
  for (const id of parts.dialogue) {
    const o = readObject(doc, slide, id);
    if (o?.kind === 'shape' && o.line?.fill.type === 'solid' && rgb(o.line.fill.color) !== want) return false;
  }
  for (const id of parts.advance) {
    const o = readObject(doc, slide, id);
    if (o?.kind === 'shape' && o.fill.type === 'solid' && rgb(o.fill.color) !== want) return false;
  }
  return true;
}

// ---------------------------------------------------------------------------
// Ajudantes dos comandos
// ---------------------------------------------------------------------------

function findCharacter(draft: DraftDoc, id: CharacterId): Draft<Character> {
  const c = draft.project.characters.find((x) => x.id === id);
  if (!c) throw new CommandError(`O personagem ${id} não existe.`);
  return c;
}

function requireImage(draft: DraftDoc, id: AssetId, what: string): void {
  const a = draft.project.assets[id];
  if (!isAssetId(id) || !a) throw new CommandError(`${what}: a imagem ${id} não está no projeto.`);
  if (a.kind !== 'image') throw new CommandError(`${what}: escolha uma imagem.`);
}

/** Slides de um comando de fala: os pedidos ou os selecionados (o ativo se não houver seleção). */
function targetSlides(
  args: { slides?: readonly SlideId[] },
  selection: { slide: SlideId | null; slides: readonly SlideId[] },
): SlideId[] {
  const list = args.slides ?? (selection.slides.length ? selection.slides : selection.slide ? [selection.slide] : []);
  return [...new Set(list)];
}

const plural = (n: number, one: string, many: string): string => (n === 1 ? `1 ${one}` : `${n} ${many}`);

/** "slides 3, 5 e 7–9" (números da faixa). */
function numbersText(doc: EditorDoc, ids: readonly SlideId[]): string {
  const nums = ids
    .map((id) => placeOf(doc.project, id)?.number)
    .filter((n): n is number => n !== undefined)
    .sort((a, b) => a - b);
  const parts: string[] = [];
  for (let i = 0; i < nums.length;) {
    let j = i;
    while (j + 1 < nums.length && (nums[j + 1] as number) === (nums[j] as number) + 1) j++;
    parts.push(j > i ? `${nums[i]}–${nums[j]}` : `${nums[i]}`);
    i = j + 1;
  }
  if (!parts.length) return '';
  const shown = parts.length > 6 ? [...parts.slice(0, 6), `mais ${parts.length - 6}`] : parts;
  const text = shown.length > 1 ? `${shown.slice(0, -1).join(', ')} e ${shown[shown.length - 1]}` : shown[0];
  return `${nums.length === 1 ? 'slide' : 'slides'} ${text}`;
}

/** Recusa enquanto o projeto não está inteiro: falas de seções ainda não lidas ficariam para trás. */
function requireAllLoaded(base: EditorDoc, what: string): void {
  if (!isFullyLoaded(base) && usesF5(base)) {
    throw new CommandError(`Espere o projeto terminar de carregar para ${what} (há falas em seções ainda não lidas).`);
  }
}

// ---------------------------------------------------------------------------
// Lado padrão
// ---------------------------------------------------------------------------

export interface SetCharacterSideArgs {
  id: CharacterId;
  /** `null` = sem lado padrão (esquerdo). */
  side: 'left' | 'right' | null;
}

/** **Lado padrão** do personagem (retrato, nome e mensagem do chat do lado dele, se a fala não disser outro). */
export const setCharacterSide = defineCommand<SetCharacterSideArgs>({
  id: 'character.side',
  label: 'Lado do personagem',
  apply(draft, args) {
    const c = findCharacter(draft, args.id);
    if (args.side === null) {
      if (c.side !== undefined) delete c.side;
      return;
    }
    if (args.side !== 'left' && args.side !== 'right') throw new CommandError(`Lado inválido: ${String(args.side)}.`);
    if (c.side !== args.side) c.side = args.side;
  },
});

// ---------------------------------------------------------------------------
// Imagens por arco e expressão
// ---------------------------------------------------------------------------

export interface SetCharacterImagesArgs {
  id: CharacterId;
  /** Chave → imagem (`null` = tirar a imagem da chave). As chaves são normalizadas (`normalizeImageKey`). */
  set?: Readonly<Record<string, AssetId | null>>;
  /** A imagem PADRÃO (o ícone; `null` = sem ícone) — pelo `setCharacterIcon` (as imagens da Fala v0 acompanham). */
  icon?: AssetId | null;
  /** Entradas dos assets NOVOS (arquivos lidos do computador; bytes já no `PendingAssets`). */
  entries?: Readonly<Record<AssetId, AssetEntry>>;
}

/**
 * **Imagens por arco e expressão** (Personagens): põe/tira imagens nas chaves, numa entrada — importar 12
 * arquivos de uma vez é UM comando, com os 12 assets entrando no manifesto junto. Sem `entries`, as imagens
 * já estão no projeto ("Usar imagem do projeto"). Avisa quantas foram trocadas.
 */
export const setCharacterImages = defineCommand<SetCharacterImagesArgs>({
  id: 'character.images',
  label: (a) =>
    a.entries && Object.keys(a.entries).length > 1 ? 'Importar imagens do personagem' : 'Imagem do personagem',
  apply(draft, args, ctx) {
    const c = findCharacter(draft, args.id);
    for (const [asset, entry] of Object.entries(args.entries ?? {})) ensureAsset(draft, asset, entry);
    const sprites: Record<string, AssetId> = { ...(c.sprites ?? {}) };
    let replaced = 0;
    let added = 0;
    let removed = 0;
    for (const [raw, asset] of Object.entries(args.set ?? {})) {
      const key = normalizeImageKey(raw);
      if (key === null)
        throw new CommandError(`Nome de imagem inválido: "${raw}" (use "arco/expressão" ou só "expressão").`);
      if (asset === null) {
        if (key in sprites) {
          delete sprites[key];
          removed++;
        }
        continue;
      }
      requireImage(draft, asset, `Imagem "${key}"`);
      if (sprites[key] === asset) continue;
      if (key in sprites) replaced++;
      else added++;
      sprites[key] = asset;
    }
    if (added || replaced || removed) {
      if (Object.keys(sprites).length) c.sprites = sprites;
      else delete c.sprites;
    }
    if (args.icon !== undefined && (args.icon ?? undefined) !== (c.icon as AssetId | undefined)) {
      const entry = args.icon ? args.entries?.[args.icon] : undefined;
      setCharacterIcon.apply(draft, { id: args.id, icon: args.icon, ...(entry ? { entry } : {}) }, ctx);
    }
    if (replaced) ctx.warn(`${plural(replaced, 'imagem foi trocada', 'imagens foram trocadas')} (Ctrl+Z desfaz).`);
  },
});

export interface RenameCharacterImagesArgs {
  id: CharacterId;
  /** Renomear um ARCO (linha da grade) ou uma EXPRESSÃO (coluna). */
  kind: 'arc' | 'expression';
  from: string;
  to: string;
}

/** Chave renomeada (`null` = a chave não é do arco/expressão `from`). */
function renamedKey(key: string, arcs: ReadonlySet<string>, a: RenameCharacterImagesArgs, to: string): string | null {
  const { arc, expression } = splitImageKey(key, arcs);
  if (a.kind === 'arc') return arc === a.from ? gridKey(to, expression) : null;
  return expression === a.from ? gridKey(arc, to) : null;
}

/**
 * Renomeia um **arco** ou uma **expressão** do personagem (as chaves das imagens) e, na MESMA entrada, a
 * expressão das falas dele que citavam o nome antigo (`line.expression`) — senão elas cairiam no padrão.
 * Recusa um nome que já é de um arco OU de uma expressão (dos DOIS tipos): a chave sem `/` serve aos dois (`"ep2"`
 * é o padrão do arco ep2 e `"surpresa"` uma expressão sem arco), então um nome repetido juntaria duas chaves numa
 * — uma imagem sairia do personagem e as falas dela passariam a mostrar outra. Rede de segurança: o mapa novo
 * nunca pode ter menos chaves que o de antes.
 */
export const renameCharacterImages = defineCommand<RenameCharacterImagesArgs>({
  id: 'character.renameImages',
  label: (a) => (a.kind === 'arc' ? 'Renomear arco' : 'Renomear expressão'),
  apply(draft, args, ctx) {
    const base = baseDoc(draft);
    const c = findCharacter(draft, args.id);
    const to = normalizeKeyPart(args.to);
    if (!to) throw new CommandError('Digite um nome.');
    if (to === args.from) return;
    const grid = imageGrid(c as Character);
    const names = args.kind === 'arc' ? grid.arcs : grid.expressions;
    if (!names.includes(args.from))
      throw new CommandError(`Não há ${args.kind === 'arc' ? 'o arco' : 'a expressão'} "${args.from}".`);
    if (names.includes(to)) {
      throw new CommandError(
        `Já existe ${args.kind === 'arc' ? 'o arco' : 'a expressão'} "${to}" (as imagens se misturariam).`,
      );
    }
    const other = args.kind === 'arc' ? grid.expressions : grid.arcs;
    if (other.includes(to)) {
      throw new CommandError(
        `"${to}" já é ${args.kind === 'arc' ? 'uma expressão' : 'um arco'} de ${c.name}: um nome não pode ser de arco e de expressão ao mesmo tempo (as imagens se misturariam).`,
      );
    }
    requireAllLoaded(base, 'renomear');
    const arcs = new Set(grid.arcs);
    const before = Object.entries(c.sprites ?? {});
    const sprites: Record<string, AssetId> = {};
    for (const [k, asset] of before) sprites[renamedKey(k, arcs, args, to) ?? k] = asset as AssetId;
    if (Object.keys(sprites).length !== before.length) {
      throw new CommandError(
        `Com o nome "${to}" duas imagens de ${c.name} ficariam na mesma célula: escolha outro nome.`,
      );
    }
    c.sprites = sprites;
    let moved = 0;
    for (const s of linesOf(base, args.id)) {
      const line = draft.slides[s]?.line as Draft<DialogueLine> | undefined;
      const e = line?.expression;
      if (!line || e === undefined) continue;
      const next = renamedKey(e, arcs, args, to);
      if (next !== null && next !== e) {
        line.expression = next;
        moved++;
      }
    }
    if (moved) ctx.warn(`${plural(moved, 'fala acompanhou', 'falas acompanharam')} o nome novo.`);
  },
});

// ---------------------------------------------------------------------------
// Falante, expressão e lado das falas
// ---------------------------------------------------------------------------

export interface AssignSpeakerArgs {
  /** Padrão: os slides selecionados (ou o ativo). */
  slides?: readonly SlideId[];
  /** Personagem; `null` = narração (sem falante — só nas falas da F5). */
  character: CharacterId | null;
}

/**
 * **Falante** de várias falas numa entrada. Fala da F5 (`line`): só `line.speaker` muda — nome, cor, retrato e
 * lado aparecem sozinhos pelo resolvedor (0 objetos alterados). Fala da Fala v0 (sem `line`): o Falante de
 * sempre (`setSpeaker` do E15: etiqueta, cores, ícone). Passo de encenação (layout sem fala) e slide sem
 * caixa ficam como estavam (aviso).
 */
export const assignSpeaker = defineCommand<AssignSpeakerArgs>({
  id: 'character.assignSpeaker',
  label: 'Falante',
  apply(draft, args, ctx) {
    const base = baseDoc(draft);
    const ch = args.character === null ? null : (base.project.characters.find((c) => c.id === args.character) ?? null);
    if (args.character !== null && !ch) throw new CommandError(`O personagem ${args.character} não existe.`);
    const ids = targetSlides(args, ctx.selection);
    if (!ids.length) throw new CommandError('Selecione uma fala.');
    const lines: SlideId[] = [];
    const v0: SlideId[] = [];
    let skipped = 0;
    for (const id of ids) {
      requireLoaded(draft, id);
      if (base.slides[id]?.line) lines.push(id);
      else if (isF5Line(base, id)) skipped++;
      else {
        const parts = speechPartsOf(base, id);
        if (parts.dialogue.length || parts.speaker.length) v0.push(id);
        else skipped++;
      }
    }
    if (!lines.length && !v0.length) {
      throw new CommandError(
        ids.length > 1
          ? 'Nenhum dos slides selecionados tem fala.'
          : 'Este slide não tem fala (é um passo de encenação ou um slide comum).',
      );
    }
    for (const id of lines) {
      const line = (draft.slides[id] as Draft<Slide>).line as Draft<DialogueLine>;
      if (ch) {
        if (line.speaker !== ch.id) line.speaker = ch.id;
      } else if (line.speaker !== undefined) delete line.speaker;
    }
    if (v0.length) {
      if (ch) setSpeaker.apply(draft, { slides: v0, character: ch.id }, ctx);
      else
        ctx.warn(
          `${plural(v0.length, 'fala sem layout de jogo ficou', 'falas sem layout de jogo ficaram')} como estava (a etiqueta continua com o nome escrito).`,
        );
    }
    if (skipped) ctx.warn(`${plural(skipped, 'slide sem fala ficou', 'slides sem fala ficaram')} como estava.`);
  },
});

/** As falas da F5 (com `line`) entre `ids`, ou recusa. */
function lineTargets(draft: DraftDoc, ids: readonly SlideId[]): SlideId[] {
  if (!ids.length) throw new CommandError('Selecione uma fala.');
  const out: SlideId[] = [];
  for (const id of ids) {
    requireLoaded(draft, id);
    if (draft.slides[id]?.line) out.push(id);
  }
  if (!out.length) {
    throw new CommandError(
      'Expressão e lado valem para falas com layout de jogo (sem layout, a fala usa a imagem do slide: troque a pose da imagem).',
    );
  }
  return out;
}

export interface SetLineExpressionArgs {
  slides?: readonly SlideId[];
  /** Chave da imagem do personagem (`"ep2/bravo"`, `"feliz"`); `null` = a padrão. */
  expression: string | null;
}

/** **Expressão** da fala (o retrato da vaga do layout: `characterImage`) — numa entrada, nas falas escolhidas. */
export const setLineExpression = defineCommand<SetLineExpressionArgs>({
  id: 'line.expression',
  label: 'Expressão da fala',
  apply(draft, args, ctx) {
    const ids = lineTargets(draft, targetSlides(args, ctx.selection));
    const value = args.expression === null ? null : args.expression.trim();
    if (value === '') throw new CommandError('Escolha uma expressão.');
    for (const id of ids) {
      const line = (draft.slides[id] as Draft<Slide>).line as Draft<DialogueLine>;
      if (value === null) {
        if (line.expression !== undefined) delete line.expression;
      } else if (line.expression !== value) line.expression = value;
    }
  },
});

export interface SetLineSideArgs {
  slides?: readonly SlideId[];
  /** `null` = o lado padrão do personagem. */
  side: 'left' | 'right' | null;
}

/** **Lado** da fala (retrato/nome/mensagem do chat); `null` = o do personagem. */
export const setLineSide = defineCommand<SetLineSideArgs>({
  id: 'line.side',
  label: 'Lado da fala',
  apply(draft, args, ctx) {
    const ids = lineTargets(draft, targetSlides(args, ctx.selection));
    if (args.side !== null && args.side !== 'left' && args.side !== 'right') {
      throw new CommandError(`Lado inválido: ${String(args.side)}.`);
    }
    for (const id of ids) {
      const line = (draft.slides[id] as Draft<Slide>).line as Draft<DialogueLine>;
      if (args.side === null) {
        if (line.side !== undefined) delete line.side;
      } else if (line.side !== args.side) line.side = args.side;
    }
  },
});

// ---------------------------------------------------------------------------
// Pose ▾ (Formatar de um sprite do palco)
// ---------------------------------------------------------------------------

/** Asset da imagem de um objeto (imagem, ou forma com preenchimento de imagem). */
export function objectImage(o: ReadonlyObject | null | undefined): AssetId | undefined {
  if (!o) return undefined;
  if (o.kind === 'image') return o.image.asset;
  if (o.kind === 'shape' && o.fill.type === 'image') return o.fill.image.asset;
  return undefined;
}

/** O que a Pose ▾ oferece para um objeto do palco. */
export interface PoseTarget {
  /** `sprite` = a imagem do objeto troca (`overrides.image` com o alcance); `portrait` = a expressão da fala. */
  readonly mode: 'sprite' | 'portrait';
  /** Personagens cujas imagens valem (o sprite pode usar uma imagem que dois personagens têm). */
  readonly characters: readonly Character[];
  /** A imagem que o objeto mostra agora. */
  readonly asset: AssetId | undefined;
  /** Chave atual por personagem (`sprite`: as chaves com a imagem atual; `portrait`: a expressão da fala). */
  readonly current: (c: Character) => readonly (string | null)[];
}

/**
 * A chave da imagem que o retrato da fala MOSTRA para `expression` (a mesma subida do `characterImage`: a chave
 * exata → a do arco → `null`, o padrão). `"ep2/sono"` sem imagem própria mostra `"ep2"` se o arco tem padrão.
 */
export function shownImageKey(c: Pick<Character, 'sprites'>, expression: string | undefined): string | null {
  let k = expression;
  while (k) {
    if (c.sprites?.[k]) return k;
    const i = k.lastIndexOf(ARC_SEPARATOR);
    if (i <= 0) break;
    k = k.slice(0, i);
  }
  return null;
}

/**
 * EXPRESSÃO da fala de `slide` (com `line` e um falante com imagens): o que a seção "Expressão da fala" do
 * Formatar e a janela **Expressão da fala…** oferecem. Não depende da vaga de retrato estar à vista — com um
 * personagem sem imagem padrão e a fala sem expressão, a vaga some do palco (FORMATO §5.3.3), e a expressão
 * continua a um clique. `null` = sem fala da F5, sem falante, falante sem imagens, Slide Mestre.
 */
export function lineExpressionTarget(doc: EditorDoc, slide: SlideId): PoseTarget | null {
  if (!doc.project.characters.length || layoutOfSlide(slide) !== null || !doc.slides[slide]?.line) return null;
  const line = resolvedOf(doc, slide)?.line;
  const c = line?.character;
  if (!line || !c || !characterImages(c).length) return null;
  const shown = shownImageKey(c, line.expression);
  return { mode: 'portrait', characters: [c], asset: line.portrait, current: () => [shown] };
}

/**
 * Pose de um objeto do slide VISTO: um objeto do LAYOUT de uma fala (a vaga do retrato, da fala, do nome, a
 * caixa, o ▶ — o "kit" da fala) dá a EXPRESSÃO da fala (`portrait`, `lineExpressionTarget`); um sprite (imagem
 * / forma com imagem) cuja imagem é de algum personagem dá a POSE do sprite (`sprite`). `null` = nada a oferecer
 * (objeto comum, Slide Mestre, personagem sem imagens).
 */
export function poseTargetOf(doc: EditorDoc, slide: SlideId, id: ObjectId): PoseTarget | null {
  if (!doc.project.characters.length || layoutOfSlide(slide) !== null || !doc.slides[slide]) return null;
  const o = readObject(doc, slide, id);
  if (!o) return null;
  const link = objectLink(doc, slide, id);
  if (link?.origin === 'layout') return lineExpressionTarget(doc, slide);
  if (o.kind !== 'image' && o.kind !== 'shape') return null;
  const asset = objectImage(o);
  if (!asset) return null;
  const characters = charactersOfAsset(doc.project.characters, asset).filter((c) => characterImages(c).length > 1);
  if (!characters.length) return null;
  return { mode: 'sprite', characters, asset, current: (c) => keysOfAsset(c, asset) };
}

export interface SetPoseArgs {
  slide: SlideId;
  /** O objeto do palco (sprite ou a vaga de retrato do layout). */
  object: ObjectId;
  character: CharacterId;
  /** Chave da imagem (`null` = a padrão, o ícone). */
  key: string | null;
}

/**
 * **Pose ▾**: um sprite mostra outra imagem do MESMO personagem — `patchObject` com o ALCANCE do seletor
 * num slide vinculado (Só nesta fala / Daqui em diante / Sequência toda: `overrides.image`), direto num
 * slide comum; o recorte e a versão vetorial da imagem antiga saem (são dela), a transparência e as
 * operações de cor ficam. Na VAGA de retrato do layout a pose é a expressão da fala (`line.expression`).
 */
export const setPose = defineCommand<SetPoseArgs>({
  id: 'character.pose',
  label: 'Pose',
  apply(draft, args) {
    const base = baseDoc(draft);
    requireLoaded(draft, args.slide);
    const target = poseTargetOf(base, args.slide, args.object);
    if (!target) throw new CommandError('Esta imagem não é de um personagem (Jogo › Personagens).');
    const c = target.characters.find((x) => x.id === args.character);
    if (!c) throw new CommandError(`Esta imagem não é de ${args.character}.`);
    const asset = args.key === null ? c.icon : c.sprites?.[args.key];
    if (!asset) throw new CommandError(`${c.name} não tem a imagem "${args.key ?? 'padrão'}".`);
    if (target.mode === 'portrait') {
      const line = (draft.slides[args.slide] as Draft<Slide>).line as Draft<DialogueLine> | undefined;
      if (!line) throw new CommandError('Este slide não tem fala.');
      if (args.key === null) {
        if (line.expression !== undefined) delete line.expression;
      } else if (line.expression !== args.key) line.expression = args.key;
      return;
    }
    const o = readObject(base, args.slide, args.object);
    if (!o || objectImage(o) === asset) return;
    if (o.kind === 'image') {
      const { crop: _c, svg: _s, ...rest } = o.image;
      void _c;
      void _s;
      patchObject(draft, args.slide, args.object, { image: { ...rest, asset } } as ObjectPatch<'image'>, 'image');
    } else if (o.kind === 'shape' && o.fill.type === 'image') {
      const { crop: _c, svg: _s, ...rest } = o.fill.image;
      void _c;
      void _s;
      patchObject(
        draft,
        args.slide,
        args.object,
        { fill: { ...o.fill, image: { ...rest, asset } } } as ObjectPatch<'shape'>,
        'shape',
      );
    }
  },
});

// ---------------------------------------------------------------------------
// Excluir com falas
// ---------------------------------------------------------------------------

export interface DeleteCharacterWithLinesArgs {
  id: CharacterId;
  /**
   * Quem fala no lugar nas falas da F5 dele (`null` = viram narração). Obrigatório quando ele tem falas
   * (sem escolha = recusa, com quantas).
   */
  reassign?: CharacterId | null;
}

/**
 * **Excluir personagem** com falas: na MESMA entrada, as falas da F5 dele passam para outro personagem ou
 * viram narração (sem falante) — nenhuma fala fica apontando para quem não existe (`speaker.missing`).
 * As etiquetas da Fala v0 guardam o nome ESCRITO e ficam como estão (aviso). Pede o projeto inteiro
 * carregado (falas em seções ainda não lidas ficariam para trás).
 */
export const deleteCharacterWithLines = defineCommand<DeleteCharacterWithLinesArgs>({
  id: 'character.deleteWithLines',
  label: 'Excluir personagem',
  apply(draft, args, ctx) {
    const base = baseDoc(draft);
    const c = base.project.characters.find((x) => x.id === args.id);
    if (!c) throw new CommandError(`O personagem ${args.id} não existe.`);
    requireAllLoaded(base, 'excluir um personagem');
    const lines = linesOf(base, args.id);
    let to: Character | null = null;
    if (args.reassign !== undefined && args.reassign !== null) {
      if (args.reassign === args.id) throw new CommandError('Escolha OUTRO personagem para as falas.');
      to = base.project.characters.find((x) => x.id === args.reassign) ?? null;
      if (!to) throw new CommandError(`O personagem ${args.reassign} não existe.`);
    }
    if (lines.length && args.reassign === undefined) {
      throw new CommandError(
        `${c.name} fala em ${plural(lines.length, 'slide', 'slides')}: escolha quem fala no lugar, ou "Virar narração".`,
      );
    }
    for (const s of lines) {
      const line = (draft.slides[s] as Draft<Slide>).line as Draft<DialogueLine>;
      if (to) line.speaker = to.id;
      else delete line.speaker;
    }
    draft.project.characters = draft.project.characters.filter((x) => x.id !== args.id);
    if (lines.length) {
      ctx.warn(
        to
          ? `${plural(lines.length, 'fala passou', 'falas passaram')} para ${to.name} (${numbersText(base, lines)}).`
          : `${plural(lines.length, 'fala virou', 'falas viraram')} narração (${numbersText(base, lines)}).`,
      );
    }
    const v0 = v0LinesOf(base, args.id).length;
    if (v0)
      ctx.warn(
        `${plural(v0, 'fala sem layout de jogo continua', 'falas sem layout de jogo continuam')} com o nome escrito na etiqueta.`,
      );
  },
});

// ---------------------------------------------------------------------------
// Criar a partir da fala
// ---------------------------------------------------------------------------

/** O que "Criar personagem a partir da fala" tiraria de um slide (para a janela mostrar antes). */
export interface CharacterProposal {
  readonly name: string | null;
  readonly color: Color | null;
  readonly icon: AssetId | null;
  /** De onde veio cada um (objetos do slide visto). */
  readonly from: { readonly name?: ObjectId; readonly color?: ObjectId; readonly icon?: ObjectId };
  /** A fala da F5 do slide sem falante (o personagem novo passa a falar nela). */
  readonly line: boolean;
  /**
   * O nome veio da ETIQUETA do kit (`role: 'speaker'` ou o "semelhante") ou do nome mostrado da fala da F5 — não de
   * uma forma de texto qualquer selecionada (os menus só oferecem "a partir desta fala" quando é uma fala).
   */
  readonly fromLabel: boolean;
  /**
   * A etiqueta (ou o nome mostrado da fala) ESCONDE o nome — "???", "…", só pontuação (a convenção do nome
   * escondido, FORMATO §5.3.2): não é nome de ninguém, então `name` fica `null` e os menus somem.
   */
  readonly hiddenName: boolean;
}

/** Só pontuação ("???", "¿?", "…", "!!"): o nome ESCONDIDO de quem ainda não se apresentou. */
const HIDDEN_NAME = /^[\s?¿!¡.…·*_-]+$/u;

/** O texto é um nome escondido ("???")? */
export function isHiddenName(s: string | null | undefined): boolean {
  return !!s && HIDDEN_NAME.test(s);
}

interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
}

function boundsOf(doc: EditorDoc, slide: SlideId, id: ObjectId): Box | null {
  const chain = chainOf(doc, slide, id);
  return chain ? worldBounds(chain as unknown as Parameters<typeof worldBounds>[0]) : null;
}

const center = (b: Box): { x: number; y: number } => ({ x: b.x + b.w / 2, y: b.y + b.h / 2 });
const inside = (p: { x: number; y: number }, b: Box): boolean =>
  p.x >= b.x && p.x <= b.x + b.w && p.y >= b.y && p.y <= b.y + b.h;
const union = (a: Box, b: Box): Box => {
  const x = Math.min(a.x, b.x);
  const y = Math.min(a.y, b.y);
  return { x, y, w: Math.max(a.x + a.w, b.x + b.w) - x, h: Math.max(a.y + a.h, b.y + b.h) - y };
};

/** Nome curto de uma etiqueta (1ª linha, até 40 caracteres). */
function labelName(o: ReadonlyObject | null): string | null {
  if (o?.kind !== 'shape' || !o.text) return null;
  const t =
    plainOf(o.text as TextBody)
      .split('\n')[0]
      ?.trim() ?? '';
  return t && t.length <= 40 ? t : null;
}

function solidOutline(o: ReadonlyObject | null): Color | null {
  return o?.kind === 'shape' && o.line?.fill.type === 'solid' ? (rgb(o.line.fill.color) as Color) : null;
}

function solidFill(o: ReadonlyObject | null): Color | null {
  return o?.kind === 'shape' && o.fill.type === 'solid' ? (rgb(o.fill.color) as Color) : null;
}

/**
 * Proposta de personagem a partir da fala de `slide` (o "slide-paleta" do JANTAR, o kit do Salve):
 * - **nome**: a forma com texto SELECIONADA, senão a etiqueta do nome (`role: 'speaker'` ou o "semelhante");
 *   numa fala da F5, o nome mostrado (`line.name`). Só pontuação ("???", o nome escondido) não é nome
 *   (`hiddenName`): sem nome, nada a criar;
 * - **cor**: o CONTORNO da caixa de fala, senão o da moldura em volta dela (a forma que a contém), senão o
 *   preenchimento da etiqueta ou do ▶;
 * - **retrato**: a imagem SELECIONADA (imagem ou forma com imagem), senão o ícone do kit, senão a imagem menor
 *   que a área do kit mais perto da etiqueta, dentro dela (o retrato 61 × 61 do Salve, o ícone da pílula do JANTAR).
 */
export function proposeCharacter(
  doc: EditorDoc,
  slide: SlideId,
  selected: readonly ObjectId[] = [],
): CharacterProposal {
  const raw = doc.slides[slide];
  const view = viewSlide(doc, slide);
  if (!raw || !view)
    return { name: null, color: null, icon: null, from: {}, line: false, fromLabel: false, hiddenName: false };
  const parts = speechPartsOf(doc, slide);
  const read = (id: ObjectId | undefined): ReadonlyObject | null => (id ? readObject(doc, slide, id) : null);
  const picked: ReadonlyObject[] = [];
  for (const id of selected) {
    const o = read(id);
    if (o) picked.push(o);
  }
  const from: { name?: ObjectId; color?: ObjectId; icon?: ObjectId } = {};
  const resolvedLine = raw.line ? resolvedOf(doc, slide)?.line : null;

  // nome ("???" — o nome escondido — não é nome: fica `null` e conta como escondido)
  let name: string | null = null;
  let hiddenName = false;
  const real = (s: string | null | undefined): string | null => {
    const t = s?.trim() || null;
    if (t && isHiddenName(t)) {
      hiddenName = true;
      return null;
    }
    return t;
  };
  const notDialogue = (o: ReadonlyObject): boolean =>
    !parts.dialogue.includes(o.id) && !(o.kind === 'shape' && o.text?.role === 'dialogue');
  const labelPick =
    picked.find((o) => o.kind === 'shape' && o.text?.role === 'speaker') ??
    picked.find((o) => notDialogue(o) && labelName(o));
  if (labelPick) {
    name = real(labelName(labelPick));
    if (name) from.name = labelPick.id;
  }
  if (!name && raw.line) name = real(raw.line.name);
  if (!name && !raw.line) {
    for (const id of parts.speaker) {
      name = real(labelName(read(id)));
      if (name) {
        from.name = id;
        break;
      }
    }
  }
  if (name) hiddenName = false;

  // moldura: a forma (fora do kit) que contém o centro da caixa de fala e é maior que ela
  const dialogue = parts.dialogue[0];
  const label = parts.speaker[0];
  const dBox = dialogue ? boundsOf(doc, slide, dialogue) : null;
  const lBox = label ? boundsOf(doc, slide, label) : null;
  const kit = new Set<ObjectId>([...parts.dialogue, ...parts.speaker, ...parts.advance, ...parts.icons]);
  let frame: { id: ObjectId; box: Box } | null = null;
  if (dBox && !raw.line) {
    const c = center(dBox);
    walkObjects(doc, slide, (o, place) => {
      if (kit.has(o.id) || o.kind !== 'shape' || place.ancestors.some((a) => kit.has(a))) return;
      const b = boundsOf(doc, slide, o.id);
      if (!b || !inside(c, b) || b.w * b.h <= dBox.w * dBox.h) return;
      if (!frame || b.w * b.h < frame.box.w * frame.box.h) frame = { id: o.id, box: b };
    });
  }
  const frameHit = frame as { id: ObjectId; box: Box } | null;

  // cor
  let color: Color | null = null;
  const colorPick = picked.find((o) => solidOutline(o) ?? solidFill(o));
  const tries: [ObjectId | undefined, (o: ReadonlyObject | null) => Color | null][] = [
    [colorPick?.id, (o) => solidOutline(o) ?? solidFill(o)],
    ...(raw.line ? [] : parts.dialogue.map((id) => [id, solidOutline] as [ObjectId, typeof solidOutline])),
    [frameHit?.id, solidOutline],
    ...(raw.line ? [] : parts.speaker.map((id) => [id, solidFill] as [ObjectId, typeof solidFill])),
    ...(raw.line ? [] : parts.advance.map((id) => [id, solidFill] as [ObjectId, typeof solidFill])),
  ];
  for (const [id, f] of tries) {
    const v = id ? f(read(id)) : null;
    if (v) {
      color = v;
      from.color = id as ObjectId;
      break;
    }
  }
  if (!color && resolvedLine?.color) color = rgb(resolvedLine.color) as Color;

  // retrato
  let icon: AssetId | null = null;
  const imagePick = picked.find((o) => objectImage(o));
  if (imagePick) {
    icon = objectImage(imagePick) ?? null;
    from.icon = imagePick.id;
  }
  if (!icon && !raw.line) {
    for (const id of parts.icons) {
      const a = objectImage(read(id));
      if (a) {
        icon = a;
        from.icon = id;
        break;
      }
    }
  }
  if (!icon && !raw.line && (dBox || lBox)) {
    let area = dBox && lBox ? union(dBox, lBox) : ((dBox ?? lBox) as Box);
    if (frameHit) area = union(area, frameHit.box);
    const pad = area.h * 0.25;
    const zone: Box = { x: area.x - pad, y: area.y - pad, w: area.w + 2 * pad, h: area.h + 2 * pad };
    const anchor = center(lBox ?? area);
    let best: { id: ObjectId; asset: AssetId; d: number } | null = null;
    walkObjects(doc, slide, (o) => {
      const a = objectImage(o);
      if (!a || kit.has(o.id) || doc.project.assets[a]?.kind !== 'image') return;
      const b = boundsOf(doc, slide, o.id);
      if (!b || b.w * b.h > area.w * area.h || !inside(center(b), zone)) return;
      const c = center(b);
      const d = Math.hypot(c.x - anchor.x, c.y - anchor.y);
      if (!best || d < best.d) best = { id: o.id, asset: a, d };
    });
    const hit = best as { id: ObjectId; asset: AssetId; d: number } | null;
    if (hit) {
      icon = hit.asset;
      from.icon = hit.id;
    }
  }
  const labels = new Set<ObjectId>(parts.speaker);
  const fromLabel =
    name !== null &&
    (from.name === undefined ||
      labels.has(from.name) ||
      (labelPick?.kind === 'shape' && labelPick.text?.role === 'speaker'));
  return { name, color, icon, from, line: !!raw.line && raw.line.speaker === undefined, fromLabel, hiddenName };
}

export interface CreateCharacterFromLineArgs {
  slide: SlideId;
  /** Objetos selecionados no palco (escolhem o nome, a cor e o retrato). */
  objects?: readonly ObjectId[];
  /** Troca o que a proposta achou. */
  name?: string;
  color?: string | null;
  icon?: AssetId | null;
}

/**
 * **Criar personagem a partir da fala**: nome da etiqueta, cor do contorno, imagem do retrato
 * (`proposeCharacter`) — a imagem é a que JÁ está no projeto (0 arquivo importado). Numa fala da F5 sem
 * falante, o personagem novo passa a falar nela (e o nome mostrado igual ao dele sai). Nome que já é de um
 * personagem = recusa.
 */
export const createCharacterFromLine = defineCommand<CreateCharacterFromLineArgs>({
  id: 'character.fromLine',
  label: 'Criar personagem a partir da fala',
  apply(draft, args, ctx) {
    const base = baseDoc(draft);
    requireLoaded(draft, args.slide);
    const p = proposeCharacter(base, args.slide, args.objects ?? []);
    const name = (args.name ?? p.name ?? '').trim();
    if (!name || isHiddenName(name)) {
      throw new CommandError(
        p.hiddenName || isHiddenName(name)
          ? 'Esta fala esconde o nome de quem fala ("???"): crie o personagem a partir de uma fala em que o nome aparece, ou em Jogo › Personagens › Novo personagem.'
          : 'Não achei o nome de quem fala neste slide: selecione a etiqueta do nome (ou crie o personagem em Jogo › Personagens).',
      );
    }
    const twin = base.project.characters.find((c) => nameKey(c.name) === nameKey(name));
    if (twin) throw new CommandError(`${twin.name} já é um personagem (Jogo › Personagens).`);
    const color = args.color === undefined ? p.color : args.color;
    const icon = args.icon === undefined ? p.icon : args.icon;
    const before = new Set(base.project.characters.map((c) => c.id));
    addCharacter.apply(draft, { name, ...(color ? { color } : {}), ...(icon ? { icon } : {}) }, ctx);
    const made = draft.project.characters.find((c) => !before.has(c.id));
    if (!made) return;
    const line = (draft.slides[args.slide] as Draft<Slide>).line as Draft<DialogueLine> | undefined;
    if (line && line.speaker === undefined) {
      line.speaker = made.id;
      if (line.name !== undefined && nameKey(line.name) === nameKey(name)) delete line.name;
    }
  },
});

// ---------------------------------------------------------------------------
// Atualizar falas já escritas (Fala v0)
// ---------------------------------------------------------------------------

/** Falas da Fala v0 de `id` que NÃO mostram o nome/as cores de agora (o que "Atualizar" mudaria). */
export function staleV0Lines(doc: EditorDoc, id: CharacterId, from: PreviousLook = {}): SlideId[] {
  const c = doc.project.characters.find((x) => x.id === id);
  if (!c) return [];
  return v0LinesOf(doc, id, from).filter((s) => !v0Current(doc, s, c));
}

export interface RefreshSpokenLinesArgs {
  id: CharacterId;
  /** O nome/a cor de ANTES (a janela lembra o que mudou nesta sessão). */
  from?: PreviousLook;
}

/**
 * **Atualizar falas já escritas** (Fala v0): o Falante de novo (`setSpeaker`) nas falas do personagem que
 * ainda mostram o nome ou a cor de antes — uma entrada, com quantas mudaram. Falas da F5 não precisam
 * (o resolvedor já mostra o nome e a cor de agora).
 */
export const refreshSpokenLines = defineCommand<RefreshSpokenLinesArgs>({
  id: 'character.refreshLines',
  label: 'Atualizar falas já escritas',
  apply(draft, args, ctx) {
    const base = baseDoc(draft);
    const c = base.project.characters.find((x) => x.id === args.id);
    if (!c) throw new CommandError(`O personagem ${args.id} não existe.`);
    const stale = staleV0Lines(base, args.id, args.from ?? {});
    if (!stale.length) return;
    setSpeaker.apply(draft, { slides: stale, character: args.id }, ctx);
    ctx.warn(
      `${plural(stale.length, 'fala já escrita mostra', 'falas já escritas mostram')} agora ${c.name} (${numbersText(base, stale)}).`,
    );
    if (!isFullyLoaded(base))
      ctx.warn('O projeto ainda está carregando: as falas das seções que faltam ler não mudaram.');
  },
});

// ---------------------------------------------------------------------------
// Amostras do teste de contrato (test/doc-contract.test.ts): o projeto sintético tem Ana (sem ícone) e
// Bia (com ícone = a imagem do projeto) e NENHUMA fala da F5 (as falas com `line` são conferidas em
// test/characters-commands.test.ts, sobre a fixture `vn`)
// ---------------------------------------------------------------------------

const NEW_SPRITE = 'c4c4c4c4c4c4c4c4';

export const CONTRACT_SAMPLES: ContractSamples = {
  'character.side': () => [
    { id: 'ana', side: 'right' },
    { id: 'bia', side: 'left' },
  ],
  'character.images': (f) => [
    { id: 'ana', set: { 'Ep1/Feliz': f.asset, triste: f.asset } },
    {
      id: 'bia',
      set: { 'ep1/bravo': NEW_SPRITE },
      entries: {
        [NEW_SPRITE]: {
          kind: 'image',
          mime: 'image/png',
          file: `assets/${NEW_SPRITE}.png`,
          bytes: 100,
          w: 10,
          h: 10,
          originalName: 'ep1_bravo.png',
          origin: [{ file: 'ep1_bravo.png' }],
        },
      },
    },
    { id: 'bia', set: { 'ep1/feliz': f.asset }, icon: null },
  ],
  // sem imagens no projeto sintético, não há o que renomear (conferido no teste da V04)
  'character.renameImages': 'skip',
  // o slide-vitrine tem a caixa de fala da Fala v0 (`role: 'dialogue'`): o Falante de sempre (Ana sem ícone: o
  // ícone, a imagem com o ícone da Bia, fica oculto)
  'character.assignSpeaker': (f) => [{ slides: [f.slide], character: 'ana' }],
  // só valem com `line` (fala da F5): conferidos no teste da V04 sobre a fixture `vn`
  'line.expression': 'skip',
  'line.side': 'skip',
  'character.pose': 'skip',
  'character.deleteWithLines': () => [{ id: 'ana' }, { id: 'bia', reassign: null }],
  'character.fromLine': (f) => [{ slide: f.slide, objects: [f.shape], name: 'Carla' }],
  // o slide-vitrine não tem etiqueta com nome nem cor de personagem (nada a atualizar): conferido no teste da V04
  'character.refreshLines': 'skip',
};

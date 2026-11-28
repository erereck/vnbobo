/**
 * Dados do jogo fora do `.pptm` (pasta `Data` do SUB TESTE): tabelas `.lab` (JSON do
 * `BetterVB`, UTF-8 com ou sem BOM) → `data/<tabela>.json` + `TableDef`, e valores iniciais
 * de variáveis (o estado de "Novo Jogo" vem de `Data/Default/`, DECISOES #9).
 *
 * Tudo dirigido pelo perfil (`params.data`): o importador não adivinha o significado das
 * colunas. Linhas que são listas viram objetos com os campos dados (`...resto` junta o
 * restante — ex. `Inimigos.lab`: `[HP, recompensa, ...deck]` → `{hp, reward, deck}`).
 * Saves do jogador (`P1.lab`, `SaveStats.lab`…) são ignorados de propósito (`ignore`); um
 * `.lab` não mapeado gera aviso (nada é descartado em silêncio). Códigos: `DATA_PARSE` e
 * `DATA_IGNORED` (abaixo).
 *
 * Imagens: `DataTableParam.images` liga cada linha à sua imagem (`<dir>/<nome>.png` →
 * asset; o AssetId vai no campo `image` da linha). Nomes que não batem com o arquivo (3 cartas
 * do SUB — DECISOES #10: o original falharia no `Fill.UserPicture`) se resolvem por
 * `imageAliases` (explícito) ou por `images.approx` (o único arquivo livre da pasta a até N
 * edições, sem acentos/maiúsculas — os nomes reais não ficam no perfil); cada uma dessas
 * escolhas vira aviso `data.imageApprox` (nada decidido em silêncio); `imageTables` monta
 * uma tabela a partir de uma pasta (ícones dos tipos). Os módulos (batalha, deck, loja — F2b)
 * leem as imagens pela tabela.
 *
 * Puro (sem `fs`): quem lê a pasta é o orquestrador (`DataFiles`).
 * `sourceHash` de tabela (patches) = FNV-1a 64 do TEXTO do arquivo (sem BOM); tabela de
 * pasta = FNV-1a 64 da lista `nome:bytes` ordenada.
 *
 * Dono: agente IMPORTER-LOGIC (T05).
 */
import {
  fnv1a64,
  type AssetId,
  type JsonObject,
  type JsonValue,
  type TableDef,
  type TableId,
  type WarningCode,
} from '@vnbobo/format';
import type { ImportContext, ProjectDraft } from '../context.ts';
import { profileParams, type DataImageTableParam, type DataTableParam } from './params.ts';

/** Acesso aos arquivos de `dataDir` (caminhos relativos com `/`). */
export interface DataFiles {
  /** Todos os arquivos (recursivo), relativos a `dataDir`. */
  list(): string[];
  read(path: string): Uint8Array | undefined;
}

export interface LabData {
  tables: TableDef[];
  /** Conteúdo de `data/<id>.json` por tabela. */
  data: Record<TableId, JsonValue>;
  /** `sourceHash` de cada tabela (para patches com alvo `table`). */
  hashes: Record<TableId, string>;
  /** Valores iniciais de variáveis lidos de arquivos (nome → valor + origem). */
  initials: Record<string, { initial: JsonValue; origin: string }>;
  /** Imagens ligadas a linhas de tabela (inclusive as tabelas de pasta) e aliases usados. */
  images: { linked: number; aliased: string[]; missing: string[] };
}

const IMAGE_EXT_RE = /\.(png|jpe?g|gif|webp|bmp)$/i;

/**
 * Códigos dos avisos de DADOS: `data.file` (`.lab` ausente, JSON inválido, sem mapeamento,
 * campo ou linha faltando, tipo errado) e `data.ignored` (saves e estado do jogador ignorados DE
 * PROPÓSITO, `params.data.ignore`). Criados pelo arquiteto no fim da onda 1 (Pedido 6 da seção T05
 * do CONTRACT) e adotados na integração do importador; antes, `vba.parse` e `cleanup.removed`.
 */
const DATA_PARSE: WarningCode = 'data.file';
const DATA_IGNORED: WarningCode = 'data.ignored';

/** `pasta/nome` sem extensão (minúsculas) → caminho real da PRIMEIRA imagem com esse nome. */
function imageIndex(files: DataFiles): Map<string, string> {
  const out = new Map<string, string>();
  for (const f of files.list()) {
    const n = f.replace(/\\/g, '/');
    if (!IMAGE_EXT_RE.test(n)) continue;
    const key = n.replace(IMAGE_EXT_RE, '').toLowerCase();
    if (!out.has(key)) out.set(key, n);
  }
  return out;
}

const dirPrefix = (dir: string): string => `${dir.replace(/\\/g, '/').replace(/\/+$/, '')}/`;

/** Imagens de `Data/` já registradas nesta importação (uma origem por arquivo, mesmo usada em 2 tabelas). */
const registeredImages = new WeakMap<ImportContext, Map<string, AssetId | undefined>>();

/** Registra a imagem como asset (origem = caminho relativo a `Data/`, nunca absoluto). */
function registerImage(ctx: ImportContext, files: DataFiles, path: string): AssetId | undefined {
  let seen = registeredImages.get(ctx);
  if (!seen) registeredImages.set(ctx, (seen = new Map()));
  if (seen.has(path)) return seen.get(path);
  const bytes = files.read(path);
  let id: AssetId | undefined;
  if (bytes) {
    id = ctx.assets.add(bytes, { file: path }, path.slice(path.lastIndexOf('/') + 1));
    if (ctx.assets.get(id)?.kind !== 'image')
      ctx.warnings.add('media.unsupportedFormat', `Data/${path} não é imagem reconhecida`);
  }
  seen.set(path, id);
  return id;
}

/** Nome para comparação aproximada: sem acentos, minúsculo, espaços normalizados. */
function looseName(s: string): string {
  return s.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/\s+/g, ' ').trim();
}

/** Distância de edição (Levenshtein) entre duas strings (por code point). */
export function editDistance(a: string, b: string): number {
  const x = [...a];
  const y = [...b];
  let prev = Array.from({ length: y.length + 1 }, (_, j) => j);
  for (let i = 1; i <= x.length; i++) {
    const cur = [i];
    for (let j = 1; j <= y.length; j++)
      cur[j] = Math.min(
        (prev[j] as number) + 1,
        (cur[j - 1] as number) + 1,
        (prev[j - 1] as number) + (x[i - 1] === y[j - 1] ? 0 : 1),
      );
    prev = cur;
  }
  return prev[y.length] as number;
}

/** Liga cada linha (objeto) da tabela à sua imagem; edita `json` no lugar. */
function attachRowImages(
  ctx: ImportContext,
  files: DataFiles,
  index: Map<string, string>,
  json: JsonValue,
  p: DataTableParam,
  aliases: Readonly<Record<string, string>>,
  out: LabData['images'],
): void {
  const img = p.images;
  if (!img) return;
  const field = img.field ?? 'image';
  const prefix = dirPrefix(img.dir);
  const approx = Math.max(0, Math.floor(img.approx ?? 0));
  const rows: [string, JsonValue][] = Array.isArray(json)
    ? json.map((r) => {
        const k = p.key && r !== null && typeof r === 'object' && !Array.isArray(r) ? r[p.key] : undefined;
        return [typeof k === 'string' ? k : '', r];
      })
    : json !== null && typeof json === 'object'
      ? Object.entries(json)
      : [];
  // 1º o nome exato (ou o alias do perfil); os arquivos assim usados não entram na busca aproximada.
  const exact = new Map<string, string>();
  for (const [name] of rows) {
    const path = name ? index.get(`${prefix}${aliases[name] ?? name}`.toLowerCase()) : undefined;
    if (path) exact.set(name, path);
  }
  const claimed = new Set(exact.values());
  const dirFiles = [...new Set(index.values())].filter((f) => {
    const n = f.toLowerCase();
    return n.startsWith(prefix.toLowerCase()) && !n.slice(prefix.length).includes('/');
  });
  /** Único arquivo livre mais próximo (≤ `approx` edições); empate ou nenhum → undefined. */
  const nearest = (name: string): string | undefined => {
    if (!approx) return undefined;
    const want = looseName(name);
    let best: string | undefined;
    let bestD = approx + 1;
    let tie = false;
    for (const f of dirFiles) {
      if (claimed.has(f)) continue;
      const d = editDistance(want, looseName(f.slice(prefix.length).replace(IMAGE_EXT_RE, '')));
      if (d < bestD) [best, bestD, tie] = [f, d, false];
      else if (d === bestD) tie = true;
    }
    return tie ? undefined : best;
  };
  for (const [name, row] of rows) {
    if (!name || row === null || typeof row !== 'object' || Array.isArray(row)) {
      ctx.warnings.add(DATA_PARSE, `tabela ${p.id}: linha sem nome ou que não é objeto — sem imagem`);
      continue;
    }
    const near = exact.has(name) ? undefined : nearest(name);
    const path = exact.get(name) ?? near;
    if (!path) {
      out.missing.push(`${p.id}:${name}`);
      ctx.warnings.add('image.missing', `tabela ${p.id}: imagem de "${name}" não encontrada em Data/${prefix}`, {
        data: { table: p.id, row: name },
      });
      continue;
    }
    if (near) claimed.add(near);
    const id = registerImage(ctx, files, path);
    if (!id) continue;
    row[field] = id;
    out.linked++;
    const base = path.slice(prefix.length).replace(IMAGE_EXT_RE, '');
    if (base.toLowerCase() !== name.toLowerCase()) {
      out.aliased.push(`${p.id}:${name}`);
      // Nome divergente resolvido por decisão (alias do perfil) ou por aproximação: aviso com
      // código, para o relatório mostrar QUAL arquivo cada linha ganhou (DIRECAO #15).
      const distance = editDistance(looseName(name), looseName(base));
      const how = near ? `nome aproximado, ${distance} edição(ões)` : 'alias do perfil';
      const msg = `tabela ${p.id}: "${name}" usa a imagem Data/${path} (${how}; DECISOES #10)`;
      ctx.warnings.add('data.imageApprox', msg, {
        data: { table: p.id, row: name, file: path, via: near ? 'approx' : 'alias', distance },
      });
      ctx.options.log?.(msg);
    }
  }
}

/** Tabela a partir de uma pasta de imagens: `{ nome: { image: AssetId } }`. */
function imageTable(
  ctx: ImportContext,
  files: DataFiles,
  t: DataImageTableParam,
  out: LabData['images'],
): { data: JsonObject; hash: string } | null {
  const prefix = dirPrefix(t.dir).toLowerCase();
  const field = t.field ?? 'image';
  const data: JsonObject = {};
  const sig: string[] = [];
  for (const f of [...files.list()].sort()) {
    const n = f.replace(/\\/g, '/');
    if (!n.toLowerCase().startsWith(prefix) || !IMAGE_EXT_RE.test(n)) continue;
    const base = n.slice(prefix.length);
    if (base.includes('/')) continue;
    const name = base.replace(IMAGE_EXT_RE, '');
    if (Object.hasOwn(data, name)) continue;
    const id = registerImage(ctx, files, n);
    if (!id) continue;
    data[name] = { [field]: id };
    sig.push(`${base}:${ctx.assets.get(id)?.bytes ?? 0}`);
    out.linked++;
  }
  if (!sig.length) {
    ctx.warnings.add(DATA_PARSE, `tabela ${t.id}: nenhuma imagem em Data/${dirPrefix(t.dir)}`);
    return null;
  }
  return { data, hash: fnv1a64(sig.join('\n')) };
}

const utf8 = new TextDecoder('utf-8');

function textOf(bytes: Uint8Array): string {
  const t = utf8.decode(bytes);
  return t.charCodeAt(0) === 0xfeff ? t.slice(1) : t;
}

function findFile(files: DataFiles, wanted: string): string | undefined {
  const w = wanted.replace(/\\/g, '/').toLowerCase();
  return files.list().find((f) => f.replace(/\\/g, '/').toLowerCase() === w);
}

function rowToObject(row: JsonValue, fields: readonly string[]): JsonValue {
  if (!Array.isArray(row)) return row;
  const out: JsonObject = {};
  fields.forEach((f, i) => {
    if (f.startsWith('...')) out[f.slice(3)] = row.slice(i);
    else out[f] = row[i] ?? null;
  });
  return out;
}

function convertTable(json: JsonValue, p: DataTableParam): JsonValue {
  const fields = p.fields;
  if (!fields) return json;
  if (Array.isArray(json)) return json.map((r) => rowToObject(r, fields));
  if (json !== null && typeof json === 'object')
    return Object.fromEntries(Object.entries(json).map(([k, r]) => [k, rowToObject(r, fields)]));
  return json;
}

/** Lê as tabelas e os valores iniciais configurados no perfil. */
export function convertLabData(ctx: ImportContext, files: DataFiles): LabData {
  const out: LabData = {
    tables: [],
    data: {},
    hashes: {},
    initials: {},
    images: { linked: 0, aliased: [], missing: [] },
  };
  const params = profileParams(ctx.options.profile).data;
  if (!params) return out;
  let index: Map<string, string> | undefined;
  const images = (): Map<string, string> => (index ??= imageIndex(files));
  const used = new Set<string>();
  const parse = (path: string): JsonValue | undefined => {
    const real = findFile(files, path);
    if (!real) {
      ctx.warnings.add(DATA_PARSE, `arquivo de dados ${path} não encontrado em Data/`);
      return undefined;
    }
    used.add(real.toLowerCase());
    const bytes = files.read(real);
    if (!bytes) return undefined;
    try {
      return JSON.parse(textOf(bytes)) as JsonValue;
    } catch (e) {
      ctx.warnings.add(DATA_PARSE, `Data/${real} não é JSON válido: ${(e as Error).message}`);
      return undefined;
    }
  };

  for (const t of params.tables) {
    const json = parse(t.file);
    if (json === undefined) continue;
    const real = findFile(files, t.file) as string;
    const table = convertTable(json, t);
    if (t.images) attachRowImages(ctx, files, images(), table, t, params.imageAliases, out.images);
    out.data[t.id] = table;
    out.hashes[t.id] = fnv1a64(textOf(files.read(real) ?? new Uint8Array()));
    out.tables.push({
      id: t.id,
      file: `data/${t.id}.json`,
      ...(t.key ? { key: t.key } : {}),
      ...(t.description ? { description: t.description } : {}),
      origin: `Data/${real}`,
    });
  }
  for (const t of params.imageTables) {
    const r = imageTable(ctx, files, t, out.images);
    if (!r) continue;
    out.data[t.id] = r.data;
    out.hashes[t.id] = r.hash;
    out.tables.push({
      id: t.id,
      file: `data/${t.id}.json`,
      ...(t.description ? { description: t.description } : {}),
      origin: `Data/${dirPrefix(t.dir)}`,
    });
  }

  for (const v of params.variables) {
    const json = parse(v.file);
    if (json === undefined) continue;
    if (v.name) out.initials[v.name] = { initial: json, origin: `Data/${v.file}` };
    for (const [key, name] of Object.entries(v.fields ?? {})) {
      const obj = json !== null && typeof json === 'object' && !Array.isArray(json) ? json : {};
      if (!Object.hasOwn(obj, key)) {
        ctx.warnings.add(DATA_PARSE, `Data/${v.file} não tem o campo ${key} (variável ${name})`);
        continue;
      }
      out.initials[name] = { initial: obj[key] as JsonValue, origin: `Data/${v.file}#${key}` };
    }
  }

  const ignore = new Set(params.ignore.map((f) => f.replace(/\\/g, '/').toLowerCase()));
  for (const f of files.list()) {
    const n = f.replace(/\\/g, '/').toLowerCase();
    if (!n.endsWith('.lab') || used.has(n)) continue;
    const where = { data: { file: f } };
    if (ignore.has(n))
      ctx.warnings.add(DATA_IGNORED, `Data/${f}: estado/save do jogador, ignorado de propósito`, where);
    else ctx.warnings.add(DATA_PARSE, `Data/${f}: arquivo de dados sem mapeamento no perfil (params.data)`, where);
  }
  return out;
}

/** Aplica tabelas e valores iniciais ao rascunho (variáveis já declaradas pelo perfil). */
export function applyLabData(draft: ProjectDraft, ctx: ImportContext, lab: LabData): void {
  const tables = draft.project.tables;
  for (const t of lab.tables) {
    const i = tables.findIndex((x) => x.id === t.id);
    if (i >= 0) tables[i] = t;
    else tables.push(t);
  }
  for (const [name, { initial, origin }] of Object.entries(lab.initials)) {
    const v = draft.project.variables.find((x) => x.name === name);
    if (!v) {
      ctx.warnings.add(DATA_PARSE, `valor inicial de ${name} (${origin}) sem variável declarada no perfil`);
      continue;
    }
    const okType =
      v.type === 'list'
        ? Array.isArray(initial)
        : v.type === 'number'
          ? typeof initial === 'number'
          : v.type === 'boolean'
            ? typeof initial === 'boolean'
            : typeof initial === 'string';
    if (!okType) {
      ctx.warnings.add(DATA_PARSE, `${origin}: tipo de ${JSON.stringify(initial)} não é ${v.type} (variável ${name})`);
      continue;
    }
    v.initial = initial;
    v.origin = origin;
  }
}

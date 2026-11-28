/**
 * Comandos de ASSET (docs/EDITOR.md §8.6): acrescentar uma `AssetEntry` (o hash já calculado
 * pela interface — Web Crypto; os BYTES ficam no `PendingAssets` do E02 até a gravação), trocar
 * a imagem de um objeto ("Alterar Imagem") e limpar a mídia sem uso. Mesmo hash = mesmo arquivo:
 * inserir a mesma imagem duas vezes não duplica a entrada (as origens são somadas).
 *
 * Quem insere um objeto com imagem nova (E08) chama `ensureAsset` DENTRO do próprio comando
 * (asset + objeto numa entrada só da história).
 *
 * O ARQUIVO de um asset é sempre `assets/<id>.<extensão>` (o mesmo do importador): a gravação
 * (E02) APAGA os arquivos que saem do manifesto (`removedAssetFiles`), então um caminho fora de
 * `assets/` — `chapters/…/main.json`, `data/cartas.json` — nunca entra nem sai por aqui.
 */
import type { Draft } from 'immer';
import {
  ASSET_ID_HEX_LENGTH,
  collectAssetIds,
  emptySlide,
  isAssetId,
  playerSettingsAssetIds,
  withDerivationSources,
  type AssetEntry,
  type AssetId,
  type ImageRef,
  type ObjectId,
  type Project,
  type Slide,
  type SlideId,
} from '@vnbobo/format';
import { baseDoc, CommandError, defineCommand, type ContractSamples } from '../command.ts';
import { isFullyLoaded, type EditorDoc } from '../model.ts';
import { patchObject, requireObject } from '../slide-view.ts';

type DraftDoc = Draft<EditorDoc>;

/** `assets/<id de 16 hex>.<extensão>` — a extensão como a do importador (1–8 letras/dígitos minúsculos). */
const ASSET_FILE_RE = new RegExp(`^assets/([0-9a-f]{${ASSET_ID_HEX_LENGTH}})\\.[a-z0-9]{1,8}$`);

/** O caminho é o arquivo de asset `assets/<id>.<ext>` (com `id`: desse asset). */
export function isAssetFile(file: string, id?: AssetId): boolean {
  const m = ASSET_FILE_RE.exec(file);
  return m !== null && (id === undefined || m[1] === id);
}

/**
 * Garante a entrada `id` no manifesto de assets. Já existe (mesmo hash = mesmos bytes): soma as
 * origens novas (sem repetir) e mantém o resto. Devolve `true` se o manifesto mudou. O arquivo
 * tem de ser `assets/<id>.<ext>` do PRÓPRIO `id` (recusa qualquer outro caminho).
 */
export function ensureAsset(draft: DraftDoc, id: AssetId, entry: AssetEntry): boolean {
  if (!isAssetId(id)) throw new CommandError(`ID de asset inválido: ${id}`);
  if (typeof entry.file !== 'string' || !isAssetFile(entry.file, id)) {
    throw new CommandError(`Caminho de asset inválido: ${String(entry.file)} (esperado assets/${id}.<extensão>)`);
  }
  const assets = draft.project.assets;
  const current = assets[id];
  if (!current) {
    assets[id] = entry; // uma chave nova = 1 patch (o manifesto do SUB tem ~800 entradas)
    return true;
  }
  const key = (o: { file: string; part?: string | undefined }): string => `${o.file}\u0000${o.part ?? ''}`;
  const known = new Set(current.origin.map(key));
  const extra = entry.origin.filter((o) => !known.has(key(o)));
  if (!extra.length) return false;
  current.origin = [...current.origin, ...extra];
  return true;
}

export interface AddAssetsArgs {
  /** `AssetId` → entrada (MIME pelos bytes, `w/h`, `hasAlpha`, `originalName`, `origin`). */
  entries: Readonly<Record<AssetId, AssetEntry>>;
}

export const addAssets = defineCommand<AddAssetsArgs>({
  id: 'asset.add',
  label: (a) => (Object.keys(a.entries).length > 1 ? 'Adicionar mídias' : 'Adicionar mídia'),
  apply(draft, args) {
    for (const [id, entry] of Object.entries(args.entries)) ensureAsset(draft, id, entry);
  },
});

// ---------------------------------------------------------------------------
// Alterar Imagem
// ---------------------------------------------------------------------------

export interface SetObjectImageArgs {
  slide: SlideId;
  id: ObjectId;
  asset: AssetId;
  /** Entrada nova do asset (imagem que ainda não está no projeto). */
  entry?: AssetEntry;
}

/**
 * "Alterar Imagem": troca a imagem de um objeto `image` (ou o preenchimento de imagem de uma
 * forma) mantendo a caixa, a transparência e a formatação; o corte e as operações de cor da
 * imagem antiga saem (eram dela). Com `entry`, o asset entra no mesmo comando.
 */
export const setObjectImage = defineCommand<SetObjectImageArgs>({
  id: 'asset.setImage',
  label: 'Alterar Imagem',
  apply(draft, args) {
    if (args.entry) ensureAsset(draft, args.asset, args.entry);
    const a = draft.project.assets[args.asset];
    if (!a) throw new CommandError(`A imagem ${args.asset} não está no projeto.`);
    if (a.kind !== 'image') throw new CommandError('Escolha um arquivo de imagem.');
    const o = requireObject(draft, args.slide, args.id);
    const swap = (ref: ImageRef): ImageRef => ({
      asset: args.asset,
      ...(ref.alpha !== undefined ? { alpha: ref.alpha } : {}),
    });
    if (o.kind === 'image') {
      if (o.image.asset === args.asset && !o.image.crop && !o.image.colorOps && !o.image.svg) return;
      patchObject(draft, args.slide, args.id, { image: swap(o.image as ImageRef) }, 'image');
      return;
    }
    if (o.kind === 'shape' && o.fill?.type === 'image') {
      patchObject(draft, args.slide, args.id, { fill: { ...o.fill, image: swap(o.fill.image as ImageRef) } }, 'shape');
      return;
    }
    throw new CommandError('Só imagens e formas preenchidas com imagem trocam de imagem.');
  },
});

// ---------------------------------------------------------------------------
// Mídia sem uso
// ---------------------------------------------------------------------------

const slideAssets = new WeakMap<Slide, ReadonlySet<AssetId>>();

/** Assets citados por um slide (memoizado pela referência do slide congelado). */
function assetsOfSlide(s: Slide): ReadonlySet<AssetId> {
  let set = slideAssets.get(s);
  if (!set) {
    set = collectAssetIds(s);
    if (Object.isFrozen(s)) slideAssets.set(s, set);
  }
  return set;
}

const HEX_RUN = new RegExp(`[0-9a-f]{${ASSET_ID_HEX_LENGTH},}`, 'g');

/**
 * IDs do manifesto citados num TEXTO (JSON de tabela, script, configuração): toda janela de 16 hex
 * dentro de uma sequência hexadecimal — um ID colado em outro hash também conta (conservador).
 * Linear no tamanho do texto (não procura cada um dos ~800 IDs do SUB).
 */
function assetsCitedIn(text: string, manifest: Readonly<Record<AssetId, unknown>>, out: Set<AssetId>): void {
  for (const m of text.matchAll(HEX_RUN)) {
    const run = m[0];
    for (let i = 0; i + ASSET_ID_HEX_LENGTH <= run.length; i++) {
      const id = run.slice(i, i + ASSET_ID_HEX_LENGTH);
      if (Object.hasOwn(manifest, id)) out.add(id);
    }
  }
}

/** Assets citados no `project.json` (faixas, capa, fontes, personagens, layouts, módulos; F8: as imagens do tema). */
function projectAssets(p: Project): Set<AssetId> {
  const out = new Set<AssetId>();
  for (const t of p.tracks) out.add(t.asset);
  if (p.cover?.image) out.add(p.cover.image);
  // F8 (S0 marco 1, plantão): as imagens do tema do player (`player.theme.images`) — "Limpar mídia não usada" não as apaga
  for (const a of playerSettingsAssetIds(p.player)) out.add(a);
  for (const f of p.fonts.faces ?? []) out.add(f.asset);
  for (const c of p.characters) {
    if (c.icon) out.add(c.icon);
    for (const a of Object.values(c.sprites ?? {})) out.add(a);
  }
  for (const l of p.layouts ?? []) {
    const holder: Slide = {
      ...emptySlide('layout.s1'),
      background: { type: 'none' },
      objects: (l.objects ?? []) as Slide['objects'],
    };
    for (const a of collectAssetIds(holder)) out.add(a);
  }
  // configuração de módulos e variáveis podem citar um asset por texto (conservador)
  assetsCitedIn(JSON.stringify([p.modules ?? [], p.variables, p.input ?? null]), p.assets, out);
  return out;
}

/**
 * Texto dos arquivos do projeto que o DOCUMENTO não carrega e que podem citar um asset pelo ID
 * (`"image": "0a1b2c3d4e5f6071"`): as TABELAS `data/*.json` (`Project.tables` — no SUB, as
 * imagens das cartas e dos tipos que a batalha mostra só existem lá), os MÓDULOS de script
 * (`ModuleDecl.entry = scripts/…`) e, se o chamador tiver, `patches/*.json`. Quem lê é a camada
 * de arquivos (E02: `ProjectSource`) — o núcleo não lê disco.
 */
export interface ExternalAssetTexts {
  /** Caminho relativo à pasta do projeto (`data/cartas.json`) → texto do arquivo. */
  readonly files: Readonly<Record<string, string>>;
}

/**
 * Arquivos que precisam estar em `ExternalAssetTexts.files` para afirmar "sem uso": as tabelas
 * declaradas e os módulos de script que não são da engine (`builtin:`).
 */
export function assetUsageFiles(project: Project): string[] {
  const out = new Set<string>(project.tables.map((t) => t.file));
  for (const m of project.modules ?? []) if (!m.entry.startsWith('builtin:')) out.add(m.entry);
  return [...out];
}

/**
 * Por que ainda não dá para afirmar "sem uso" (`null` = dá): seção não carregada, ou tabela/
 * script do projeto sem o texto em `external` (uma carta do SUB só é citada em `data/cartas.json`).
 */
export function assetUsageGap(doc: EditorDoc, external?: ExternalAssetTexts): string | null {
  if (!isFullyLoaded(doc)) return 'Espere o projeto terminar de carregar para limpar a mídia.';
  const missing = assetUsageFiles(doc.project).filter((f) => typeof external?.files[f] !== 'string');
  if (!missing.length) return null;
  const shown = missing.slice(0, 3).join(', ') + (missing.length > 3 ? ` e mais ${missing.length - 3}` : '');
  return `As tabelas e scripts do jogo (${shown}) ainda não foram lidos: a mídia usada só neles não pode ser conferida.`;
}

/**
 * Assets do manifesto que NENHUM slide, nem o `project.json`, nem as tabelas/scripts (e patches)
 * de `external` citam. `null` enquanto não dá para afirmar (`assetUsageGap`): seção não carregada
 * ou tabela/script do projeto sem o texto — uma seção ou tabela não lida pode usar o asset.
 * F7 (W15, G13 — pedido 1 da T1): a ORIGEM de uma imagem derivada usada (`AssetEntry.derivedFrom`) também conta
 * como usada (`withDerivationSources`, a regra de USO do formato): "Limpar mídia não usada" não apaga a original
 * para a qual o Redefinir/Restaurar Imagem volta.
 */
export function unusedAssets(doc: EditorDoc, external?: ExternalAssetTexts): AssetId[] | null {
  if (assetUsageGap(doc, external)) return null;
  const used = projectAssets(doc.project);
  for (const s of Object.values(doc.slides)) for (const a of assetsOfSlide(s)) used.add(a);
  for (const text of Object.values(external?.files ?? {})) assetsCitedIn(text, doc.project.assets, used);
  withDerivationSources(used, doc.project.assets);
  return Object.keys(doc.project.assets).filter((id) => !used.has(id));
}

export interface RemoveUnusedAssetsArgs {
  /** Só estes (e só se estiverem mesmo sem uso). Padrão: todos os de `unusedAssets`. */
  ids?: readonly AssetId[];
  /** Texto das tabelas/scripts/patches (`assetUsageFiles` são obrigatórios — senão recusa). */
  external?: ExternalAssetTexts;
}

/**
 * "Limpar mídia não usada": tira do manifesto os assets sem uso (padrão: todos os de
 * `unusedAssets`; com `ids`, só esses — e só se estiverem mesmo sem uso). Os ARQUIVOS em
 * `assets/` são apagados pela gravação (E02: `removedAssetFiles`). Recusa com seções ainda
 * carregando e sem o texto das tabelas/scripts do projeto (`assetUsageGap`).
 */
export const removeUnusedAssets = defineCommand<RemoveUnusedAssetsArgs>({
  id: 'asset.removeUnused',
  label: 'Limpar mídia não usada',
  apply(draft, args, ctx) {
    const base = baseDoc(draft);
    const gap = assetUsageGap(base, args.external);
    if (gap) throw new CommandError(gap);
    const unused = unusedAssets(base, args.external) ?? [];
    const pick = args.ids ? unused.filter((id) => args.ids?.includes(id)) : unused;
    if (!pick.length) return;
    for (const id of pick) delete draft.project.assets[id];
    ctx.warn(
      `${pick.length} ${pick.length === 1 ? 'mídia sem uso saiu' : 'mídias sem uso saíram'} do projeto (Ctrl+Z desfaz).`,
    );
  },
});

/**
 * Arquivos de asset que a gravação pode apagar: estavam em `saved` e saíram de `doc` (nenhuma
 * entrada que ficou usa o mesmo arquivo). Para o E02 (`changedSince` só fala de seções). Só
 * devolve caminhos `assets/<id>.<ext>` — nunca um arquivo de seção, tabela ou o `project.json`.
 */
export function removedAssetFiles(saved: EditorDoc, doc: EditorDoc): string[] {
  if (saved.project.assets === doc.project.assets) return [];
  const keep = new Set(Object.values(doc.project.assets).map((a) => a.file));
  const out = new Set<string>();
  for (const [id, a] of Object.entries(saved.project.assets))
    if (!doc.project.assets[id] && !keep.has(a.file) && isAssetFile(a.file)) out.add(a.file);
  return [...out];
}

// ---------------------------------------------------------------------------
// Amostras do teste de contrato (test/doc-contract.test.ts)
// ---------------------------------------------------------------------------

const SAMPLE_ENTRY: AssetEntry = {
  kind: 'image',
  mime: 'image/png',
  file: 'assets/0123456789abcdef.png',
  bytes: 10,
  w: 1,
  h: 1,
  originalName: 'nova.png',
  origin: [{ file: 'nova.png' }],
};

export const CONTRACT_SAMPLES: ContractSamples = {
  'asset.add': () => [{ entries: { '0123456789abcdef': SAMPLE_ENTRY } }],
  'asset.setImage': (f) => [{ slide: f.slide, id: f.image, asset: '0123456789abcdef', entry: SAMPLE_ENTRY }],
  'asset.removeUnused': () => [{}],
};

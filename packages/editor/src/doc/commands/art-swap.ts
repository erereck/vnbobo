/**
 * **Trocar por versões melhores…** (A1 — docs/PLANO_F7.md, F7_DESENHO §15): troca, numa ENTRADA de desfazer, cada
 * imagem escolhida pela versão melhor em TODAS as referências do projeto — fundo de slide, objeto imagem,
 * preenchimento de forma/imagem/texto, pôster, sobrescritas da F5 (pose), objetos dos layouts de jogo, "Trocar
 * imagem" das ações, retrato/poses dos personagens e a capa. Só o `asset` muda (e o `svg`, quando a versão nova é
 * vetorial): recorte, operações de cor, transparência e inserções de esticar ficam. Os assets NOVOS entram no mesmo
 * comando (bytes já no `PendingAssets` — a interface põe antes, como o "Alterar Imagem"). A imagem ANTIGA sai do
 * manifesto (e o arquivo, na próxima gravação — a mensagem diz) só quando nada mais a usa e a pessoa não pediu para
 * mantê-la (a janela não passa `dropUnused`) — o que exige o texto das tabelas e scripts do
 * projeto (`dropUnused`, a regra do "Limpar mídia não usada": uma carta do SUB só é citada em `data/*.json`); sem
 * esse texto, ou se algo ainda a cita, ela fica (o build publica toda imagem do manifesto).
 *
 * Substituição GLOBAL e uniforme: todo lugar gravado que diz "imagem antiga" passa a dizer "imagem nova" — então o que
 * cada slide mostra (próprio, herdado, sobrescrito, do layout) muda igual e as sobrescritas que escolhiam OUTRA imagem
 * continuam escolhendo-a. Objetos pelas operações do slide visto (`patchObject` no próprio slide, alcance "Sequência
 * toda"); depois os campos de slide (fundo, ações, sobrescritas — inclusive as que a compensação do vínculo acabou de
 * escrever) pelo valor ATUAL do rascunho.
 *
 * Projeto importado "em migração": asset novo é mudança ESTRUTURAL (EDITOR §8.4) e o importador de hoje apagaria a
 * troca ao reimportar — a interface só aplica depois de "Concluir migração" ou numa cópia (`art-swap/flow.ts`).
 */
import { current, isDraft, type Draft } from 'immer';
import type { AssetEntry, AssetId, Slide } from '@vnbobo/format';
import { CommandError, baseDoc, defineCommand, type ContractSamples } from '../command.ts';
import { isFullyLoaded, orderedSlideIds, type EditorDoc } from '../model.ts';
import { childrenOf, layoutSlideId, ownObjects, patchObject, rawSlide } from '../slide-view.ts';
import { ensureAsset, unusedAssets, type ExternalAssetTexts } from './assets.ts';

type DraftDoc = Draft<EditorDoc>;

/** Uma troca: a imagem `from` sai de todas as referências e entra `to` (com `svg`, a versão vetorial). */
export interface ArtSwap {
  readonly from: AssetId;
  readonly to: AssetId;
  readonly svg?: AssetId;
}

export interface SwapArtArgs {
  readonly swaps: readonly ArtSwap[];
  /** Entradas dos assets NOVOS (raster e SVG; bytes já no `PendingAssets`). */
  readonly entries?: Readonly<Record<AssetId, AssetEntry>>;
  /**
   * Texto das tabelas/scripts do projeto (`assetUsageFiles`): as imagens trocadas que ficarem SEM USO saem do
   * manifesto na mesma entrada. Ausente (ou faltando algum arquivo) = as antigas ficam.
   */
  readonly dropUnused?: ExternalAssetTexts;
}

/** MIME de imagem raster que pode ser o `asset` de uma `ImageRef` (o SVG só como `svg`). */
const RASTER = new Set(['image/png', 'image/jpeg', 'image/gif', 'image/webp', 'image/bmp']);

type SwapMap = ReadonlyMap<AssetId, ArtSwap>;

/** Chaves cujo valor é uma `ImageRef` (`ImageObject.image`, `Fill.image`, `ObjectOverride.image`, `MediaObject.poster`). */
const REF_KEYS: ReadonlySet<string> = new Set(['image', 'poster']);

/**
 * Cópia de `v` com as imagens trocadas — a MESMA referência quando nada muda (o chamador compara por `===`). Troca
 * as `ImageRef` (objeto com `asset` sob uma chave de `REF_KEYS`) e o `asset` das ações "Trocar imagem"
 * (`do: 'setImage'`); o resto (mídia, `raster`, sons) não é imagem de arte e fica.
 */
export function swapAssetsIn(key: string | null, v: unknown, map: SwapMap): unknown {
  if (Array.isArray(v)) {
    let out: unknown[] | null = null;
    v.forEach((item, i) => {
      const next = swapAssetsIn(null, item, map);
      if (next !== item) (out ??= v.slice())[i] = next;
    });
    return out ?? v;
  }
  if (!v || typeof v !== 'object') return v;
  const o = v as Record<string, unknown>;
  if (key !== null && REF_KEYS.has(key) && typeof o['asset'] === 'string') {
    const s = map.get(o['asset']);
    return s ? { ...o, asset: s.to, ...(s.svg ? { svg: s.svg } : {}) } : v;
  }
  if (o['do'] === 'setImage' && typeof o['asset'] === 'string') {
    const s = map.get(o['asset']);
    return s ? { ...o, asset: s.to } : v;
  }
  let out: Record<string, unknown> | null = null;
  for (const [k, child] of Object.entries(o)) {
    const next = swapAssetsIn(k, child, map);
    if (next !== child) (out ??= { ...o })[k] = next;
  }
  return out ?? v;
}

/** Valor atual (sem rascunho) de um pedaço do documento. */
function plain<T>(v: T): T {
  return isDraft(v) ? (current(v as Draft<T>) as T) : v;
}

/** Confere as trocas e devolve o mapa `from → troca` (recusa com a mensagem pt-BR). */
function checkSwaps(assets: Readonly<Record<AssetId, AssetEntry>>, swaps: readonly ArtSwap[]): Map<AssetId, ArtSwap> {
  if (!swaps.length) throw new CommandError('Nenhuma imagem escolhida para trocar.');
  const map = new Map<AssetId, ArtSwap>();
  for (const s of swaps) {
    if (map.has(s.from)) throw new CommandError(`A imagem ${s.from} aparece duas vezes na troca.`);
    if (s.from === s.to) throw new CommandError(`A imagem ${s.from} seria trocada por ela mesma.`);
    const from = assets[s.from];
    if (!from || from.kind !== 'image') throw new CommandError(`A imagem ${s.from} não está no projeto.`);
    const to = assets[s.to];
    if (!to || to.kind !== 'image' || !RASTER.has(to.mime)) {
      throw new CommandError(`A versão nova de ${s.from} precisa ser uma imagem PNG, JPEG, GIF, WebP ou BMP.`);
    }
    if (s.svg !== undefined) {
      const svg = assets[s.svg];
      if (!svg || svg.mime !== 'image/svg+xml')
        throw new CommandError(`A versão vetorial ${s.svg} não é um SVG do projeto.`);
    }
    map.set(s.from, s);
  }
  // troca encadeada (A → B e B → C) deixaria o resultado depender da ordem: recusa
  for (const s of swaps) {
    if (map.has(s.to)) throw new CommandError(`A imagem ${s.to} entra numa troca e sai em outra: escolha só uma.`);
  }
  return map;
}

/** Troca as imagens nos objetos PRÓPRIOS de um slide (ou pseudo-slide de layout), chave de topo por chave de topo. */
/** O pedaço de um objeto que a troca percorre (cru ou do slide visto, congelado). */
interface ObjectLike {
  readonly id: string;
  readonly kind: string;
  readonly children?: readonly ObjectLike[];
}

function swapObjects(draft: DraftDoc, slide: string, objects: readonly ObjectLike[], map: SwapMap): number {
  let n = 0;
  const visit = (list: readonly ObjectLike[]): void => {
    for (const o of list) {
      const patch: Record<string, unknown> = {};
      for (const [k, v] of Object.entries(o)) {
        if (k === 'id' || k === 'kind' || k === 'children') continue;
        const next = swapAssetsIn(k, v, map);
        if (next !== v) patch[k] = next;
      }
      if (Object.keys(patch).length) {
        // "Sequência toda": a troca vale para todos os slides que mostram este objeto (sem compensação)
        if (patchObject(draft, slide, o.id, patch, undefined, { scope: 'all' })) n++;
      }
      if (o.kind === 'group' && o.children) visit(o.children);
    }
  };
  visit(objects);
  return n;
}

/** Troca as imagens nos campos de um registro (slide, layout), menos as chaves listadas. Devolve quantos mudaram. */
function swapFields(target: Record<string, unknown>, skip: ReadonlySet<string>, map: SwapMap): number {
  let n = 0;
  const snap = plain(target);
  for (const [k, v] of Object.entries(snap)) {
    if (skip.has(k)) continue;
    const next = swapAssetsIn(k, v, map);
    if (next !== v) {
      target[k] = next;
      n++;
    }
  }
  return n;
}

const SLIDE_SKIP: ReadonlySet<string> = new Set(['id', 'objects']);
const LAYOUT_SKIP: ReadonlySet<string> = new Set(['id', 'objects']);

export const swapArt = defineCommand<SwapArtArgs>({
  id: 'asset.swapArt',
  label: (a) => (a.swaps.length > 1 ? 'Trocar por versões melhores' : 'Trocar por versão melhor'),
  apply(draft, args, ctx) {
    const base = baseDoc(draft);
    if (!isFullyLoaded(base)) throw new CommandError('Espere o projeto terminar de carregar para trocar as imagens.');
    for (const [id, entry] of Object.entries(args.entries ?? {})) ensureAsset(draft, id, entry);
    const map = checkSwaps(draft.project.assets as Readonly<Record<AssetId, AssetEntry>>, args.swaps);
    let changed = 0;
    // 1. objetos PRÓPRIOS de cada slide e de cada layout (operações do slide visto)
    for (const id of orderedSlideIds(base.project)) {
      const raw = rawSlide(base, id);
      if (raw) changed += swapObjects(draft, id, ownObjects(raw) as unknown as readonly ObjectLike[], map);
    }
    for (const l of base.project.layouts ?? []) {
      const sid = layoutSlideId(l.id);
      changed += swapObjects(draft, sid, childrenOf(base, sid, null) as unknown as readonly ObjectLike[], map);
    }
    // 2. campos de slide (fundo, ações, sobrescritas…) pelo valor ATUAL — a compensação do passo 1 já está lá
    for (const id of orderedSlideIds(base.project)) {
      const s = draft.slides[id] as Slide | undefined;
      if (s) changed += swapFields(s as unknown as Record<string, unknown>, SLIDE_SKIP, map);
    }
    // 3. layouts (vagas e o resto), personagens e capa
    for (const l of draft.project.layouts ?? []) {
      changed += swapFields(l as unknown as Record<string, unknown>, LAYOUT_SKIP, map);
    }
    for (const c of draft.project.characters ?? []) {
      const icon = c.icon ? map.get(c.icon) : undefined;
      if (icon) {
        c.icon = icon.to;
        changed++;
      }
      if (c.sprites) {
        const next = Object.fromEntries(Object.entries(plain(c.sprites)).map(([k, a]) => [k, map.get(a)?.to ?? a]));
        if (Object.entries(next).some(([k, a]) => c.sprites?.[k] !== a)) {
          c.sprites = next;
          changed++;
        }
      }
    }
    const cover = draft.project.cover;
    const cs = cover?.image ? map.get(cover.image) : undefined;
    if (cover && cs) {
      cover.image = cs.to;
      changed++;
    }
    if (!changed) throw new CommandError('As imagens escolhidas não aparecem em nenhum slide, layout ou personagem.');
    // 4. as antigas que ficaram sem uso saem (com o texto das tabelas/scripts — senão não dá para afirmar)
    let dropped = 0;
    if (args.dropUnused) {
      const unused = new Set(unusedAssets(current(draft) as EditorDoc, args.dropUnused) ?? []);
      for (const s of args.swaps) {
        if (unused.has(s.from)) {
          delete draft.project.assets[s.from];
          dropped++;
        }
      }
    }
    const n = args.swaps.length;
    const kept = n - dropped;
    ctx.warn(
      `${n === 1 ? '1 imagem trocada' : `${n} imagens trocadas`} pela versão melhor em todo o projeto.` +
        (dropped
          ? ` ${dropped === 1 ? 'A versão antiga saiu' : `${dropped} versões antigas saíram`} do projeto (sem uso): ao salvar, ${dropped === 1 ? 'o arquivo dela sai' : 'os arquivos delas saem'} da pasta do projeto.`
          : '') +
        (kept
          ? ` ${kept === 1 ? 'A antiga continua' : `${kept} antigas continuam`} na mídia do projeto (alguma tabela, script ou ação ainda pode usar — "Limpar mídia não usada" confere).`
          : '') +
        ' Ctrl+Z desfaz.',
    );
  },
});

// ---------------------------------------------------------------------------
// Amostras do teste de contrato (test/doc-contract.test.ts)
// ---------------------------------------------------------------------------

const NEW_PNG = '5a5a5a5a5a5a5a5a';
const NEW_SVG = '6b6b6b6b6b6b6b6b';
const NEW_BG = '7c7c7c7c7c7c7c7c';

const entry = (id: string, mime: string, ext: string, w: number, h: number): AssetEntry => ({
  kind: 'image',
  mime,
  file: `assets/${id}.${ext}`,
  bytes: 100,
  w,
  h,
  originalName: `${id}.${ext}`,
  origin: [{ file: `${id}.${ext}` }],
});

export const CONTRACT_SAMPLES: ContractSamples = {
  'asset.swapArt': (f) => [
    // a imagem do grupo girado (e o retrato do personagem que usa a mesma imagem), com a versão vetorial
    {
      swaps: [{ from: f.asset, to: NEW_PNG, svg: NEW_SVG }],
      entries: {
        [NEW_PNG]: entry(NEW_PNG, 'image/png', 'png', 40, 40),
        [NEW_SVG]: entry(NEW_SVG, 'image/svg+xml', 'svg', 40, 40),
      },
    },
    // duas de uma vez: a do objeto e a do FUNDO de outro slide
    {
      swaps: [
        { from: f.asset, to: NEW_PNG },
        { from: 'b2b2b2b2b2b2b2b2', to: NEW_BG },
      ],
      entries: {
        [NEW_PNG]: entry(NEW_PNG, 'image/png', 'png', 40, 40),
        [NEW_BG]: entry(NEW_BG, 'image/png', 'png', 1920, 1080),
      },
    },
  ],
};

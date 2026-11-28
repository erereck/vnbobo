/**
 * Ponte fonte de projeto → `AssetResolver` do @vnbobo/render e instalação das fontes livres.
 * O MESMO renderer do player desenha o palco e as miniaturas (DIRECAO #23).
 *
 * Assets INSERIDOS e ainda não gravados (`PendingAssets`, docs/EDITOR.md §8.6) saem pela URL
 * `blob:` deles — o servidor/pasta só tem o arquivo depois do Salvar.
 */
import type { FontSubstitution, Project } from '@vnbobo/format';
import { installFontCss, type AssetResolver, type RenderContext } from '@vnbobo/render';
import { withFolderColorBake } from '../image-tools/bake-folder.ts';
import type { EditorStore } from '../doc/store.ts';
import { pendingAssetsForSource } from './pending-assets.ts';
import type { ImageUrlOptions, ProjectSource } from './source.ts';

export interface EditorAssetResolver extends AssetResolver {
  /** Variante REDUZIDA para miniaturas (largura máxima em px de tela) — E04. */
  thumbUrl(ref: Parameters<AssetResolver['imageUrl']>[0], maxWidthPx: number): string;
}

/**
 * O resolvedor do editor para a fonte. Pasta do computador: as operações de cor assadas no navegador (F7, M1 —
 * `withFolderColorBake`; sem canvas fora da tela, o MESMO resolvedor de antes).
 */
export function assetResolverFor(source: ProjectSource): EditorAssetResolver {
  return withFolderColorBake(plainResolverFor(source), source);
}

function plainResolverFor(source: ProjectSource): EditorAssetResolver {
  const pending = (): ReturnType<typeof pendingAssetsForSource> => pendingAssetsForSource(source);
  const image = (
    ref: Parameters<AssetResolver['imageUrl']>[0],
    displayPt?: { w: number; h: number },
    opts?: ImageUrlOptions,
  ): string => pending()?.urlOf(ref.asset) ?? source.imageUrl(ref, displayPt, opts);
  return {
    imageUrl: (ref, displayPt) => image(ref, displayPt),
    mediaUrl: (asset) => pending()?.urlOf(asset) ?? source.mediaUrl(asset),
    thumbUrl: (ref, maxWidthPx) => image(ref, undefined, { maxWidthPx }),
  };
}

/** Contexto de render do editor (sem interatividade; `still` nas miniaturas). */
export function renderContextFor(
  project: Pick<Project, 'stage' | 'fonts'>,
  assets: AssetResolver,
  mode: 'editor' | 'still',
  doc?: Document,
): RenderContext {
  return { project, assets, mode, ...(doc ? { document: doc } : {}) };
}

/** Injeta o `@font-face` das fontes livres do projeto (idempotente). */
export function installProjectFonts(source: ProjectSource, doc: Document = document): Promise<void> {
  const url = source.fontCssUrl();
  return url ? installFontCss(doc, url) : Promise.resolve();
}

/** As famílias LIVRES (web) que as substituições do projeto pedem. */
function webFamilies(subs: Readonly<Record<string, FontSubstitution>>): string[] {
  return [...new Set(Object.values(subs).map((x) => x.family))];
}

/**
 * W18 (avancado-06): instala o `@font-face` das famílias que o DOCUMENTO passa a usar depois de aberto (Slide Mestre ›
 * Inserir modelo com Caladea/Comic Relief, a fonte escolhida na faixa, o colar de outro projeto…). O `fonts.css` da
 * abertura vem do `project.json` GRAVADO: sem isto o palco e o F5 desenhavam a fonte genérica (outras larguras e
 * quebras de linha) até salvar e reabrir o projeto. A cada abertura (época nova) pede TODAS as famílias do documento
 * (cobre também o que veio do diário de recuperação); depois, só as novas. Devolve o "desligar".
 */
export function watchProjectFonts(
  store: EditorStore,
  sourceOf: () => ProjectSource | null,
  doc: Document = document,
): () => void {
  let epoch = -1;
  let subs: unknown = null;
  let known = new Set<string>();
  const check = (): void => {
    const st = store.getState();
    const d = st.doc;
    if (!d) return;
    const cur = d.project.fonts.substitutions;
    if (st.epoch !== epoch) {
      epoch = st.epoch;
      known = new Set();
      subs = null;
    }
    if (cur === subs) return;
    const fresh = webFamilies(cur).filter((f) => !known.has(f));
    const url = fresh.length ? (sourceOf()?.fontCssUrlFor?.(fresh) ?? null) : null;
    if (fresh.length && !url) return; // sem fonte (ainda): a próxima mudança tenta de novo
    subs = cur;
    if (!url) return;
    for (const f of fresh) known.add(f);
    void installFontCss(doc, url).catch(() => undefined);
  };
  check();
  return store.subscribe(check);
}

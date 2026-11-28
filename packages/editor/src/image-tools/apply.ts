/**
 * "Manter Alterações" das ferramentas de imagem (M1): o Worker codifica o PNG e calcula o SHA-256; aqui só monta a
 * `AssetEntry` (com a origem que diz de onde a imagem saiu) e despacha `picture.derive` com os bytes no
 * `PendingAssets` (`dispatchWithMedia` do E08 — o palco remonta já com a URL `blob:`; o diário guarda para o
 * "Recuperar"). Uma entrada de desfazer.
 *
 * Refazer numa imagem que JÁ é derivada parte da ORIGINAL (como o PowerPoint, que reabre a remoção sobre a foto
 * original): a origem da imagem nova aponta para a original de verdade — derivadas não se encadeiam, e o Restaurar
 * sempre volta à original.
 *
 * As "Definir Cor Transparente" exatas do começo da lista (`opsToBake`) foram ASSADAS pelo motor (a janela as
 * mandou no `open`): a origem as grava (`:clr:`), o comando as tira do `ImageRef` e o Restaurar as devolve.
 *
 * F7 (W15, G13): a entrada leva também `AssetEntry.derivedFrom` (`{ asset: <original>, op, at }` — o campo do FORMATO,
 * §6.3: a integridade avisa de origem que sumiu e o build o ignora). A origem-contorno (`derivationOrigin`) CONTINUA:
 * ela guarda o que o campo do formato não tem (a versão vetorial `:svg:` e as cores assadas `:clr:`) e é o que os
 * comandos de `doc/commands/image-tools.ts` leem hoje (`derivationOf`). Projetos que só têm a origem-contorno ganham o
 * campo ao abrir (`io/derivations.ts`).
 */
import type { AssetEntry, AssetId } from '@vnbobo/format';
import type { EditorEnv } from '../app/env.tsx';
import {
  deriveImage,
  derivationOf,
  derivationOrigin,
  derivedName,
  opsToBake,
  type DerivedOp,
  type TransparentClrChange,
} from '../doc/commands/image-tools.ts';
import { readObject } from '../doc/slide-view.ts';
import { dispatchWithMedia } from '../insert/files.ts';
import type { ImageToolsClient } from './client.ts';
import type { ImageTarget } from './state.ts';

export interface ApplyResult {
  readonly status: 'applied' | 'unchanged' | 'refused' | 'error';
  readonly message?: string;
  readonly asset?: AssetId;
  /** Tempos (ms): codificar no Worker e o total até o comando entrar. */
  readonly ms?: Readonly<Record<string, number>>;
}

/** De onde a ferramenta parte: a ORIGINAL quando a imagem atual já é derivada (e a original ainda existe). */
export function sourceOf(
  target: ImageTarget,
  assets: Readonly<Record<AssetId, AssetEntry>>,
): { asset: AssetId; entry: AssetEntry | undefined } {
  const d = derivationOf(target.entry);
  if (d && assets[d.source]) return { asset: d.source, entry: assets[d.source] };
  return { asset: target.asset, entry: target.entry };
}

export async function applyDerived(
  env: EditorEnv,
  client: ImageToolsClient,
  session: number,
  target: ImageTarget,
  op: DerivedOp,
  opts: {
    everywhere?: boolean;
    /** As cores que a janela mandou assar no `open` (padrão: `opsToBake` do objeto agora — o mesmo, janela modal). */
    baked?: readonly TransparentClrChange[];
  } = {},
): Promise<ApplyResult> {
  const t0 = performance.now();
  const doc = env.store.getState().doc;
  if (!doc) return { status: 'refused', message: 'Nenhum projeto aberto.' };
  const { asset: source, entry: src } = sourceOf(target, doc.project.assets);
  const reply = await client.request({ type: 'encode', session, ...(src?.dpi ? { dpi: src.dpi } : {}) });
  if (reply.type === 'error') return { status: 'error', message: reply.message };
  if (reply.type !== 'encoded') return { status: 'error', message: 'resposta inesperada do Worker' };
  const id = reply.sha256.slice(0, 16);
  if (id === source || id === target.asset) return { status: 'unchanged', message: 'Nada mudou na imagem.' };
  // a versão vetorial da original (volta no Restaurar): a guardada na derivação, ou a do objeto
  const o = readObject(doc, target.slide, target.object);
  const svg = derivationOf(target.entry)?.svg ?? (o?.kind === 'image' ? o.image.svg : undefined);
  const name = src?.originalName ?? 'imagem.png';
  const baked = opts.baked ?? opsToBake(doc, target.slide, target.object);
  const entry: AssetEntry = {
    kind: 'image',
    mime: 'image/png',
    file: `assets/${id}.png`,
    bytes: reply.bytes,
    w: reply.w,
    h: reply.h,
    hasAlpha: true,
    ...(src?.dpi ? { dpi: { ...src.dpi } } : {}),
    originalName: derivedName(name, op),
    origin: [derivationOrigin({ op, source, ...(svg ? { svg } : {}), ...(baked.length ? { baked } : {}) }, name)],
    // F7 (W15, G13): de onde saiu, no formato (a origem-contorno acima guarda o resto: `svg` e as cores assadas)
    derivedFrom: { asset: source, op, at: new Date().toISOString() },
  };
  const ok = dispatchWithMedia(env, [{ id, entry, blob: reply.blob }], deriveImage, {
    slide: target.slide,
    id: target.object,
    asset: id,
    entry,
    ...(opts.everywhere ? { everywhere: true } : {}),
  });
  if (!ok) return { status: 'refused' };
  return { status: 'applied', asset: id, ms: { ...reply.ms, total: performance.now() - t0 } };
}

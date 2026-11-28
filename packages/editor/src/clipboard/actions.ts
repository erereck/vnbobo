/**
 * Ações da ÁREA DE TRANSFERÊNCIA, do PINCEL e dos SEMELHANTES (dono: E06 — docs/EDITOR.md §4.3, §10),
 * usadas pelos comandos de interface (`commands-ui/clipboard.commands.ts`), pelos ouvintes de
 * `copy`/`cut`/`paste` do documento (`clipboard.overlay.tsx`) e pelos menus.
 *
 * Teclado × botão: Ctrl+C/X/V deixam o navegador disparar os eventos NATIVOS `copy`/`cut`/`paste`
 * (sem pedir permissão — medido no Edge: o evento chega com o foco no palco ou nas miniaturas, sem
 * texto selecionado), e o ouvinte põe/lê o pacote no `clipboardData`. Os botões da faixa e os menus
 * não têm evento: copiam pela API assíncrona (`navigator.clipboard.write`) e colam pela memória da
 * janela (o que foi copiado aqui) ou, se o navegador deixar, pelo `navigator.clipboard.read`.
 *
 * Nada aqui muda o documento sem comando: colar = `pasteObjects`/`pasteSlides`; recortar = copiar +
 * excluir NUMA entrada ("Recortar"); Pincel = `formatObjects`.
 */
import {
  newUlid,
  type AssetEntry,
  type AssetId,
  type ObjectId,
  type SceneObject,
  type ShapeObject,
  type SlideId,
} from '@vnbobo/format';
import type { EditorEnv } from '../app/env.tsx';
import {
  cutRelinks,
  cutRestores,
  formatObjects,
  formatOf,
  pasteObjects,
  pasteSlides,
  relinkValue,
  type ClipPackage,
  type PaintFormat,
} from '../doc/commands/arrange.ts';
import { deleteObjects, DUPLICATE_OFFSET_PT } from '../doc/commands/objects.ts';
import { HUD_SLIDE_LOCKED, hudAmong } from '../doc/f6.ts';
import { findSimilar } from '../doc/similar.ts';
import { step } from '../doc/transaction.ts';
import { assetIdOf } from '../io/hash.ts';
import { pendingAssetsOf } from '../io/pending-assets.ts';
import type { ProjectSource } from '../io/source.ts';
import { isSwitchable } from '../io/switchable.ts';
import { deleteSlidesFromUi } from '../thumbnails/delete.ts';
import {
  CLIP_MIME,
  objectsPackage,
  packagePlainText,
  packageText,
  parsePackage,
  slidesPackage,
  WEB_CLIP_MIME,
} from './package.ts';
import {
  clipboardExt,
  clipOf,
  copiedFormat,
  rememberClip,
  setCopiedFormat,
  setPainter,
  setSimilarSet,
  similarSet,
  similarTargets,
  type ClipMemory,
} from './state.ts';

const st = (env: EditorEnv) => env.store.getState();

/** Fonte CONCRETA do projeto aberto (a da janela é trocável: muda ao abrir outro projeto). */
function concreteSource(env: EditorEnv): ProjectSource | null {
  const s = env.source;
  return isSwitchable(s) ? s.target : s;
}

/** URL absoluta do arquivo de um asset (para colar em outra janela/aba do mesmo editor). */
function assetUrlOf(source: ProjectSource | null): (id: AssetId) => string | null {
  return (id) => {
    if (!source) return null;
    try {
      const href = typeof location !== 'undefined' ? location.href : 'http://localhost/';
      const u = new URL(source.mediaUrl(id), href);
      return u.protocol === 'blob:' ? null : u.href;
    } catch {
      return null;
    }
  };
}

// ---------------------------------------------------------------------------
// Copiar / Recortar
// ---------------------------------------------------------------------------

/** O que copiar agora: slides (foco nas miniaturas) ou objetos (palco com seleção). */
export function copyTarget(env: EditorEnv): 'slides' | 'objects' | null {
  const s = st(env);
  if (!s.doc || s.view.editingText) return null;
  if (s.view.focus === 'slides') return s.selection.slides.length ? 'slides' : null;
  return s.selection.objects.length && s.selection.slide ? 'objects' : null;
}

/**
 * Monta o pacote da seleção e guarda EM MEMÓRIA (com a fonte de origem e os bytes ainda não
 * gravados). `null` = nada para copiar. Não mexe no documento.
 */
export function copySelection(env: EditorEnv, opts: { cut?: boolean } = {}): ClipPackage | null {
  const s = st(env);
  const doc = s.doc;
  const target = copyTarget(env);
  if (!doc || !target) return null;
  const source = concreteSource(env);
  const base = { clipId: newUlid(), ...(opts.cut ? { cut: true } : {}), urlOf: assetUrlOf(source) };
  const pkg =
    target === 'slides'
      ? slidesPackage(doc, s.selection.slides, base)
      : objectsPackage(doc, s.selection.slide as SlideId, s.selection.objects, base);
  if (!pkg) return null;
  // bytes de assets inseridos e ainda não gravados na origem (somem ao gravar/trocar de projeto)
  const blobs = new Map<AssetId, Blob>();
  const pending = pendingAssetsOf(env.store);
  for (const id of Object.keys(pkg.assets)) {
    const p = pending.get(id);
    if (p) blobs.set(id, p.blob);
  }
  rememberClip(env.store, { pkg, source, blobs });
  return pkg;
}

/**
 * Recortar = o pacote + excluir a seleção (objetos: UMA entrada "Recortar"; slides: pelas regras do
 * Excluir — os links que levavam a eles vão ao vizinho — e o que o Excluir levou a outro lugar fica
 * na memória: o colar que devolve o slide com o mesmo ID devolve os links também = MOVER).
 */
export function cutSelection(env: EditorEnv): ClipPackage | null {
  const s = st(env);
  const before = s.doc;
  // F6 (PLANO_F6 L01): o slide do HUD do capítulo não é recortado — nem pelo botão (desabilitado) nem pelo Ctrl+X,
  // que chega aqui pelo evento NATIVO `cut` (o colar o devolveria como slide comum, sem o HUD)
  if (before && copyTarget(env) === 'slides' && hudAmong(before.project, s.selection.slides)) {
    s.notify('warning', HUD_SLIDE_LOCKED);
    return null;
  }
  const pkg = copySelection(env, { cut: true });
  if (!pkg || !before) return null;
  if (pkg.kind === 'slides') {
    // só o que foi para o pacote (um slide de seção ainda lendo não iria e seria perdido)
    const ids = (pkg.slides ?? []).map((x) => x.id);
    if (deleteSlidesFromUi(env, ids)) {
      const after = st(env).doc;
      const mem = clipOf(env.store);
      if (after && mem?.pkg === pkg) {
        const relinks = cutRelinks(before, after, ids);
        if (relinks.length) mem.relinks = relinks;
        // a promoção de uma base recortada (o herdeiro com os objetos dela): o colar do MOVER desfaz (V08)
        const restores = cutRestores(before, after, ids);
        if (restores.length) mem.restores = restores;
        const links = relinks.filter((r) => r.slide !== null).length;
        if (links)
          st(env).notify(
            'info',
            `Colar (Ctrl+V) devolve o slide recortado e ${links === 1 ? 'o link que levava a ele' : `os ${links} links que levavam a ele`}.`,
          );
      }
    }
  } else {
    const slide = s.selection.slide as SlideId;
    s.dispatchBatch('Recortar', [step(deleteObjects, { slide, ids: s.selection.objects })]);
  }
  return pkg;
}

/** Põe o pacote no `clipboardData` de um evento `copy`/`cut` do teclado. */
export function fillClipboardData(data: DataTransfer, pkg: ClipPackage): void {
  const text = packageText(pkg);
  data.setData('text/plain', text);
  try {
    data.setData(CLIP_MIME, text);
  } catch {
    // tipo próprio recusado: o texto basta
  }
}

/** Botão Copiar/Recortar: grava no sistema pela API assíncrona (falhou = fica a memória). */
export async function writeSystemClipboard(pkg: ClipPackage): Promise<boolean> {
  const clip = typeof navigator !== 'undefined' ? navigator.clipboard : undefined;
  if (!clip) return false;
  const text = packageText(pkg);
  try {
    if (typeof ClipboardItem !== 'undefined' && clip.write) {
      await clip.write([
        new ClipboardItem({
          'text/plain': new Blob([text], { type: 'text/plain' }),
          [WEB_CLIP_MIME]: new Blob([text], { type: WEB_CLIP_MIME }),
        }),
      ]);
      return true;
    }
  } catch {
    // formato "web" sem suporte: só o texto
  }
  try {
    await clip.writeText(text);
    return true;
  } catch {
    return false;
  }
}

// ---------------------------------------------------------------------------
// Colar
// ---------------------------------------------------------------------------

/** Bytes de um asset na fonte de origem (arquivo pela pasta; senão pela URL de mídia). */
async function readFromSource(source: ProjectSource, id: AssetId, entry: AssetEntry): Promise<Blob | null> {
  try {
    const bytes = await source.fs?.read(entry.file);
    if (bytes) return new Blob([bytes as BlobPart], { type: entry.mime });
  } catch {
    // tenta a URL
  }
  return fetchBlob(source.mediaUrl(id), entry.mime);
}

async function fetchBlob(url: string | undefined, mime: string): Promise<Blob | null> {
  if (!url || typeof fetch !== 'function') return null;
  try {
    const r = await fetch(url);
    if (!r.ok) return null;
    const b = await r.blob();
    return b.type === mime ? b : new Blob([await b.arrayBuffer()], { type: mime });
  } catch {
    return null;
  }
}

/**
 * Traz para o `PendingAssets` do projeto de DESTINO os bytes dos assets do pacote que ele não tem
 * (colar de outro projeto) — antes do despacho, para o palco já achar a imagem. Devolve quantos não
 * deu para trazer.
 */
async function bringBytes(env: EditorEnv, pkg: ClipPackage, mem: ClipMemory | null): Promise<number> {
  const doc = st(env).doc;
  if (!doc) return 0;
  const pending = pendingAssetsOf(env.store);
  let missing = 0;
  for (const [id, entry] of Object.entries(pkg.assets)) {
    if (doc.project.assets[id] || pending.has(id)) continue;
    let blob = mem?.blobs.get(id) ?? null;
    if (!blob && mem?.source) blob = await readFromSource(mem.source, id, entry);
    if (!blob) blob = await fetchBlob(pkg.assetUrls?.[id], entry.mime);
    if (blob) pending.put(id, entry.file, blob);
    else missing++;
  }
  return missing;
}

export interface PasteOutcome {
  ok: boolean;
  kind: 'objects' | 'slides' | 'text' | 'image' | null;
}

/** Cola um pacote (da memória desta janela, ou lido do sistema). */
export async function pastePackage(env: EditorEnv, pkg: ClipPackage, memIn: ClipMemory | null): Promise<PasteOutcome> {
  const s = st(env);
  const doc = s.doc;
  const slide = s.selection.slide;
  if (!doc || !slide) {
    s.notify('info', 'Abra um slide para colar.');
    return { ok: false, kind: null };
  }
  // pacote de outra janela: vira a memória desta (as colagens seguintes deslocam)
  let mem = memIn;
  if (!mem || mem.pkg.clipId !== pkg.clipId) {
    rememberClip(env.store, { pkg, source: null, blobs: new Map() });
    mem = clipOf(env.store);
  }
  const missing = await bringBytes(env, pkg, mem);
  const extras = {
    assets: pkg.assets,
    ...(pkg.variables ? { variables: pkg.variables } : {}),
    ...(pkg.tracks ? { tracks: pkg.tracks } : {}),
    ...(pkg.fonts ? { fonts: pkg.fonts } : {}),
    ...(pkg.modules ? { modules: pkg.modules } : {}),
    ...(pkg.tables ? { tables: pkg.tables } : {}),
  };
  const first = (mem?.pasted ?? 0) === 0;
  const moving = !!pkg.cut && first;
  let ok: boolean;
  if (pkg.kind === 'slides') {
    // recortado no MESMO projeto: o slide volta com o mesmo ID quando ele está livre (a 1ª colagem;
    // ou de novo, depois de desfazer a colagem) e, com ele, os links que o recorte levou ao vizinho
    const keepIds = !!pkg.cut && pkg.source.projectId === doc.project.id;
    const same = keepIds && mem?.pkg.clipId === pkg.clipId;
    const relinks = same ? mem?.relinks : undefined;
    const restores = same ? mem?.restores : undefined;
    ok = s.dispatch(pasteSlides, {
      slides: pkg.slides ?? [],
      after: slide,
      keepIds,
      // MOVER um slide da F5 (V08): ele volta pelo cru — o layout e a herança continuam — e a promoção que o recorte
      // fez (a base recortada sozinha) é desfeita
      ...(keepIds && pkg.raw?.length ? { raw: pkg.raw } : {}),
      ...(relinks?.length ? { relinks } : {}),
      ...(restores?.length ? { restores } : {}),
      ...extras,
    });
    if (ok) {
      s.setView({ focus: 'slides' });
      const now = st(env).doc;
      const back =
        now && relinks ? relinks.filter((r) => r.slide !== null && relinkValue(now, r) === r.from).length : 0;
      if (back)
        st(env).notify('info', `${back === 1 ? '1 link voltou' : `${back} links voltaram`} a levar ao slide colado.`);
    }
  } else {
    const count = mem?.pastes.get(slide) ?? 0;
    const sameSlide = pkg.source.slide === slide && pkg.source.projectId === doc.project.id;
    const offset = DUPLICATE_OFFSET_PT * ((sameSlide && !moving ? 1 : 0) + count);
    ok = s.dispatch(pasteObjects, {
      slide,
      objects: pkg.objects ?? [],
      offset,
      keepIdentity: moving,
      ...extras,
    });
    if (ok) {
      mem?.pastes.set(slide, count + 1);
      if (s.view.focus !== 'canvas') s.setView({ focus: 'canvas' });
    }
  }
  if (ok && mem) mem.pasted++;
  if (ok && missing) {
    st(env).notify(
      'warning',
      `${missing} imagem(ns)/som(ns) não puderam ser trazidos do outro projeto (Verificar Jogo mostra).`,
    );
  }
  return { ok, kind: pkg.kind };
}

/** Uma caixa de texto com o texto colado de fora (sem formatação), no meio do slide. */
export function textBoxFor(text: string, stage: { w: number; h: number }, slide: SlideId): ShapeObject {
  const lines = text.replace(/\r\n?/g, '\n').replace(/\n+$/, '').split('\n');
  const size = 18;
  const longest = Math.max(1, ...lines.map((l) => l.length));
  const w = Math.min(stage.w * 0.8, Math.max(120, longest * size * 0.5 + 14.4));
  const h = Math.min(stage.h * 0.9, lines.length * size * 1.2 + 7.2);
  return {
    id: `${slide}/0`,
    name: 'CaixaDeTexto',
    kind: 'shape',
    x: Math.round((stage.w - w) / 2),
    y: Math.round((stage.h - h) / 2),
    w: Math.round(w * 1000) / 1000,
    h: Math.round(h * 1000) / 1000,
    geometry: { preset: 'rect' },
    fill: { type: 'none' },
    text: {
      insets: { l: 7.2, t: 3.6, r: 7.2, b: 3.6 },
      anchor: 't',
      wrap: true,
      autofit: 'shape',
      paragraphs: lines.map((l) => ({ runs: [{ text: l, font: 'Calibri', size, color: '#000000' }] })),
    },
  };
}

/** Cola TEXTO de fora (de outro programa): caixa de texto nova no slide. */
export function pasteText(env: EditorEnv, text: string): PasteOutcome {
  const s = st(env);
  const slide = s.selection.slide;
  if (!s.doc || !slide || !text.trim()) return { ok: false, kind: null };
  const stage = { w: s.doc.project.stage?.w ?? 960, h: s.doc.project.stage?.h ?? 540 };
  const ok = s.dispatch(pasteObjects, { slide, objects: [textBoxFor(text, stage, slide)], label: 'Colar texto' });
  if (ok && s.view.focus !== 'canvas') s.setView({ focus: 'canvas' });
  return { ok, kind: 'text' };
}

/** Extensão de arquivo pelo MIME (as da importação). */
const EXT: Readonly<Record<string, string>> = {
  'image/png': 'png',
  'image/jpeg': 'jpg',
  'image/gif': 'gif',
  'image/webp': 'webp',
  'image/svg+xml': 'svg',
  'image/bmp': 'bmp',
};

/** Tamanho em px de uma imagem (`null` = o navegador não decodificou). */
async function imageSize(blob: Blob): Promise<{ w: number; h: number } | null> {
  try {
    if (typeof createImageBitmap === 'function') {
      const bmp = await createImageBitmap(blob);
      const size = { w: bmp.width, h: bmp.height };
      bmp.close?.();
      return size.w > 0 && size.h > 0 ? size : null;
    }
  } catch {
    // formato que o navegador não lê
  }
  return null;
}

/**
 * Cola uma IMAGEM de fora (print, imagem copiada de outro programa — a transparência do PNG fica):
 * asset novo pelo hash dos bytes (mesma imagem = mesmo asset), bytes no `PendingAssets` ANTES do
 * despacho, objeto no tamanho natural (96 ppp) limitado ao slide e centralizado. O E08 (Inserir ›
 * Imagens) pode reaproveitar.
 */
export async function pasteImage(
  env: EditorEnv,
  blob: Blob,
  name = 'imagem colada',
  sizePx?: { w: number; h: number },
): Promise<PasteOutcome> {
  const s = st(env);
  const slide = s.selection.slide;
  const mime = blob.type || 'image/png';
  const ext = EXT[mime];
  if (!s.doc || !slide || !ext) return { ok: false, kind: null };
  const bytes = new Uint8Array(await blob.arrayBuffer());
  const id = await assetIdOf(bytes);
  const size = sizePx ?? (await imageSize(blob)) ?? { w: 320, h: 240 };
  const stage = { w: s.doc.project.stage?.w ?? 960, h: s.doc.project.stage?.h ?? 540 };
  let w = size.w * 0.75;
  let h = size.h * 0.75;
  const k = Math.min(1, stage.w / w, stage.h / h);
  w *= k;
  h *= k;
  const entry: AssetEntry = {
    kind: 'image',
    mime,
    file: `assets/${id}.${ext}`,
    bytes: bytes.byteLength,
    w: size.w,
    h: size.h,
    originalName: `${name}.${ext}`,
    origin: [{ file: 'área de transferência' }],
  };
  const pending = pendingAssetsOf(env.store);
  const known = !!s.doc.project.assets[id] || pending.has(id);
  if (!known) pending.put(id, entry.file, new Blob([bytes], { type: mime }));
  const image: SceneObject = {
    id: `${slide}/0`,
    name: 'Imagem',
    kind: 'image',
    x: Math.round(((stage.w - w) / 2) * 1000) / 1000,
    y: Math.round(((stage.h - h) / 2) * 1000) / 1000,
    w: Math.round(w * 1000) / 1000,
    h: Math.round(h * 1000) / 1000,
    image: { asset: id },
  };
  const ok = s.dispatch(pasteObjects, { slide, objects: [image], assets: { [id]: entry }, label: 'Colar imagem' });
  if (!ok && !known) pending.delete([id]);
  if (ok && s.view.focus !== 'canvas') s.setView({ focus: 'canvas' });
  return { ok, kind: 'image' };
}

/**
 * Colar do evento NATIVO `paste` (Ctrl+V): o pacote do VNbobo (desta janela = a memória, com os
 * bytes; de outra = o JSON com as URLs), senão uma imagem, senão texto. `null` = nada a colar.
 */
export async function pasteFromData(env: EditorEnv, data: DataTransfer | null): Promise<PasteOutcome | null> {
  const mem = clipOf(env.store);
  const text = data?.getData(CLIP_MIME) || data?.getData('text/plain') || '';
  const pkg = parsePackage(text);
  if (pkg) return pastePackage(env, mem && mem.pkg.clipId === pkg.clipId ? mem.pkg : pkg, mem);
  const file = [...(data?.files ?? [])].find((f) => f.type.startsWith('image/'));
  if (file) return pasteImage(env, file, file.name.replace(/\.[^.]+$/, '') || 'imagem colada');
  if (text.trim()) return pasteText(env, text);
  // nada no sistema (o navegador não deixou gravar?): o que foi copiado aqui
  if (mem) return pastePackage(env, mem.pkg, mem);
  return null;
}

/**
 * Botão Colar / menu: lê o sistema pela API assíncrona quando o navegador deixa (pode pedir
 * permissão); sem ela, cola o que foi copiado nesta janela.
 */
export async function pasteFromButton(env: EditorEnv): Promise<PasteOutcome | null> {
  const mem = clipOf(env.store);
  const clip = typeof navigator !== 'undefined' ? navigator.clipboard : undefined;
  if (clip?.read) {
    try {
      const items = await clip.read();
      for (const item of items) {
        const kind = item.types.includes(WEB_CLIP_MIME)
          ? WEB_CLIP_MIME
          : item.types.includes('text/plain')
            ? 'text/plain'
            : null;
        if (kind) {
          const text = await (await item.getType(kind)).text();
          const pkg = parsePackage(text);
          if (pkg) return pastePackage(env, mem && mem.pkg.clipId === pkg.clipId ? mem.pkg : pkg, mem);
        }
        const image = item.types.find((t) => t.startsWith('image/'));
        if (image) return pasteImage(env, await item.getType(image));
        if (kind === 'text/plain') {
          const text = await (await item.getType('text/plain')).text();
          if (text.trim()) return pasteText(env, text);
        }
      }
    } catch {
      // sem permissão de leitura: a memória desta janela
    }
  }
  if (mem) return pastePackage(env, mem.pkg, mem);
  st(env).notify(
    'info',
    'Nada para colar. Copie um objeto ou slide (Ctrl+C) ou use Ctrl+V para colar de outro programa.',
  );
  return null;
}

/** Colar Especial › Texto sem formatação (do pacote desta janela, ou do texto do sistema). */
export async function pastePlainText(env: EditorEnv): Promise<PasteOutcome | null> {
  const mem = clipOf(env.store);
  let text = mem ? packagePlainText(mem.pkg) : '';
  if (!text) {
    try {
      const t = (await navigator.clipboard?.readText?.()) ?? '';
      text = parsePackage(t) ? packagePlainText(parsePackage(t) as ClipPackage) : t;
    } catch {
      // sem permissão
    }
  }
  if (!text.trim()) {
    st(env).notify('info', 'Não há texto para colar.');
    return null;
  }
  return pasteText(env, text);
}

// ---------------------------------------------------------------------------
// Pincel de Formatação e semelhantes
// ---------------------------------------------------------------------------

/** A formatação do 1º selecionado (`null` = nada para copiar — a barra diz). */
function selectedFormat(env: EditorEnv): { format: PaintFormat; slide: SlideId; ids: readonly ObjectId[] } | null {
  const s = st(env);
  const slide = s.selection.slide;
  const id = s.selection.objects[0];
  if (!s.doc || !slide || !id) {
    s.notify('info', 'Selecione o objeto com a formatação que você quer copiar.');
    return null;
  }
  const format = formatOf(s.doc, slide, id);
  if (!format) {
    s.notify('info', 'Este objeto não tem preenchimento, contorno ou texto para copiar.');
    return null;
  }
  return { format, slide, ids: s.selection.objects };
}

/** Ctrl+Shift+C: copia a formatação do objeto selecionado. */
export function copyFormat(env: EditorEnv): boolean {
  const f = selectedFormat(env);
  if (!f) return false;
  setCopiedFormat(env.store, f.format);
  st(env).notify(
    'info',
    'Formatação copiada: Ctrl+Shift+V aplica nos objetos selecionados (ou em todos os semelhantes).',
  );
  return true;
}

/** Onde aplicar: os SEMELHANTES em todos os slides (se o conjunto está ativo) ou os selecionados. */
export function formatTargets(env: EditorEnv): { slide: SlideId; ids: ObjectId[] }[] {
  const all = similarTargets(env);
  if (all && all.length) return all;
  const s = st(env);
  return s.selection.slide && s.selection.objects.length
    ? [{ slide: s.selection.slide, ids: [...s.selection.objects] }]
    : [];
}

/** Aplica uma formatação nos alvos, numa entrada. */
export function applyFormat(env: EditorEnv, format: PaintFormat, label = 'Colar Formatação'): boolean {
  const targets = formatTargets(env);
  if (!targets.length) {
    st(env).notify('info', 'Selecione onde aplicar a formatação.');
    return false;
  }
  const ok = st(env).dispatch(formatObjects, { targets, format, label });
  const n = targets.reduce((k, t) => k + t.ids.length, 0);
  if (ok && targets.length > 1)
    st(env).notify('info', `Formatação aplicada em ${n} objetos de ${targets.length} slides (Ctrl+Z desfaz).`);
  return ok;
}

/** Ctrl+Shift+V: cola a formatação copiada. */
export function pasteFormat(env: EditorEnv): boolean {
  const f = copiedFormat(env.store);
  if (!f) {
    st(env).notify('info', 'Copie uma formatação antes (Ctrl+Shift+C ou Pincel de Formatação).');
    return false;
  }
  return applyFormat(env, f);
}

/** Intervalo (ms) em que o 2º clique no Pincel o deixa FIXO (como o duplo clique do PowerPoint). */
export const PAINTER_DOUBLE_CLICK_MS = 500;

/**
 * Botão Pincel de Formatação: liga com a formatação do selecionado (o próximo objeto clicado a
 * recebe); clicar de novo logo em seguida = fixo (pinta vários até Esc); clicar com ele ligado
 * desliga.
 */
export function toggleFormatPainter(env: EditorEnv, now = Date.now()): void {
  const painter = clipboardExt(st(env).view).painter;
  if (painter) {
    if (!painter.sticky && now - painter.at <= PAINTER_DOUBLE_CLICK_MS) setPainter(env, { ...painter, sticky: true });
    else setPainter(env, null);
    return;
  }
  const f = selectedFormat(env);
  if (!f) return;
  setCopiedFormat(env.store, f.format);
  setPainter(env, { format: f.format, sticky: false, source: { slide: f.slide, ids: f.ids }, at: now });
  st(env).notify('info', 'Pincel de Formatação: clique no objeto que vai receber a formatação (Esc cancela).');
}

/**
 * Página Inicial › Selecionar ▾ › Selecionar Semelhantes em Todos os Slides: acha os semelhantes do
 * objeto selecionado (`doc/similar.ts`), seleciona os do slide atual e guarda o conjunto
 * (`view.ext.similar`) — o Pincel e o Formatar aplicam em TODOS, numa entrada.
 */
export function selectSimilar(env: EditorEnv): boolean {
  const s = st(env);
  const slide = s.selection.slide;
  const id = s.selection.objects[0];
  if (!s.doc || !slide || !id) {
    s.notify('info', 'Selecione um objeto (a caixa de fala, a etiqueta do nome…) para achar os semelhantes.');
    return false;
  }
  const r = findSimilar(s.doc, { slide, id });
  const here = r.hits.find((h) => h.slide === slide)?.ids ?? [id];
  setSimilarSet(env, { ref: { slide, id }, hits: r.hits, total: r.total });
  s.select({ objects: [...here] });
  const loading = r.unloaded ? ` (${r.unloaded} slides ainda carregando ficaram de fora)` : '';
  s.notify(
    'info',
    `${r.total} ${r.total === 1 ? 'objeto semelhante' : 'objetos semelhantes'} em ${r.hits.length} ${r.hits.length === 1 ? 'slide' : 'slides'}${loading}. ` +
      'O Pincel de Formatação (Ctrl+Shift+V) aplica em todos; clique em outro objeto para sair.',
  );
  return true;
}

/** O conjunto de semelhantes está ativo? */
export const similarActive = (env: EditorEnv): boolean => similarSet(st(env).view) !== null;

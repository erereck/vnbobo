/**
 * W20 — PUBLICAR NO NAVEGADOR (docs/W20_EDITOR_WEB.md §3): no editor como site, Jogo › Publicar abre a janela com
 * **Baixar site (.zip)** e **Baixar para o itch.io (.zip)**. O passo a passo:
 *
 * 1. o texto digitado entra e o projeto é GRAVADO (lê o gravado, como o servidor);
 * 2. projeto com scripts → recusa explicada (o navegador não tem o empacotador);
 * 3. links quebrados saem da versão publicada (`neutralizeDanglingRefs`) e o verificador roda: erro bloqueia;
 * 4. versão do conteúdo: compara com os IDs da ÚLTIMA geração deste projeto neste navegador (tabela `published` do
 *    IndexedDB); um save de jogador que cita o que saiu sobe a versão (fora da história) e grava;
 * 5. o site (`site.ts`) → o pacote (site comum com o kit, ou itch.io conferido contra `TARGET_LIMITS['itch-zip']`) →
 *    zip → download.
 *
 * O estado mora no estado de VISÃO (`view.ext['publish.web']`): fechar e reabrir a janela mostra o último resultado.
 */
import { checkTargetLimits, ITCH_GUIDE, TARGET_LIMITS } from '@vnbobo/deploy/browser';
import { WEB_FONTS } from '@vnbobo/fonts';
import {
  ENGINE_ACCEPT,
  migrateBundle,
  validateProject,
  validateSectionFile,
  type Project,
  type SectionFile,
} from '@vnbobo/format';
import { hasBlockingIssues, verifyProject } from '@vnbobo/verify';
import { uiSave } from '../../app/backstage/actions.ts';
import type { EditorEnv } from '../../app/env.tsx';
import type { EditorState, EditorStore } from '../../doc/store.ts';
import { downloadBytes } from '../../io/download.ts';
import { editorDb } from '../../io/idb.ts';
import { sessionOf } from '../../io/session.ts';
import { sourceList, type ProjectSource } from '../../io/source.ts';
import { isSwitchable } from '../../io/switchable.ts';
import { ioView } from '../../io/view.ts';
import { describeNeutralized, neutralizeDanglingRefs } from '../sanitize.ts';
import { contentIdsOf, savesImpact, savesWhyText, type ContentIds } from '../saves.ts';
import { raiseContentVersion } from '../version.ts';
import { browserImageEncoder, browserThumbEncoder, loadSiteFonts, loadSitePlayer } from './browser.ts';
import { buildWebSite, hasScriptModules, SCRIPTS_REFUSED_TEXT, sitePackage, WebPublishRefused } from './site.ts';
import { zipSite } from './zip.ts';

export const WEB_PUBLISH_EXT = 'publish.web';

export type WebPackageKind = 'site' | 'itch';

export interface WebPublishView {
  readonly open: boolean;
  readonly epoch: number;
  readonly phase: 'idle' | 'working' | 'done' | 'refused' | 'failed';
  readonly kind: WebPackageKind | null;
  /** O passo de agora ("Imagens 3/10"). */
  readonly step: string | null;
  readonly startedAt: number | null;
  readonly endedAt: number | null;
  readonly message: string | null;
  readonly reasons: readonly string[];
  readonly notes: readonly string[];
  readonly result: {
    readonly name: string;
    readonly zipBytes: number;
    readonly files: number;
    readonly siteBytes: number;
    readonly warnings: readonly string[];
  } | null;
}

export const IDLE_WEB_PUBLISH: WebPublishView = {
  open: false,
  epoch: -1,
  phase: 'idle',
  kind: null,
  step: null,
  startedAt: null,
  endedAt: null,
  message: null,
  reasons: [],
  notes: [],
  result: null,
};

export function webPublishView(state: Pick<EditorState, 'view' | 'epoch'>): WebPublishView {
  const v = state.view.ext[WEB_PUBLISH_EXT] as WebPublishView | undefined;
  return v && v.epoch === state.epoch ? v : IDLE_WEB_PUBLISH;
}

export function patchWebPublish(store: EditorStore, patch: Partial<WebPublishView>): WebPublishView {
  const st = store.getState();
  const next: WebPublishView = { ...webPublishView(st), ...patch, epoch: st.epoch };
  st.setViewExt(WEB_PUBLISH_EXT, next);
  return next;
}

export const openWebPublish = (store: EditorStore): WebPublishView => patchWebPublish(store, { open: true });
export const closeWebPublish = (store: EditorStore): WebPublishView => patchWebPublish(store, { open: false });

/** O que o Publicar leu do projeto GRAVADO. */
interface Saved {
  project: Project;
  sections: SectionFile[];
  files: string[];
}

const dec = new TextDecoder();

async function readSaved(source: ProjectSource): Promise<Saved> {
  const fs = source.fs;
  if (!fs) throw new WebPublishRefused('Este projeto está aberto só para leitura: não dá para ler os arquivos dele.');
  const json = async (path: string): Promise<unknown> => {
    const d = await fs.read(path);
    if (!d) throw new WebPublishRefused(`Falta ${path} na pasta do projeto.`);
    return JSON.parse(dec.decode(d)) as unknown;
  };
  const raw = (await json('project.json')) as { chapters?: { sections?: { file?: unknown }[] }[] };
  const declared = (raw.chapters ?? []).flatMap((c) =>
    (c.sections ?? []).flatMap((s) => (typeof s.file === 'string' ? [s.file] : [])),
  );
  const rawSections: unknown[] = [];
  for (const f of declared) rawSections.push(await json(f));
  const migrated = migrateBundle(raw, rawSections);
  const pv = validateProject(migrated.project, ENGINE_ACCEPT);
  if (!pv.ok)
    throw new WebPublishRefused(
      'O projeto gravado não é válido.',
      pv.errors.slice(0, 10).map((e) => `${e.path}: ${e.message}`),
    );
  const sections: SectionFile[] = [];
  for (const s of migrated.sections) {
    const sv = validateSectionFile(s, ENGINE_ACCEPT);
    if (!sv.ok)
      throw new WebPublishRefused(
        'Uma seção gravada não é válida.',
        sv.errors.slice(0, 10).map((e) => `${e.path}: ${e.message}`),
      );
    sections.push(sv.value);
  }
  return { project: pv.value, sections, files: (await sourceList(source, '')) ?? [] };
}

/** Links quebrados fora da versão publicada (o projeto não muda). */
function sanitized(saved: Saved): { project: Project; sections: SectionFile[]; notes: string[] } {
  const files = saved.project.chapters.flatMap((c) => c.sections.map((s) => s.file));
  const r = neutralizeDanglingRefs(
    saved.project,
    saved.sections.map((data, k) => ({ file: files[k] ?? `#${k}`, data })),
  );
  if (!r.items.length) return { project: saved.project, sections: saved.sections, notes: [] };
  return {
    project: (r.project ?? saved.project) as Project,
    sections: saved.sections.map((s, k) => (r.sections.get(files[k] ?? '') ?? s) as SectionFile),
    notes: [
      `${r.items.length} link(s) quebrado(s) fora da versão publicada (o projeto não muda): ${r.items
        .slice(0, 4)
        .map((i) => describeNeutralized(i))
        .join('; ')}`,
    ],
  };
}

/** Bytes → MB (pt-BR). */
export const formatMB = (n: number): string =>
  `${(n / 1e6).toLocaleString('pt-BR', { maximumFractionDigits: 1, minimumFractionDigits: 1 })} MB`;

/** Gera o site do jogo no navegador e baixa o .zip. */
export async function publishInBrowser(
  env: Pick<EditorEnv, 'store' | 'source'>,
  kind: WebPackageKind,
): Promise<WebPublishView> {
  const store = env.store;
  if (webPublishView(store.getState()).phase === 'working') return webPublishView(store.getState());
  const st0 = store.getState();
  st0.flushPending();
  const epoch = st0.epoch;
  const alive = (): boolean => store.getState().epoch === epoch;
  const notes: string[] = [];
  patchWebPublish(store, {
    ...IDLE_WEB_PUBLISH,
    open: true,
    phase: 'working',
    kind,
    step: 'Salvando o projeto',
    startedAt: Date.now(),
  });
  const stop = (phase: 'refused' | 'failed', message: string, reasons: readonly string[] = []): WebPublishView =>
    alive()
      ? patchWebPublish(store, { phase, message, reasons, notes: [...notes], step: null, endedAt: Date.now() })
      : webPublishView(store.getState());
  try {
    if (!st0.doc) return stop('failed', 'Nenhum projeto aberto.');
    if (hasScriptModules(st0.doc.project)) return stop('refused', SCRIPTS_REFUSED_TEXT);
    // 1. gravar (o site sai do GRAVADO)
    const readOnly = ioView(st0).readOnly !== null;
    if (st0.isDirty()) {
      if (readOnly) notes.push('Projeto somente leitura: o site sai com a versão GRAVADA.');
      else {
        const r = await uiSave(env);
        if (!alive()) return webPublishView(store.getState());
        if (r.status !== 'saved' && r.status !== 'nothing')
          return stop('failed', r.message ?? 'O projeto não foi salvo; a publicação parou (nada foi gerado).');
        notes.push('Projeto salvo.');
      }
    }
    const src = sessionOf(store).source;
    const source = src && isSwitchable(src) ? src.target : src;
    if (!source) return stop('failed', 'Nenhum projeto aberto.');
    patchWebPublish(store, { step: 'Conferindo o jogo', notes: [...notes] });
    let saved = await readSaved(source);
    // 2. versão do conteúdo (saves dos jogadores) contra a última geração deste navegador
    const uid = sessionOf(store).meta?.uid ?? null;
    const db = editorDb();
    const last = uid && db ? await db.published.get(uid).catch(() => undefined) : undefined;
    const impact = savesImpact(
      (last?.ids as ContentIds | undefined) ?? null,
      contentIdsOf(saved.project, saved.sections),
    );
    if (impact.needsBump && impact.targetVersion > impact.currentVersion) {
      const why = savesWhyText(impact);
      if (readOnly)
        notes.push(
          `A versão do conteúdo deveria ir para ${impact.targetVersion} (${why}), mas o projeto é somente leitura.`,
        );
      else {
        raiseContentVersion(store, impact.targetVersion);
        const r = await uiSave(env);
        if (!alive()) return webPublishView(store.getState());
        if (r.status !== 'saved' && r.status !== 'nothing')
          return stop('failed', r.message ?? 'A nova versão do conteúdo não foi salva; a publicação parou.');
        notes.push(`Versão do conteúdo ${impact.currentVersion} → ${impact.targetVersion}: ${why}.`);
        saved = await readSaved(source);
      }
    }
    // 3. links quebrados e o verificador
    const clean = sanitized(saved);
    notes.push(...clean.notes);
    const report = verifyProject(clean.project, clean.sections, {
      files: new Set(saved.files),
      freeFontFamilies: Object.keys(WEB_FONTS),
    });
    if (hasBlockingIssues(report))
      return stop(
        'refused',
        'O Verificar Jogo achou erros que impedem publicar. Corrija (Jogo › Verificar Jogo) e publique de novo.',
        report.issues
          .filter((i) => i.severity === 'error')
          .slice(0, 12)
          .map((i) => i.message),
      );
    // 4. o site
    patchWebPublish(store, { step: 'Baixando o player e as fontes', notes: [...notes] });
    const [player, fonts] = await Promise.all([loadSitePlayer(), loadSiteFonts()]);
    const fs = source.fs;
    if (!fs) return stop('failed', 'Este projeto está aberto só para leitura.');
    const site = await buildWebSite({
      project: clean.project,
      sections: clean.sections,
      readFile: (path) => fs.read(path),
      player,
      fonts,
      encodeImage: browserImageEncoder,
      encodeThumb: browserThumbEncoder,
      onProgress: (text, done, total) => {
        if (alive()) patchWebPublish(store, { step: total ? `${text} (${(done ?? 0) + 1} de ${total})` : text });
      },
    });
    if (!alive()) return webPublishView(store.getState());
    notes.push(...site.notes);
    // 5. o pacote
    patchWebPublish(store, { step: 'Montando o .zip', notes: [...notes] });
    const files = sitePackage(site, kind, clean.project);
    const warnings: string[] = [];
    if (kind === 'itch') {
      const check = checkTargetLimits(
        'itch-zip',
        [...files].map(([path, data]) => ({ path, size: data.byteLength })),
      );
      if (check.refusals.length)
        return stop(
          'refused',
          `O itch.io não aceita este pacote (até ${TARGET_LIMITS['itch-zip'].maxFiles ?? '?'} arquivos). Use "Baixar site (.zip)" ou o VNbobo para Windows (agrupa as imagens).`,
          check.refusals,
        );
      warnings.push(...check.warnings.map((w) => w.message), ...ITCH_GUIDE);
    }
    const zip = zipSite(files, new Date(site.manifest.builtAt));
    const id = clean.project.id;
    const name = kind === 'itch' ? `${id}-itch.zip` : `${id}-site.zip`;
    downloadBytes(zip, name);
    if (uid && db)
      await db.published
        .put({ uid, ids: contentIdsOf(clean.project, clean.sections), at: Date.now() })
        .catch(() => undefined);
    let siteBytes = 0;
    for (const d of files.values()) siteBytes += d.byteLength;
    return alive()
      ? patchWebPublish(store, {
          phase: 'done',
          step: null,
          endedAt: Date.now(),
          notes: [...notes],
          result: { name, zipBytes: zip.byteLength, files: files.size, siteBytes, warnings },
        })
      : webPublishView(store.getState());
  } catch (e) {
    if (e instanceof WebPublishRefused) return stop('refused', e.message, e.reasons);
    return stop('failed', `A publicação parou: ${(e as Error).message}`);
  }
}

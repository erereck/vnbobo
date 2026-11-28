/**
 * R1 (F7) — apoio dos testes de "republicar sem misturar versões": um jogo SINTÉTICO em duas (ou mais) versões
 * publicadas, o site publicado de cada uma (pedaços com o nome por hash do B1 ou com o nome fixo de antes, com ou sem a
 * retenção dos pedaços da versão anterior) e um `fetch` falso que troca de versão no meio da partida. Nada real:
 * textos, nomes e imagens sintéticos. Usado também pelos testes do player (`player/test/version*.test.ts`,
 * `e2e-f7-*.test.ts`).
 */
import { createHash } from 'node:crypto';
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import type {
  Action,
  AssetEntry,
  AssetId,
  BuildManifest,
  Project,
  SceneObject,
  SectionFile,
  Slide,
  SlideId,
} from '@vnbobo/format';
import { applyHooks, R1_RUNTIME_HOOKS } from './dom-f7-version-hooks.ts';

export const RUNTIME_DIR = resolve(import.meta.dirname, '..');
export const REPO_ROOT = resolve(RUNTIME_DIR, '..', '..');

/** 16 hex determinísticos (um `AssetId` sintético). */
export function hex16(name: string): AssetId {
  return createHash('sha256').update(`r1:${name}`).digest('hex').slice(0, 16) as AssetId;
}

/** 8 hex do conteúdo publicado (o `hash8` do nome do pedaço do B1 — F7_DESENHO §10). */
export function hash8(text: string): string {
  return createHash('sha256').update(text).digest('hex').slice(0, 8);
}

export interface VersionSpec {
  /** Rótulo da versão (vai no texto dos slides `changed`: "— versão B"). */
  label: string;
  /** Slides na ordem (IDs curtos: `s1`…); o ID publicado é `cap.<id>`. */
  slides: readonly string[];
  /** Slides cujo texto e imagem são DESTA versão (os outros são iguais em todas). */
  changed?: readonly string[];
  /** Variáveis a mais (além de `pontos`), com o valor inicial. */
  extraVars?: Readonly<Record<string, number>>;
  /** `Project.redirects.slides` (IDs curtos). */
  redirects?: Readonly<Record<string, string>>;
  /** `player.preload.slidesAhead` (padrão 1). */
  slidesAhead?: number;
  /** `Project.contentVersion` (padrão 1). */
  contentVersion?: number;
  /** Slides que NÃO são de fala: avançam só pelo botão (a caixa de texto, com `on.click` → `next`). */
  buttons?: readonly string[];
}

export interface SyntheticVersion {
  spec: VersionSpec;
  project: Project;
  slides: Slide[];
}

/**
 * ID publicado de um slide pelo nome curto: `s5` → `cap.s5`; os slides INSERIDOS numa versão nova levam `b` (`s4b` →
 * `cap.s401` — o ID de slide é numérico, FORMATO §3).
 */
export const sid = (short: string): SlideId => `cap.s${short.replace(/^s/, '').replace(/b$/, '01')}`;

/** Texto da fala de um slide numa versão (o que o teste procura na tela). */
export function lineText(spec: VersionSpec, short: string): string {
  return spec.changed?.includes(short) ? `Fala ${short} — versão ${spec.label}` : `Fala ${short}`;
}

/** Asset da imagem de um slide numa versão (muda só nos `changed`). */
export function imageAsset(spec: VersionSpec, short: string): AssetId {
  return hex16(spec.changed?.includes(short) ? `${short}@${spec.label}` : short);
}

function textShape(id: string, text: string): SceneObject {
  return {
    id,
    name: 'Fala',
    kind: 'shape',
    x: 60,
    y: 380,
    w: 840,
    h: 120,
    geometry: { preset: 'rect' },
    fill: { type: 'solid', color: '#1F2A44' },
    text: {
      insets: { l: 7.2, t: 3.6, r: 7.2, b: 3.6 },
      anchor: 'ctr',
      wrap: true,
      autofit: 'none',
      paragraphs: [{ align: 'ctr', runs: [{ text, font: 'Arial', size: 28, color: '#FFFFFF' }] }],
    },
  } as unknown as SceneObject;
}

function imageObject(id: string, asset: AssetId): SceneObject {
  return { id, name: 'Imagem', kind: 'image', x: 380, y: 60, w: 200, h: 200, image: { asset } } as SceneObject;
}

function assetEntry(id: AssetId): AssetEntry {
  return {
    kind: 'image',
    mime: 'image/png',
    file: `assets/${id}.png`,
    bytes: 100,
    w: 8,
    h: 8,
    hasAlpha: false,
    originalName: `${id}.png`,
    origin: [],
  };
}

/**
 * Uma versão do jogo sintético: 1 capítulo `cap`, 1 seção `main`, falas que avançam com o toque. Cada slide soma 1 em
 * `pontos` no `onEnter`; o `s3` esconde a imagem do `s2` (mundo); o último volta ao título (`endShow` do capítulo).
 */
export function makeVersion(spec: VersionSpec): SyntheticVersion {
  const ids = spec.slides.map(sid);
  const assets: Record<AssetId, AssetEntry> = {};
  const slides: Slide[] = spec.slides.map((short) => {
    const id = sid(short);
    const asset = imageAsset(spec, short);
    assets[asset] = assetEntry(asset);
    const onEnter: Action[] = [{ do: 'setVar', name: 'pontos', op: 'add', value: '1' } as Action];
    if (short === 's3') onEnter.push({ do: 'hide', targets: [`${sid('s2')}/1`] } as Action);
    const text = textShape(`${id}/2`, lineText(spec, short));
    const button = spec.buttons?.includes(short) ?? false;
    if (button) Object.assign(text, { ui: true, on: { click: [{ do: 'next' } as Action] } });
    return {
      id,
      name: `Fala ${short}`,
      hidden: false,
      background: { type: 'solid', color: '#000000' },
      objects: [imageObject(`${id}/1`, asset), text],
      advance: button
        ? { onClick: false }
        : { onClick: false, tapAnywhere: true, tapActions: [{ do: 'next' } as Action] },
      onEnter,
    } as Slide;
  });
  const first = ids[0] as SlideId;
  const project = {
    format: 'novelo/1',
    id: 'versoes',
    title: 'Versões (sintético)',
    version: `1.0.${spec.label}`,
    locale: 'pt-BR',
    stage: { w: 960, h: 540 },
    start: first,
    chapters: [
      {
        id: 'cap',
        title: 'Capítulo',
        start: first,
        kind: 'story',
        onEnd: 'endShow',
        sections: [{ id: 'main', title: 'Principal', file: 'chapters/cap/main.json', slides: ids, hidden: [] }],
      },
    ],
    variables: [
      { name: 'pontos', type: 'number', initial: 0, scope: 'series' },
      ...Object.entries(spec.extraVars ?? {}).map(([name, initial]) => ({
        name,
        type: 'number',
        initial,
        scope: 'series',
      })),
    ],
    tables: [],
    tracks: [],
    characters: [],
    fonts: { substitutions: {} },
    player: {
      kiosk: true,
      dialogueTapAdvance: true,
      typewriterSpeed: 1,
      pauseEverywhere: true,
      saveSlots: 3,
      autosave: true,
      orientation: 'landscape',
      minTouchPx: 44,
      reduceFlashes: false,
      storyMode: false,
      preload: { slidesAhead: spec.slidesAhead ?? 1, maxDecodedMB: 150 },
    },
    assets,
    modules: [],
    contentVersion: spec.contentVersion ?? 1,
    ...(spec.redirects
      ? {
          redirects: {
            slides: Object.fromEntries(Object.entries(spec.redirects).map(([a, b]) => [sid(a), sid(b)])),
          },
        }
      : {}),
  } as unknown as Project;
  return { spec, project, slides };
}

export interface PublishOptions {
  /** Pedaços com o hash do conteúdo no nome (B1) — padrão true; `false` = nome fixo `<seção>.<n>.json` (antes). */
  hashed?: boolean;
  /** Slides por pedaço (padrão 2). */
  chunkSlides?: number;
  /** `builtAt` (padrão: um por rótulo). */
  builtAt?: string;
}

export interface PublishedSite {
  manifest: BuildManifest;
  /** Arquivos de `game/` (caminho relativo → JSON). */
  json: Record<string, unknown>;
  /** Os pedaços (caminhos) desta versão. */
  chunks: string[];
}

/** O site publicado de uma versão (só `game/`: `project.json`, `build.json`, pedaços). */
export function publish(v: SyntheticVersion, opts: PublishOptions = {}): PublishedSite {
  const chunk = Math.max(1, opts.chunkSlides ?? 2);
  const hashed = opts.hashed ?? true;
  const json: Record<string, unknown> = {};
  const sections: Record<string, string[]> = {};
  const chunks: string[] = [];
  const byId = new Map(v.slides.map((s) => [s.id, s]));
  for (const ch of v.project.chapters)
    for (const sec of ch.sections) {
      const n = Math.max(1, Math.ceil(sec.slides.length / chunk));
      const files: string[] = [];
      for (let k = 0; k < n; k++) {
        const part: SectionFile = {
          format: 'novelo/1',
          chapter: ch.id,
          section: sec.id,
          slides: sec.slides.slice(k * chunk, (k + 1) * chunk).map((id) => byId.get(id) as Slide),
        };
        const text = JSON.stringify(part);
        const file = `chapters/${ch.id}/${sec.id}.${k}${hashed ? `.${hash8(text)}` : ''}.json`;
        json[file] = part;
        files.push(file);
        chunks.push(file);
      }
      sections[`${ch.id}/${sec.id}`] = files;
    }
  const images: BuildManifest['images'] = {};
  for (const id of Object.keys(v.project.assets))
    images[id] = { file: `media/${id}.png`, mime: 'image/png', bytes: 100, w: 8, h: 8 };
  const manifest: BuildManifest = {
    format: 'novelo-build/1',
    projectId: v.project.id,
    builtAt: opts.builtAt ?? `2026-10-18T00:00:00.000Z#${v.spec.label}`,
    engineVersion: '0.0.0-r1',
    images,
    media: {},
    fontsCss: 'fonts/fonts.css',
    sections,
    chunkSlides: chunk,
    tables: {},
    totalBytes: 0,
  };
  json['project.json'] = v.project;
  json['build.json'] = manifest;
  return { manifest, json, chunks };
}

/** O site de B com a RETENÇÃO do B1: os pedaços de `previous` que B não tem continuam lá, listados no `retained.json`. */
export function withRetention(site: PublishedSite, previous: PublishedSite): PublishedSite {
  const json = { ...site.json };
  const retained: string[] = [];
  for (const f of previous.chunks)
    if (!(f in json)) {
      json[f] = previous.json[f];
      retained.push(f);
    }
  json['retained.json'] = { files: retained };
  return { ...site, json };
}

export interface FakeResponse {
  ok: boolean;
  status: number;
  json(): Promise<unknown>;
}

/** "Servidor" que troca de versão: `fetch` falso sobre o site atual, com contagem por arquivo. */
export interface SwitchableSite {
  fetch(url: string): Promise<FakeResponse>;
  /** Troca o site publicado (o "Publicar" do autor). */
  publish(site: PublishedSite): void;
  /** Pedidos por arquivo (relativo a `game/`). */
  readonly calls: Map<string, number>;
  /** Todos os pedidos, na ordem. */
  readonly log: string[];
  /** Simula queda de rede (falha como o `fetch` offline). */
  offline: boolean;
  count(file: string): number;
}

export function switchableSite(first: PublishedSite, base = 'https://jogo.test/game/'): SwitchableSite {
  let cur = first;
  const calls = new Map<string, number>();
  const log: string[] = [];
  const s: SwitchableSite = {
    offline: false,
    calls,
    log,
    fetch(url) {
      const rel = url.startsWith(base) ? url.slice(base.length) : url.replace(/^.*\/game\//, '');
      log.push(rel);
      calls.set(rel, (calls.get(rel) ?? 0) + 1);
      if (s.offline) return Promise.reject(new TypeError('Failed to fetch'));
      const body = cur.json[rel];
      if (body === undefined)
        return Promise.resolve({ ok: false, status: 404, json: () => Promise.reject(new Error('404')) });
      const text = JSON.stringify(body);
      return Promise.resolve({ ok: true, status: 200, json: () => Promise.resolve(JSON.parse(text) as unknown) });
    },
    publish(site) {
      cur = site;
    },
    count: (file) => calls.get(file) ?? 0,
  };
  return s;
}

// ---------------------------------------------------------------------------------------------------------------------
// O runtime COM os ganchos da R1 (cópia temporária de `runtime/src` em `.cache/` — ignorada pelo git e pelo prettier)
// ---------------------------------------------------------------------------------------------------------------------

export interface HookedRuntime {
  /** O barril da cópia com os ganchos (`createGame`, `createVersionedSlideSource`…). */
  mod: typeof import('../src/index.ts') & typeof import('../src/dom/version-recovery.ts');
  /** Ganchos aplicados agora × já presentes no código (o dono já aplicou). */
  applied: string[];
  already: string[];
  dispose(): void;
}

/**
 * Copia `runtime/src` para `packages/runtime/.cache/r1-hooked-*` (pasta ignorada pelo git e pelo prettier, apagada no
 * fim), aplica `R1_RUNTIME_HOOKS` (o pedido) e carrega o barril de lá. O Vitest só carrega módulos de dentro do
 * repositório; de lá, `@vnbobo/format` e `fflate` resolvem pelo `node_modules` da raiz — o `@vnbobo/format` é o MESMO
 * módulo do teste (as classes de erro batem).
 */
export async function loadHookedRuntime(): Promise<HookedRuntime> {
  const cache = join(RUNTIME_DIR, '.cache');
  mkdirSync(cache, { recursive: true });
  const dir = mkdtempSync(join(cache, 'r1-hooked-'));
  const src = join(dir, 'src');
  cpSync(join(RUNTIME_DIR, 'src'), src, { recursive: true });
  const applied: string[] = [];
  const already: string[] = [];
  for (const rel of ['index.ts', 'dom/game.ts', 'dom/game-runtime.ts']) {
    const file = join(src, rel);
    const r = applyHooks(`packages/runtime/src/${rel}`, readFileSync(file, 'utf8'), R1_RUNTIME_HOOKS);
    writeFileSync(file, r.code);
    applied.push(...r.applied);
    already.push(...r.already);
  }
  const mod = (await import(/* @vite-ignore */ pathToFileURL(join(src, 'index.ts')).href)) as HookedRuntime['mod'];
  return {
    mod,
    applied,
    already,
    dispose: () => {
      try {
        rmSync(dir, { recursive: true, force: true });
      } catch {
        // pasta temporária
      }
    },
  };
}

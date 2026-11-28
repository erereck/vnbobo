// @vitest-environment happy-dom
/**
 * W15 (F7, G4 — R1 4) no player: a ABERTURA confere o par `project.json` + `build.json` pelo `projectSha256` (sha256
 * dos bytes do `project.json` que o build gravou). Par misturado (cache da hospedagem no meio de uma republicação:
 * `project.json` velho com o `build.json` novo) → relê os dois SEM cache uma vez e abre com o par certo; ainda
 * misturado → segue e registra; site sem o campo ou resposta sem `text()` → como antes (uma leitura de cada).
 * Fixture `minimal` (sintética), `fetch` falso.
 */
import { sha256Hex, type BuildManifest, type Project } from '@vnbobo/format';
import { createMemoryBackend, type AudioContextLike } from '@vnbobo/runtime';
import { afterEach, describe, expect, it } from 'vitest';
import project from '../../format/fixtures/minimal/project.json' with { type: 'json' };
import section from '../../format/fixtures/minimal/chapters/demo/main.json' with { type: 'json' };
import { bootPlayer, parsePlayerUrl, type PlayerApp } from '../src/index.ts';

const OLD: Project = { ...(project as unknown as Project), title: 'Versão velha' };
const NEW: Project = { ...(project as unknown as Project), title: 'Versão nova' };
const text = (p: Project): string => JSON.stringify(p);

const baseManifest: BuildManifest = {
  format: 'novelo-build/1',
  projectId: 'minimal',
  builtAt: '2026-10-21T12:00:00.000Z',
  engineVersion: '0.0.0',
  images: {
    b0bddbff73a4d537: { file: 'media/b0bddbff73a4d537.webp', mime: 'image/webp', bytes: 10, w: 4, h: 4 },
  },
  media: {},
  fontsCss: 'fonts/fonts.css',
  sections: { 'demo/main': ['chapters/demo/main.0.json'] },
  chunkSlides: 50,
  tables: {},
  totalBytes: 10,
};

interface Served {
  calls: Map<string, number>;
  fetch(url: string): Promise<{ ok: boolean; status: number; json(): Promise<unknown>; text?(): Promise<string> }>;
}

/** `project.json`: a k-ésima leitura recebe `projects[k]` (a última se repete); `withText: false` = só `json()`. */
function serve(projects: Project[], manifest: BuildManifest, opts: { withText?: boolean } = {}): Served {
  const calls = new Map<string, number>();
  return {
    calls,
    fetch(url) {
      const key = url.replace(/^.*\/game\//, '');
      const n = calls.get(key) ?? 0;
      calls.set(key, n + 1);
      const body: unknown =
        key === 'project.json'
          ? projects[Math.min(n, projects.length - 1)]
          : key === 'build.json'
            ? manifest
            : key === 'chapters/demo/main.0.json'
              ? section
              : undefined;
      const t = body === undefined ? '' : JSON.stringify(body);
      return Promise.resolve({
        ok: body !== undefined,
        status: body !== undefined ? 200 : 404,
        json: () => Promise.resolve(JSON.parse(t) as unknown),
        ...(opts.withText === false ? {} : { text: () => Promise.resolve(t) }),
      });
    },
  };
}

function fakeAudioContext(): AudioContextLike {
  const param = () => ({ value: 1, setValueAtTime() {}, linearRampToValueAtTime() {}, cancelScheduledValues() {} });
  return {
    state: 'running',
    currentTime: 0,
    destination: {},
    resume: () => Promise.resolve(),
    suspend: () => Promise.resolve(),
    close: () => Promise.resolve(),
    createGain: () => ({ gain: param(), connect() {} }),
    decodeAudioData: () => Promise.resolve({}),
    createBufferSource: () => ({ connect() {}, start() {}, stop() {} }),
    createMediaElementSource: () => ({ connect() {} }),
  } as unknown as AudioContextLike;
}

const apps: PlayerApp[] = [];
afterEach(() => {
  for (const a of apps.splice(0)) a.destroy();
  document.body.innerHTML = '';
});

async function boot(s: Served): Promise<PlayerApp> {
  const root = document.createElement('div');
  root.style.width = '800px';
  root.style.height = '360px';
  document.body.appendChild(root);
  const app = await bootPlayer({
    root,
    params: parsePlayerUrl(''),
    deps: {
      fetch: (u) => s.fetch(u),
      backend: createMemoryBackend(),
      audioContext: fakeAudioContext,
      skipTransitions: true,
      fonts: false,
      modules: [],
    },
  });
  apps.push(app);
  return app;
}

const errors = (): string[] => window.__vnbobo?.errors() ?? [];

describe('W15 — a abertura confere o par project.json + build.json (projectSha256)', () => {
  it('par misturado (project.json velho do cache) → relê sem cache UMA vez e abre com o par certo', async () => {
    const s = serve([OLD, NEW], { ...baseManifest, projectSha256: sha256Hex(text(NEW)) });
    await boot(s);
    expect(document.title).toBe('Versão nova');
    expect(s.calls.get('project.json')).toBe(2);
    expect(s.calls.get('build.json')).toBe(2);
    expect(errors().join('\n')).toMatch(
      /project\.json de outra publicação .* relendo project\.json e build\.json sem cache/,
    );
  });

  it('ainda misturado depois de reler: abre com o que veio e registra (nunca trava a abertura)', async () => {
    const s = serve([OLD], { ...baseManifest, projectSha256: sha256Hex(text(NEW)) });
    await boot(s);
    expect(document.title).toBe('Versão velha');
    expect(s.calls.get('project.json')).toBe(2);
    expect(errors().join('\n')).toMatch(/segue com o que a hospedagem entregou/);
  });

  it('par certo, site sem o campo, resposta sem text(): UMA leitura de cada (como antes)', async () => {
    for (const [label, s] of [
      ['par certo', serve([NEW], { ...baseManifest, projectSha256: sha256Hex(text(NEW)) })],
      ['sem o campo', serve([OLD, NEW], baseManifest)],
      ['sem text()', serve([OLD, NEW], { ...baseManifest, projectSha256: sha256Hex(text(NEW)) }, { withText: false })],
    ] as const) {
      await boot(s);
      expect(s.calls.get('project.json'), label).toBe(1);
      expect(s.calls.get('build.json'), label).toBe(1);
      expect(
        errors().filter((e) => /outra publicação/.test(e)),
        label,
      ).toEqual([]);
      for (const a of apps.splice(0)) a.destroy();
      document.body.innerHTML = '';
    }
  });
});

// @vitest-environment happy-dom
/**
 * W15 (F7, G4 — R1 4): a recuperação de versão confere o `project.json` relido contra `BuildManifest.projectSha256`
 * (sha256 dos BYTES que o build gravou). O caso que a conferência estrutural não pegava: um `project.json` VELHO (cache
 * da hospedagem) com o `build.json` NOVO, com o MESMO número de pedaços e SEM asset novo (só variáveis/textos do
 * projeto mudaram) — antes a troca acontecia com o projeto errado; agora é recusada e a versão certa entra quando o
 * par fica coerente. Site sem o campo (antes da W15) e resposta sem `text()`: a conferência de sempre (compatível).
 * Também: a releitura valida com `ENGINE_ACCEPT` (PENDING da varredura de guardas da F6, `format/test/f6-close`).
 */
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { sha256Hex, type BuildManifest } from '@vnbobo/format';
import {
  createVersionedSlideSource,
  projectFileMismatch,
  versionMismatch,
  type VersionEvent,
  type VersionFetchResponse,
} from '../src/dom/version-recovery.ts';
import { makeVersion, publish, sid, type PublishedSite, type SyntheticVersion } from './dom-f7-version-support.ts';

const BASE = 'https://jogo.test/game/';
const EIGHT = ['s1', 's2', 's3', 's4', 's5', 's6', 's7', 's8'];

/** O site com o `projectSha256` que o build grava (sha256 do texto EXATO servido como `project.json`). */
function withSha(site: PublishedSite): PublishedSite {
  const text = JSON.stringify(site.json['project.json']);
  const manifest: BuildManifest = { ...site.manifest, projectSha256: sha256Hex(text) };
  return { ...site, manifest, json: { ...site.json, 'build.json': manifest } };
}

/** `fetch` falso com `text()` (como o do navegador) ou só `json()` (`withText: false`). */
function siteFetch(get: () => Record<string, unknown>, opts: { withText?: boolean } = {}) {
  const calls: string[] = [];
  const fetch = (url: string): Promise<VersionFetchResponse> => {
    const rel = url.startsWith(BASE) ? url.slice(BASE.length) : url;
    calls.push(rel);
    const body = get()[rel];
    if (body === undefined)
      return Promise.resolve({ ok: false, status: 404, json: () => Promise.reject(new Error('404')) });
    const text = JSON.stringify(body);
    const r: VersionFetchResponse = { ok: true, status: 200, json: () => Promise.resolve(JSON.parse(text) as unknown) };
    if (opts.withText !== false) r.text = () => Promise.resolve(text);
    return Promise.resolve(r);
  };
  return { fetch, calls };
}

function versions(): { va: SyntheticVersion; vb: SyntheticVersion; sa: PublishedSite; sb: PublishedSite } {
  const va = makeVersion({ label: 'A', slides: EIGHT });
  // B: só o PROJETO mudou (uma variável nova) — os pedaços e os assets são os mesmos (nomes por hash iguais)
  const vb = makeVersion({ label: 'B', slides: EIGHT, extraVars: { vidas: 3 } });
  return { va, vb, sa: publish(va), sb: publish(vb) };
}

describe('W15 — projectSha256 na coerência do par relido (G4)', () => {
  it('puro: o par velho/novo com o mesmo nº de pedaços e sem asset novo só é pego pelo hash', () => {
    const { va, vb, sa, sb } = versions();
    expect(sb.chunks).toEqual(sa.chunks); // mesmos pedaços: a conferência estrutural não vê a diferença
    const shaB = withSha(sb).manifest;
    const textA = JSON.stringify(va.project);
    const textB = JSON.stringify(vb.project);
    expect(versionMismatch(va.project, sb.manifest)).toBeNull(); // o limite de antes da W15
    expect(versionMismatch(va.project, shaB, { projectText: textA })).toMatch(/project\.json de outra publicação/);
    expect(versionMismatch(vb.project, shaB, { projectText: textB })).toBeNull();
    // sem o texto, ou site sem o campo: só a estrutural (compatível)
    expect(versionMismatch(va.project, shaB)).toBeNull();
    expect(versionMismatch(va.project, sb.manifest, { projectText: textA })).toBeNull();
    expect(projectFileMismatch(textB, shaB)).toBeNull();
    expect(projectFileMismatch(`${textB} `, shaB)).toMatch(/sha256 [0-9a-f]{12}…, o build\.json diz [0-9a-f]{12}…/);
    expect(projectFileMismatch(null, shaB)).toBeNull();
    expect(projectFileMismatch(textA, {})).toBeNull();
  });

  it('a fonte: build.json novo + project.json do cache → nada troca (aviso); o par certo → troca para B', async () => {
    const { va, sa, sb } = versions();
    const A = withSha(sa);
    const B = withSha(sb);
    let files: Record<string, unknown> = A.json;
    const { fetch } = siteFetch(() => files);
    let t = 0;
    const src = createVersionedSlideSource(BASE, va.project, {
      manifest: A.manifest,
      fetch,
      retryDelaysMs: [],
      now: () => t,
    });
    const events: VersionEvent[] = [];
    src.on((e) => events.push(e));
    await src.get(sid('s1'));
    // a hospedagem serve o build.json novo com o project.json velho (cache): recusado pelo hash
    files = { ...B.json, 'project.json': A.json['project.json'] };
    expect(await src.check()).toBeNull();
    expect(src.version().generation).toBe(0);
    expect(events).toContainEqual(
      expect.objectContaining({ type: 'log', level: 'warn', message: expect.stringMatching(/outra publicação/) }),
    );
    // o cache venceu: o par coerente entra
    files = B.json;
    t += 31_000;
    const change = await src.check();
    expect(change?.current.generation).toBe(1);
    expect(src.version().project.variables.map((v) => v.name)).toContain('vidas');
    expect((await src.get(sid('s5'))).id).toBe(sid('s5'));
  });

  it('compatível: site sem o campo (antes da W15) e resposta sem `text()` = a conferência estrutural de sempre', async () => {
    for (const mode of ['sem o campo', 'sem text()'] as const) {
      const { va, sa, sb } = versions();
      const A = mode === 'sem o campo' ? sa : withSha(sa);
      const B = mode === 'sem o campo' ? sb : withSha(sb);
      let files: Record<string, unknown> = A.json;
      const { fetch } = siteFetch(() => files, { withText: mode !== 'sem text()' });
      const src = createVersionedSlideSource(BASE, va.project, { manifest: A.manifest, fetch, retryDelaysMs: [] });
      await src.get(sid('s1'));
      // o mesmo par incoerente: sem o hash a troca acontece (o limite registrado de antes)
      files = { ...B.json, 'project.json': A.json['project.json'] };
      const change = await src.check();
      expect(change?.current.generation, mode).toBe(1);
    }
  });

  it('a releitura valida o projeto com ENGINE_ACCEPT (a constante, não a chamada sem opção)', () => {
    const file = resolve(import.meta.dirname, '../src/dom/version-recovery.ts');
    const code = readFileSync(file, 'utf8');
    expect(code).toMatch(/assertValidProject\(pj\.json, ENGINE_ACCEPT\)/);
    expect(code).not.toMatch(/assertValidProject\([^,)]*\)/);
  });
});

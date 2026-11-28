/**
 * "Nada de jogo na engine" para os PERFIS (PLANO_F7 L1), com `local/` (skipIf): os perfis SINTÉTICOS dos testes do
 * importador (`packages/importer/test/fixtures/profiles/`) não carregam o MAPA dos jogos —
 * - a varredura (dicionário montado de `local/`) acha 0 classe A neles;
 * - nenhum número de slide POR SLIDE em comum com os perfis dos jogos (`params.slides`, pausa, game over);
 * - nenhum texto de conteúdo em comum (faixas, tabelas, labirintos, títulos de módulo/desafio, faixas de slides dos
 *   papéis de fala, variáveis que não são do motor);
 * - as regras IGUAIS às dos jogos são só as mecânicas genéricas que o próprio importador conhece (lista explícita
 *   abaixo — copiar uma regra com conteúdo para o sintético faz este teste falhar).
 * As medidas saem no console (contagens; nada dos jogos).
 */
import { existsSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { GAME_PROFILE_IDS, PRIVACY_PATHS } from '../src/config.ts';
import { buildLocalDictionary } from '../src/local-dictionary.ts';
import { Matcher } from '../src/matcher.ts';
import { scanTarget } from '../src/scan.ts';
import { dirTarget } from '../src/sources.ts';

const ROOT = resolve(import.meta.dirname, '..', '..', '..');
const LOCAL_PROFILES = resolve(ROOT, PRIVACY_PATHS.profiles);
const SYNTH_DIR = resolve(ROOT, 'packages', 'importer', 'test', 'fixtures', 'profiles');
const HAS_LOCAL = GAME_PROFILE_IDS.every((id) => existsSync(join(LOCAL_PROFILES, `${id}.json`)));

type Json = string | number | boolean | null | Json[] | { [k: string]: Json };
interface Profile {
  id: string;
  title: string;
  variables?: { name: string }[];
  macros: { id: string; note?: string }[];
  shapes: { id: string; note?: string; slideChallenge?: { title?: string } }[];
  params?: Record<string, Json>;
}

const read = (file: string): Profile => JSON.parse(readFileSync(file, 'utf8')) as Profile;
const SYNTHETIC = ['serie', 'aventura'].map((id) => read(join(SYNTH_DIR, `${id}.json`)));

/** Regras dos sintéticos que podem ser IGUAIS às dos jogos: mecânica genérica (o importador conhece), sem conteúdo. */
const GENERIC_RULES = new Set([
  'dlg-next',
  'dlg-prev',
  'dlg-num',
  'dlg-sem-grupo',
  'sld-next',
  'sld-prev',
  'sld-num',
  'sld-nome-invalido',
  'pause',
  'unpause',
  'save',
  'load',
  'assassinar',
  'checar-se-morreu',
  'gameover-menu',
  'timer',
  'dial',
  'vitoria',
  'battle-music',
  'caixa',
  'teleporte',
  'voltar-v',
  'opcao-simples',
  'obstaculo-marcador',
]);
/** Nomes do MOTOR que os dois lados usam (variáveis/listas que módulos e tratadores leem). */
const ENGINE_NAMES = new Set(['cards', 'Vida', 'maze_dest', 'maze_return', 'ignore']);

const strings = (v: Json | undefined, out: string[] = []): string[] => {
  if (typeof v === 'string') out.push(v);
  else if (Array.isArray(v)) for (const x of v) strings(x, out);
  else if (v && typeof v === 'object') for (const x of Object.values(v)) strings(x, out);
  return out;
};

/** Chaves "por slide": `<capítulo>:<nº>` de `params.slides`, da pausa e do game over. */
function slideKeys(p: Profile): Set<string> {
  const out = new Set<string>();
  const params = p.params ?? {};
  for (const [ch, m] of Object.entries((params['slides'] ?? {}) as Record<string, Record<string, Json>>))
    for (const n of Object.keys(m)) out.add(`${ch}:${n}`);
  for (const k of ['pauseSlideByChapter', 'gameOverSlideByChapter'])
    for (const [ch, n] of Object.entries((params[k] ?? {}) as Record<string, number>)) out.add(`${ch}:${n}`);
  return out;
}

/** Textos de CONTEÚDO de um perfil (o que diria "qual jogo é"). */
function contentStrings(p: Profile): Set<string> {
  const params = p.params ?? {};
  const music = (params['music'] ?? {}) as Record<string, Json>;
  const out = [
    p.title,
    ...strings(music['gameOverTrack']),
    ...strings(music['noLoop']),
    ...strings(music['dir']),
    ...strings(music['procedure']),
    ...strings(params['data']),
    ...strings(params['mazes']),
    ...((params['modules'] ?? []) as { title?: string; config?: Json }[]).flatMap((m) => [
      ...(m.title ? [m.title] : []),
      ...strings(m.config),
    ]),
    ...(
      (((params['textRoles'] ?? {}) as { rules?: { id?: string; slides?: string }[] }).rules ?? []) as {
        id?: string;
        slides?: string;
      }[]
    ).flatMap((r) => [r.id ?? '', r.slides ?? '']),
    ...(p.variables ?? []).map((v) => v.name),
    ...p.shapes.flatMap((s) => (s.slideChallenge?.title ? [s.slideChallenge.title] : [])),
  ];
  return new Set(out.filter((s) => s && !ENGINE_NAMES.has(s)));
}

const strip = (r: { note?: string }): string => {
  const { note, ...rest } = r;
  void note;
  return JSON.stringify(rest);
};

describe.skipIf(!HAS_LOCAL)('perfis sintéticos × perfis dos jogos (com local/)', () => {
  // o Vitest roda o corpo do `describe` para COLETAR os casos mesmo quando ele é pulado: sem `local/`, nada é lido
  // (medido na árvore exportada: ler aqui sem a guarda derrubava o arquivo inteiro com ENOENT)
  const real = HAS_LOCAL ? GAME_PROFILE_IDS.map((id) => read(join(LOCAL_PROFILES, `${id}.json`))) : [];

  it(
    'a varredura com o dicionário de local/ acha 0 classe A na pasta dos sintéticos',
    { timeout: 120_000 },
    async () => {
      const { dict } = await buildLocalDictionary({ root: ROOT });
      const { result } = scanTarget(dirTarget(SYNTH_DIR, 'perfis sintéticos'), { matcher: new Matcher(dict) });
      console.info(
        `[L1] sintéticos: ${result.files} arquivos, classe A ${result.blockingA}, classe B ${result.classB} (${Object.entries(
          result.totals,
        )
          .map(([k, t]) => `${k} ${t?.occurrences}`)
          .join(', ')})`,
      );
      expect(result.blockingA).toBe(0);
    },
  );

  it('nenhum número de slide por slide em comum (params.slides, pausa, game over)', () => {
    const realKeys = new Set(real.flatMap((p) => [...slideKeys(p)]));
    for (const s of SYNTHETIC) {
      const common = [...slideKeys(s)].filter((k) => realKeys.has(k));
      console.info(`[L1] ${s.id}: ${slideKeys(s).size} chaves por slide, ${common.length} em comum`);
      expect(common, s.id).toEqual([]);
    }
  });

  it('nenhum texto de conteúdo em comum (faixas, tabelas, labirintos, títulos, papéis de fala, variáveis)', () => {
    const realContent = new Set(real.flatMap((p) => [...contentStrings(p)]));
    for (const s of SYNTHETIC) {
      const common = [...contentStrings(s)].filter((x) => realContent.has(x));
      expect(common.length, `${s.id}: ${common.length} textos em comum`).toBe(0);
    }
  });

  it('as regras iguais às dos jogos são só as mecânicas genéricas listadas (nada com conteúdo copiado)', () => {
    const realRules = new Set(real.flatMap((p) => [...p.macros, ...p.shapes].map(strip)));
    for (const s of SYNTHETIC) {
      const rules = [...s.macros, ...s.shapes];
      const same = rules.filter((r) => realRules.has(strip(r))).map((r) => r.id);
      console.info(`[L1] ${s.id}: ${rules.length} regras, ${same.length} iguais às dos jogos (mecânica genérica)`);
      expect(
        same.filter((id) => !GENERIC_RULES.has(id)),
        s.id,
      ).toEqual([]);
    }
  });
});

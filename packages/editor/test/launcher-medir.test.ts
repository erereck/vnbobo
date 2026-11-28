// @vitest-environment node
/**
 * F8.02 (PE13): `--abrir <id> --medir` do lançador — abre um projeto de uma pasta qualquer (fora do repositório) no
 * Edge sem janela, imprime o relatório de abertura do editor e sai, sem gravar nada no projeto. O cenário no Edge usa
 * o build do editor do repositório (só leitura) e a fixture mínima copiada para uma pasta temporária.
 */
import { spawnSync } from 'node:child_process';
import { cpSync, existsSync, mkdtempSync, readdirSync, rmSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, afterEach, describe, expect, it, vi } from 'vitest';
import {
  formatOpenMeasure,
  MEASURE_TIMEOUT_MS,
  OPENED_PROBE,
  projectUrl,
  runLauncher,
  splitOpenArgs,
  type OpenMeasure,
} from '../launcher/main.ts';
import { findEdge } from '../launcher/server.ts';

const EDITOR = join(import.meta.dirname, '..');
const DIST = join(EDITOR, 'dist');
const FIXTURE = join(EDITOR, '..', 'format', 'fixtures', 'minimal');

const dirs: string[] = [];
afterAll(() => {
  for (const d of dirs) rmSync(d, { recursive: true, force: true });
});
afterEach(() => {
  process.exitCode = undefined;
  vi.restoreAllMocks();
});

describe('opções --abrir/--medir', () => {
  it('separa as opções da abertura das do servidor', () => {
    expect(splitOpenArgs(['--projects', 'x', '--no-open'])).toEqual({
      request: null,
      rest: ['--projects', 'x', '--no-open'],
    });
    expect(splitOpenArgs(['--abrir', 'meu-jogo', '--port', '0', '--medir', '--json', '--prazo', '30'])).toEqual({
      request: { id: 'meu-jogo', measure: true, json: true, timeoutMs: 30_000 },
      rest: ['--port', '0'],
    });
    expect(splitOpenArgs(['--abrir', 'a_b1']).request).toEqual({
      id: 'a_b1',
      measure: false,
      json: false,
      timeoutMs: MEASURE_TIMEOUT_MS,
    });
  });

  it('recusa o que não dá para abrir', () => {
    expect(() => splitOpenArgs(['--medir'])).toThrow(/--abrir/);
    expect(() => splitOpenArgs(['--abrir'])).toThrow(/Falta o valor/);
    expect(() => splitOpenArgs(['--abrir', '--medir'])).toThrow(/Falta o valor/);
    expect(() => splitOpenArgs(['--abrir', '../fora'])).toThrow(/pasta de projeto/);
    expect(() => splitOpenArgs(['--abrir', 'Maiusculo'])).toThrow(/pasta de projeto/);
    expect(() => splitOpenArgs(['--abrir', 'x', '--json'])).toThrow(/--json só vale com --medir/);
    expect(() => splitOpenArgs(['--abrir', 'x', '--medir', '--prazo', '0'])).toThrow(/--prazo/);
  });

  it('endereço do editor com o projeto (o mesmo ?project=local/<id> do editor)', () => {
    expect(projectUrl('http://localhost:5177/', 'jogo')).toBe('http://localhost:5177/?project=local/jogo');
  });

  it('o script de sonda é JavaScript válido', () => {
    expect(() => new Function(OPENED_PROBE)).not.toThrow();
  });

  it('relatório em pt-BR', () => {
    const m: OpenMeasure = {
      id: 'jogo',
      ok: true,
      startMs: 1234,
      report: {
        ok: true,
        cancelled: false,
        errors: [],
        integrity: { errors: 0, warnings: 2 },
        ms: { project: 10.4, sections: 900.6, integrity: 50 },
      },
    };
    const text = formatOpenMeasure(m);
    expect(text).toContain('Abertura de "jogo": OK');
    expect(text).toContain('1234 ms');
    expect(text).toContain('seções 901 ms');
    expect(text).toContain('0 erro(s), 2 aviso(s)');
    expect(formatOpenMeasure({ id: 'x', ok: false, startMs: null, report: null, error: 'sem Edge' })).toContain(
      'Erro da medida: sem Edge',
    );
  });

  it('projeto que não existe: falha com mensagem, sem subir servidor nem Edge', async () => {
    const projects = mkdtempSync(join(tmpdir(), 'vnbobo-medir-test-'));
    dirs.push(projects);
    const log = vi.spyOn(console, 'log').mockImplementation(() => undefined);
    const r = await runLauncher({ dist: DIST, projectsDir: projects }, ['--abrir', 'nada', '--medir', '--json']);
    expect(r.measured?.ok).toBe(false);
    expect(r.measured?.error).toMatch(/project\.json/);
    expect(process.exitCode).toBe(1);
    expect(JSON.parse(String(log.mock.calls.at(-1)?.[0])).ok).toBe(false);
  });
});

/** Arquivos (caminho → tamanho e data) de uma pasta, para ver que a medida não grava nada. */
function snapshot(dir: string): Record<string, string> {
  const out: Record<string, string> = {};
  const walk = (d: string): void => {
    for (const e of readdirSync(d, { withFileTypes: true })) {
      const p = join(d, e.name);
      if (e.isDirectory()) walk(p);
      else {
        const st = statSync(p);
        out[p.slice(dir.length)] = `${st.size}:${st.mtimeMs}`;
      }
    }
  };
  walk(dir);
  return out;
}

const profiles = (): string[] =>
  readdirSync(tmpdir()).filter((n) => n.startsWith('vnbobo-medir-') && !n.includes('test'));

/** PIDs de Edge cuja linha de comando cita um destes perfis (Windows). */
function edgeWith(names: readonly string[]): number[] {
  if (process.platform !== 'win32' || !names.length) return [];
  const out = spawnSync(
    'powershell.exe',
    [
      '-NoProfile',
      '-NonInteractive',
      '-Command',
      `Get-CimInstance Win32_Process -Filter "Name='msedge.exe'" | ForEach-Object { "$($_.ProcessId) $($_.CommandLine)" }`,
    ],
    { encoding: 'utf8', windowsHide: true, timeout: 30_000 },
  ).stdout;
  return out
    .split(/\r?\n/)
    .filter((l) => names.some((n) => l.includes(n)))
    .map((l) => Number(l.split(' ')[0]));
}

describe.skipIf(!existsSync(join(DIST, 'index.html')) || !findEdge())('--medir no Edge (build do repositório)', () => {
  it(
    'projeto de uma pasta qualquer: relatório ok, integridade sem erro, nada gravado, Edge e perfil encerrados',
    { timeout: 180_000 },
    async () => {
      const projects = mkdtempSync(join(tmpdir(), 'vnbobo-medir-test-'));
      dirs.push(projects, `${projects}-cache`);
      cpSync(FIXTURE, join(projects, 'minimo'), { recursive: true });
      const before = snapshot(projects);
      const profilesBefore = profiles();
      const log = vi.spyOn(console, 'log').mockImplementation(() => undefined);
      const r = await runLauncher({ dist: DIST, projectsDir: projects, cacheDir: `${projects}-cache` }, [
        '--abrir',
        'minimo',
        '--medir',
        '--json',
      ]);
      const m = r.measured!;
      expect(m.error).toBeUndefined();
      expect(m.ok).toBe(true);
      expect(m.report?.ok).toBe(true);
      expect(m.report?.integrity.errors).toBe(0);
      expect(m.report?.errors).toEqual([]);
      expect(m.startMs).toBeGreaterThan(0);
      expect(process.exitCode).toBe(0);
      // uma linha de JSON na saída (com --json, nada do servidor)
      expect(log.mock.calls).toHaveLength(1);
      expect(JSON.parse(String(log.mock.calls[0]?.[0])).id).toBe('minimo');
      // nada gravado no projeto; nenhum Edge com o perfil temporário desta medida continua aberto (o perfil em si é
      // apagado quando o Windows solta os arquivos — numa máquina ocupada pode passar do prazo e ficar na pasta temporária)
      expect(snapshot(projects)).toEqual(before);
      const mine = profiles().filter((n) => !profilesBefore.includes(n));
      dirs.push(...mine.map((n) => join(tmpdir(), n)));
      expect(edgeWith(mine)).toEqual([]);
      // o servidor fechou (a porta não responde mais)
      await expect(fetch(r.url, { signal: AbortSignal.timeout(2000) })).rejects.toThrow();
    },
  );
});

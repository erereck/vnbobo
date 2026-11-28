/**
 * F8, S0 marco 0 (dono: S0, arquiteto da F8): os 4 comandos novos registrados (listados na ajuda e respondendo "ainda
 * não implementado" com código ≠ 0 até a tarefa dona ligar — depois, a recusa da pasta inexistente, também ≠ 0; S0
 * marco 1) e TODAS as opções da F8 aceitas pelo comando de cada uma —
 * o `parseArgs` é estrito: opção esquecida aqui viraria pedido (`docs/PLANO_F8.md`, S0). E o `caminhos` (runtime +
 * happy-dom) fora do grafo do `@vnbobo/cli/site`, que vai no pacote portátil do editor (F8_DESENHO §4).
 */
import { existsSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { COMMANDS, main, type CliCommand, type CliIO } from '../src/index.ts';

function capture(): CliIO & { text: () => string } {
  const lines: string[] = [];
  return { out: (l) => lines.push(l), err: (l) => lines.push(l), text: () => lines.join('\n') };
}

/** Comando → as opções da F8 (F8_DESENHO §3.1, §4, §6, §7) com um valor de exemplo (`true` = booleana). */
const F8_OPTIONS: Record<string, Record<string, string | true>> = {
  build: { dir: 'p', cache: 'c', out: 'o' },
  verify: { dir: 'p', cache: 'c', out: 'o' },
  export: { dir: 'p', cache: 'c', out: 'o', windows: true },
  preview: { dir: 'p', cache: 'c', out: 'o' },
  report: { dir: 'p', cache: 'c', out: 'o' },
  fidelity: { dir: 'p', cache: 'c', out: 'o' },
  roteiro: {
    dir: 'p',
    cache: 'c',
    cenas: 'abertura,parque',
    capitulos: 'cap1',
    proposta: 'nova.vnr',
    integrar: true,
    vincular: true,
    verificar: true,
    relatorio: 'r',
    force: true,
    catalogar: 'imagens',
  },
  snapshot: {
    dir: 'p',
    cache: 'c',
    out: 'o.png',
    slide: 'cap1.s01',
    slides: 'a,b',
    t: '500',
    capitulo: 'cap1',
    celular: true,
  },
  revisao: { dir: 'p', cache: 'c', out: 'o', capitulo: 'cap1' },
  caminhos: { dir: 'p', cache: 'c', out: 'o', capitulo: 'cap1' },
};

const NEW = ['roteiro', 'snapshot', 'revisao', 'caminhos'] as const;

/** O arquivo do comando ainda é o esqueleto do S0 (`notImplemented`)? A tarefa dona o troca quando liga o comando. */
const isSkeleton = (name: string): boolean =>
  /\bnotImplemented\(/.test(readFileSync(resolve(import.meta.dirname, '..', 'src', 'commands', `${name}.ts`), 'utf8'));

describe('F8 S0 marco 0 — comandos e opções da CLI', () => {
  it('cada opção da F8 é aceita pelo comando dela (nenhuma recusada como desconhecida) e chega ao run', async () => {
    const seen: Record<string, Record<string, unknown>> = {};
    const spy = COMMANDS.map((c): CliCommand => ({
      ...c,
      run: (_pos, values) => {
        seen[c.name] = values;
        return Promise.resolve(0);
      },
    }));
    for (const [name, opts] of Object.entries(F8_OPTIONS)) {
      const argv = [name, 'x', ...Object.entries(opts).flatMap(([k, v]) => (v === true ? [`--${k}`] : [`--${k}`, v]))];
      const io = capture();
      expect(await main(argv, io, spy), `${argv.join(' ')}\n${io.text()}`).toBe(0);
      expect(seen[name]).toEqual(opts);
    }
  });

  it('os tipos das opções: booleanas não comem o argumento seguinte; as de texto exigem valor', async () => {
    const io = capture();
    expect(await main(['roteiro', 'x', '--dir'], io)).toBe(2);
    expect(io.text()).toContain('Uso:');
    const seen: Record<string, unknown>[] = [];
    const spy = COMMANDS.map((c): CliCommand => ({
      ...c,
      run: (pos, v) => (seen.push({ pos, v }), Promise.resolve(0)),
    }));
    expect(await main(['roteiro', '--integrar', 'pasta', '--dir', 'p'], capture(), spy)).toBe(0);
    expect(seen[0]).toEqual({ pos: ['pasta'], v: { integrar: true, dir: 'p' } });
  });

  it('os 4 comandos novos estão na ajuda, com uso próprio, e respondem "ainda não implementado" (código ≠ 0) enquanto são o esqueleto', async () => {
    const help = capture();
    expect(await main(['--help'], help)).toBe(0);
    // uma pasta que não existe: o esqueleto responde "ainda não implementado"; o comando já ligado pela tarefa dona
    // (F8.03a, F8.13a, F8.13b) recusa a pasta — nos dois casos código ≠ 0 e nada gravado
    const missing = join(tmpdir(), `vnbobo-f8-s0-inexistente-${process.pid}-${Date.now()}`);
    for (const name of NEW) {
      expect(help.text()).toContain(`  ${name}`);
      const usage = capture();
      expect(await main([name, '--help'], usage)).toBe(0);
      expect(usage.text()).toContain(`vnbobo ${name}`);
      const io = capture();
      const code = await main([name, missing], io);
      expect(code, name).not.toBe(0);
      if (isSkeleton(name)) expect(io.text(), name).toContain('ainda não foi implementado');
      expect(existsSync(missing), name).toBe(false);
    }
  });

  it('os comandos de antes continuam com as opções de antes', () => {
    const byName = new Map(COMMANDS.map((c) => [c.name, c]));
    expect(Object.keys(byName.get('build')!.options)).toEqual(
      expect.arrayContaining(['out', 'site-url', 'allow', 'target']),
    );
    expect(Object.keys(byName.get('export')!.options)).toEqual(
      expect.arrayContaining(['zip', 'itch', 'out', 'no-build']),
    );
    expect(Object.keys(byName.get('preview')!.options)).toEqual(
      expect.arrayContaining(['port', 'host', 'player-dist']),
    );
    expect(Object.keys(byName.get('fidelity')!.options)).toEqual(
      expect.arrayContaining(['chapter', 'slides', 'mode', 'build', 'concurrency', 'no-cache', 'no-transitions']),
    );
    expect(Object.keys(byName.get('import')!.options).sort()).toEqual(['force', 'keep-drafts', 'no-write', 'only']);
    expect(byName.get('deploy')).toBeDefined();
  });

  it('o grafo do @vnbobo/cli/site não alcança os comandos da F8, o runtime nem o happy-dom', () => {
    const src = resolve(import.meta.dirname, '..', 'src');
    const seen = new Set<string>();
    const bare = new Set<string>();
    const visit = (file: string): void => {
      if (seen.has(file)) return;
      seen.add(file);
      const code = readFileSync(file, 'utf8');
      for (const m of code.matchAll(/(?:^|\n)\s*(?:import|export)\b[^'"]*?from\s+'([^']+)'/g)) {
        const spec = m[1]!;
        if (spec.startsWith('.')) visit(resolve(dirname(file), spec));
        else bare.add(spec);
      }
    };
    visit(join(src, 'site.ts'));
    const files = [...seen].map((f) => f.slice(src.length + 1).replaceAll('\\', '/'));
    for (const name of NEW) expect(files).not.toContain(`commands/${name}.ts`);
    expect(files).not.toContain('index.ts');
    expect([...bare].filter((b) => /^(happy-dom|@vnbobo\/(runtime|screenplay))/.test(b))).toEqual([]);
  });
});

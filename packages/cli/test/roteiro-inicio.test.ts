/**
 * `vnbobo roteiro` — F8.03a-fix, rodada 3: o começo CONDICIONAL de capítulo e o início do jogo (PE04), provados no
 * runtime DE VERDADE: o projeto gerado pelo comando é jogado pelo `vnbobo caminhos` (F8.13b: `createGame` sob o
 * happy-dom) e o "Novo jogo" é o `newGameState` do runtime. Roteiros SINTÉTICOS (ANA, mirante e gruta inventados) em
 * pastas temporárias fora do repositório.
 */
import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Project } from '@vnbobo/format';
import { newGameState } from '@vnbobo/runtime/core';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { main } from '../src/index.ts';
import { capture, makePng, tempRoot } from './roteiro-mundo.ts';

const write = (path: string, text: string): void => {
  mkdirSync(join(path, '..'), { recursive: true });
  writeFileSync(path, text);
};
const json = (v: unknown): string => `${JSON.stringify(v, null, 2)}\n`;
const projectOf = (dir: string): Project => JSON.parse(readFileSync(join(dir, 'project.json'), 'utf8')) as Project;

async function run(args: string[]): Promise<{ code: number; text: string }> {
  const io = capture();
  const code = await main(args, io);
  return { code, text: io.text() };
}

const ABERTURA = `@cena abertura
@fundo fundo_mirante
@se luneta
> ANA lembra do mirante.
@senao
> ANA chega ao mirante.
@fim
> Fim da abertura.
`;
const GRUTA = '@cena gruta\n@fundo fundo_mirante\n> ANA olha a gruta.\n';

/** Gera o projeto com `luneta` inicial = `luneta`; o capítulo `launcher` vem ANTES do `story` na lista. */
async function generate(root: string, tag: string, luneta: boolean): Promise<string> {
  const folder = join(root, `roteiro-${tag}`);
  await makePng(join(folder, 'imagens', 'fundo_mirante.png'), 96, 54, 5);
  write(join(folder, 'abertura.vnr'), ABERTURA);
  write(join(folder, 'gruta.vnr'), GRUTA);
  write(
    join(folder, 'roteiro.json'),
    json({
      projeto: { id: 'inicio', titulo: 'Início' },
      variaveis: [{ name: 'luneta', type: 'boolean', initial: luneta, scope: 'series' }],
      capitulos: [
        { id: 'extra', tipo: 'launcher', cenas: ['gruta.vnr'] },
        { id: 'cap1', cenas: ['abertura.vnr'] },
      ],
    }),
  );
  const cat = await run(['roteiro', folder, '--catalogar', join(folder, 'imagens')]);
  expect(cat.code, cat.text).toBe(0);
  const dir = join(root, `projeto-${tag}`);
  const g = await run(['roteiro', folder, '--dir', dir]);
  expect(g.code, g.text).toBe(0);
  expect(g.text).not.toMatch(/inicioCondicional/);
  return dir;
}

/** A 1ª caixa que o runtime APRESENTOU no começo do capítulo (caminho 1 do `vnbobo caminhos`). */
async function firstBox(root: string, dir: string, chapter: string): Promise<string> {
  const out = join(root, `caminhos-${chapter}-${Math.random().toString(36).slice(2)}`);
  const c = await run(['caminhos', '--dir', dir, '--capitulo', chapter, '--out', out]);
  expect(c.code, c.text).toBe(0);
  const report = JSON.parse(readFileSync(join(out, 'caminhos.json'), 'utf8')) as {
    paths: { status: string; errors: string[]; entries: { kind: string; text: string }[] }[];
  };
  const path = report.paths[0];
  expect(path?.status).toBe('fim');
  expect(path?.errors).toEqual([]);
  return path?.entries.find((e) => e.kind === 'fala' || e.kind === 'narracao')?.text ?? '';
}

describe('F8.03a-fix rodada 3 — começo condicional e início do jogo, no runtime', { timeout: 300_000 }, () => {
  let root: string;
  beforeAll(() => {
    root = tempRoot('inicio');
  });
  afterAll(() => rmSync(root, { recursive: true, force: true }));

  it('o @se do começo do capítulo DECIDE no runtime: luneta falsa → "chega"; verdadeira → "lembra"', async () => {
    const no = await generate(root, 'falso', false);
    const yes = await generate(root, 'verdadeiro', true);
    expect(await firstBox(root, no, 'cap1')).toBe('ANA chega ao mirante.');
    expect(await firstBox(root, yes, 'cap1')).toBe('ANA lembra do mirante.');
    const v = await run(['verify', '--dir', no]);
    expect(v.code, v.text).toBe(0);
  });

  it('PE04: o "Novo jogo" do runtime começa no capítulo story, não no launcher da frente da lista', async () => {
    const dir = await generate(root, 'pe04', false);
    const project = projectOf(dir);
    expect(project.chapters.map((c) => c.id)).toEqual(['extra', 'cap1']);
    const state = newGameState(project, { seed: 'teste' });
    expect(state.chapterId).toBe('cap1');
    expect(state.slideId).toBe(project.chapters[1]?.start);
  });

  it('geração parcial: a seção MANTIDA (fora do escopo) sem a entrada → o capítulo fica no começo anterior, projeto válido', async () => {
    const dir = await generate(root, 'parcial', false);
    const folder = join(root, 'roteiro-parcial');
    // a v1 da abertura começava por uma caixa (sem entrada); a geração inteira grava essa versão
    write(join(folder, 'abertura.vnr'), ABERTURA.replace('@se luneta', '> ANA respira.\n@se luneta'));
    const g1 = await run(['roteiro', folder, '--dir', dir]);
    expect(g1.code, g1.text).toBe(0);
    const before = projectOf(dir).chapters[1]?.start;
    // agora a abertura começa com @se, mas só a gruta é gerada: a seção da abertura fica a anterior
    write(join(folder, 'abertura.vnr'), ABERTURA);
    const g2 = await run(['roteiro', folder, '--dir', dir, '--cenas', 'gruta']);
    expect(g2.code, g2.text).toBe(0);
    const after = projectOf(dir);
    expect(after.chapters[1]?.start).toBe(before);
    expect(after.start).toBe(before);
    const v = await run(['verify', '--dir', dir]);
    expect(v.code, v.text).toBe(0);
  });
});

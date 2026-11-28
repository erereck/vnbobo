/**
 * `vnbobo roteiro` — F8.03a-fix (pedidos do jogo de teste, PLANO_F8 "Pedidos do jogo de teste"): PE01 (dados e arte
 * fora da pasta do roteiro, com `arquivos.raiz`), PE03 (`--com-dependencias`), PE05 (`gerar: false` fora da análise),
 * PE06 (variável de capítulo ausente omitida com aviso), PE11 (`--json` e `resumo.json`) e PE12 (avisos de lógica de
 * fora do escopo viram informativos). Roteiros SINTÉTICOS (ANA, `cap1`…) em pastas temporárias fora do repositório.
 */
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import type { Project, SectionFile } from '@vnbobo/format';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { main } from '../src/index.ts';
import { capture, makePng, snapshot, tempRoot } from './roteiro-mundo.ts';

const ABS = /[A-Za-z]:\\|[A-Za-z]:\/|\/home\/|\/Users\/|\/tmp\//;

async function roteiro(args: string[]): Promise<{ code: number; text: string; out: string[]; err: string[] }> {
  const out: string[] = [];
  const err: string[] = [];
  const io = capture();
  const code = await main(['roteiro', ...args], {
    ...io,
    out: (l) => {
      out.push(l);
      io.out(l);
    },
    err: (l) => {
      err.push(l);
      io.err(l);
    },
  });
  return { code, text: io.text(), out, err };
}

const write = (path: string, text: string): void => {
  mkdirSync(join(path, '..'), { recursive: true });
  writeFileSync(path, text);
};
const json = (v: unknown): string => `${JSON.stringify(v, null, 2)}\n`;
const projectOf = (dir: string): Project => JSON.parse(readFileSync(join(dir, 'project.json'), 'utf8')) as Project;
const sectionsOf = (dir: string): SectionFile[] =>
  projectOf(dir).chapters.flatMap((c) =>
    c.sections.map((s) => JSON.parse(readFileSync(join(dir, s.file), 'utf8')) as SectionFile),
  );

/** Uma pasta de roteiro mínima: um fundo gerado por código e o catálogo de verdade (`--catalogar`). */
async function world(root: string, scenes: Record<string, string>, config: unknown): Promise<string> {
  const folder = join(root, 'roteiro');
  await makePng(join(folder, 'imagens', 'fundo_mirante.png'), 96, 54, 7);
  for (const [name, text] of Object.entries(scenes)) write(join(folder, name), text);
  write(join(folder, 'roteiro.json'), json(config));
  const r = await roteiro([folder, '--catalogar', join(folder, 'imagens')]);
  expect(r.code, r.text).toBe(0);
  return folder;
}

describe('F8.03a-fix — CLI', { timeout: 180_000 }, () => {
  let root: string;
  beforeAll(() => {
    root = tempRoot('fix');
  });
  afterAll(() => rmSync(root, { recursive: true, force: true }));

  it('PE01: dados e imagens em pastas irmãs com arquivos.raiz; sem a raiz, erro que cita a opção; nada gravado fora do --dir', async () => {
    const base = join(root, 'pe01');
    const r = join(base, 'r');
    write(join(r, 'abertura.vnr'), '@cena abertura\n@fundo fundo_mirante\nANA: Olá.\n');
    write(join(base, 'dados', 'elenco.json'), json({ personagens: { ANA: { nome: 'Ana', cor: '#3366CC' } } }));
    await makePng(join(base, 'imagens', 'fundo_mirante.png'), 96, 54, 3);
    // sem a raiz: as imagens de fora não podem ser catalogadas
    write(
      join(r, 'roteiro.json'),
      json({ arquivos: { elenco: '../dados/elenco.json', catalogo: '../dados/catalogo.json' } }),
    );
    const sem = await roteiro([r, '--catalogar', join(base, 'imagens')]);
    expect(sem.code).toBe(1);
    expect(sem.text).toMatch(/arquivos\.raiz/);
    // com a raiz
    write(
      join(r, 'roteiro.json'),
      json({ arquivos: { raiz: '..', elenco: '../dados/elenco.json', catalogo: '../dados/catalogo.json' } }),
    );
    const cat = await roteiro([r, '--catalogar', join(base, 'imagens')]);
    expect(cat.code, cat.text).toBe(0);
    const catalog = JSON.parse(readFileSync(join(base, 'dados', 'catalogo.json'), 'utf8')) as {
      imagens: Record<string, { arquivo: string }>;
    };
    expect(catalog.imagens['fundo_mirante']?.arquivo).toBe('../imagens/fundo_mirante.png');
    const before = snapshot(base);
    const dir = join(root, 'pe01-projeto');
    const g = await roteiro([r, '--dir', dir]);
    expect(g.code, g.text).toBe(0);
    expect(g.text).not.toMatch(ABS);
    expect(projectOf(dir).characters.map((c) => c.name)).toEqual(['Ana']);
    expect(Object.keys(projectOf(dir).assets)).toHaveLength(1);
    expect(snapshot(base)).toEqual(before); // a origem nunca muda; nada gravado fora do --dir
    // a raiz não pode ser absoluta; arquivo declarado fora da raiz = erro
    write(join(r, 'roteiro.json'), json({ arquivos: { raiz: '.', elenco: '../dados/elenco.json' } }));
    const fora = await roteiro([r, '--dir', join(root, 'pe01-b')]);
    expect(fora.code).toBe(1);
    expect(fora.text).toMatch(/fora da raiz declarada/);
    expect(fora.text).not.toMatch(ABS);
  });

  it('PE05 + PE06: capítulo gerar: false com erro de sintaxe não derruba; a variável dele é omitida com aviso', async () => {
    const folder = await world(
      join(root, 'pe05'),
      {
        'cap1/abertura.vnr': '@cena abertura\n@fundo fundo_mirante\n> Começo.\n',
        // sintaxe ruim (escolha sem alvo e diretiva vazia)
        'cap2/quebrada.vnr': '@cena quebrada\n@escolha\n  * Sem alvo.\n@@@\n',
      },
      {
        capitulos: [
          { id: 'cap1', cenas: ['cap1/abertura.vnr'] },
          { id: 'cap2', cenas: ['cap2/quebrada.vnr'], gerar: false },
        ],
        variaveis: [{ name: 'palpites', type: 'number', initial: 0, scope: 'chapter', chapter: 'cap2' }],
      },
    );
    const dir = join(root, 'pe05-projeto');
    const g = await roteiro([folder, '--dir', dir, '--json']);
    expect(g.code, g.text).toBe(0);
    const s = JSON.parse(g.out.join('\n')) as { erros: number; diagnosticos: { codigo: string; severidade: string }[] };
    expect(s.erros).toBe(0);
    expect(s.diagnosticos.some((d) => d.codigo === 'roteiro.variavelForaDoProjeto' && d.severidade === 'warning')).toBe(
      true,
    );
    expect(s.diagnosticos.some((d) => d.severidade === 'warning' && d.codigo.startsWith('roteiro.'))).toBe(true);
    expect(projectOf(dir).chapters.map((c) => c.id)).toEqual(['cap1']);
    expect(projectOf(dir).variables.some((v) => v.name === 'palpites')).toBe(false);
  });

  describe('PE03: --com-dependencias', () => {
    let folder: string;
    const SCENES = {
      'a/a1.vnr': '@cena a1\n@fundo fundo_mirante\n> Antes.\n#r\n> O sinal ocre.\n',
      'a/a2.vnr': '@cena a2\n@fundo fundo_mirante\n> Outra cena do capítulo a, que ninguém cita.\n',
      'b/b1.vnr':
        '@cena b1\n@fundo fundo_mirante\n> Começo de b.\n@se visto(a1#r)\n> Já viu o sinal.\n@senao\n> Ainda não.\n@fim\n> Fim.\n',
    };
    const config = (gerarA: boolean): unknown => ({
      capitulos: [
        { id: 'a', cenas: ['a/a1.vnr', 'a/a2.vnr'], ...(gerarA ? {} : { gerar: false }) },
        { id: 'b', cenas: ['b/b1.vnr'] },
      ],
    });
    beforeAll(async () => {
      folder = await world(join(root, 'pe03'), SCENES, config(false));
    });

    it('sem a opção: erro que cita --com-dependencias (alvo fora da geração e escopo sem geração anterior)', async () => {
      const g = await roteiro([folder, '--dir', join(root, 'pe03-sem')]);
      expect(g.code).toBe(1);
      expect(g.text).toMatch(/a cena a1 existe no roteiro mas não entra nesta geração: use --com-dependencias/);
      const c = await roteiro([folder, '--dir', join(root, 'pe03-sem2'), '--capitulos', 'b']);
      expect(c.code).toBe(1);
      expect(c.text).toMatch(/--com-dependencias/);
    });

    it('com a opção: a cena citada entra no SEU capítulo como launcher; IDs de slide = os da geração inteira', async () => {
      const dir = join(root, 'pe03-com');
      const g = await roteiro([folder, '--dir', dir, '--com-dependencias']);
      expect(g.code, g.text).toBe(0);
      expect(g.text).toMatch(/Dependências \(--com-dependencias\): 1 cena\(s\) trazida\(s\): a1/);
      const p = projectOf(dir);
      expect(p.chapters.map((c) => [c.id, c.kind, c.sections.length])).toEqual([
        ['a', 'launcher', 1],
        ['b', 'story', 1],
      ]);
      // o mesmo com --capitulos b, sem geração anterior no --dir
      const dir2 = join(root, 'pe03-cap');
      const g2 = await roteiro([folder, '--dir', dir2, '--capitulos', 'b', '--com-dependencias', '--json']);
      expect(g2.code, g2.text).toBe(0);
      const s = JSON.parse(g2.out.join('\n')) as { dependencias: string[]; foraDoProjeto: string[] };
      expect(s.dependencias).toEqual(['a1']);
      expect(s.foraDoProjeto).toEqual(['a2']);
      // a geração inteira (capítulo a com gerar) dá os MESMOS IDs de slide para a1 e b1
      const full = join(root, 'pe03-inteira');
      write(join(folder, 'roteiro.json'), json(config(true)));
      try {
        const gf = await roteiro([folder, '--dir', full]);
        expect(gf.code, gf.text).toBe(0);
      } finally {
        write(join(folder, 'roteiro.json'), json(config(false)));
      }
      const idsOf = (d: string, ch: string): string[] =>
        sectionsOf(d)
          .filter((s) => s.chapter === ch)
          .flatMap((s) => s.slides.map((x) => x.id));
      const fullA = idsOf(full, 'a');
      for (const d of [dir, dir2]) {
        expect(idsOf(d, 'b')).toEqual(idsOf(full, 'b'));
        for (const id of idsOf(d, 'a')) expect(fullA).toContain(id);
      }
      expect(idsOf(dir, 'a').length).toBeGreaterThan(0);
    });
  });

  it('PE12: geração parcial — conditionConstant/varNeverWritten de variável escrita fora viram informativos', async () => {
    const folder = await world(
      join(root, 'pe12'),
      {
        'a/a1.vnr':
          '@cena a1\n@fundo fundo_mirante\n> Qual?\n@escolha\n  * Anil. -> #anil {pigmento = "anil"}\n  * Ocre. -> #ocre {pigmento = "ocre"}\n#anil\n> Anil.\n@junta\n#ocre\n> Ocre.\n@junta\n> Fim de a.\n',
        'b/b1.vnr':
          '@cena b1\n@fundo fundo_mirante\n> Começo de b.\n@se pigmento == "anil"\n> Lembra do anil.\n@senao\n> Outro pigmento.\n@fim\n> Fim.\n',
      },
      {
        capitulos: [
          { id: 'a', cenas: ['a/a1.vnr'], gerar: false },
          { id: 'b', cenas: ['b/b1.vnr'] },
        ],
        variaveis: [{ name: 'pigmento', type: 'string', initial: '', scope: 'series' }],
      },
    );
    const g = await roteiro([folder, '--dir', join(root, 'pe12-projeto'), '--json']);
    expect(g.code, g.text).toBe(0);
    const s = JSON.parse(g.out.join('\n')) as {
      achadosDoVerificar: { severidade: string; codigo: string; mensagem: string }[];
    };
    const logic = s.achadosDoVerificar.filter((i) => i.codigo === 'logic.conditionConstant');
    expect(logic.length).toBeGreaterThan(0);
    for (const i of logic) {
      expect(i.severidade).toBe('info');
      expect(i.mensagem).toMatch(/^\(fora do escopo\) /);
    }
  });

  it('PE11: --json (números crus, mesmo com 1000+ slides) no stdout; com --relatorio, resumo.json igual', async () => {
    const many = Array.from({ length: 1003 }, (_, i) => `> Linha ${i + 1}.`).join('\n');
    const folder = await world(join(root, 'pe11'), { 'longa.vnr': `@cena longa\n@fundo fundo_mirante\n${many}\n` }, {});
    const rel = join(root, 'pe11-rel');
    const dir = join(root, 'pe11-projeto');
    const g = await roteiro([folder, '--dir', dir, '--json', '--relatorio', rel]);
    expect(g.code, g.text).toBe(0);
    const text = g.out.join('\n');
    const s = JSON.parse(text) as Record<string, unknown>;
    expect(s['formato']).toBe('roteiro-resumo/1');
    expect(s['slides']).toBe(1003);
    expect(s['cenas']).toBe(1);
    expect(s['capitulos']).toBe(1);
    expect((s['arquivosGravados'] as string[]).length).toBeGreaterThan(0);
    expect(s['imagens']).toEqual({ copiadas: 1, vinculadas: 0, semMudanca: 0 });
    expect((s['idsProvisorios'] as Record<string, number>)['caixa']).toBe(1003);
    expect(typeof (s['tempos'] as Record<string, number>)['total']).toBe('number');
    expect(s['verificar']).toMatchObject({ erros: 0 });
    expect(text).not.toMatch(/1\.003/);
    expect(text).not.toMatch(ABS);
    expect(existsSync(join(rel, 'resumo.json'))).toBe(true);
    expect(JSON.parse(readFileSync(join(rel, 'resumo.json'), 'utf8'))).toEqual(s);
    // o andamento não suja o stdout; sem --json, o texto de sempre
    const t = await roteiro([folder, '--dir', dir]);
    expect(t.code).toBe(0);
    expect(t.text).toMatch(/Gerado: 1\.003 slides/);
  });
});

/**
 * Pedidos 1, 2 e 4 da F8.03b ao comando: a chamada das regras com `scenes`/`sceneOrder`/`rulesFile`/camadas (a marca
 * `@meta troca=` é vista — sem ela, o aviso de figurino era falso), `figurino.txt` com `--relatorio` e a linha da
 * violação sem "(cena )" vazio. Roteiro SINTÉTICO (ANA, figurinos `casa`/`rua`).
 */
describe('F8.03a-fix — regras de continuidade no comando (pedidos da F8.03b)', { timeout: 180_000 }, () => {
  let root: string;
  beforeAll(() => {
    root = tempRoot('fix-regras');
  });
  afterAll(() => rmSync(root, { recursive: true, force: true }));

  async function costumeWorld(name: string, marked: boolean): Promise<string> {
    const folder = join(root, name);
    await makePng(join(folder, 'imagens', 'fundo_mirante.png'), 96, 54, 7);
    await makePng(join(folder, 'imagens', 'ana_casa.png'), 40, 90, 11);
    await makePng(join(folder, 'imagens', 'ana_rua.png'), 40, 90, 13);
    write(join(folder, 'a.vnr'), '@cena a\n@fundo fundo_mirante\n@entra ANA expr=casa em=esquerda\nANA: Em casa.\n');
    write(
      join(folder, 'b.vnr'),
      `@cena b\n${marked ? '@meta troca=ANA\n' : ''}@fundo fundo_mirante\n@entra ANA expr=rua em=esquerda\nANA: Na rua.\n`,
    );
    write(
      join(folder, 'elenco.json'),
      json({ personagens: { ANA: { nome: 'Ana', cor: '#3366CC', sprites: { casa: 'ana_casa', rua: 'ana_rua' } } } }),
    );
    write(join(folder, 'roteiro.json'), json({ capitulos: [{ id: 'cap1', titulo: 'Um', cenas: ['a.vnr', 'b.vnr'] }] }));
    const c = await roteiro([folder, '--catalogar', join(folder, 'imagens')]);
    expect(c.code, c.text).toBe(0);
    const catPath = join(folder, 'catalogo.json');
    const cat = JSON.parse(readFileSync(catPath, 'utf8')) as { imagens: Record<string, Record<string, unknown>> };
    (cat.imagens['ana_casa'] as Record<string, unknown>)['figurino'] = 'casa';
    (cat.imagens['ana_rua'] as Record<string, unknown>)['figurino'] = 'rua';
    writeFileSync(catPath, json(cat));
    write(join(folder, 'regras.json'), json({ figurino: { etiqueta: 'figurino' } }));
    return folder;
  }

  it('a marca @meta troca= é vista (0 aviso de figurino); sem ela, 1 aviso com a cena; figurino.txt no relatório', async () => {
    const marked = await costumeWorld('marcado', true);
    const rel = join(root, 'rel-marcado');
    const g = await roteiro([marked, '--dir', join(root, 'p-marcado'), '--relatorio', rel]);
    expect(g.code, g.text).toBe(0);
    expect(g.text).not.toMatch(/\[regra figurino\]/);
    expect(existsSync(join(rel, 'figurino.txt'))).toBe(true);
    const line = readFileSync(join(rel, 'figurino.txt'), 'utf8');
    expect(line).toMatch(/ANA: a\[casa\] → b\[rua\]/);
    expect(line).not.toMatch(ABS);

    const plain = await costumeWorld('sem-marca', false);
    const s = await roteiro([plain, '--dir', join(root, 'p-sem-marca')]);
    expect(s.code, s.text).toBe(0);
    expect(s.text.match(/\[regra figurino\][^\n]*\(cena b\)/g) ?? []).toHaveLength(1);
  });

  it('problema do próprio regras.json: a linha cita o arquivo e não traz "(cena )" vazio', async () => {
    const folder = await costumeWorld('dados', true);
    write(join(folder, 'regras.json'), json({ figurino: { etiqueta: 'figurino', zzz: 1 } }));
    const g = await roteiro([folder, '--verificar']);
    expect(g.text).toMatch(/regras\.json[^\n]*\[regra regras\.dados\]/);
    expect(g.text).not.toMatch(/\(cena \)/);
  });
});

describe('F8.03a-fix — a vitrine pelo comando (pedidos 1 e 2 da F8.03d)', { timeout: 180_000 }, () => {
  let root: string;
  beforeAll(() => {
    root = tempRoot('fix-vitrine');
  });
  afterAll(() => rmSync(root, { recursive: true, force: true }));

  it('@alvo compila pelo vnbobo roteiro (antes: "diretiva desconhecida") e o ponto sai no projeto', async () => {
    const folder = await world(
      join(root, 'v'),
      {
        'a.vnr': '@cena a\n@fundo fundo_mirante\n@alvo 10%,10%,20%,20% -> #b rotulo="Mirante"\n> Onde?\n#b\n> Aqui.\n',
      },
      {},
    );
    const dir = join(root, 'projeto');
    const g = await roteiro([folder, '--dir', dir]);
    expect(g.code, g.text).toBe(0);
    expect(g.text).not.toMatch(/desconhecida/);
    expect(JSON.stringify(sectionsOf(dir))).toContain('Mirante');
  });
});

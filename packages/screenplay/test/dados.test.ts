/**
 * Dados e padrões do projeto mínimo (ROTEIRO.md §9–§10), o `--catalogar` puro (alias, arte útil pelo alfa, mescla que
 * preserva o editado à mão), os campos da F8 conforme o formato instalado (§4.1) e os relatórios (§11.4). Inventado.
 */
import { describe, expect, it } from 'vitest';
import {
  aliasFromFileName,
  buildReports,
  catalogAccess,
  compileScreenplay,
  formatDiagnostic,
  mergeCatalog,
  NO_F8_FEATURES,
  probeFormatFeatures,
  usefulArtBox,
  type CompileResult,
} from '../src/index.ts';
import { compileConformidade, errorsOf, fakeSha, formatProblems, miniInput } from './support.ts';

describe('padrões sem roteiro.json, elenco.json nem palco*.json', () => {
  it('um capítulo cap1 com os .vnr em ordem de nome; cada código é um personagem; expressão = <código>_<expr>', () => {
    const r = compileScreenplay(
      miniInput(
        {
          'b_segunda.vnr': '@cena segunda\n@fundo fundo_a\nANA (triste): Tchau.',
          'a_primeira.vnr': '@cena primeira\n@fundo fundo_a\n@entra ANA expr=feliz em=centro\nANA: Oi.\nCAIO: Oi, Ana.',
        },
        { aliases: ['fundo_a', 'ana_feliz', 'ana_triste'], extra: { projectId: 'Minha Pasta', title: 'Minha pasta' } },
      ),
    );
    expect(errorsOf(r).map(formatDiagnostic)).toEqual([]);
    expect(formatProblems(r.project, r.sections)).toEqual([]);
    expect(r.project.id).toBe('minha-pasta');
    expect(r.project.chapters.map((c) => [c.id, c.sections.map((s) => s.id)])).toEqual([
      ['cap1', ['primeira', 'segunda']],
    ]);
    expect(r.project.characters.map((c) => [c.id, c.name, Object.keys(c.sprites ?? {})])).toEqual([
      ['ana', 'ANA', ['feliz', 'triste']],
      ['caio', 'CAIO', []],
    ]);
    // palco padrão: vaga centro em x 480; a arte útil (400×900 px) vai a 400 pt de altura
    const ana = r.frames[0]?.images.find((i) => i.character === 'ANA');
    expect(ana?.art?.h).toBeCloseTo(400, 3);
    expect((ana?.art?.x ?? 0) + (ana?.art?.w ?? 0) / 2).toBeCloseTo(480, 3);
    expect(ana?.eyes).toBeCloseTo(150, 3); // linha dos olhos padrão = 20 % da arte útil
  });

  it('sem catálogo: erro claro (rode --catalogar)', () => {
    const r = compileScreenplay(miniInput({ 'a.vnr': '@cena a\n@fundo fundo_a\n> um' }, { aliases: [] }));
    expect(errorsOf(r).some((d) => /alias fora do catálogo: fundo_a/.test(d.message))).toBe(true);
    const sem = compileScreenplay({
      ...miniInput({ 'a.vnr': '@cena a\n@fundo fundo_a\n> um' }),
      catalog: { imagens: { fundo_a: { arquivo: 'x.png' } } },
    });
    expect(errorsOf(sem).some((d) => /não tem o SHA-256 \(rode vnbobo roteiro --catalogar\)/.test(d.message))).toBe(
      true,
    );
  });

  it('variável implícita: nasce na 1ª atribuição literal (em @var e nas opções); sem literal = erro', () => {
    const r = compileScreenplay(
      miniInput(
        {
          'a.vnr':
            '@cena a\n@fundo fundo_a\n@var pontos += 2\n@var nome = "x"\n> um\n@escolha\n  * Sim -> #s {lista += "a"; ok = true}\n#s\n> s\n@var y = pontos + 1',
        },
        { aliases: ['fundo_a'] },
      ),
    );
    const vars = Object.fromEntries(r.project.variables.map((v) => [v.name, v.type]));
    expect(vars).toEqual({ lista: 'list', nome: 'string', ok: 'boolean', pontos: 'number' });
    expect(errorsOf(r).map((d) => d.message)).toEqual([
      'variável "y" não declarada: declare no roteiro.json (ou atribua um valor literal na 1ª vez)',
    ]);
  });

  it('nomes com ponto viram identificadores (ponto → __) e visto(#rótulo) vira visited do slide', () => {
    const r = compileScreenplay(
      miniInput(
        {
          'a.vnr':
            '@cena a\n@fundo fundo_a\n@var mundo.chave = 1\n> um\n#volta\n> dois\n@se mundo.chave > 0 && visto(#volta) && flag(galeria.um)\n> três\n@fim',
        },
        { aliases: ['fundo_a'] },
      ),
    );
    expect(errorsOf(r)).toEqual([]);
    const s = r.sections[0]?.slides ?? [];
    const dois = s[1];
    const tap = JSON.stringify(dois?.advance.tapActions);
    expect(tap).toContain(`mundo__chave > 0 && visited(\\"${dois?.id}\\") && flag(\\"galeria.um\\")`);
    expect(r.project.variables.map((v) => v.name)).toEqual(['mundo__chave']);
  });
});

describe('--catalogar (parte pura)', () => {
  it('alias pelo nome do arquivo: sem extensão, minúsculas, sem acento, [^a-z0-9_] → _', () => {
    expect(aliasFromFileName('Imagens/Ána Sorriso-02.PNG')).toBe('ana_sorriso_02');
    expect(aliasFromFileName('fundo__parque..png')).toBe('fundo_parque');
  });

  it('caixa da arte útil pelo alfa', () => {
    const w = 10;
    const h = 8;
    const alpha = new Uint8Array(w * h);
    for (let y = 2; y <= 6; y++) for (let x = 3; x <= 7; x++) alpha[y * w + x] = 255;
    alpha[0] = 5; // abaixo do limiar
    expect(usefulArtBox(w, h, alpha)).toEqual([3, 2, 5, 5]);
    expect(usefulArtBox(w, h, new Uint8Array(w * h))).toEqual([0, 0, 10, 8]);
  });

  it('a mescla preserva o editado à mão, atualiza o que o arquivo determina e marca os sumidos', () => {
    const old = {
      formato: 'catalogo/0',
      imagens: {
        ana: {
          arquivo: 'img/ana.png',
          sha256: 'a'.repeat(64),
          largura: 10,
          altura: 10,
          arteUtil: [0, 0, 10, 10],
          olhos: 3,
          regioes: { rosto: [1, 1, 2, 2] },
          etiquetas: { figurino: 'listras' },
        },
        velha: { arquivo: 'img/velha.png', sha256: 'b'.repeat(64) },
        outra_pasta: { arquivo: 'sons/x.ogg', sha256: 'c'.repeat(64) },
      },
    };
    const { catalog, report } = mergeCatalog(
      old,
      [
        {
          arquivo: 'img/ana.png',
          sha256: 'd'.repeat(64),
          bytes: 100,
          largura: 20,
          altura: 20,
          alfa: true,
          arteUtil: [2, 2, 16, 16],
        },
        {
          arquivo: 'img/nova.png',
          sha256: 'e'.repeat(64),
          bytes: 50,
          largura: 5,
          altura: 5,
          alfa: false,
          arteUtil: [0, 0, 5, 5],
        },
      ],
      'img',
    );
    const ana = catalog.imagens?.['ana'];
    expect(ana).toMatchObject({
      sha256: 'd'.repeat(64),
      largura: 20,
      arteUtil: [2, 2, 16, 16],
      olhos: 3,
      regioes: { rosto: [1, 1, 2, 2] },
      etiquetas: { figurino: 'listras' },
    });
    expect(catalog.imagens?.['velha']?.ausente).toBe(true);
    expect(catalog.imagens?.['outra_pasta']?.ausente).toBeUndefined(); // fora da pasta varrida
    expect(report).toMatchObject({ novos: ['nova'], mudaram: ['ana'], sumiram: ['velha'], iguais: 0 });
    expect(Object.keys(catalog.imagens ?? {})).toEqual(['ana', 'nova', 'outra_pasta', 'velha']);
    // a entrada ausente sai do acesso do compilador
    expect(catalogAccess(catalog).has('velha')).toBe(false);
  });
});

describe('campos da F8: emitidos com o formato do S0 marco 1; sem eles, "ainda sem efeito"', () => {
  const src =
    '@cena a\n@fundo fundo_a\n@parada\n> um\n@segura 900\nANA [sem-retrato]: dois\n@fx efeito_x em=50%,50% intensidade=movimento anim=flutuar\n@tremor\n> três';
  const input = miniInput({ 'a.vnr': src }, { aliases: ['fundo_a', 'efeito_x'] });

  it('sem os campos (formato de antes do S0 m1): nada emitido, avisos "ainda sem efeito" e o projeto valida', () => {
    const r = compileScreenplay({ ...input, features: NO_F8_FEATURES });
    expect(errorsOf(r)).toEqual([]);
    const json = JSON.stringify(r.sections);
    for (const k of ['autoStop', 'autoHoldMs', 'portrait', 'intensity']) expect(json).not.toContain(`"${k}"`);
    const f8 = r.diagnostics.filter((d) => d.code === 'roteiro.f8').map((d) => d.message);
    expect(f8.some((m) => m.startsWith('@parada ainda sem efeito'))).toBe(true);
    expect(f8.some((m) => m.startsWith('@segura ainda sem efeito'))).toBe(true);
    expect(f8.some((m) => m.startsWith('[sem-retrato] ainda sem efeito'))).toBe(true);
    expect(f8.some((m) => m.startsWith('intensidade= ainda sem efeito'))).toBe(true);
    expect(formatProblems(r.project, r.sections)).toEqual([]);
  });

  it('com o formato instalado: emite o que ele aceita', () => {
    const f = probeFormatFeatures();
    const r = compileScreenplay(input);
    expect(errorsOf(r)).toEqual([]);
    expect(formatProblems(r.project, r.sections)).toEqual([]);
    const json = JSON.stringify(r.sections);
    expect(json.includes('"autoStop":true')).toBe(f.autoStop);
    expect(json.includes('"autoHoldMs":900')).toBe(f.autoHoldMs);
    expect(json.includes('"portrait":null')).toBe(f.portrait);
    expect(json.includes('"intensity":"motion"')).toBe(f.intensity);
    expect(json.includes('"intensity":"shake"')).toBe(f.intensity);
  });
});

describe('relatórios (--relatorio)', () => {
  const r: CompileResult = compileConformidade();
  const rep = buildReports(r);

  it('cenas.csv: uma linha por cena com as colunas genéricas', () => {
    const lines = (rep['cenas.csv'] ?? '').trim().split('\n');
    expect(lines[0]).toBe(
      'cena,capitulo,ordem,secao,arquivo,primeiro_slide,ultimo_slide,falas,narracoes,passos,menus,palavras,maior_sequencia_sem_interacao,imagens,meta',
    );
    expect(lines.length).toBe(1 + r.scenes.length);
    expect(lines[1]?.startsWith('abertura,cap1,1,abertura,cap1/abertura.vnr,')).toBe(true);
  });

  it('imagens.json e menus.json', () => {
    const imgs = JSON.parse(rep['imagens.json'] ?? '{}') as {
      imagens: Record<string, { asset: string; cenas: string[]; caixasSobreTela?: number }>;
    };
    expect(imgs.imagens['ilustracao_01']).toMatchObject({ cenas: ['parque'], caixasSobreTela: 5 });
    expect(imgs.imagens['ana_casual_neutra']?.asset).toBe(fakeSha('ana_casual_neutra').slice(0, 16));
    const menus = JSON.parse(rep['menus.json'] ?? '{}') as {
      menus: { cena: string; opcoes: unknown[]; tipo?: string }[];
    };
    expect(menus.menus.map((m) => [m.cena, m.opcoes.length, m.tipo ?? null])).toEqual([
      ['parque', 2, null],
      ['biblioteca', 3, 'interacao'],
      ['quiz', 3, null],
      ['quiz', 2, null],
    ]);
  });

  it('sem caminho absoluto em nenhum relatório nem no projeto', () => {
    const all = Object.values(rep).join('\n') + JSON.stringify(r.project) + JSON.stringify(r.sections);
    expect(all).not.toMatch(/[A-Za-z]:\\|\/home\/|\/Users\//);
  });
});

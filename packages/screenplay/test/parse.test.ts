/**
 * Analisador do ROTEIRO v0 (marco A da F8.03a): tipos de linha, argumentos, opções, estrutura (escolhas, ramos,
 * condicionais) e erros com arquivo:linha:coluna (`docs/ROTEIRO.md` §2–§5). Conteúdo inventado.
 */
import { describe, expect, it } from 'vitest';
import { formatDiagnostic, parseScreenplay, type ParseResult, type Stmt } from '../src/index.ts';

const parse = (text: string, name = 'cena.vnr'): ParseResult => parseScreenplay({ name, text });
const errs = (r: ParseResult): string[] => r.diagnostics.filter((d) => d.severity === 'error').map(formatDiagnostic);

describe('analisador — linhas', () => {
  it('classifica cada linha útil e guarda arquivo:linha:coluna', () => {
    const r = parse(
      [
        '﻿// comentário',
        '@cena abertura titulo="A manhã"',
        '',
        '  > Narração com **negrito** e *itálico*. ^n1',
        'ANA: Olá. // isto é texto',
        'CAIO (casual/riso): Oi!',
        'ANA [sem-retrato]: Quem é?',
        '#volta palco=limpo',
        '-> parque#coreto // comentário no salto',
      ].join('\r\n'),
    );
    expect(errs(r)).toEqual([]);
    const nodes = r.scene?.nodes ?? [];
    expect(nodes.map((n) => n.kind)).toEqual(['directive', 'narration', 'speech', 'speech', 'speech', 'label', 'jump']);
    const narr = nodes[1] as Extract<(typeof nodes)[number], { kind: 'narration' }>;
    expect(narr.at).toEqual({ file: 'cena.vnr', line: 4, column: 3 });
    expect(narr.anchor).toBe('n1');
    expect(narr.plain).toBe('Narração com negrito e itálico.');
    expect(narr.runs).toEqual([
      { text: 'Narração com ' },
      { text: 'negrito', bold: true },
      { text: ' e ' },
      { text: 'itálico', italic: true },
      { text: '.' },
    ]);
    const s1 = nodes[2] as Extract<(typeof nodes)[number], { kind: 'speech' }>;
    expect(s1.plain).toBe('Olá. // isto é texto'); // dentro da fala, // é texto
    const s2 = nodes[3] as Extract<(typeof nodes)[number], { kind: 'speech' }>;
    expect([s2.speaker, s2.expr]).toEqual(['CAIO', 'casual/riso']);
    const s3 = nodes[4] as Extract<(typeof nodes)[number], { kind: 'speech' }>;
    expect(s3.flags).toEqual(['sem-retrato']);
    const label = nodes[5] as Extract<(typeof nodes)[number], { kind: 'label' }>;
    expect(label.name).toBe('volta');
    expect(label.attrs.map((a) => `${a.key}=${a.value}`)).toEqual(['palco=limpo']);
    const jump = nodes[6] as Extract<(typeof nodes)[number], { kind: 'jump' }>;
    expect(jump.target).toMatchObject({ scene: 'parque', label: 'coreto' });
    expect(r.scene?.title).toBe('A manhã');
  });

  it('argumentos: posicionais, chave=valor, aspas com escape, a duração da transição e "se" até o fim', () => {
    const r = parse(
      '@cena a\n@fundo fundo_parque transicao=esmaecer 600 // nota\n@objeto texto "Diz \\"oi\\"" em=10%,20%,30%,40% se flag(vista.um) && x > 1\n',
    );
    expect(errs(r)).toEqual([]);
    const [fundo, obj] = (r.scene?.nodes ?? []).slice(1) as Extract<
      NonNullable<ParseResult['scene']>['nodes'][number],
      { kind: 'directive' }
    >[];
    expect(fundo?.args.map((a) => [a.kind, a.key ?? null, a.value])).toEqual([
      ['word', null, 'fundo_parque'],
      ['named', 'transicao', 'esmaecer'],
      ['word', null, '600'],
    ]);
    expect(obj?.args[1]).toMatchObject({ kind: 'string', value: 'Diz "oi"', quoted: true });
    expect(obj?.cond?.source).toBe('flag(vista.um) && x > 1');
    expect(obj?.args[2]?.at).toEqual({ file: 'cena.vnr', line: 3, column: 28 });
  });

  it('opção: texto, alvo, atributos, condição, atribuições e âncora', () => {
    const r = parse(
      '@cena a\nANA: E agora?\n@escolha\n  * Ir **já**. -> #ja se !visto(#ja) {passeio = "ja"; pontos += 2} ^opcao-ja\n  * Ficar. -> outra#fim\n#ja\n> Foi.\n@junta\n',
    );
    expect(errs(r)).toEqual([]);
    const choice = r.scene?.body.find((s) => s.kind === 'choice') as Extract<Stmt, { kind: 'choice' }>;
    const [o1, o2] = choice.options;
    expect(o1?.plain).toBe('Ir já.');
    expect(o1?.target).toMatchObject({ label: 'ja' });
    expect(o1?.cond?.source).toBe('!visto(#ja)');
    expect(o1?.assigns.map((a) => `${a.name}${a.op}${a.value}`)).toEqual(['passeio="ja"', 'pontos+=2']);
    expect(o1?.anchor).toBe('opcao-ja');
    expect(o2?.target).toMatchObject({ scene: 'outra', label: 'fim' });
    expect(choice.branches.map((b) => [b.label.name, b.end])).toEqual([['ja', 'junta']]);
  });

  it('estrutura: ramos, junção, escolha aninhada, @se/@senao/@fim e @junta dentro de @se', () => {
    const r = parse(
      [
        '@cena a',
        'ANA: Qual?',
        '@escolha',
        '  * A -> #a',
        '  * B -> #b',
        '#a',
        '@se x > 1',
        '> dentro',
        '@junta',
        '@senao',
        '> senão',
        '@fim',
        'ANA: E aí?',
        '@escolha',
        '  * C -> #c',
        '#c',
        '> c',
        '@junta manter',
        '@junta',
        '#b',
        '-> outra',
        '> junção',
      ].join('\n'),
    );
    expect(errs(r)).toEqual([]);
    const body = r.scene?.body ?? [];
    const choice = body.find((s) => s.kind === 'choice') as Extract<Stmt, { kind: 'choice' }>;
    expect(choice.branches.map((b) => [b.label.name, b.end])).toEqual([
      ['a', 'junta'],
      ['b', 'jump'],
    ]);
    const a = choice.branches[0]?.body ?? [];
    const ifs = a.find((s) => s.kind === 'if') as Extract<Stmt, { kind: 'if' }>;
    expect(ifs.then.map((s) => s.kind)).toEqual(['box', 'junta']);
    expect(ifs.else?.map((s) => s.kind)).toEqual(['box']);
    const nested = a.find((s) => s.kind === 'choice') as Extract<Stmt, { kind: 'choice' }>;
    expect(nested.branches.map((b) => [b.label.name, b.end, b.manter ?? false])).toEqual([['c', 'junta', true]]);
    expect(body[body.length - 1]?.kind).toBe('box'); // a junção
  });
});

describe('analisador — erros com arquivo:linha:coluna', () => {
  const cases: [string, string, RegExp][] = [
    ['linha sem tipo', '@cena a\nTexto solto sem marca.', /cena\.vnr:2:1: erro \[sintaxe\.linha\]/],
    ['aspas sem fechar', '@cena a\n@ponto "Portão', /cena\.vnr:2:8: erro \[sintaxe\.argumento\] aspas sem fechar/],
    ['opção fora de @escolha', '@cena a\n> x\n  * Fugir. -> #f', /cena\.vnr:3:3: erro \[sintaxe\.opcao\]/],
    ['@escolha sem opções', '@cena a\n> x\n@escolha', /cena\.vnr:3:1: erro \[sintaxe\.opcao\] @escolha sem opções/],
    [
      'ramo que cai no seguinte',
      '@cena a\n> x\n@escolha\n* A -> #a\n* B -> #b\n#a\n> a\n#b\n> b\n@junta',
      /cena\.vnr:8:1: erro \[sintaxe\.ramo\]/,
    ],
    ['@se sem @fim', '@cena a\n@se x\n> y', /cena\.vnr:2:1: erro \[sintaxe\.bloco\] @se sem @fim/],
    ['@junta fora de ramo', '@cena a\n> y\n@junta', /cena\.vnr:3:1: erro \[sintaxe\.ramo\]/],
    ['@senao sem @se', '@cena a\n@senao', /cena\.vnr:2:1: erro \[sintaxe\.bloco\]/],
    ['arquivo sem @cena', '> y', /cena\.vnr:1:1: erro \[sintaxe\.cena\]/],
    ['@cena repetido', '@cena a\n@cena b', /cena\.vnr:2:1: erro \[sintaxe\.cena\]/],
    ['âncora repetida', '@cena a\n> x ^k\n> y ^k', /cena\.vnr:3:1: erro \[sintaxe\.ancora\]/],
    ['rótulo repetido', '@cena a\n#r\n> x\n#r\n> y', /cena\.vnr:4:1: erro \[sintaxe\.rotulo\]/],
    ['marca desconhecida na fala', '@cena a\nANA [sussurro]: oi', /cena\.vnr:2:1: erro \[sintaxe\.caixa\]/],
    [
      'atributo repetido',
      '@cena a\n@fundo f em=1 em=2',
      /cena\.vnr:2:15: erro \[sintaxe\.argumento\] atributo repetido/,
    ],
    ['salto sem alvo válido', '@cena a\n-> #Maiuscula', /cena\.vnr:2:4: erro \[sintaxe\.salto\]/],
    ['fala vazia', '@cena a\nANA:', /cena\.vnr:2:1: erro \[sintaxe\.caixa\]/],
  ];
  for (const [what, text, re] of cases)
    it(what, () => {
      const e = errs(parse(text));
      expect(e.length, e.join('\n')).toBeGreaterThan(0);
      expect(
        e.some((m) => re.test(m)),
        e.join('\n'),
      ).toBe(true);
    });

  it('marcador de ênfase sem par vira texto, com aviso', () => {
    const r = parse('@cena a\n> 2 * 3 = seis');
    expect(errs(r)).toEqual([]);
    expect(r.diagnostics.map((d) => d.code)).toEqual(['sintaxe.marcacao']);
    const n = r.scene?.nodes[1] as Extract<NonNullable<ParseResult['scene']>['nodes'][number], { kind: 'narration' }>;
    expect(n.plain).toBe('2 * 3 = seis');
  });

  it('escapes \\* \\^ \\\\ e âncora só no fim', () => {
    const r = parse('@cena a\n> custa 5\\* e \\^ e \\\\ ^ok');
    const n = r.scene?.nodes[1] as Extract<NonNullable<ParseResult['scene']>['nodes'][number], { kind: 'narration' }>;
    expect(n.plain).toBe('custa 5* e ^ e \\');
    expect(n.anchor).toBe('ok');
  });
});

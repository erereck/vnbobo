// @vitest-environment node
/**
 * V03 — o analisador PURO do colar do Modo Roteiro (`src/script/parse.ts`) e o plano das falas
 * (`src/script/plan.ts`), sobre o CORPO SINTÉTICO (`script-corpus.ts`: ≥ 30 falas de cada fonte da tabela do
 * PLANO_F5 V03, 3 personagens, ~10 % com outra grafia, mensagens de várias linhas, linhas de sistema,
 * travessões, 3 sem nome): 0 linha perdida, 0 linha de sistema importada, 100 % dos falantes certos — e os
 * casos de cada regra (nome que não vale, "???", expressão, HTML do Word e do Docs, continuação).
 */
import { describe, expect, it } from 'vitest';
import type { Character } from '@vnbobo/format';
import {
  htmlParagraphs,
  isNameCandidate,
  isSystemMessage,
  parseScript,
  runsText,
  type ScriptParse,
} from '../src/script/parse.ts';
import { planPaste, unknownNames, type NameChoice } from '../src/script/plan.ts';
import { bigScript, CORPUS_CHARACTERS, scriptCorpus } from './script-corpus.ts';

const CHARS: Character[] = CORPUS_CHARACTERS.map((c) => ({ ...c }));
const NAMES = CHARS.map((c) => c.name);

function parse(text: string, html?: string): ScriptParse {
  return parseScript({ text, ...(html ? { html } : {}), names: NAMES });
}

describe('corpo sintético: cada fonte da tabela', () => {
  const corpus = scriptCorpus();

  it('≥ 30 falas por fonte e 200+ no total (3 personagens, 3 sem nome)', () => {
    for (const s of corpus.filter((x) => x.source !== 'sem nome')) {
      expect(s.expected.length, s.source).toBeGreaterThanOrEqual(30);
    }
    expect(corpus.reduce((n, s) => n + s.expected.length, 0)).toBeGreaterThanOrEqual(200);
    expect(corpus.flatMap((s) => s.expected).filter((e) => e.speaker === null)).toHaveLength(3);
  });

  for (const sample of corpus) {
    it(`${sample.source}: 0 linha perdida, 0 de sistema importada, 100 % dos falantes e textos certos`, () => {
      const p = parse(sample.text, sample.html);
      // nada se perde: cada linha não vazia é fala (cabeçalho/continuação) ou sistema contada
      expect(p.inputLines, sample.source).toBe(sample.inputLines);
      expect(p.lines.reduce((n, l) => n + l.at.length, 0) + p.system.length, sample.source).toBe(p.inputLines);
      expect(p.system.length, sample.source).toBe(sample.system);
      expect(p.lines.length, sample.source).toBe(sample.expected.length);
      // os nomes com outra grafia casam com os personagens: nenhum desconhecido
      expect(unknownNames(p, CHARS), sample.source).toEqual([]);
      const plan = planPaste(p, CHARS, new Map(), { dash: 'previous' });
      expect(plan.create).toEqual([]);
      plan.lines.forEach((l, i) => {
        const e = sample.expected[i]!;
        expect(l.speaker, `${sample.source} #${i + 1}`).toBe(e.speaker);
        expect(runsText(l.runs), `${sample.source} #${i + 1}`).toBe(e.text);
        expect(l.expression, `${sample.source} #${i + 1}`).toBe(e.expression);
        for (const em of e.emphasis ?? []) {
          const run = l.runs.find((r) => r.text === em.text);
          expect(run, `${sample.source} #${i + 1} "${em.text}"`).toBeTruthy();
          expect(!!run?.bold).toBe(!!em.bold);
          expect(!!run?.italic).toBe(!!em.italic);
          expect(!!run?.underline).toBe(!!em.underline);
          expect(!!run?.strike).toBe(!!em.strike);
        }
        // nenhuma linha de sistema vira fala
        expect(isSystemMessage(runsText(l.runs))).toBe(false);
      });
      if (sample.html) {
        expect(p.from).toBe('html');
        // só a palavra marcada tem ênfase: o resto da fala é texto comum
        for (const l of plan.lines)
          expect(l.runs.filter((r) => r.bold || r.italic || r.underline || r.strike)).toHaveLength(1);
      }
    });
  }

  it('roteiro grande de UMA colagem (210 falas): tudo certo e rápido', () => {
    const big = bigScript();
    const t0 = performance.now();
    const p = parse(big.text);
    const plan = planPaste(p, CHARS);
    const ms = performance.now() - t0;
    expect(plan.lines.map((l) => l.speaker)).toEqual(big.expected.map((e) => e.speaker));
    expect(plan.lines.map((l) => runsText(l.runs))).toEqual(big.expected.map((e) => e.text));
    expect(ms).toBeLessThan(500);
  });
});

describe('regras do analisador', () => {
  it('um "nome" só vale com ≤ 3 palavras, ≤ 24 caracteres, letra e sem ://', () => {
    expect(isNameCandidate('Ana')).toBe(true);
    expect(isNameCandidate('Maria Clara Souza')).toBe(true);
    expect(isNameCandidate('Maria Clara Souza Lima')).toBe(false);
    expect(isNameCandidate('Um nome muito comprido demais')).toBe(false);
    expect(isNameCandidate('https', '//exemplo.com')).toBe(false);
    expect(isNameCandidate('14')).toBe(false);
    expect(isNameCandidate('???')).toBe(true);
    const p = parse('https://exemplo.com/pagina\n14:30 começa a aula\nObs: trazer o caderno\nEntão ele disse: vamos');
    // o link e a hora não viram falante; "Obs" e "Então ele disse" vão para a lista de desconhecidos
    expect(p.lines.map((l) => l.name)).toEqual([null, null, 'Obs', 'Então ele disse']);
    expect(unknownNames(p, CHARS).map((u) => u.name)).toEqual(['Obs', 'Então ele disse']);
  });

  it('"não é nome — narração" leva a linha INTEIRA; criar e usar existente valem', () => {
    const p = parse('Obs: trazer o caderno\nZeca: oi\nDona Rosa: bom dia');
    const choices = new Map<string, NameChoice>([
      ['obs', { kind: 'narration' }],
      ['zeca', { kind: 'create' }],
      ['dona rosa', { kind: 'character', id: 'claudia' }],
    ]);
    const plan = planPaste(p, CHARS, choices, { palette: ['#111111', '#222222', '#333333', '#444444'] });
    expect(plan.lines.map((l) => [l.speaker, runsText(l.runs)])).toEqual([
      [null, 'Obs: trazer o caderno'],
      ['zeca', 'oi'],
      ['claudia', 'bom dia'],
    ]);
    // W19 (autor-10): a 1ª cor da paleta que NENHUM personagem usa (antes `paleta[(3 + 0) % 4]`, que repetia em ciclo)
    expect(plan.create).toEqual([{ id: 'zeca', name: 'Zeca', color: '#111111' }]);
  });

  it('"???" é o nome escondido; travessão segue o último falante ou vira narração', () => {
    const p = parse('???: Quem está aí?\nAna: Sou eu.\n— Abre a porta!');
    expect(planPaste(p, CHARS).lines).toEqual([
      { speaker: null, name: '???', runs: [{ text: 'Quem está aí?' }] },
      { speaker: 'ana', runs: [{ text: 'Sou eu.' }] },
      { speaker: 'ana', runs: [{ text: 'Abre a porta!' }] },
    ]);
    expect(planPaste(p, CHARS, new Map(), { dash: 'narration' }).lines[2]?.speaker).toBe(null);
  });

  it('roteiro de cinema: NOME, (expressão) e a fala em várias linhas até a linha em branco', () => {
    const p = parse('ANA\n(brava)\nVocê de novo?\nQue susto!\n\nBETO\nDesculpa.\nNarrador falou algo.');
    expect(p.lines.map((l) => [l.name, l.expression ?? null, l.text])).toEqual([
      ['ANA', 'brava', 'Você de novo?\nQue susto!'],
      ['BETO', null, 'Desculpa.\nNarrador falou algo.'],
    ]);
    // "OI!" sozinho é fala gritada, não nome
    expect(parse('Ana: oi\nOI!').lines.map((l) => l.name)).toEqual(['Ana', null]);
  });

  it('quebra de linha DENTRO do parágrafo (Shift+Enter: U+000B, U+2028, <br>) continua a mesma fala', () => {
    expect(parse('Ana: primeira\u000bsegunda').lines.map((l) => l.text)).toEqual(['primeira\nsegunda']);
    expect(parse('Ana: a\u2028b').lines.map((l) => l.text)).toEqual(['a\nb']);
    const p = parse('Ana: a\nb', '<p>Ana: a<br>b</p><p>Beto: c</p>');
    expect(p.lines.map((l) => [l.name, l.text])).toEqual([
      ['Ana', 'a\nb'],
      ['Beto', 'c'],
    ]);
  });

  it('roteiro separado por <br> (página web, e-mail, Docs com Shift+Enter): cada linha com nome abre uma fala', () => {
    const cases: [string, string, [string | null, string][]][] = [
      [
        'Ana: Oi, tudo bem?\r\nBeto: Tudo ótimo!\r\nAna: Que bom, vamos?\r\nBeto: Vamos.',
        '<div>Ana: Oi, tudo bem?<br>Beto: Tudo ótimo!<br>Ana: Que bom, vamos?<br>Beto: Vamos.</div>',
        [
          ['Ana', 'Oi, tudo bem?'],
          ['Beto', 'Tudo ótimo!'],
          ['Ana', 'Que bom, vamos?'],
          ['Beto', 'Vamos.'],
        ],
      ],
      [
        'Ana: Oi\nBeto: Olá',
        '<span>Ana: Oi</span><br><span>Beto: <b>Olá</b></span>',
        [
          ['Ana', 'Oi'],
          ['Beto', 'Olá'],
        ],
      ],
      [
        'Ana: Oi\nBeto: Olá',
        '<b style="font-weight:normal" id="docs-internal-guid-x"><p dir="ltr"><span>Ana: Oi</span><br><span>Beto: Olá</span></p></b>',
        [
          ['Ana', 'Oi'],
          ['Beto', 'Olá'],
        ],
      ],
      // a narração entre as falas fica uma linha própria (como no texto puro)
      [
        'Ana: Oi\nEla olhou em volta.\nBeto: Olá',
        '<div>Ana: Oi<br>Ela olhou em volta.<br>Beto: Olá</div>',
        [
          ['Ana', 'Oi'],
          [null, 'Ela olhou em volta.'],
          ['Beto', 'Olá'],
        ],
      ],
      // roteiro de cinema num parágrafo só
      [
        'ANA\nOi, tudo bem?\n\nBETO\nTudo.',
        '<p>ANA<br>Oi, tudo bem?<br><br>BETO<br>Tudo.</p>',
        [
          ['ANA', 'Oi, tudo bem?'],
          ['BETO', 'Tudo.'],
        ],
      ],
      // texto puro com U+000B entre as falas
      [
        'Ana: Oi\u000bBeto: Olá',
        '',
        [
          ['Ana', 'Oi'],
          ['Beto', 'Olá'],
        ],
      ],
    ];
    for (const [text, html, want] of cases) {
      const p = parse(text, html || undefined);
      expect(
        p.lines.map((l) => [l.name, l.text]),
        html || text,
      ).toEqual(want);
      // nada se perde
      expect(p.lines.reduce((n, l) => n + l.at.length, 0) + p.system.length).toBe(p.inputLines);
    }
    // a ênfase do HTML fica
    expect(parse('Ana: Oi\nBeto: Olá', '<p>Ana: Oi<br>Beto: <b>Olá</b></p>').lines[1]?.runs).toEqual([
      { text: 'Olá', bold: true },
    ]);
    // Shift+Enter de CONTINUAÇÃO continua a mesma fala (nenhuma outra linha abre fala)
    expect(parse('x', '<p>Ana: Lista:<br>Comprar pão<br>e arroz</p>').lines.map((l) => [l.name, l.text])).toEqual([
      ['Ana', 'Lista:\nComprar pão\ne arroz'],
    ]);
  });

  it('WhatsApp: "<Mensagem editada>" sai, mensagem vazia e mídia são sistema, linha em branco dentro da mensagem fica', () => {
    const p = parse(
      [
        '17/10/2026 14:05 - Ana: Chego às oito <Mensagem editada>',
        '17/10/2026 14:06 - Beto: <Mídia oculta>',
        '17/10/2026 14:07 - Beto: Primeira linha',
        '',
        'depois de uma linha em branco',
        '17/10/2026 14:08 - Ana mudou o assunto de "Festa" para "Festa: sábado"',
      ].join('\n'),
    );
    expect(p.lines.map((l) => [l.name, l.text])).toEqual([
      ['Ana', 'Chego às oito'],
      ['Beto', 'Primeira linha\n\ndepois de uma linha em branco'],
    ]);
    expect(p.system).toHaveLength(2);
  });

  it('HTML do Word: listas falsas, comentários, estilos e entidades', () => {
    const html =
      '<html><head><style>p{}</style></head><body><!--StartFragment--><p class=MsoListParagraph><![if !supportLists]><span>1.<span>&nbsp;&nbsp;</span></span><![endif]>Ana: caf&eacute; &amp; p&atilde;o</p><p class=MsoNormal><o:p>&nbsp;</o:p></p><!--EndFragment--></body></html>';
    expect(htmlParagraphs(html).map((r) => runsText(r))).toEqual(['Ana: café & pão']);
  });

  it('Docs: o embrulho <b style="font-weight:normal"> não deixa tudo em negrito', () => {
    const html =
      '<meta charset="utf-8"><b style="font-weight:normal;" id="docs-internal-guid-x"><p dir="ltr"><span style="font-weight:400;">Ana: </span><span style="font-weight:700;">oi</span><span style="font-weight:400;"> tudo</span></p></b>';
    const p = parse('Ana: oi tudo', html);
    expect(p.lines[0]?.runs).toEqual([{ text: 'oi', bold: true }, { text: ' tudo' }]);
  });
});

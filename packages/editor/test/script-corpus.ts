/**
 * V03 — o CORPO SINTÉTICO do colar do Modo Roteiro (docs/PLANO_F5.md V03, critério (a)): ≥ 30 linhas de CADA
 * fonte da tabela de formatos (roteiro, WhatsApp Android/iPhone/Web, mensagens de várias linhas, linhas de
 * sistema, travessão, expressão, Word/Docs em HTML), 3 personagens, ~10 % dos nomes com acento/maiúscula
 * diferente, 3 linhas sem nome. Conversas INVENTADAS (nunca reais) e com semente: o teste do analisador
 * (`script-parse.test.ts`) e o cenário no Edge (`e2e/V03-script.ts`) usam as MESMAS amostras e conferem a
 * resposta esperada de cada fala (falante, texto, expressão, ênfase).
 *
 * Sem dependências (o cenário no Edge importa este arquivo pelo Node).
 */

/** Os 3 personagens do projeto do teste (o 3º com acento). */
export const CORPUS_CHARACTERS = [
  { id: 'ana', name: 'Ana', color: '#D2486C' },
  { id: 'beto', name: 'Beto', color: '#2F78BE' },
  { id: 'claudia', name: 'Cláudia', color: '#3E8E41' },
] as const;

/** Grafias "diferentes" (maiúscula/acento) de cada um (~10 % das falas usam). */
const VARIANTS: Readonly<Record<string, readonly string[]>> = {
  ana: ['ANA', 'ana'],
  beto: ['BETO', 'beto'],
  claudia: ['Claudia', 'CLÁUDIA', 'claudia'],
};

export interface ExpectedLine {
  /** ID do personagem; `null` = narração. */
  readonly speaker: string | null;
  readonly text: string;
  readonly expression?: string;
  /** Trechos com ênfase esperados (HTML): texto → ênfase. */
  readonly emphasis?: readonly {
    text: string;
    bold?: boolean;
    italic?: boolean;
    underline?: boolean;
    strike?: boolean;
  }[];
}

export interface CorpusSample {
  readonly source: string;
  /** `text/plain` colado. */
  readonly text: string;
  /** `text/html` (Word/Docs). */
  readonly html?: string;
  readonly expected: readonly ExpectedLine[];
  /** Linhas de sistema que o colar deve descartar. */
  readonly system: number;
  /** Linhas não vazias da entrada. */
  readonly inputLines: number;
}

/** Gerador com semente (LCG) — o corpo é sempre o mesmo. */
function rng(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 0x100000000;
  };
}

const PHRASES = [
  'Você viu a chave do portão?',
  'Acho que ficou em cima da mesa.',
  'Então vamos logo, está ficando tarde.',
  'Espera, esqueci o guarda-chuva!',
  'A previsão disse que ia chover às três.',
  'Não acredito que você comeu o último pastel.',
  'Foi sem querer, juro.',
  'Amanhã tem prova de matemática.',
  'Eu estudei o capítulo inteiro ontem.',
  'Quem vai levar o bolo para a festa?',
  'Deixa comigo, eu passo na padaria.',
  'O ônibus atrasou de novo.',
  'Liga para mim quando chegar.',
  'Pode ser às sete e meia?',
  'Combinado, nos vemos lá.',
  'Que barulho foi esse lá fora?',
  'Deve ser o gato do vizinho.',
  'Ele sempre derruba as latas.',
  'Precisamos conversar sobre o projeto.',
  'Tenho uma ideia meio maluca.',
  'Conta logo, estou curiosa!',
  'E se a gente fizesse um jogo?',
  'Um jogo de quê, exatamente?',
  'De mistério, numa escola antiga.',
  'Gostei! Quem é o detetive?',
  'Você, claro.',
  'Então eu quero um chapéu.',
  'Chapéu é o mínimo.',
  'Vou anotar tudo no caderno.',
  'Não esquece de salvar o arquivo.',
  'Já salvei duas vezes.',
  'Melhor três do que nenhuma.',
];

const EXPRESSIONS = ['bravo', 'feliz', 'triste', 'surpresa', 'pensativo'];

interface Ctx {
  r: () => number;
  i: number;
}

/** Nome escrito de um personagem (às vezes com outra grafia). */
function written(ctx: Ctx, id: string, name: string): string {
  const v = VARIANTS[id] ?? [];
  if (v.length && ctx.r() < 0.1) return v[Math.floor(ctx.r() * v.length)] as string;
  return name;
}

function pick<T>(ctx: Ctx, list: readonly T[]): T {
  return list[Math.floor(ctx.r() * list.length)] as T;
}

function phrase(ctx: Ctx): string {
  return PHRASES[ctx.i++ % PHRASES.length] as string;
}

/** Roteiro: `Nome: fala`, `Nome — fala`, `Nome – fala`, `Nome - fala` e `NOME` sozinho + a fala. */
function roteiro(ctx: Ctx, n: number): CorpusSample {
  const out: string[] = [];
  const expected: ExpectedLine[] = [];
  let input = 0;
  for (let k = 0; k < n; k++) {
    const c = pick(ctx, CORPUS_CHARACTERS);
    const name = written(ctx, c.id, c.name);
    const t = phrase(ctx);
    const style = k % 5;
    if (style === 4) {
      // NOME sozinho (maiúsculas) e a fala na linha de baixo
      out.push(c.name.toUpperCase(), t, '');
      input += 2;
    } else {
      const sep = [': ', ' — ', ' – ', ' - '][style] as string;
      out.push(`${name}${sep}${t}`);
      input++;
    }
    expected.push({ speaker: c.id, text: t });
  }
  return { source: 'roteiro', text: out.join('\n'), expected, system: 0, inputLines: input };
}

function pad(n: number): string {
  return String(n).padStart(2, '0');
}

type WaKind = 'android' | 'iphone' | 'web';

function waHeader(kind: WaKind, k: number, variant: number): string {
  const day = pad(1 + (k % 28));
  const hh = pad(8 + (k % 12));
  const mm = pad((k * 7) % 60);
  const ss = pad((k * 13) % 60);
  if (kind === 'android') return variant % 2 ? `${day}/10/26 ${hh}:${mm} - ` : `${day}/10/2026 ${hh}:${mm} - `;
  if (kind === 'iphone') {
    return variant % 2 ? `[${day}/10/26, ${hh}:${mm}:${ss}] ` : `[${day}/10/2026 ${hh}:${mm}:${ss}] `;
  }
  return `[${hh}:${mm}, ${day}/10/2026] `;
}

/** WhatsApp (com mensagens de várias linhas e linhas de sistema). */
function whatsapp(ctx: Ctx, kind: WaKind, n: number): CorpusSample {
  const out: string[] = [];
  const expected: ExpectedLine[] = [];
  let system = 0;
  let input = 0;
  const lrm = '\u200e';
  // aviso de criptografia no começo (Android: sem "Nome:"; iPhone: atribuído ao grupo, com a marca)
  if (kind === 'android') {
    out.push(
      `${waHeader(kind, 0, 0)}As mensagens e as chamadas são protegidas com a criptografia de ponta a ponta e ficam somente entre você e os participantes desta conversa.`,
    );
    system++;
    input++;
  } else if (kind === 'iphone') {
    out.push(
      `${lrm}${waHeader(kind, 0, 0)}Grupo da Escola: ${lrm}As mensagens e ligações são protegidas com a criptografia de ponta a ponta.`,
    );
    system++;
    input++;
  }
  for (let k = 0; k < n; k++) {
    const c = pick(ctx, CORPUS_CHARACTERS);
    // o WhatsApp mostra o nome do CONTATO: às vezes com outra grafia (o colar casa sem acento/caixa)
    const name = written(ctx, c.id, c.name);
    const h = waHeader(kind, k + 1, k);
    if (k % 9 === 4) {
      // mensagem de várias linhas
      const a = phrase(ctx);
      const b = phrase(ctx);
      out.push(`${h}${name}: ${a}`, b);
      input += 2;
      expected.push({ speaker: c.id, text: `${a}\n${b}` });
    } else {
      const t = phrase(ctx);
      out.push(`${h}${name}: ${t}`);
      input++;
      expected.push({ speaker: c.id, text: t });
    }
    // linhas de sistema no meio
    if (k % 7 === 3) {
      const sys =
        kind === 'android'
          ? [
              `${h}${name}: <Mídia oculta>`,
              `${h}${name} entrou usando o link de convite deste grupo`,
              `${h}${name}: Mensagem apagada`,
            ]
          : kind === 'iphone'
            ? [
                `${lrm}${h}${name}: ${lrm}imagem ocultada`,
                `${h}${name}: Esta mensagem foi apagada`,
                `${lrm}${h}${name}: ${lrm}<anexado: 00000042-PHOTO-2026-10-17.jpg>`,
              ]
            : [`${h}${name}: <Mídia oculta>`, `${h}${name}: Mensagem apagada`];
      out.push(sys[k % sys.length] as string);
      system++;
      input++;
    }
  }
  if (kind === 'android') {
    out.push(`${waHeader(kind, n + 2, 0)}Beto saiu`);
    system++;
    input++;
  }
  return { source: `whatsapp-${kind}`, text: out.join('\n'), expected, system, inputLines: input };
}

/** Travessão sem nome: a fala é do último falante (o padrão da janela). */
function travessao(ctx: Ctx, n: number): CorpusSample {
  const out: string[] = [];
  const expected: ExpectedLine[] = [];
  let last = CORPUS_CHARACTERS[0] as (typeof CORPUS_CHARACTERS)[number];
  for (let k = 0; k < n; k++) {
    const t = phrase(ctx);
    if (k % 3 === 0) {
      last = pick(ctx, CORPUS_CHARACTERS);
      out.push(`${last.name}: ${t}`);
    } else {
      out.push(`${k % 2 ? '—' : '–'} ${t}`);
    }
    expected.push({ speaker: last.id, text: t });
  }
  return { source: 'travessão', text: out.join('\n'), expected, system: 0, inputLines: n };
}

/** `Nome (expressão): fala`. */
function expressao(ctx: Ctx, n: number): CorpusSample {
  const out: string[] = [];
  const expected: ExpectedLine[] = [];
  for (let k = 0; k < n; k++) {
    const c = pick(ctx, CORPUS_CHARACTERS);
    const e = pick(ctx, EXPRESSIONS);
    const t = phrase(ctx);
    out.push(`${written(ctx, c.id, c.name)} (${e}): ${t}`);
    expected.push({ speaker: c.id, text: t, expression: e });
  }
  return { source: 'expressão', text: out.join('\n'), expected, system: 0, inputLines: n };
}

function esc(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

/** Word (HTML do Office) e Google Docs: negrito, itálico, sublinhado, tachado. */
function htmlDoc(ctx: Ctx, n: number, flavor: 'word' | 'docs'): CorpusSample {
  const texts: string[] = [];
  const paras: string[] = [];
  const expected: ExpectedLine[] = [];
  const kinds = ['bold', 'italic', 'underline', 'strike'] as const;
  for (let k = 0; k < n; k++) {
    const c = pick(ctx, CORPUS_CHARACTERS);
    const words = phrase(ctx).split(' ');
    const at = Math.min(words.length - 1, 1 + (k % 3));
    const head = words.slice(0, at).join(' ');
    const mid = words[at] as string;
    const tail = words.slice(at + 1).join(' ');
    const kind = kinds[k % kinds.length] as (typeof kinds)[number];
    const t = [head, mid, tail].filter(Boolean).join(' ');
    texts.push(`${c.name}: ${t}`);
    const emph = (s: string): string =>
      flavor === 'word'
        ? kind === 'bold'
          ? `<b><span style='font-size:12.0pt'>${esc(s)}</span></b>`
          : kind === 'italic'
            ? `<i><span style='font-size:12.0pt'>${esc(s)}</span></i>`
            : kind === 'underline'
              ? `<u><span style='font-size:12.0pt'>${esc(s)}</span></u>`
              : `<s><span style='font-size:12.0pt'>${esc(s)}</span></s>`
        : `<span style="font-size:11pt;font-family:Arial,sans-serif;color:#000000;${
            kind === 'bold'
              ? 'font-weight:700;'
              : kind === 'italic'
                ? 'font-weight:400;font-style:italic;'
                : kind === 'underline'
                  ? 'font-weight:400;text-decoration:underline;'
                  : 'font-weight:400;text-decoration:line-through;'
          }">${esc(s)}</span>`;
    const plainSpan = (s: string): string =>
      flavor === 'word'
        ? `<span style='font-size:12.0pt'>${esc(s)}</span>`
        : `<span style="font-size:11pt;font-family:Arial,sans-serif;color:#000000;font-weight:400;">${esc(s)}</span>`;
    const name =
      flavor === 'word'
        ? `<b><span style='font-size:12.0pt'>${esc(c.name)}:</span></b><span style='font-size:12.0pt'> </span>`
        : `<span style="font-size:11pt;font-family:Arial,sans-serif;color:#000000;font-weight:700;">${esc(c.name)}:</span><span style="font-weight:400;"> </span>`;
    const body = `${head ? `${plainSpan(head)} ` : ''}${emph(mid)}${tail ? ` ${plainSpan(tail)}` : ''}`;
    paras.push(
      flavor === 'word'
        ? `<p class=MsoNormal>${name}${body}<o:p></o:p></p>`
        : `<p dir="ltr" style="line-height:1.38;margin-top:0pt;margin-bottom:0pt;">${name}${body}</p>`,
    );
    expected.push({
      speaker: c.id,
      text: t,
      emphasis: [{ text: mid, [kind]: true }],
    });
  }
  const html =
    flavor === 'word'
      ? `<html xmlns:o="urn:schemas-microsoft-com:office:office"><head><meta charset="utf-8"><style><!-- p.MsoNormal {margin:0cm;} --></style><!--[if gte mso 9]><xml><o:OfficeDocumentSettings></o:OfficeDocumentSettings></xml><![endif]--></head><body lang=PT-BR><!--StartFragment-->${paras.join('\r\n')}<!--EndFragment--></body></html>`
      : `<meta charset="utf-8"><b style="font-weight:normal;" id="docs-internal-guid-1234abcd-7fff-1111-2222-333344445555">${paras.join('')}<br></b>`;
  return {
    source: flavor === 'word' ? 'Word (HTML)' : 'Google Docs (HTML)',
    text: texts.join(flavor === 'word' ? '\r\n\r\n' : '\n'),
    html,
    expected,
    system: 0,
    inputLines: n,
  };
}

/** 3 linhas sem nome (narração) no meio de um roteiro. */
function semNome(ctx: Ctx): CorpusSample {
  const a = CORPUS_CHARACTERS[0];
  const b = CORPUS_CHARACTERS[1];
  const lines = [
    `${a.name}: ${phrase(ctx)}`,
    'A sala ficou em silêncio por um instante.',
    `${b.name}: ${phrase(ctx)}`,
    'Lá fora, a chuva começou.',
    'Ninguém se mexeu.',
    `${a.name}: ${phrase(ctx)}`,
  ];
  const expected: ExpectedLine[] = lines.map((l) => {
    const m = /^(Ana|Beto): (.*)$/.exec(l);
    return m ? { speaker: m[1] === 'Ana' ? 'ana' : 'beto', text: m[2] as string } : { speaker: null, text: l };
  });
  return { source: 'sem nome', text: lines.join('\n'), expected, system: 0, inputLines: lines.length };
}

/**
 * Roteiro SEPARADO POR QUEBRAS DE LINHA no HTML (correção final da V03): uma página web ou um e-mail (as linhas num
 * `<div>` com `<br>`) e o Google Docs com Shift+Enter (várias falas num `<p>`, com `<br>` entre os trechos). O
 * `text/plain` da mesma cópia tem uma linha por fala; o colar usa o HTML (a ênfase) e tem de achar as MESMAS falas.
 */
function brScript(ctx: Ctx, n: number, flavor: 'web' | 'docs'): CorpusSample {
  const texts: string[] = [];
  const lines: string[] = [];
  const expected: ExpectedLine[] = [];
  const kinds = ['bold', 'italic', 'underline', 'strike'] as const;
  for (let k = 0; k < n; k++) {
    const c = pick(ctx, CORPUS_CHARACTERS);
    const name = written(ctx, c.id, c.name);
    const words = phrase(ctx).split(' ');
    const at = Math.min(words.length - 1, k % 3);
    const head = words.slice(0, at).join(' ');
    const mid = words[at] as string;
    const tail = words.slice(at + 1).join(' ');
    const kind = kinds[k % kinds.length] as (typeof kinds)[number];
    const t = [head, mid, tail].filter(Boolean).join(' ');
    texts.push(`${name}: ${t}`);
    const tag = { bold: 'b', italic: 'i', underline: 'u', strike: 's' }[kind];
    const emph =
      flavor === 'web'
        ? `<${tag}>${esc(mid)}</${tag}>`
        : `<span style="font-size:11pt;font-family:Arial,sans-serif;color:#000000;${
            kind === 'bold'
              ? 'font-weight:700;'
              : kind === 'italic'
                ? 'font-weight:400;font-style:italic;'
                : kind === 'underline'
                  ? 'font-weight:400;text-decoration:underline;'
                  : 'font-weight:400;text-decoration:line-through;'
          }">${esc(mid)}</span>`;
    const plain = (s: string): string =>
      flavor === 'web'
        ? esc(s)
        : `<span style="font-size:11pt;font-family:Arial,sans-serif;font-weight:400;">${esc(s)}</span>`;
    lines.push(`${plain(`${name}: ${head ? `${head} ` : ''}`)}${emph}${tail ? plain(` ${tail}`) : ''}`);
    expected.push({ speaker: c.id, text: t, emphasis: [{ text: mid, [kind]: true }] });
  }
  let html: string;
  if (flavor === 'web') {
    // e-mail/página: UM bloco, as linhas separadas por <br> (com o <br> do fim)
    html = `<div dir="ltr" style="font-family:Arial,sans-serif">${lines.join('<br>')}<br></div>`;
  } else {
    // Docs com Shift+Enter: cenas de até 6 falas num <p>, <br> entre elas
    const paras: string[] = [];
    for (let k = 0; k < lines.length; k += 6) {
      paras.push(
        `<p dir="ltr" style="line-height:1.38;margin-top:0pt;margin-bottom:0pt;">${lines.slice(k, k + 6).join('<br>')}</p>`,
      );
    }
    html = `<meta charset="utf-8"><b style="font-weight:normal;" id="docs-internal-guid-0000aaaa-7fff-1111-2222-333344445555">${paras.join('')}</b>`;
  }
  return {
    source: flavor === 'web' ? 'página web/e-mail (<br>)' : 'Docs com Shift+Enter (<br>)',
    text: texts.join('\r\n'),
    html,
    expected,
    system: 0,
    inputLines: n,
  };
}

/** As amostras de cada fonte (≥ 30 falas por fonte; 200+ no total). */
export function scriptCorpus(seed = 20261017): CorpusSample[] {
  const ctx: Ctx = { r: rng(seed), i: 0 };
  return [
    roteiro(ctx, 35),
    whatsapp(ctx, 'android', 32),
    whatsapp(ctx, 'iphone', 32),
    whatsapp(ctx, 'web', 31),
    travessao(ctx, 30),
    expressao(ctx, 30),
    htmlDoc(ctx, 30, 'word'),
    htmlDoc(ctx, 30, 'docs'),
    semNome(ctx),
    // (no fim: as amostras de cima continuam IGUAIS — o gerador é o mesmo)
    brScript(ctx, 30, 'web'),
    brScript(ctx, 30, 'docs'),
  ];
}

/** Um roteiro grande de UMA colagem (para medir o tempo de colar 200+ falas de uma vez). */
export function bigScript(lines = 210, seed = 7): CorpusSample {
  const ctx: Ctx = { r: rng(seed), i: 0 };
  return roteiro(ctx, lines);
}

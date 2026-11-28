/**
 * F8.12 — FONTES EXTRAS da varredura (`src/extra-sources.ts`, `docs/F8_DESENHO.md` §8). Tudo SINTÉTICO: um projeto
 * inventado (vizinhos que cuidam de canteiros e consertam bicicletas — personagens, lugares, falas, catálogo e
 * formato de ID criados para este teste) numa pasta temporária FORA da raiz de teste, como um jogo que mora fora do
 * repositório. A estrutura é a PÚBLICA do roteiro (`docs/ROTEIRO.md` §1 e §9: `elenco.json` com `personagens.*.nome`,
 * `catalogo.json` com `imagens.<alias>.arquivo/sha256`, na pasta do roteiro); o que o esquema público não tem
 * (alcunha, mapa de apelidos, tabela de pontos do bairro) usa chaves e títulos inventados.
 *
 * Critérios do PLANO_F8 (F8.12): 20 termos plantados num arquivo da árvore de exportação, vindos das quatro fontes
 * (texto, elenco, catálogo, padrão de ID) → 20/20 bloqueados; os controles negativos não acusam; a lista ausente = o
 * comportamento de antes; nenhum termo das fontes gravado nos relatórios nem fora de `local/`; lista quebrada ou fonte
 * ausente = erro (código 2), sem o conteúdo na mensagem.
 */
import { mkdirSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join, relative, sep } from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { scanFiles } from '../src/api.ts';
import { main, prepare } from '../src/cli.ts';
import { EXPORT_EXCLUDE } from '../src/config.ts';
import { compilePattern, createDictionary, isExtraPhrase } from '../src/dictionary.ts';
import {
  CaseStats,
  ExtraSourcesError,
  JsonFields,
  extractCatalog,
  extractNames,
  extractPatterns,
  extractTexts,
  extraListLabel,
  mdTexts,
  parseExtraSources,
  phraseCandidates,
  pointsIntoRepo,
  readExtraSourcesList,
  vnrTexts,
} from '../src/extra-sources.ts';
import { buildLocalDictionary, collectLocalInput } from '../src/local-dictionary.ts';
import { Matcher } from '../src/matcher.ts';
import { fold, normWords, stripTextTags } from '../src/normalize.ts';
import { scanTarget, type RevealItem } from '../src/scan.ts';
import { memoryTarget, treeTarget } from '../src/sources.ts';
import { sha, tempDir } from './support.ts';

const write = (file: string, content: string | Uint8Array): void => {
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, content);
};

/** Todos os arquivos de uma pasta (caminhos com `/`, relativos), com tamanho e data — para "nada mudou aqui". */
function listing(dir: string, skip: (rel: string) => boolean = () => false): string[] {
  const out: string[] = [];
  const walk = (d: string): void => {
    for (const e of readdirSync(d, { withFileTypes: true })) {
      const p = join(d, e.name);
      const rel = relative(dir, p).split(sep).join('/');
      if (skip(rel)) continue;
      if (e.isDirectory()) walk(p);
      else out.push(`${rel}|${statSync(p).size}|${statSync(p).mtimeMs}`);
    }
  };
  walk(dir);
  return out.sort();
}

// ---------------------------------------------------------------------------------------------------------------
// O projeto SINTÉTICO de fora (inventado; conferido com contagem 0 nos arquivos do projeto que motivou a F8.12)

const MEDIA_BYTES = new TextEncoder().encode('PNG-sintetico-fundo-do-canteiro-de-bromelias-0001');
const UI_BYTES = new TextEncoder().encode('PNG-sintetico-botao-de-vidro-0002');

const VNR_ABERTURA = [
  '// revisar a ferrugem da catraca e o pneu murcho depois',
  '@meta nota="trocar a ordem das cenas quando a horta crescer"',
  '@cena abertura titulo="O canteiro das bromélias esquecidas"',
  '@fundo fundo_canteiro_bromelia transicao=esmaecer 600',
  '@entra TIB expr=bravo em=esquerda',
  'TIB (bravo): A corrente da bicicleta saltou perto da sementeira. ^k1',
  '> Florisbela segurava o guidão com luvas de jardim e ria da ferrugem.',
  '> Zebedeu remendou o pneu da bicicleta com fita prateada.',
  '> O jardineiro chegou cedo. O jardineiro varreu as folhas secas.',
  '> A mangueira furou.',
  '@escolha pergunta="Quem conserta a catraca primeiro?"',
  '  * Pedalar até a cacimba do riacho fundo -> #a  {ajuda = ajuda + 1}',
  '  * Esperar a chuva passar -> #b',
  '#a',
  'OFE [sem-retrato]: Mangueira enrolada não molha canteiro nenhum, meu querido.',
  '-> #fim',
].join('\n');

const MD_HISTORIA = [
  '# Horta 1',
  '',
  'A orquídea de Florisbela floresceu na véspera da feira de Morrolindo.',
  '',
  '— Quem deixou a mangueira no sol? — perguntou Ofélia, rindo.',
  '',
  '```',
  'texto de exemplo dentro do bloco de código da sementeira grande',
  '```',
].join('\n');

/**
 * Elenco no esquema público (`personagens.*.nome`, `cor`, `lado`, `sprites`) e duas chaves INVENTADAS para os campos
 * configuráveis: `alcunha` (dentro do personagem) e `vulgos` (um mapa código → nome guardado numa chave). Os retratos
 * em `snake_case`/`kebab-case` levam o nome do falante em minúsculas (o roteiro marca o falante por um código).
 */
const ELENCO = {
  personagens: {
    TIB: {
      nome: 'Tibúrcio Marambaia',
      cor: '#7FA36B',
      lado: 'left',
      sprites: { bravo: 'tiburcio_bravo', enlameado: 'tiburcio-enlameado' },
      humores: { enlameado: { nome: 'Depois da horta' } },
    },
    OFE: { nome: 'Ofélia Quintanilha', alcunha: 'Dona Ofélia', lado: 'right' },
    FLO: { nome: 'Florisbela' },
    JAR: { nome: 'Jardineiro' },
  },
  vulgos: { TIB: 'Tibúrcio', OFE: 'Ofélia' },
};
const CAMPOS_ELENCO = ['personagens.*.nome', 'personagens.*.alcunha', 'vulgos'];

/** Tabela de pontos do bairro (títulos inventados): o nome na 2ª coluna, antes do travessão. */
const BAIRRO_MD = [
  '| Sigla | Ponto do bairro | Visitas |',
  '|---|---|---|',
  '| MRL | Morrolindo — canteiro das bromélias | 3 |',
  '| CCB | Cacimba — beira do riacho | 1 |',
  '<!-- 2 pontos -->',
].join('\n');

const HASH_FUNDO = sha(MEDIA_BYTES);
const ASSET_ID = 'c0ffee00d15ea5e1';
/** Catálogo no esquema público (`imagens.<alias>.arquivo/sha256`); o AssetId numa etiqueta livre inventada. */
const CATALOGO = {
  formato: 'catalogo/0',
  imagens: {
    fundo_canteiro_bromelia: {
      arquivo: 'imagens/Fundo_Canteiro_Bromelia_v2.png',
      sha256: HASH_FUNDO,
      etiquetas: { gaveta: ASSET_ID },
    },
    button_glass: { arquivo: 'imagens/button_glass.png', sha256: sha(UI_BYTES) },
  },
};

/** Os 20 vazamentos plantados num arquivo da árvore de exportação: linha → o tipo que tem de bloquear. */
const PLANTS: { line: string; kind: RevealItem['kind']; how: string }[] = [
  // texto (8)
  { line: 'A corrente da bicicleta saltou perto da sementeira.', kind: 'text', how: 'fala do roteiro' },
  { line: 'SEGURAVA O GUIDÃO COM LUVAS DE JARDIM', kind: 'text', how: 'trecho da narração em MAIÚSCULAS' },
  { line: 'Título: o canteiro das bromelias esquecidas', kind: 'text', how: 'título entre aspas da @cena, sem acento' },
  { line: 'opção: "Pedalar até a cacimba do riacho fundo"', kind: 'text', how: 'texto de opção do menu' },
  {
    line: '{"fala": "Mangueira enrolada n\\u00e3o molha canteiro nenhum"}',
    kind: 'text',
    how: 'janela de 6 palavras escapada em JSON',
  },
  { line: 'quem deixou a mangueira no sol', kind: 'text', how: 'trecho entre travessões da prosa (Markdown)' },
  { line: 'a orquidea de florisbela floresceu na vespera', kind: 'text', how: 'janela da prosa, sem acento' },
  {
    line: '<p><b>Zebedeu remendou o pneu</b> da bicicleta com fita prateada</p>',
    kind: 'text',
    how: 'narração quebrada por marcação HTML',
  },
  // nomes (5)
  {
    line: 'o Tibúrcio chegou atrasado',
    kind: 'name',
    how: 'nome de uma palavra (mapa de vulgos), que os retratos snake/kebab lidos como texto escrevem em minúsculas',
  },
  { line: 'OFELIA QUINTANILHA', kind: 'name', how: 'nome completo em maiúsculas sem acento' },
  { line: 'const falaDaFlorisbela = 1;', kind: 'name', how: 'nome dentro de identificador camelCase' },
  { line: 'a feira de morrolindo', kind: 'name', how: 'lugar (coluna 2 da tabela, antes do travessão)' },
  { line: 'https://exemplo.invalid/perfil/tiburcio-marambaia', kind: 'name', how: 'nome num endereço' },
  // catálogo (4)
  { line: `sha256: ${HASH_FUNDO}`, kind: 'asset-hash', how: 'SHA-256 do catálogo escrito como texto' },
  { line: `const id = '${ASSET_ID}';`, kind: 'asset-id', how: 'AssetId do catálogo' },
  { line: 'imagem: Fundo_Canteiro_Bromelia_v2.png', kind: 'file', how: 'nome de mídia do catálogo' },
  { line: 'alias fundo_canteiro_bromelia', kind: 'file', how: 'alias do catálogo' },
  // padrões de ID (3)
  { line: 'ver a cena QZ101', kind: 'pattern', how: 'padrão declarado na lista' },
  { line: '(QZ207)', kind: 'pattern', how: 'o mesmo padrão, outro ID' },
  { line: 'rua: RUA-ab3', kind: 'pattern', how: 'padrão do arquivo de padrões' },
];

/** Controles NEGATIVOS (não podem acusar): palavras comuns do texto, sintaxe, metadados, código, IDs parecidos. */
const CLEAN = [
  'o jardineiro chegou', // "Jardineiro" do elenco é palavra comum PELO USO nos textos (minúsculas)
  'a mangueira furou', // frase curta com 2 palavras de conteúdo (fonte extra pede 3)
  'button_glass.png e button glass', // alias/nome de interface (vocabulário de API)
  'QZ12 e XQZ101 e QZ1012', // não casam o padrão (bordas e dígitos)
  'Depois da horta', // descrição de estado: fora dos campos do elenco
  'trocar a ordem das cenas quando a horta crescer', // @meta não entra
  'revisar a ferrugem da catraca e o pneu murcho depois', // comentário // não entra
  'texto de exemplo dentro do bloco de código da sementeira grande', // bloco de código do Markdown
  'Cacimba', // lugar que a história nunca escreve com maiúscula (palavra comum)
  'Ponto do bairro', // cabeçalho da tabela de nomes
].join('\n');

const ALL_TERMS = [
  'Tibúrcio',
  'Marambaia',
  'Ofélia',
  'Quintanilha',
  'Florisbela',
  'Morrolindo',
  'Zebedeu',
  'bicicleta saltou',
  'guidão',
  'bromélias esquecidas',
  'cacimba do riacho',
  'Mangueira enrolada',
  'orquídea',
  'pneu da bicicleta',
  HASH_FUNDO,
  ASSET_ID,
  'Fundo_Canteiro_Bromelia',
  'fundo_canteiro_bromelia',
  'QZ101',
  'QZ207',
  'RUA-ab3',
  'QZ\\d',
  'RUA-[a-z]',
];

interface Fixture {
  root: string;
  ext: string;
}

/**
 * A pasta do roteiro como no `docs/ROTEIRO.md` §1 (`projeto/`: a cena, o elenco, o catálogo e a tabela do bairro),
 * contos em Markdown, um arquivo de padrões e uma pasta de arte.
 */
function makeExternal(ext: string): void {
  write(join(ext, 'projeto', 'abertura.vnr'), VNR_ABERTURA);
  write(join(ext, 'projeto', 'elenco.json'), JSON.stringify(ELENCO, null, 2));
  write(join(ext, 'projeto', 'catalogo.json'), JSON.stringify(CATALOGO, null, 2));
  write(join(ext, 'projeto', 'bairro.md'), BAIRRO_MD);
  write(join(ext, 'contos', 'horta1.md'), MD_HISTORIA);
  write(join(ext, 'padroes.txt'), '# IDs de rua do projeto sintético\n\\bRUA-[a-z]{2}\\d\\b\n');
  write(join(ext, 'acervo', 'fundo-canteiro.png'), MEDIA_BYTES);
  write(join(ext, 'acervo', 'botao.png'), UI_BYTES);
}

function listFor(ext: string): unknown {
  return {
    $comment: 'lista SINTÉTICA de teste',
    fontes: [
      // o roteiro inteiro como texto: a cena E os JSON dela (os retratos snake/kebab do elenco entram na caixa das palavras)
      { nome: 'falas', tipo: 'texto', pasta: join(ext, 'projeto'), extensoes: ['.vnr', '.json'] },
      { nome: 'contos', tipo: 'texto', pasta: join(ext, 'contos'), extensoes: ['.md'] },
      { nome: 'gente', tipo: 'nomes', arquivo: join(ext, 'projeto', 'elenco.json'), campos: CAMPOS_ELENCO },
      { nome: 'bairro', tipo: 'nomes', arquivo: join(ext, 'projeto', 'bairro.md'), coluna: 2 },
      { nome: 'fichas', tipo: 'catalogo', arquivo: join(ext, 'projeto', 'catalogo.json') },
      { nome: 'acervo', tipo: 'catalogo', pasta: join(ext, 'acervo') },
      { nome: 'codigos', tipo: 'padroes', arquivo: join(ext, 'padroes.txt'), padroes: ['\\bQZ\\d{3}\\b'] },
    ],
  };
}

/** Raiz de teste (sem git: a árvore é a pasta) com a lista em `local/privacy/` e um vocabulário de API sintético. */
function makeRoot(ext: string, opts: { list?: unknown; plant?: boolean } = {}): string {
  const root = tempDir('extras-raiz');
  write(join(root, 'local', 'privacy', 'salt'), 'sal-sintetico-de-teste');
  if (opts.list !== undefined)
    write(join(root, 'local', 'privacy', 'fontes-extras.json'), JSON.stringify(opts.list, null, 2));
  // o vocabulário de API (apiVocabulary) vem do node_modules da raiz: aqui, um sintético mínimo
  write(join(root, 'node_modules', '@types', 'node', 'index.d.ts'), 'declare const glass: string;\n');
  write(join(root, 'docs', 'limpo.md'), `${CLEAN}\n`);
  write(join(root, 'src', 'ok.ts'), 'export const soma = (a: number, b: number): number => a + b;\n');
  if (opts.plant !== false) write(join(root, 'docs', 'vazamento.md'), `${PLANTS.map((p) => p.line).join('\n')}\n`);
  return root;
}

const silentIO = (): { out: string[]; err: string[]; io: { out: (s: string) => void; err: (s: string) => void } } => {
  const out: string[] = [];
  const err: string[] = [];
  return { out, err, io: { out: (s) => out.push(s), err: (s) => err.push(s) } };
};

describe('F8.12 — extração das fontes (pura)', () => {
  it('roteiro .vnr: só o que é exibido (fala, narração, opção, aspas de diretiva); sintaxe, // e @meta fora', () => {
    const t = vnrTexts(VNR_ABERTURA);
    expect(t).toEqual([
      'O canteiro das bromélias esquecidas',
      'A corrente da bicicleta saltou perto da sementeira.',
      'Florisbela segurava o guidão com luvas de jardim e ria da ferrugem.',
      'Zebedeu remendou o pneu da bicicleta com fita prateada.',
      'O jardineiro chegou cedo. O jardineiro varreu as folhas secas.',
      'A mangueira furou.',
      'Quem conserta a catraca primeiro?',
      'Pedalar até a cacimba do riacho fundo',
      'Esperar a chuva passar',
      'Mangueira enrolada não molha canteiro nenhum, meu querido.',
    ]);
    expect(t.join(' ')).not.toMatch(/ferrugem da catraca|horta crescer|fundo_canteiro|#a|\^k1/);
  });

  it('Markdown: prosa e células sem marcação; separador, cabeçalho de código e bloco de código fora', () => {
    expect(mdTexts(MD_HISTORIA)).toEqual([
      'Horta 1',
      'A orquídea de Florisbela floresceu na véspera da feira de Morrolindo.',
      '— Quem deixou a mangueira no sol? — perguntou Ofélia, rindo.',
    ]);
    expect(mdTexts('| a | b |\n|---|:-:|\n| [um link](x.md) | - item |')).toEqual(['a', 'b', 'um link', '- item']);
    expect(extractTexts('{"a": ["linha um\\nlinha dois", {"b": "três"}], "n": 3}', '.json')).toEqual([
      'linha um',
      'linha dois',
      'três',
    ]);
    expect(extractTexts('<p>Olá <b>mundo</b></p><script>var x</script>', '.html')).toEqual(['Olá', 'mundo']);
    expect(extractTexts('a,"b, c",d\n', '.csv')).toEqual(['a', 'b, c', 'd']);
  });

  it('trechos: a linha inteira e cada pedaço entre pontuações e travessões', () => {
    expect(phraseCandidates('— Quem deixou a mangueira no sol? — perguntou Ofélia, rindo.')).toEqual([
      '— Quem deixou a mangueira no sol? — perguntou Ofélia, rindo.',
      'Quem deixou a mangueira no sol?',
      'perguntou Ofélia, rindo.',
    ]);
    expect(phraseCandidates('  ')).toEqual([]);
  });

  it('nomes: campos do JSON (chave, mapa ou caminho com *), coluna da tabela sem o cabeçalho, nome antes da descrição', () => {
    expect(extractNames(JSON.stringify(ELENCO), '.json', { campos: CAMPOS_ELENCO }).sort()).toEqual(
      [
        'Dona Ofélia',
        'Florisbela',
        'Jardineiro',
        'Ofélia',
        'Ofélia Quintanilha',
        'Tibúrcio',
        'Tibúrcio Marambaia',
      ].sort(),
    );
    // sem caminho, a chave "nome" vale em qualquer lugar (inclusive a descrição do estado)
    expect(extractNames(JSON.stringify(ELENCO), '.json', { campos: ['nome'] })).toContain('Depois da horta');
    // sem `campos`, os padrões (`nome`…) já leem o elenco público
    expect(extractNames(JSON.stringify(ELENCO), '.json')).toEqual(expect.arrayContaining(['Tibúrcio Marambaia']));
    expect(extractNames(BAIRRO_MD, '.md', { coluna: 2 })).toEqual([
      'Morrolindo — canteiro das bromélias',
      'Morrolindo',
      'Cacimba — beira do riacho',
      'Cacimba',
    ]);
    expect(extractNames('- Zebedeu: o vizinho que conserta bicicletas\n- Eleutério Pinho (cliente)\n', '.txt')).toEqual(
      ['Zebedeu: o vizinho que conserta bicicletas', 'Zebedeu', 'Eleutério Pinho (cliente)', 'Eleutério Pinho'].filter(
        (s) => normWords(s).length <= 4,
      ),
    );
    expect(extractNames('nome,papel\nZebedeu,vizinho\n', '.csv')).toEqual(['Zebedeu']);
    expect(new JsonFields(['a.*.b']).collect({ a: { x: { b: 'sim', c: 'não' } }, b: 'fora' })).toEqual(['sim']);
    // caminho terminado em `*`: a cadeia que está ali ou a CHAVE do objeto (o alias do catálogo público)
    expect(
      new JsonFields(['imagens.*']).collect({
        imagens: { ana_bravo: { arquivo: 'a.png', etiquetas: { x: {} } }, solta: 'texto' },
        outra: { b: {} },
        lista: [{ imagens: 'não é mapa' }],
      }),
    ).toEqual(['ana_bravo', 'texto']);
  });

  it('catálogo: SHA-256, AssetId, nomes de mídia e aliases (as chaves de `imagens` e os campos)', () => {
    const c = extractCatalog(JSON.stringify(CATALOGO));
    expect(c.hashes.sort()).toEqual([HASH_FUNDO, sha(UI_BYTES)].sort());
    expect(c.assetIds).toEqual([ASSET_ID]);
    expect(c.files.sort()).toEqual(
      ['Fundo_Canteiro_Bromelia_v2.png', 'button_glass.png', 'fundo_canteiro_bromelia', 'button_glass'].sort(),
    );
    // texto solto (CSV, lista): os mesmos padrões de hash e de mídia
    expect(extractCatalog(`x;${HASH_FUNDO};C:\\arte\\Outro Fundo.webp\n`)).toEqual({
      hashes: [HASH_FUNDO],
      assetIds: [],
      files: ['Fundo.webp'],
    });
  });

  it('padrões: arquivo de linhas (# comenta) ou JSON; compilados com g; recusa inválido, flag estranha e o que casa vazio — sem citar o padrão', () => {
    expect(extractPatterns('# c\n\\bQZ\\d{3}\\b\n\n/rua-\\w+/i\n', '.txt')).toEqual(['\\bQZ\\d{3}\\b', '/rua-\\w+/i']);
    expect(extractPatterns('{"padroes": ["a\\\\d"]}', '.json')).toEqual(['a\\d']);
    expect(() => extractPatterns('{"x": 1}', '.json')).toThrow();
    expect(compilePattern('/rua-\\w+/i').flags).toBe('gi');
    expect(compilePattern('\\bQZ\\d{3}\\b').test('QZ101')).toBe(true);
    for (const bad of ['QZ[0-', '/QZ\\d/y', 'a*', '(?:)'])
      try {
        compilePattern(bad);
        expect.unreachable(bad);
      } catch (err) {
        expect((err as Error).message).not.toContain('QZ');
        expect((err as Error).message).not.toContain('a*');
      }
  });

  it('caixa das palavras: o que a história escreve em minúsculas é palavra comum; nome de uma palavra precisa de maiúscula no texto', () => {
    const s = new CaseStats();
    for (const t of vnrTexts(VNR_ABERTURA)) s.add(t);
    for (const t of mdTexts(MD_HISTORIA)) s.add(t);
    expect(s.genericName('Jardineiro')).toBe(true); // "o jardineiro" 2× em minúsculas
    expect(s.genericName('Florisbela')).toBe(false);
    expect(s.genericName('Morrolindo')).toBe(false);
    expect(s.genericName('Cacimba')).toBe(true); // só em minúsculas, 1× (nunca como nome)
    expect(s.genericName('Tibúrcio Marambaia')).toBe(false);
    expect(s.genericName('Lojista e motorista')).toBe(true); // tudo palavra comum (lista fixa)
    // o falante que o roteiro marca por código (TIB) e a história nunca escreve: fica
    expect(s.genericName('Tibúrcio')).toBe(false);
    // sem texto contado, só a lista fixa decide
    expect(new CaseStats().genericName('Cacimba')).toBe(false);
    expect(new CaseStats().genericName('Jardineiro')).toBe(false);
  });

  it('caixa das palavras: só a PROSA conta — pedaço de ID (snake, kebab, ponto, barra) e cadeia sem espaço não fazem do nome uma palavra comum', () => {
    const s = new CaseStats();
    // o nome aparece com maiúscula na narração e, em minúsculas, só nos retratos, arquivos e marcas (IDs)
    for (const t of [
      'Belisário abriu o portão.',
      'O Belisário riu.',
      'belisario_bravo',
      'belisario-enlameado',
      'retratos: belisario_bravo e belisario-enlameado',
      'arte/belisario.png e belisario.png ao lado de belisario2',
      'tipo:belisario',
      'belisario',
    ])
      s.add(t);
    expect(s.lower.get('belisario') ?? 0).toBe(0);
    expect(s.capital.get('belisario')).toBe(2);
    expect(s.genericName('Belisário')).toBe(false);
    // a prosa em minúsculas continua contando: o ponto final e os dois-pontos de uma fala não colam
    s.add('o jardineiro chegou.');
    s.add('jardineiro: varreu tudo');
    expect(s.lower.get('jardineiro')).toBe(2);
    expect(s.genericName('Jardineiro')).toBe(true);
  });

  it('frase de fonte extra: curta (< 5 palavras) só com 3 de conteúdo; o filtro não muda os textos de local/', () => {
    expect(isExtraPhrase(normWords('a mangueira furou'))).toBe(false);
    expect(isExtraPhrase(normWords('Zebedeu remendou o pneu'))).toBe(true);
    expect(isExtraPhrase(normWords('quem deixou a mangueira no sol'))).toBe(true);
    const d = createDictionary(
      {
        texts: [
          { text: 'a mangueira furou', source: 'extra:x' },
          { text: 'a mangueira furou', source: 'demo:text' },
        ],
      },
      'sal',
    );
    expect(d.entries.filter((e) => e.kind === 'text').map((e) => e.sources)).toEqual([['demo:text']]);
  });
});

describe('F8.12 — a lista privada (validação)', () => {
  const ext = tempDir('extras-fora');
  const root = tempDir('extras-lista');
  afterAll(() => {
    rmSync(ext, { recursive: true, force: true });
    rmSync(root, { recursive: true, force: true });
  });
  const base = join(root, 'local', 'privacy');
  const parse = (json: unknown): unknown => parseExtraSources(json, { root, base });
  const msg = (json: unknown): string => {
    try {
      parse(json);
    } catch (err) {
      expect(err).toBeInstanceOf(ExtraSourcesError);
      return (err as Error).message;
    }
    throw new Error('esperado erro');
  };

  it('aceita as 4 formas; caminhos relativos à pasta da lista; chaves de comentário', () => {
    const specs = parse({
      $comment: 'x',
      fontes: [
        { nome: 'a', tipo: 'texto', pasta: ext, extensoes: ['vnr', '.MD'], _nota: 'y' },
        { nome: 'b', tipo: 'nomes', arquivo: join(ext, 'e.json'), campos: ['nome'], coluna: 2 },
        { nome: 'c', tipo: 'catalogo', pasta: '../../../fora-relativa', opcional: true },
        { nome: 'd', tipo: 'padroes', padroes: ['\\bQZ\\d{3}\\b'] },
      ],
    }) as { extensoes?: string[]; pasta?: string }[];
    expect(specs[0]?.extensoes).toEqual(['.vnr', '.md']);
    expect(specs[2]?.pasta).toBe(join(root, '..', 'fora-relativa'));
  });

  it('recusa: chave desconhecida, sem nome, nome repetido, tipo, pasta e arquivo juntos, padrão inválido (sem citá-lo)', () => {
    expect(msg({ fontes: [{ nome: 'a', tipo: 'texto', pasta: ext, arquvo: 'x' }] })).toMatch(
      /chave desconhecida "arquvo"/,
    );
    expect(msg({ fontes: [{ tipo: 'texto', pasta: ext }] })).toMatch(/fonte nº 1: falta o "nome"/);
    expect(
      msg({
        fontes: [
          { nome: 'a', tipo: 'texto', pasta: ext },
          { nome: 'a', tipo: 'nomes', pasta: ext },
        ],
      }),
    ).toMatch(/nome repetido/);
    expect(msg({ fontes: [{ nome: 'a', tipo: 'imagens', pasta: ext }] })).toMatch(/"tipo" precisa ser/);
    expect(msg({ fontes: [{ nome: 'a', tipo: 'texto', pasta: ext, arquivo: ext }] })).toMatch(/OU/);
    expect(msg({ fontes: [{ nome: 'a', tipo: 'texto' }] })).toMatch(/falta "pasta" ou "arquivo"/);
    const bad = msg({ fontes: [{ nome: 'ids', tipo: 'padroes', padroes: ['ok\\d', 'QZ[0-'] }] });
    expect(bad).toMatch(/padrão nº 2: expressão regular inválida/);
    expect(bad).not.toContain('QZ');
    expect(msg({ fontes: [{ nome: 'a', tipo: 'texto', pasta: ext, padroes: ['x'] }] })).toMatch(/só no tipo/);
    expect(msg([])).toMatch(/esperado um objeto/);
  });

  it('recusa fonte DENTRO do repositório (fora de local/) ou que o contém; aceita dentro de local/', () => {
    expect(msg({ fontes: [{ nome: 'docs', tipo: 'texto', pasta: join(root, 'docs') }] })).toMatch(
      /DENTRO do repositório/,
    );
    expect(msg({ fontes: [{ nome: 'tudo', tipo: 'texto', pasta: dirname(root) }] })).toMatch(/DENTRO do repositório/);
    expect(msg({ fontes: [{ nome: 'raiz', tipo: 'texto', pasta: root }] })).toMatch(/DENTRO do repositório/);
    expect(() => parse({ fontes: [{ nome: 'l', tipo: 'texto', pasta: join(root, 'local', 'copia') }] })).not.toThrow();
    expect(pointsIntoRepo(join(root, 'local', 'x'), root)).toBe(false);
    expect(pointsIntoRepo(join(root, 'packages', 'x'), root)).toBe(true);
    // a lista também é privada: dentro da árvore (fora de local/) é recusada
    write(join(root, 'docs', 'fontes.json'), '{"fontes": []}');
    expect(() => readExtraSourcesList(root, join(root, 'docs', 'fontes.json'))).toThrow(/PRIVADA/);
    write(join(root, 'local', 'privacy', 'fontes-extras.json'), '{ quebrado');
    expect(() => readExtraSourcesList(root)).toThrow(/JSON inválido/);
  });
});

describe('F8.12 — a varredura com fontes extras (projeto sintético de fora)', () => {
  const fx: Fixture = { root: '', ext: '' };
  let extBefore: string[] = [];
  beforeAll(() => {
    fx.ext = tempDir('extras-projeto-de-fora');
    makeExternal(fx.ext);
    extBefore = listing(fx.ext);
    fx.root = makeRoot(fx.ext, { list: listFor(fx.ext) });
  });
  afterAll(() => {
    rmSync(fx.root, { recursive: true, force: true });
    rmSync(fx.ext, { recursive: true, force: true });
  });

  it('20 termos plantados num arquivo da árvore de exportação → 20/20 bloqueados, com o tipo certo; os controles não acusam', async () => {
    const p = await prepare(fx.root);
    expect(p.sources.extra?.lista).toBe(true);
    const tree = treeTarget(fx.root, EXPORT_EXCLUDE, { name: 'arvore' });
    expect(tree.files.map((f) => f.path).sort()).toEqual(['docs/limpo.md', 'docs/vazamento.md', 'src/ok.ts']);
    const { result, reveal } = scanTarget(tree, { matcher: p.matcher, allowlist: p.allowlist, reveal: true });
    const missed: string[] = [];
    PLANTS.forEach((plant, i) => {
      const hits = reveal.filter((r) => r.path === 'docs/vazamento.md' && r.line === i + 1 && r.blocking);
      if (!hits.some((h) => h.kind === plant.kind))
        missed.push(`${i + 1} ${plant.how}: ${hits.map((h) => h.kind).join(',') || 'nada'}`);
    });
    expect(missed).toEqual([]);
    expect(PLANTS).toHaveLength(20);
    // os controles negativos e o código limpo: nada
    expect(result.results.filter((r) => r.path !== 'docs/vazamento.md')).toEqual([]);
    expect(result.blockingFiles).toBe(1);
  });

  it('o resumo da fonte só tem o rótulo do autor, o tipo e contagens (nomes comuns pelo uso ficam de fora)', async () => {
    const { sources, dict } = await buildLocalDictionary({ root: fx.root });
    const x = sources.extra;
    expect(x?.fontes.map((f) => [f.nome, f.tipo, f.arquivos])).toEqual([
      ['falas', 'texto', 3],
      ['contos', 'texto', 1],
      ['gente', 'nomes', 1],
      ['bairro', 'nomes', 1],
      ['fichas', 'catalogo', 1],
      ['acervo', 'catalogo', 2],
      ['codigos', 'padroes', 1],
    ]);
    // Jardineiro (a prosa o escreve em minúsculas); Tibúrcio fica — os retratos snake/kebab não contam como prosa
    expect(x?.fontes.find((f) => f.nome === 'gente')?.genericos).toBe(1);
    expect(x?.fontes.find((f) => f.nome === 'bairro')?.genericos).toBeGreaterThanOrEqual(1); // Cacimba
    expect(x?.fontes.find((f) => f.nome === 'codigos')?.entradas).toEqual({ pattern: 2 });
    const serialized = JSON.stringify(x);
    for (const t of ALL_TERMS) expect(serialized).not.toContain(t);
    expect(serialized).not.toContain(fx.ext);
    expect(dict.entries.some((e) => e.kind === 'pattern' && e.re instanceof RegExp)).toBe(true);
  });

  it('uma cópia da arte (mesmos bytes) e um arquivo com o ID no NOME também bloqueiam', async () => {
    const p = await prepare(fx.root);
    const { result } = scanTarget(
      memoryTarget('alvo', { 'img/qualquer.png': MEDIA_BYTES, 'cenas/QZ314.json': '{}', 'cenas/QZ31.json': '{}' }),
      { matcher: p.matcher },
    );
    const byPath = Object.fromEntries(
      result.results.map((r) => [r.path, r.findings.map((f) => [f.kind, f.firstLine])]),
    );
    expect(byPath).toEqual({ 'img/qualquer.png': [['asset-bytes', 1]], 'cenas/QZ314.json': [['pattern', 0]] });
  });

  it('a CLI (tree): bloqueia, e NENHUM termo das fontes vai para os relatórios, para a saída nem para fora de local/', async () => {
    const before = listing(fx.root, (rel) => rel === 'local' || rel.startsWith('local/'));
    const plain = silentIO();
    expect(await main(['tree', '--root', fx.root], plain.io)).toBe(1);
    const reportsDir = join(fx.root, 'local', '.cache', 'privacy');
    const reports = readdirSync(reportsDir).filter((f) => /^arvore-.*\.(json|md)$/.test(f));
    expect(reports).toHaveLength(2);
    const texts = [
      ...reports.map((f) => readFileSync(join(reportsDir, f), 'utf8')),
      plain.out.join('\n'),
      plain.err.join('\n'),
    ];
    // o cache dos SHA-256 da pasta-catálogo (em local/, como o dos jogos de local/): a chave é o HMAC do caminho —
    // nem o caminho nem o nome dos arquivos de fora ficam gravados
    const cache = readFileSync(join(reportsDir, 'hashes-extras.json'), 'utf8');
    expect(Object.keys(JSON.parse(cache) as object)).toHaveLength(2);
    for (const t of [fx.ext, fx.ext.split(sep).join('/'), 'fundo-canteiro', 'botao', 'acervo'])
      expect(cache).not.toContain(t);
    for (const text of texts) {
      const folded = fold(text);
      const words = normWords(text).join(' ');
      for (const t of ALL_TERMS) {
        expect(text).not.toContain(t);
        expect(folded).not.toContain(fold(t));
        if (normWords(t).length > 1 || t.length > 6) expect(words).not.toContain(normWords(t).join(' '));
      }
      expect(text).not.toContain(fx.ext);
      expect(text).not.toContain('acervo');
    }
    // o relatório tem o que deve: contagens e o caminho do repositório
    const md = readFileSync(join(reportsDir, reports.find((f) => f.endsWith('.md')) as string), 'utf8');
    expect(md).toContain('Fontes extras (F8.12, lista privada): 7 fonte(s)');
    expect(md).toContain('`docs/vazamento.md`');
    // nada gravado fora de local/ (nem na pasta das fontes)
    expect(listing(fx.root, (rel) => rel === 'local' || rel.startsWith('local/'))).toEqual(before);
    expect(listing(fx.ext)).toEqual(extBefore);
    // --reveal mostra os trechos SÓ no terminal; os relatórios continuam sem eles
    const shown = silentIO();
    expect(await main(['tree', '--root', fx.root, '--reveal', '--so-bloqueio'], shown.io)).toBe(1);
    expect(fold(shown.out.join('\n'))).toContain('tiburcio');
    for (const f of reports) expect(fold(readFileSync(join(reportsDir, f), 'utf8'))).not.toContain('tiburcio');
  });

  it('`fontes-extras` mostra só contagens (com `--reveal`, no terminal, os nomes que caíram); `--sem-fontes-extras` = a varredura sem a lista', async () => {
    const io = silentIO();
    expect(await main(['fontes-extras', '--root', fx.root], io.io)).toBe(0);
    const out = io.out.join('\n');
    expect(out).toMatch(/falas \(texto\): 3 arquivo\(s\)/);
    expect(out).toMatch(/Entradas do dicionário com fonte extra: \d+/);
    expect(out).toMatch(/nome\(s\) ficaram de fora por serem palavra comum pelo uso: --reveal mostra quais/);
    for (const t of [...ALL_TERMS, 'Jardineiro', 'Cacimba']) expect(fold(out)).not.toContain(fold(t));
    const shown = silentIO();
    expect(await main(['fontes-extras', '--root', fx.root, '--reveal'], shown.io)).toBe(0);
    const revealed = shown.out.join('\n');
    expect(revealed).toContain('gente: Jardineiro');
    expect(revealed).toContain('bairro: Cacimba');
    expect(revealed).not.toContain('Tibúrcio');
    const off = silentIO();
    expect(await main(['tree', '--root', fx.root, '--sem-fontes-extras'], off.io)).toBe(0);
    expect(off.err.join('\n')).toContain('DE FORA');
  });

  it('a API de quem distribui (scanFiles) já usa as fontes extras', async () => {
    const r = await scanFiles(new Map([['partes/app.js', new TextEncoder().encode('const x = "QZ999";')]]), {
      root: fx.root,
    });
    expect(r.blocking).toBe(true);
    expect(r.result.totals.pattern?.blocking).toBe(1);
  });

  it('bundle minificado: o casamento CURTO de um padrão (token de uma biblioteca empacotada) não conta; o longo e o fonte não minificado contam', async () => {
    const p = await prepare(fx.root);
    // biblioteca INVENTADA empacotada num bundle: a detecção de plataforma escreve um token no formato do padrão
    // curto da lista (QZ101: 5 caracteres) numa expressão regular; o mapa de fontes leva o código original
    const filler = Array.from({ length: 40 }, (_, i) => `function f${i}(a,b){return a+b*${i}}`).join(';');
    const lib = `const P={mac:/Mac/.test(n.platform),linux:/Linux|QZ101/.test(n.platform)};${filler}`;
    const map = JSON.stringify({
      version: 3,
      sources: ['../lib/plataforma.js'],
      sourcesContent: [`export const linux = /Linux|QZ101/.test(nav.platform);\n${filler.split(';').join(';\n')}`],
      mappings: 'AAAA',
    });
    const { result } = scanTarget(
      memoryTarget('distribuido', {
        'assets/surface.js': lib,
        'assets/surface.js.map': map,
        'assets/cena.js': `${lib};const c="RUA-ab3";`, // padrão longo (7 caracteres): conta mesmo minificado
        'src/plataforma.ts': 'export const linux = /Linux|QZ101/;\n', // fonte não minificado: conta
      }),
      { matcher: p.matcher, allowlist: p.allowlist },
    );
    const byPath = Object.fromEntries(
      result.results.map((r) => [r.path, r.findings.map((f) => [f.kind, f.count, f.blocking])]),
    );
    expect(byPath).toEqual({ 'assets/cena.js': [['pattern', 1, true]], 'src/plataforma.ts': [['pattern', 1, true]] });
    // a API de quem distribui (U1): o bundle só com o token curto não bloqueia
    const r = await scanFiles(new Map([['app/web/assets/surface.js', new TextEncoder().encode(lib)]]), {
      root: fx.root,
    });
    expect(r.blocking).toBe(false);
  });
});

describe('F8.12 — falha fechada e lista ausente', () => {
  it('fonte ausente = código 2 (sem o caminho na mensagem); "opcional" = aviso e segue', async () => {
    const ext = tempDir('extras-ausente');
    const gone = join(ext, 'nao-existe');
    const root = makeRoot(ext, { list: { fontes: [{ nome: 'roteiro', tipo: 'texto', pasta: gone }] } });
    try {
      const io = silentIO();
      expect(await main(['tree', '--root', root], io.io)).toBe(2);
      expect(io.err.join('\n')).toMatch(/fonte nº 1 \("roteiro"\): a pasta não existe/);
      expect(io.err.join('\n')).not.toContain(gone);
      write(
        join(root, 'local', 'privacy', 'fontes-extras.json'),
        JSON.stringify({ fontes: [{ nome: 'roteiro', tipo: 'texto', pasta: gone, opcional: true }] }),
      );
      const io2 = silentIO();
      expect(await main(['tree', '--root', root, '--sem-fontes-extras'], io2.io)).toBe(0);
      const io3 = silentIO();
      expect(await main(['tree', '--root', root], io3.io)).toBe(0);
      expect(io3.err.join('\n')).toMatch(/AUSENTE/);
    } finally {
      rmSync(root, { recursive: true, force: true });
      rmSync(ext, { recursive: true, force: true });
    }
  });

  it('outra lista (--fontes-extras): o erro cita ESSA lista — pelo caminho da raiz em local/, sem caminho fora dela', async () => {
    const ext = tempDir('extras-outra-lista');
    const gone = join(ext, 'nao-existe');
    const root = makeRoot(ext);
    const body = JSON.stringify({ fontes: [{ nome: 'falas', tipo: 'texto', pasta: gone }] });
    const inLocal = join(root, 'local', 'outra', 'lista.json');
    const outside = join(ext, 'lista-de-fora.json');
    write(inLocal, body);
    write(outside, body);
    try {
      const a = silentIO();
      expect(await main(['tree', '--root', root, '--fontes-extras', inLocal], a.io)).toBe(2);
      expect(a.err.join('\n')).toContain('local/outra/lista.json: fonte nº 1 ("falas"): a pasta não existe');
      expect(a.err.join('\n')).not.toContain('fontes-extras.json');
      const b = silentIO();
      expect(await main(['tree', '--root', root, '--fontes-extras', outside], b.io)).toBe(2);
      expect(b.err.join('\n')).toContain('a lista de --fontes-extras: fonte nº 1 ("falas"): a pasta não existe');
      for (const t of [ext, ext.split(sep).join('/'), 'fontes-extras.json']) expect(b.err.join('\n')).not.toContain(t);
      write(outside, '{ quebrado');
      expect(() => readExtraSourcesList(root, outside)).toThrow(/^a lista de --fontes-extras: JSON inválido$/);
      expect(extraListLabel(root)).toBe('local/privacy/fontes-extras.json');
    } finally {
      rmSync(root, { recursive: true, force: true });
      rmSync(ext, { recursive: true, force: true });
    }
  });

  it('padrão inválido no arquivo = código 2, sem o padrão na mensagem', async () => {
    const ext = tempDir('extras-padrao');
    write(join(ext, 'p.txt'), 'QZ[0-\n');
    const root = makeRoot(ext, { list: { fontes: [{ nome: 'ids', tipo: 'padroes', arquivo: join(ext, 'p.txt') }] } });
    try {
      const io = silentIO();
      expect(await main(['tree', '--root', root], io.io)).toBe(2);
      expect(io.err.join('\n')).toMatch(/padrão nº 1 do arquivo: expressão regular inválida/);
      expect(io.err.join('\n')).not.toContain('QZ');
    } finally {
      rmSync(root, { recursive: true, force: true });
      rmSync(ext, { recursive: true, force: true });
    }
  });

  it('SEM a lista = o comportamento de antes: mesma entrada, mesmo dicionário e mesmos achados que com as fontes desligadas', async () => {
    const ext = tempDir('extras-sem-lista');
    const root = makeRoot(ext, { plant: true });
    // um local/ sintético mínimo: termos extras de local/ e um projeto importado
    write(
      join(root, 'local', 'privacy', 'terms.json'),
      JSON.stringify({ names: ['Tibúrcio Marambaia'], texts: ['A corrente da bicicleta saltou perto da sementeira.'] }),
    );
    write(
      join(root, 'local', 'projects', 'demo', 'project.json'),
      JSON.stringify({ characters: [{ name: 'Florisbela' }], assets: { [ASSET_ID]: {} } }),
    );
    try {
      const a = await collectLocalInput({ root });
      const b = await collectLocalInput({ root, extraSources: false });
      expect(a.sources.extra).toEqual({ lista: false, fontes: [], ms: expect.any(Number) });
      expect(b.sources.extra).toBeUndefined();
      expect(a.input).toEqual(b.input);
      const da = await prepare(root);
      const db = await prepare(root, { extraSources: false });
      expect(da.dict.entries).toEqual(db.dict.entries);
      expect(da.dict.entries.some((e) => e.kind === 'pattern')).toBe(false);
      const tree = treeTarget(root, EXPORT_EXCLUDE);
      const strip = (r: { results: unknown; totals: unknown; blockingA: number }): unknown => ({
        results: r.results,
        totals: r.totals,
        blockingA: r.blockingA,
      });
      const ra = scanTarget(tree, { matcher: da.matcher, allowlist: da.allowlist }).result;
      const rb = scanTarget(tree, { matcher: db.matcher, allowlist: db.allowlist }).result;
      expect(strip(ra)).toEqual(strip(rb));
      // o dicionário de local/ continua achando o que achava (aqui: o nome e a fala dos termos extras de local/)
      expect(ra.totals.name?.blocking).toBeGreaterThan(0);
      expect(ra.totals.text?.blocking).toBeGreaterThan(0);
      expect(ra.totals.pattern).toBeUndefined();
    } finally {
      rmSync(root, { recursive: true, force: true });
      rmSync(ext, { recursive: true, force: true });
    }
  });

  it('o índice por duas palavras acha os mesmos termos de uma, duas e mais palavras (e sem padrões, nenhum achado de caminho)', () => {
    const d = createDictionary(
      {
        names: [
          { text: 'Zebedeu', source: 't' },
          { text: 'Ofélia Quintanilha', source: 't' },
        ],
        texts: [{ text: 'Florisbela segurava o guidão com luvas de jardim e ria da ferrugem', source: 't' }],
        files: [{ text: 'Fundo_Canteiro_Bromelia_v2.png', source: 't' }],
      },
      'sal',
    );
    const m = new Matcher(d);
    const kinds = m
      .matchText('zebedeu\nofelia quintanilha\no guidao com luvas de jardim e\nfundo canteiro bromelia v2 png')
      .map((x) => `${x.kind}@${x.line}`);
    // o arquivo são DUAS entradas (com a extensão e o radical composto, como antes da F8.12): as duas casam
    expect(kinds).toEqual(['name@1', 'name@2', 'text@3', 'file@4', 'file@4']);
    expect(new Set(m.matchText('fundo canteiro bromelia v2 png').map((x) => x.entry?.id)).size).toBe(2);
    expect(m.hasPatterns).toBe(false);
    expect(m.matchPath('QZ101/x.ts')).toEqual([]);
  });

  it('texto quebrado por marcas de HTML: casa sem as marcas, na linha certa; atributo e genérico do TypeScript', () => {
    expect(stripTextTags('sem marca nenhuma: Array<string> e Map<K, V>')).toBeUndefined();
    expect(stripTextTags('<p class="a\nb">x</p>\ny')).toBe(' \nx \ny');
    const d = createDictionary(
      { texts: [{ text: 'Zebedeu remendou o pneu da bicicleta com fita prateada', source: 't' }] },
      'sal',
    );
    const m = new Matcher(d);
    const at = (raw: string): string[] => m.matchText(raw).map((x) => `${x.kind}@${x.line}`);
    expect(at('\n<p><b>Zebedeu remendou o pneu</b> da\nbicicleta com fita prateada</p>')).toEqual(['text@2']);
    // escapado num JSON (a marca só aparece depois de tirar os escapes) e em maiúsculas
    expect(at('{"t": "\\u003cB\\u003eZebedeu remendou\\u003c/B\\u003e o pneu da bicicleta"}')).toEqual(['text@1']);
    // dentro de um atributo: o 1º passe já acha (uma vez só, não duas)
    expect(at('<img alt="zebedeu remendou o pneu da bicicleta com fita">')).toEqual(['text@1']);
    // sem a marca no meio, nenhum achado novo por causa do 2º passe
    expect(at('<b>Zebedeu</b> remendou a cerca')).toEqual([]);
  });
});

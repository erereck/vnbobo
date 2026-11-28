/**
 * PLANTED LEAKS (PLANO_F7 L1, critério (c)): 50 vazamentos SINTÉTICOS plantados numa árvore de teste, das duas
 * classes e em todos os disfarces que a varredura promete pegar (maiúsculas, sem acento, escapado em JSON/HTML,
 * quebrado em linhas, trecho de fala longa, camelCase, minificado, binário em UTF-16, bytes iguais, dentro de zip).
 * Critério: 100 % achados, com o TIPO certo; e os controles negativos não acusam nada.
 */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { gzipSync, zipSync } from 'fflate';
import { describe, expect, it } from 'vitest';
import { contentWords } from '../src/common-words.ts';
import { KIND_CLASS, PRIVACY_CONFIG, SITE_SCAN, type FindingKind } from '../src/config.ts';
import { isPhrase } from '../src/dictionary.ts';
import { normWords } from '../src/normalize.ts';
import { writeReport } from '../src/report.ts';
import { scanTarget, type ScanResult } from '../src/scan.ts';
import { dirTarget, memoryTarget, zipTarget } from '../src/sources.ts';
import {
  ASSET_BYTES,
  PROFILE_BYTES,
  SYNTH,
  SYNTH_PROFILE,
  makeSfnt,
  makeWoff,
  sha,
  synthMatcher,
  tempDir,
} from './support.ts';

const enc = (s: string): Uint8Array => new TextEncoder().encode(s);
const utf16 = (s: string): Uint8Array => new Uint8Array(Buffer.from(s, 'utf16le'));
const minified = (inner: string): string =>
  `!function(){${'var a=1,b=2,c=3;'.repeat(60)}${inner}${'x=y+z;'.repeat(60)}}();`;

interface Plant {
  file: string;
  content: Uint8Array | string;
  kind: FindingKind;
  /** Disfarce (só para a mensagem do teste). */
  how: string;
}

const PEM_BODY = 'MC4CAQAwBQYDK2VwBCIEIA'.padEnd(64, 'A');

/** Os 50 vazamentos plantados. */
export const PLANTS: Plant[] = [
  // A — texto (10)
  { file: 'docs/a01.md', content: `Fala: ${SYNTH.shortText}.`, kind: 'text', how: 'frase inteira em Markdown' },
  {
    file: 'src/a02.ts',
    content: `// ${SYNTH.shortText.toUpperCase()}`,
    kind: 'text',
    how: 'MAIÚSCULAS num comentário',
  },
  {
    file: 'docs/a03.md',
    content: 'O DRAGAO AZUL COMEU TODAS AS PANQUECAS',
    kind: 'text',
    how: 'trecho de fala longa sem acento',
  },
  { file: 'data/a04.json', content: '{"t": "Tambores tocam no castelo vazio"}', kind: 'text', how: 'string JSON' },
  {
    file: 'data/a05.json',
    content: '{"t": "O drag\\u00e3o azul comeu todas as panquecas douradas"}',
    kind: 'text',
    how: 'escape \\u00e3',
  },
  { file: 'web/a06.html', content: '<p>Tambores tocam no castelo&nbsp;vazio</p>', kind: 'text', how: 'entidade HTML' },
  {
    file: 'docs/a07.md',
    content: 'comeu todas as panquecas\ndouradas do vilarejo esquecido',
    kind: 'text',
    how: 'quebrado em 2 linhas',
  },
  {
    file: 'dist/a08.js',
    content: minified('t="Zumbarelo pulou a cerca dourada";'),
    kind: 'text',
    how: 'bundle minificado',
  },
  { file: 'img/a09.svg', content: `<svg><text>${SYNTH.quote}</text></svg>`, kind: 'text', how: 'texto num SVG' },
  { file: 'ci/a10.yml', content: `nome: "${SYNTH.quote}"\n`, kind: 'text', how: 'YAML' },
  // A — nomes (7)
  { file: 'docs/n01.md', content: `O ${SYNTH.name1} disse oi.`, kind: 'name', how: 'nome em prosa' },
  {
    file: 'src/n02.ts',
    content: 'const falaDoZumbarelo = 1;',
    kind: 'name',
    how: 'nome dentro de identificador camelCase',
  },
  { file: 'docs/n03.md', content: 'quiteria lumen chegou', kind: 'name', how: 'nome composto sem acento' },
  { file: 'data/n05.json', content: `{"speaker": "${SYNTH.name3}"}`, kind: 'name', how: 'nome em JSON' },
  {
    file: 'dist/n06.js',
    content: minified('s="Zumbarelo";'),
    kind: 'name',
    how: 'nome (≥ 6 letras) em bundle minificado',
  },
  {
    file: 'web/n07.html',
    content: '<b>Quit&eacute;ria Lumen</b>'.replace('&eacute;', 'é'),
    kind: 'name',
    how: 'nome em HTML',
  },
  {
    file: 'src/n08.ts',
    content: `const nomes = ['${SYNTH.personProfileName}'];`,
    kind: 'b-person',
    how: 'nome B que também é pessoa',
  },
  // A — nomes de arquivo (5)
  { file: 'docs/f01.md', content: `Abra ${SYNTH.original} no PowerPoint.`, kind: 'file', how: 'original com extensão' },
  {
    file: 'docs/f02.md',
    content: 'o arquivo Aventura Secreta Capitulo 1 tem 300 slides',
    kind: 'file',
    how: 'radical do original',
  },
  {
    file: 'test/f03.test.ts',
    content: `const musica = 'Musicas/${SYNTH.dataMedia}';`,
    kind: 'file',
    how: 'mídia da Data/',
  },
  {
    file: 'docs/f04.md',
    content: `artes melhores em ${SYNTH.art}`,
    kind: 'file',
    how: 'PowerPoint de artes (termos extras)',
  },
  {
    file: 'src/f05.ts',
    content: `const p = 'D:\\\\jogos\\\\${SYNTH.original}';`,
    kind: 'file',
    how: 'caminho escapado',
  },
  // A — AssetId (3)
  { file: 'src/i01.ts', content: `const id = '${SYNTH.assetId}';`, kind: 'asset-id', how: 'AssetId no código' },
  { file: 'docs/i02.md', content: `ver \`${SYNTH.assetId2}\``, kind: 'asset-id', how: 'AssetId em doc' },
  {
    file: 'data/i03.json',
    content: `{"src": "game/media/${SYNTH.assetId}.ebab2d29.webp"}`,
    kind: 'asset-id',
    how: 'AssetId em nome de arquivo',
  },
  // A — sha256 de asset como texto (2)
  {
    file: 'test/h01.test.ts',
    content: `expect(h).toBe('${sha(ASSET_BYTES[0] as Uint8Array)}');`,
    kind: 'asset-hash',
    how: 'sha256 em teste',
  },
  {
    file: 'data/h02.json',
    content: `{"sha256": "${sha(ASSET_BYTES[1] as Uint8Array)}"}`,
    kind: 'asset-hash',
    how: 'sha256 em JSON',
  },
  // A — bytes dos jogos (3)
  {
    file: 'fixtures/b01.png',
    content: ASSET_BYTES[0] as Uint8Array,
    kind: 'asset-bytes',
    how: 'asset copiado como fixture',
  },
  { file: 'fixtures/b02.bin', content: ASSET_BYTES[1] as Uint8Array, kind: 'asset-bytes', how: 'asset renomeado' },
  { file: 'fixtures/b03.json', content: PROFILE_BYTES, kind: 'game-file', how: 'perfil do jogo (bytes)' },
  // A — arquivos de jogo (3)
  { file: 'local-copy/games.json', content: '{}', kind: 'game-file', how: 'catálogo' },
  { file: 'fixtures/g02.pptm', content: enc('PK-falso'), kind: 'game-file', how: 'apresentação do PowerPoint' },
  {
    file: 'src/g03.json',
    content: '{\n  "format": "novelo-profile/1",\n  "id": "subteste",\n  "macros": []\n}',
    kind: 'game-file',
    how: 'perfil de jogo pelo id',
  },
  // A — caminho de usuário (5)
  { file: 'docs/u01.md', content: 'C:\\Users\\joana\\Desktop\\x.txt', kind: 'user-path', how: 'barra invertida' },
  { file: 'src/u02.ts', content: "const d = 'C:/Users/joana/Documents';", kind: 'user-path', how: 'barra normal' },
  { file: 'data/u03.json', content: '{"p": "C:\\\\Users\\\\joana\\\\a"}', kind: 'user-path', how: 'escapado em JSON' },
  { file: 'ci/u04.sh', content: 'cd /home/joana/projeto/\n', kind: 'user-path', how: '/home/<nome>' },
  {
    file: 'bin/u05.exe',
    content: new Uint8Array([0x4d, 0x5a, 0, 0, ...utf16('C:\\Users\\joana\\build\\x.pdb'), 0, 0]),
    kind: 'user-path',
    how: 'UTF-16LE dentro de um executável',
  },
  // A — e-mail (2)
  { file: 'README.md', content: 'contato: joana.silva@gmail.com', kind: 'email', how: 'e-mail no README' },
  {
    file: 'pkg/package.json',
    content: '{"author": "Joana <joana.silva@gmail.com>"}',
    kind: 'email',
    how: 'author do package.json',
  },
  // A — segredos (2)
  {
    file: 'keys/s01.pem',
    content: `-----BEGIN PRIVATE KEY-----\n${PEM_BODY}\n-----END PRIVATE KEY-----\n`,
    kind: 'secret',
    how: 'chave PEM',
  },
  {
    file: 'cfg/s02.env',
    content: `TOKEN=ghp_${'a1B2c3D4'.repeat(5)}\n`,
    kind: 'secret',
    how: 'token clássico do GitHub',
  },
  // A — fontes da Microsoft (2)
  { file: 'fonts/comic.ttf', content: enc('não é fonte de verdade'), kind: 'ms-font', how: 'nome de arquivo' },
  {
    file: 'fonts/fonte.woff',
    content: makeSfnt({ family: 'Segoe UI', vendor: 'MS  ', copyright: '© Microsoft Corporation' }),
    kind: 'ms-font',
    how: 'assinatura (fornecedor e copyright) com extensão trocada',
  },
  // B (6)
  {
    file: 'src/p01.ts',
    content: `if (name === '${SYNTH.profileName}') go();`,
    kind: 'profile-name',
    how: 'nome do perfil',
  },
  {
    file: 'docs/p02.md',
    content: 'a forma Porta Azul Aberta abre',
    kind: 'profile-name',
    how: 'nome do perfil em prosa',
  },
  {
    file: 'src/p03.ts',
    content: `function handleBotaoMagicoClick() {}`,
    kind: 'profile-name',
    how: 'dentro de identificador',
  },
  { file: 'src/v01.ts', content: `// porta do ${SYNTH.vbaName} do VBA`, kind: 'vba-name', how: 'nome do VBA' },
  {
    file: 'src/v02.ts',
    content: 'export const salvarProgressoX = () => 0;',
    kind: 'vba-name',
    how: 'nome do VBA em camelCase',
  },
  { file: 'data/t01.json', content: `{"table": "${SYNTH.tableName}"}`, kind: 'table-name', how: 'tabela de dados' },
];

/** Controles negativos: nada aqui pode acusar. */
const CLEAN: Record<string, string | Uint8Array> = {
  'docs/c01.md': 'O dragão azul é bonito.\n',
  'docs/c02.md': 'Clique em voltar ao menu inicial quando quiser.\n',
  'docs/c03.md': 'Pasta: C:\\Users\\<voce>\\Documents e C:\\Users\\fulano\\x e %USERPROFILE%\n',
  'docs/c04.md': 'e-mails de exemplo: a@exemplo.com.br, b@example.org; URL https://x-access-token:abc@github.com/\n',
  'dist/c05.js': minified('var tuco=0;'),
  'src/c06.ts': "if (!/-----BEGIN ENCRYPTED PRIVATE KEY-----/.test(pem)) throw new Error('x');\n",
  'fonts/livre.ttf': makeSfnt({ family: 'Fonte Livre', vendor: 'MONO', license: 'SIL Open Font License, Version 1.1' }),
  'src/c08.ts': "spawn('explorer.exe', [dir]); const modo = 'normal'; s.startsWith('x');\n",
  'docs/c09.md': 'A Caixa de texto e a Mãe do jogo; o 2B; Sim.\n',
};

function buildTree(plants: readonly Plant[] = PLANTS, clean: Record<string, string | Uint8Array> = CLEAN): string {
  const dir = tempDir('plantas');
  for (const p of plants) {
    const file = join(dir, p.file);
    mkdirSync(join(file, '..'), { recursive: true });
    writeFileSync(file, p.content);
  }
  for (const [f, c] of Object.entries(clean)) {
    mkdirSync(join(dir, f, '..'), { recursive: true });
    writeFileSync(join(dir, f), c);
  }
  return dir;
}

describe('vazamentos plantados (50, sintéticos)', () => {
  const dir = buildTree();
  const matcher = synthMatcher();
  const { result, reveal } = scanTarget(dirTarget(dir, 'plantas'), { matcher, reveal: true });
  const byFile = new Map(result.results.map((r) => [r.path, r]));

  it('são 50, das duas classes', () => {
    expect(PLANTS).toHaveLength(50);
    const classes = new Set(PLANTS.map((p) => KIND_CLASS[p.kind]));
    expect([...classes].sort()).toEqual(['A', 'B']);
  });

  it.each(PLANTS.map((p) => [p.file, p.kind, p.how] as const))('%s → %s (%s)', (file, kind) => {
    const r = byFile.get(file);
    expect(
      r?.findings.map((f) => f.kind),
      `${file}: nada achado`,
    ).toContain(kind);
  });

  it('100 % achados e cada classe A bloqueia', () => {
    const found = PLANTS.filter((p) => byFile.get(p.file)?.findings.some((f) => f.kind === p.kind));
    expect(found.length / PLANTS.length).toBe(1);
    for (const p of PLANTS.filter((x) => KIND_CLASS[x.kind] === 'A'))
      expect(byFile.get(p.file)?.findings.find((f) => f.kind === p.kind)?.blocking, p.file).toBe(true);
    for (const p of PLANTS.filter((x) => KIND_CLASS[x.kind] === 'B'))
      expect(byFile.get(p.file)?.findings.find((f) => f.kind === p.kind)?.blocking, p.file).toBe(false);
  });

  it('os controles negativos não acusam nada (fonte livre só aparece como fonte)', () => {
    for (const f of Object.keys(CLEAN)) expect(byFile.get(f)?.findings ?? [], f).toEqual([]);
    expect(byFile.get('fonts/livre.ttf')?.font?.verdict).toBe('livre');
  });

  it('com a pergunta 13 = "não", a classe B bloqueia', () => {
    const r = scanTarget(dirTarget(dir, 'plantas'), { matcher, blockClassB: true }).result;
    expect(r.results.filter((x) => x.findings.some((f) => f.cls === 'B' && f.blocking)).length).toBe(6);
  });

  it('o relatório gravado NUNCA contém o que foi achado (só contagens, caminhos e IDs)', () => {
    const out = tempDir('relatorio');
    const files = writeReport(out, 'plantas', [result], { at: 'agora', what: 'plantas', blockClassB: false });
    const text = (readFileSync(files.json, 'utf8') + readFileSync(files.md, 'utf8')).toLowerCase();
    // ms-font e game-file: o valor é o nome do arquivo/fonte, que já é o caminho do relatório
    const values = new Set(
      reveal.filter((r) => r.kind !== 'ms-font' && r.kind !== 'game-file').map((r) => r.value.toLowerCase()),
    );
    expect(values.size).toBeGreaterThanOrEqual(25);
    for (const v of values) expect(text.includes(v), `relatório vazou «${v}»`).toBe(false);
    for (const s of ['zumbarelo', 'quiteria', 'panquecas', 'joana', SYNTH.assetId]) expect(text).not.toContain(s);
  });

  it('o mesmo vazamento dentro de um .zip e em memória (partes da atualização)', () => {
    const zipFile = join(tempDir('zip'), 'parte.zip');
    writeFileSync(
      zipFile,
      zipSync({ 'app/x.js': enc(`t="${SYNTH.shortText}"`), 'app/fixture.png': ASSET_BYTES[0] as Uint8Array }),
    );
    const z = scanTarget(zipTarget(zipFile, 'parte'), { matcher }).result;
    expect(z.totals.text?.occurrences).toBe(1);
    expect(z.totals['asset-bytes']?.occurrences).toBe(1);
    const m: ScanResult = scanTarget(memoryTarget('mem', { 'a.txt': `oi ${SYNTH.name1}` }), { matcher }).result;
    expect(m.blockingA).toBe(1);
  });

  it('terceiros (node_modules, package-lock) só pelas regras duras', () => {
    const t = memoryTarget('terceiros', {
      'node_modules/lib/README.md': `autor joana.silva@gmail.com — ${SYNTH.name1} ${SYNTH.shortText}`,
      'node_modules/lib/paths.txt': `C:\\Users\\joana\\x ${SYNTH.original}`,
    });
    const r = scanTarget(t, { matcher }).result;
    expect(Object.keys(r.totals).sort()).toEqual(['file', 'user-path']);
  });
});

// ---------------------------------------------------------------------------------------------------------------
// Disfarces da CORREÇÃO FINAL (verificação do L1, 18/10): fala longa feita de palavras comuns (inteira e um trecho),
// entidades HTML nomeadas, UTF-16 (com e sem BOM, LE e BE), `data:` URIs (texto, asset, fonte, SVG %XX), compactados
// DENTRO de uma pasta (zip, gz, zip no zip, .docx) e o perfil de jogo EMBUTIDO (bundle, renomeado, objeto TS, sem
// as notas, JSON.parse). Sintéticos como os 50.

const COMMON_LONG = SYNTH.commonLong;
const COMMON_WINDOW = 'a fazenda amanhã de manhã com';
const utf16le = (s: string, bom: boolean): Uint8Array =>
  new Uint8Array(Buffer.concat([Buffer.from(bom ? [0xff, 0xfe] : []), Buffer.from(s, 'utf16le')]));
const utf16be = (s: string): Uint8Array => {
  const le = Buffer.from(s, 'utf16le');
  for (let i = 0; i + 1 < le.length; i += 2) [le[i], le[i + 1]] = [le[i + 1] as number, le[i] as number];
  return new Uint8Array(Buffer.concat([Buffer.from([0xfe, 0xff]), le]));
};
const b64 = (b: Uint8Array | string): string => Buffer.from(b).toString('base64');
/** Como o Vite/Rolldown inlina um `import x from './perfil.json'`: objeto JS com as chaves sem aspas. */
const toJs = (o: unknown): string => JSON.stringify(o).replace(/"([A-Za-z_$][A-Za-z0-9_$]*)":/g, '$1:');
const stripNotes = (o: unknown): unknown =>
  Array.isArray(o)
    ? o.map(stripNotes)
    : o && typeof o === 'object'
      ? Object.fromEntries(
          Object.entries(o)
            .filter(([k]) => !['note', 'description', 'title'].includes(k))
            .map(([k, v]) => [k, stripNotes(v)]),
        )
      : o;
const MS_WOFF = makeWoff({ family: 'Segoe UI', vendor: 'MS  ', copyright: '© Microsoft Corporation' });
const SVG_TEXT = encodeURIComponent(`<svg><text>${SYNTH.quote}</text></svg>`);

export const EXTRA_PLANTS: Plant[] = [
  {
    file: 'docs/x01.md',
    content: `Fala: ${COMMON_LONG}.`,
    kind: 'text',
    how: 'fala longa de palavras comuns, inteira',
  },
  { file: 'docs/x02.md', content: `— ${COMMON_WINDOW} —`, kind: 'text', how: 'trecho de 6 palavras dela' },
  {
    file: 'web/x03.html',
    content: '<p>O drag&atilde;o azul comeu todas as panquecas</p>',
    kind: 'text',
    how: 'entidade HTML NOMEADA (&atilde;)',
  },
  { file: 'docs/x04.txt', content: utf16le(`Fala: ${SYNTH.quote}\r\n`, true), kind: 'text', how: 'UTF-16LE com BOM' },
  { file: 'docs/x05.txt', content: utf16le(`Fala: ${SYNTH.quote}\r\n`, false), kind: 'text', how: 'UTF-16LE sem BOM' },
  { file: 'docs/x06.txt', content: utf16be(`O ${SYNTH.name1} chegou`), kind: 'name', how: 'UTF-16BE com BOM' },
  {
    file: 'docs/x19.bas',
    // o acento do nome num byte só: em UTF-8 o nome se quebra em dois; só a leitura em Windows-1252 acha
    content: new Uint8Array(Buffer.from(`' fala da ${SYNTH.name2}`, 'latin1')),
    kind: 'name',
    how: 'texto em Windows-1252 (acento num byte só)',
  },
  {
    file: 'data/x07.json',
    content: `{"d":"data:text/plain;base64,${b64(SYNTH.shortText)}"}`,
    kind: 'text',
    how: 'texto em base64 (data URI)',
  },
  {
    file: 'web/x08.css',
    content: `.a{background:url(data:image/png;base64,${b64(ASSET_BYTES[0] as Uint8Array)})}`,
    kind: 'asset-bytes',
    how: 'asset em data URI num CSS',
  },
  {
    file: 'web/x09.css',
    content: `@font-face{src:url("data:font/woff;base64,${b64(MS_WOFF)}")}`,
    kind: 'ms-font',
    how: 'fonte da Microsoft em data URI',
  },
  {
    file: 'web/x10.html',
    content: `<img src="data:image/svg+xml,${SVG_TEXT}">`,
    kind: 'text',
    how: 'SVG em data URI com %XX',
  },
  {
    file: 'pacotes/x11.zip',
    content: zipSync({ 'leia.txt': enc(`oi ${SYNTH.name2}`) }),
    kind: 'name',
    how: 'zip dentro de uma pasta',
  },
  {
    file: 'pacotes/x12.json.gz',
    content: gzipSync(enc(`{"t":"${SYNTH.quote}"}`)),
    kind: 'text',
    how: '.gz dentro de uma pasta',
  },
  {
    file: 'pacotes/x13.zip',
    content: zipSync({ 'dentro.zip': zipSync({ 'b.md': enc(`abra ${SYNTH.original}`) }) }),
    kind: 'file',
    how: 'zip dentro de zip',
  },
  {
    file: 'docs/x14.docx',
    content: zipSync({ 'word/document.xml': enc(`<w:t>${SYNTH.name1}</w:t>`) }),
    kind: 'name',
    how: '.docx (zip do Office)',
  },
  {
    file: 'dist/x15.mjs',
    content: `var perfil_default=${toJs(SYNTH_PROFILE)};export{perfil_default as default};`,
    kind: 'game-file',
    how: 'perfil inlinado num chunk do bundle',
  },
  {
    file: 'src/x16.ts',
    content: `export const p = ${toJs({ ...SYNTH_PROFILE, id: 'outro' }).replace(/"/g, "'")} as const;`,
    kind: 'game-file',
    how: 'perfil renomeado, como objeto TS',
  },
  {
    file: 'dist/x17.min.js',
    content: minified(`p=${toJs(stripNotes(SYNTH_PROFILE))};`),
    kind: 'game-file',
    how: 'perfil sem as notas, minificado',
  },
  {
    file: 'dist/x18.js',
    content: `const p = JSON.parse(${JSON.stringify(JSON.stringify(SYNTH_PROFILE, null, 4))});`,
    kind: 'game-file',
    how: 'perfil reformatado dentro de JSON.parse',
  },
];

/** Controles negativos dos disfarces novos. */
const EXTRA_CLEAN: Record<string, string | Uint8Array> = {
  // tabela de testes que cita 3 das 8 regras do perfil (como o logic-rules cita regras): não é o perfil
  'test/c11.test.ts':
    "const CASOS = [{ rule: 'porta-norte', macro: 'AbrirPortaNorte' }, { rule: 'porta-sul', macro: 'AbrirPortaSul' }, { rule: 'sino-torre', macro: 'TocarSinoTorre' }];\n",
  // trecho da fala comum SEM palavra de conteúdo: frase feita, não acusa
  'docs/c12.md': 'Eu acho que ela vai voltar logo.\n',
  'web/c13.css': `.a{background:url(data:image/png;base64,${b64(new Uint8Array(64).map((_, i) => (i * 37) % 251))})}`,
  'docs/c14.txt': utf16le('Texto limpo em UTF-16, sem nada dos jogos.\r\n', true),
  'pacotes/c15.zip': zipSync({ 'limpo.txt': enc('nada aqui') }),
};

describe('disfarces da correção final (sintéticos)', () => {
  const dir = buildTree(EXTRA_PLANTS, EXTRA_CLEAN);
  const { result } = scanTarget(dirTarget(dir, 'plantas-extra'), { matcher: synthMatcher() });
  const kindsAt = (prefix: string): FindingKind[] =>
    result.results
      .filter((r) => r.path === prefix || r.path.startsWith(`${prefix}!/`))
      .flatMap((r) => r.findings.map((f) => f.kind));

  it('a fala comum passa no filtro de frase; o trecho tem 6 palavras e passa também', () => {
    const w = normWords(COMMON_LONG);
    expect(isPhrase(w)).toBe(true);
    expect(w.length).toBeGreaterThan(PRIVACY_CONFIG.windowWords);
    // com o filtro antigo (janela com >= 3 de conteúdo) ela nunca casava, nem copiada inteira
    for (let i = 0; i + PRIVACY_CONFIG.windowWords <= w.length; i++)
      expect(contentWords(w.slice(i, i + PRIVACY_CONFIG.windowWords))).toBeLessThan(3);
    expect(normWords(COMMON_WINDOW)).toHaveLength(PRIVACY_CONFIG.windowWords);
    expect(isPhrase(normWords(COMMON_WINDOW))).toBe(true);
  });

  it.each(EXTRA_PLANTS.map((p) => [p.file, p.kind, p.how] as const))('%s → %s (%s)', (file, kind) => {
    expect(kindsAt(file), `${file}: nada achado`).toContain(kind);
  });

  it('os compactados abertos aparecem com o caminho de dentro (zip no zip incluído)', () => {
    const paths = result.results.map((r) => r.path);
    expect(paths).toContain('pacotes/x11.zip!/leia.txt');
    expect(paths).toContain('pacotes/x12.json.gz!/x12.json');
    expect(paths).toContain('pacotes/x13.zip!/dentro.zip!/b.md');
    expect(result.nested?.files).toBeGreaterThanOrEqual(5);
  });

  it('os controles negativos não acusam nada', () => {
    for (const f of Object.keys(EXTRA_CLEAN)) expect(kindsAt(f), f).toEqual([]);
  });

  it('o perfil embutido é UM achado game-file (classe A, bloqueia), não um por valor', () => {
    const r = result.results.find((x) => x.path === 'dist/x15.mjs');
    const gf = r?.findings.filter((f) => f.kind === 'game-file') ?? [];
    expect(gf).toHaveLength(1);
    expect(gf[0]?.count).toBe(1);
    expect(gf[0]?.blocking).toBe(true);
  });
});

describe('site PUBLICADO de um jogo (SITE_SCAN, W15): conta o nome de arquivo, não as palavras dele no conteúdo', () => {
  const title = SYNTH.original.replace(/\.pptm$/, ''); // o título do capítulo na tela = o radical do .pptm
  const track = SYNTH.dataMedia.replace(/\.mp3$/, ''); // o id da faixa = o radical da música da Data/
  const site = (files: Record<string, string>): ScanResult =>
    scanTarget(
      memoryTarget('site', Object.fromEntries(Object.entries(files).map(([k, v]) => [k, new TextEncoder().encode(v)]))),
      { matcher: synthMatcher(), ...SITE_SCAN },
    ).result;
  const fileFindings = (r: ScanResult, path: string) =>
    r.results.find((x) => x.path === path)?.findings.filter((f) => f.kind === 'file') ?? [];

  it('título na tela, id de faixa e descrição que diz "MP3": conteúdo do jogo — não bloqueiam, ficam contados', () => {
    const r = site({
      'index.html': `<title>${title}</title>`,
      'game/project.json': `{"music":[{"id":"${track}","title":"${track}"}]}`,
      'game/chapters/c/a.0.abcd1234.json': `{"alt":"Imagens ${track} MP3 e vetor para baixar"}`,
    });
    expect(r.blockingA).toBe(0);
    expect(r.fileStems?.occurrences).toBeGreaterThanOrEqual(3);
  });

  it('o NOME DE ARQUIVO (original, mídia da Data/, numa linha minificada junto do texto) bloqueia', () => {
    const r = site({
      'game/chapters/c/b.0.abcd1234.json': `{"origin":{"file":"${SYNTH.original}"}}`,
      'game/chapters/c/c.0.abcd1234.json': `{"alt":"Musicas/${SYNTH.dataMedia}"}`,
      // tudo na linha 1: a 1ª ocorrência é o texto ("… MP3"), a 2ª o nome — conta como nome
      'game/chapters/c/d.0.abcd1234.json': `{"a":"${track} MP3","b":"${SYNTH.dataMedia}"}`,
    });
    for (const p of ['b', 'c', 'd']) {
      const f = fileFindings(r, `game/chapters/c/${p}.0.abcd1234.json`);
      expect(
        f.some((x) => x.blocking),
        p,
      ).toBe(true);
    }
  });

  it('fora do site (árvore da engine) as mesmas palavras sem o ponto CONTINUAM bloqueando', () => {
    const r = scanTarget(memoryTarget('arvore', { 'docs/x.md': new TextEncoder().encode(`${track} MP3`) }), {
      matcher: synthMatcher(),
    }).result;
    expect(fileFindings(r, 'docs/x.md').some((f) => f.blocking)).toBe(true);
    expect(r.fileStems).toBeUndefined();
  });
});

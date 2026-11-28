/**
 * Apoio dos testes do `@vnbobo/privacy`: dicionário SINTÉTICO (nomes e falas inventados — nada dos jogos), fontes
 * sintéticas (sfnt/WOFF/WOFF2 mínimos com as tabelas `name` e `OS/2`) e pastas temporárias.
 */
import { createHash } from 'node:crypto';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { brotliCompressSync, deflateSync } from 'node:zlib';
import { createDictionary, profileValuesOf, type Dictionary, type DictionaryInput } from '../src/dictionary.ts';
import { Matcher } from '../src/matcher.ts';

export const sha = (b: Uint8Array | string): string => createHash('sha256').update(b).digest('hex');
export const tempDir = (prefix: string): string => mkdtempSync(join(tmpdir(), `vnbobo-privacy-${prefix}-`));

/** Bytes de "assets" sintéticos (como se fossem mídia dos jogos). */
export const ASSET_BYTES = [
  new TextEncoder().encode('PNG-sintetico-asset-numero-1-dragao'),
  new TextEncoder().encode('MP3-sintetico-asset-numero-2-tambor'),
];
/** Bytes de um "perfil de jogo" sintético (arquivo que nunca pode ir para a árvore). */
export const PROFILE_BYTES = new TextEncoder().encode(
  '{"format":"novelo-profile/1","id":"jogo-sintetico","macros":[]}',
);

export const SYNTH = {
  longText: 'O dragão azul comeu todas as panquecas douradas do vilarejo esquecido',
  shortText: 'Zumbarelo pulou a cerca dourada',
  quote: 'Tambores tocam no castelo vazio',
  /** Fala longa de palavras COMUNS: só 2 de conteúdo (nenhuma janela de 6 tem as 3 que o filtro antigo exigia). */
  commonLong: 'Eu acho que ela vai voltar para a fazenda amanhã de manhã com o tio dela',
  name1: 'Zumbarelo',
  name2: 'Quitéria Lumen',
  name3: 'Babalu',
  original: 'Aventura Secreta Capitulo 1.pptm',
  dataMedia: 'TemaDaFloresta.mp3',
  art: 'ArtesNovas.pptx',
  assetId: 'a1b2c3d4e5f60718',
  assetId2: '0f1e2d3c4b5a6978',
  profileName: 'PortaAzulAberta',
  profileName2: 'BotaoMagico',
  personProfileName: 'Quiteria',
  vbaName: 'MotorDaFeira',
  vbaName2: 'SalvarProgressoX',
  tableName: 'tabelaDeMonstros',
} as const;

/**
 * "Perfil de jogo" SINTÉTICO (inventado; a estrutura do `novelo-profile/1`): a assinatura dele vai para o dicionário,
 * para os testes do perfil EMBUTIDO noutro arquivo.
 */
export const SYNTH_PROFILE = {
  format: 'novelo-profile/1',
  id: 'jogo-sintetico',
  title: 'Perfil inventado do jogo de teste',
  description: 'Regras inventadas para provar que a varredura acha um perfil copiado inteiro noutro arquivo.',
  variables: [
    { name: 'MoedasDeOuro', type: 'number', initial: 0, scope: 'series', description: 'Moedas guardadas no baú' },
    { name: 'ChaveDoPorao', type: 'boolean', initial: false, scope: 'series', description: 'Pegou a chave do porão' },
  ],
  macros: [
    {
      id: 'porta-norte',
      macro: 'AbrirPortaNorte',
      actions: [{ do: 'goto', slide: '$slide(1)' }],
      note: 'porta do corredor de pedra',
    },
    { id: 'porta-sul', macro: 'AbrirPortaSul', actions: [{ do: 'prev' }], note: 'volta para o salão das tochas' },
    {
      id: 'bau-tesouro',
      macro: 'AbrirBauTesouro',
      actions: [{ do: 'set', variable: 'MoedasDeOuro' }],
      note: 'soma as moedas do baú escondido',
    },
    {
      id: 'alavanca-ponte',
      macro: 'PuxarAlavancaPonte',
      actions: [{ do: 'show', shape: 'PonteLevadica' }],
      note: 'baixa a ponte do fosso',
    },
    {
      id: 'sino-torre',
      macro: 'TocarSinoTorre',
      actions: [{ do: 'sound', file: 'sino-torre.wav' }],
      note: 'o sino acorda o guarda',
    },
    {
      id: 'mapa-rasgado',
      macro: 'JuntarMapaRasgado',
      actions: [{ do: 'show', shape: 'MapaCompleto' }],
      note: 'as duas metades do mapa',
    },
    {
      id: 'lampiao-apagado',
      macro: 'AcenderLampiao',
      actions: [{ do: 'hide', shape: 'SombraDoPorao' }],
      note: 'clareia o porão escuro',
    },
    {
      id: 'cofre-numerico',
      macro: 'GirarCofreNumerico',
      match: { source: 'shapeName', pattern: '^Digito(\\d)$' },
      actions: [],
      handler: 'cofreDigito',
      note: 'cada dígito gira uma roda',
    },
  ],
  shapes: [
    { id: 'tocha-parede', name: '^TochaParede\\d+$', remove: true, note: 'enfeite que o jogo novo desenha' },
    { id: 'relogio-sala', name: 'RelogioDaSala', remove: false, note: 'relógio que marca a fuga' },
  ],
} as const;

export function synthInput(): DictionaryInput {
  return {
    texts: [
      { text: SYNTH.longText, source: 'teste:text' },
      { text: SYNTH.shortText, source: 'teste:text' },
      { text: SYNTH.quote, source: 'teste:text' },
      { text: SYNTH.commonLong, source: 'teste:text' },
      // não entram: curtas/comuns
      { text: 'Sim', source: 'teste:text' },
      { text: 'voltar ao menu inicial', source: 'teste:text' },
    ],
    names: [
      { text: SYNTH.name1, source: 'teste:falante' },
      { text: SYNTH.name2, source: 'teste:falante' },
      { text: SYNTH.name3, source: 'teste:falante' },
      { text: 'Tuco', source: 'teste:falante' },
      { text: 'Quiteria', source: 'teste:falante' },
      { text: 'Mãe', source: 'teste:falante' },
      { text: '2B', source: 'teste:falante' },
    ],
    files: [
      { text: `C:\\jogos\\${SYNTH.original}`, source: 'teste:original' },
      { text: SYNTH.dataMedia, source: 'teste:Data' },
      { text: SYNTH.art, source: 'termos' },
      { text: 'Default.png', source: 'teste:Data' },
    ],
    assetIds: [SYNTH.assetId, SYNTH.assetId2],
    assetHashes: ASSET_BYTES.map((b) => sha(b)),
    binaryHashes: ASSET_BYTES.map((b) => ({ text: sha(b), source: 'asset:teste' })),
    gameFileHashes: [{ text: sha(PROFILE_BYTES), source: 'perfil:teste' }],
    profileNames: [
      { text: SYNTH.profileName, source: 'perfil:teste' },
      { text: SYNTH.profileName2, source: 'perfil:teste' },
      { text: SYNTH.personProfileName, source: 'perfil:teste' },
      { text: 'Caixa', source: 'perfil:teste' },
    ],
    vbaNames: [
      { text: SYNTH.vbaName, source: 'teste:vba' },
      { text: SYNTH.vbaName2, source: 'teste:vba' },
      { text: 'startsWith', source: 'teste:vba' },
    ],
    tableNames: [{ text: SYNTH.tableName, source: 'teste:data' }],
    profileValues: [{ source: 'perfil:jogo-sintetico', values: profileValuesOf(SYNTH_PROFILE) }],
  };
}

export function synthDictionary(): Dictionary {
  return createDictionary(synthInput(), 'sal-de-teste', { genericIdentifiers: new Set(['startswith']) });
}

export const synthMatcher = (): Matcher => new Matcher(synthDictionary());

// ---------------------------------------------------------------------------------------------------------------
// Fontes sintéticas

function u16(n: number): number[] {
  return [(n >> 8) & 255, n & 255];
}
function u32(n: number): number[] {
  return [(n >>> 24) & 255, (n >>> 16) & 255, (n >>> 8) & 255, n & 255];
}

export interface FontSpec {
  family: string;
  vendor: string;
  copyright?: string;
  license?: string;
}

/** Tabela `name` (Windows, UTF-16BE, inglês). */
function nameTable(spec: FontSpec): Uint8Array {
  const recs: [number, string][] = [[1, spec.family]];
  if (spec.copyright) recs.unshift([0, spec.copyright]);
  if (spec.license) recs.push([13, spec.license]);
  const strings: number[] = [];
  const records: number[] = [];
  for (const [id, s] of recs) {
    const bytes: number[] = [];
    for (const ch of s) bytes.push(...u16(ch.charCodeAt(0)));
    records.push(...u16(3), ...u16(1), ...u16(0x409), ...u16(id), ...u16(bytes.length), ...u16(strings.length));
    strings.push(...bytes);
  }
  return Uint8Array.from([...u16(0), ...u16(recs.length), ...u16(6 + records.length), ...records, ...strings]);
}

/** Tabela `OS/2` mínima com o `achVendID` em 58. */
function os2Table(vendor: string): Uint8Array {
  const t = new Uint8Array(78);
  for (let i = 0; i < 4; i++) t[58 + i] = vendor.charCodeAt(i) || 32;
  return t;
}

/** TTF mínimo (só `name` e `OS/2`). */
export function makeSfnt(spec: FontSpec): Uint8Array {
  const tables: [string, Uint8Array][] = [
    ['OS/2', os2Table(spec.vendor)],
    ['name', nameTable(spec)],
  ];
  const header = [...u32(0x00010000), ...u16(tables.length), ...u16(0), ...u16(0), ...u16(0)];
  let offset = 12 + 16 * tables.length;
  const dir: number[] = [];
  const body: number[] = [];
  for (const [tag, data] of tables) {
    dir.push(...[...tag].map((c) => c.charCodeAt(0)), ...u32(0), ...u32(offset), ...u32(data.length));
    body.push(...data);
    while (body.length % 4) body.push(0);
    offset = 12 + 16 * tables.length + body.length;
  }
  return Uint8Array.from([...header, ...dir, ...body]);
}

/** WOFF (zlib por tabela). */
export function makeWoff(spec: FontSpec): Uint8Array {
  const tables: [string, Uint8Array][] = [
    ['OS/2', os2Table(spec.vendor)],
    ['name', nameTable(spec)],
  ];
  const dir: number[] = [];
  const body: number[] = [];
  let offset = 44 + 20 * tables.length;
  for (const [tag, data] of tables) {
    const comp = deflateSync(data);
    const use = comp.length < data.length ? comp : Buffer.from(data);
    dir.push(
      ...[...tag].map((c) => c.charCodeAt(0)),
      ...u32(offset + body.length),
      ...u32(use.length),
      ...u32(data.length),
      ...u32(0),
    );
    body.push(...use);
    while (body.length % 4) body.push(0);
  }
  void offset;
  const total = 44 + dir.length + body.length;
  const header = [
    ...[...'wOFF'].map((c) => c.charCodeAt(0)),
    ...u32(0x00010000),
    ...u32(total),
    ...u16(tables.length),
    ...u16(0),
    ...u32(0),
    ...u16(1),
    ...u16(0),
    ...u32(0),
    ...u32(0),
    ...u32(0),
    ...u32(0),
    ...u32(0),
  ];
  return Uint8Array.from([...header, ...dir, ...body]);
}

function base128(n: number): number[] {
  const out = [n & 0x7f];
  n = Math.floor(n / 128);
  while (n > 0) {
    out.unshift((n & 0x7f) | 0x80);
    n = Math.floor(n / 128);
  }
  return out;
}

/** WOFF2 (Brotli num bloco; `OS/2` = índice 6, `name` = 5; transformação nula). */
export function makeWoff2(spec: FontSpec): Uint8Array {
  const tables: [number, Uint8Array][] = [
    [6, os2Table(spec.vendor)],
    [5, nameTable(spec)],
  ];
  const dir: number[] = [];
  for (const [idx, data] of tables) dir.push(idx, ...base128(data.length));
  const stream = brotliCompressSync(Buffer.concat(tables.map(([, d]) => Buffer.from(d))));
  const total = 48 + dir.length + stream.length;
  const header = [
    ...[...'wOF2'].map((c) => c.charCodeAt(0)),
    ...u32(0x00010000),
    ...u32(total),
    ...u16(tables.length),
    ...u16(0),
    ...u32(0),
    ...u32(stream.length),
    ...u16(1),
    ...u16(0),
    ...u32(0),
    ...u32(0),
    ...u32(0),
    ...u32(0),
    ...u32(0),
  ];
  return Uint8Array.from([...header, ...dir, ...stream]);
}

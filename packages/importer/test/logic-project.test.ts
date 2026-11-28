/**
 * IMPORTER-LOGIC (T05): passos de projeto — zonas de música, faixas, tabelas `.lab`.
 * Dados SINTÉTICOS (nomes de faixa e tabelas inventados).
 */
import {
  checkProjectIntegrity,
  emptyProject,
  validateProject,
  type MacroRuleProfile,
  type Slide,
} from '@vnbobo/format';
import { describe, expect, it } from 'vitest';
import {
  applyMusicZones,
  convertLabData,
  runLogicProjectPasses,
  zoneAt,
  type DataFiles,
  type MusicZone,
  type ProjectDraft,
} from '../src/index.ts';
import { editDistance } from '../src/actions/data.ts';
import { fakeImportContext } from './support/context.ts';

const PROFILE: MacroRuleProfile = {
  format: 'novelo-profile/1',
  id: 'teste-musica',
  title: 'Teste',
  macros: [],
  shapes: [],
  variables: [
    { name: 'Dinheiro', type: 'number', initial: 5, scope: 'series' },
    { name: 'deck', type: 'list', initial: [], scope: 'series' },
    { name: 'Flag', type: 'boolean', initial: false, scope: 'series' },
  ],
  params: {
    gameOverSlideByChapter: { ep1: 2 },
    music: {
      procedure: 'TocarMusicas',
      holdTags: ['battle'],
      gameOverTrack: 'Fim',
      silentChapters: ['menu'],
      noLoop: ['Uma'],
      defaultVolume: 20,
      dir: 'Musicas',
    },
    data: {
      tables: [
        { file: 'Itens.lab', id: 'itens' },
        { file: 'Rivais.lab', id: 'rivais', fields: ['hp', 'reward', '...deck'] },
        { file: 'Loja.lab', id: 'loja', fields: ['name', 'price'], key: 'name' },
      ],
      variables: [
        { file: 'Default/Stats.lab', fields: { Dinheiro: 'Dinheiro', Flag: 'Flag' } },
        { file: 'Default/Inv.lab', name: 'deck' },
      ],
      ignore: ['P1.lab'],
    },
  },
};

function slide(chapter: string, index: number, extra: Partial<Slide> = {}): Slide {
  return {
    id: `${chapter}.s${100 + index}`,
    origin: { file: `${chapter}.pptm`, index, sldId: 100 + index },
    hidden: false,
    background: { type: 'none' },
    objects: [],
    advance: { onClick: false },
    ...extra,
  };
}

function draft(chapters: Record<string, Slide[]>): ProjectDraft {
  const ids = Object.keys(chapters);
  const first = chapters[ids[0] as string]?.[0]?.id as string;
  const project = emptyProject('t', 'T', ids[0] as string, first);
  project.chapters = ids.map((id) => ({
    id,
    title: id,
    start: chapters[id]?.[0]?.id as string,
    sections: [
      { id: 'main', title: 'main', file: `chapters/${id}/main.json`, slides: (chapters[id] ?? []).map((s) => s.id) },
    ],
  }));
  return {
    project,
    sections: ids.map((id) => ({ format: 'novelo/1', chapter: id, section: 'main', slides: chapters[id] ?? [] })),
  };
}

const enc = new TextEncoder();
function files(map: Record<string, string | Uint8Array>): DataFiles {
  return {
    list: () => Object.keys(map),
    read: (p) => {
      const v = map[p];
      return v === undefined ? undefined : typeof v === 'string' ? enc.encode(v) : v;
    },
  };
}
/** Cabeçalho MP3 (ID3) mínimo, só para o sniff reconhecer áudio. */
const MP3 = (n: number): Uint8Array => Uint8Array.from([0x49, 0x44, 0x33, 3, 0, 0, 0, 0, 0, 0, n]);
/** Assinatura PNG + um byte distinto (o sniff só olha a assinatura). */
const PNG = (n: number): Uint8Array => Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, n]);

describe('zonas de música', () => {
  const zones: MusicZone[] = [
    { from: 1, to: 6, track: 'Abertura', order: 0 },
    { from: 4, to: 9, track: 'Tensa', volume: 30, order: 1 },
    { from: 7, to: 7, track: null, order: 2 },
  ];

  it('zoneAt: o primeiro Case que contém o slide vence (faixas sobrepostas)', () => {
    expect(zoneAt(zones, 5)?.track).toBe('Abertura');
    expect(zoneAt(zones, 7)?.track).toBe('Tensa');
    expect(zoneAt(zones, 10)).toBeUndefined();
  });

  it('bgm EXPLÍCITO em todos os slides da zona; null no StopAll; ausente fora; batalha herda; game over; silêncio', () => {
    const ctx = fakeImportContext({ profile: PROFILE });
    const ep1 = [1, 2, 3, 7, 8, 9, 10, 11].map((i) => slide('ep1', i));
    (ep1[6] as Slide).tags = ['battle']; // 10 (fora das zonas): herda do 9
    (ep1[5] as Slide).bgm = { track: 'Chefe' }; // 9: marcador de faixa (cue) já gravado pelas regras
    (ep1[7] as Slide).tags = ['battle']; // 11: herda do 10
    const menu = [slide('menu', 1), slide('menu', 2)];
    const d = draft({ ep1, menu });
    const assets = new Map([
      ['Abertura', 'a'.repeat(16)],
      ['Tensa', 'b'.repeat(16)],
      ['Fim', 'c'.repeat(16)],
    ]);
    const stats = applyMusicZones(d, ctx, { zones: { ep1: zones }, resolveTrack: (n) => assets.get(n) });
    const bgm = (i: number) => d.sections[0]?.slides.find((s) => s.origin?.index === i)?.bgm;
    expect(bgm(1)).toEqual({ track: 'Abertura' });
    expect(bgm(2)).toEqual({ track: 'Fim' }); // game over
    expect(bgm(7)).toEqual({ track: 'Tensa' });
    expect(bgm(8)).toEqual({ track: 'Tensa' });
    expect(bgm(9)).toBeUndefined(); // faixa "Chefe" sem arquivo: removida (com aviso)
    expect(bgm(10)).toBeUndefined();
    expect(d.sections[1]?.slides.every((s) => s.bgm === null)).toBe(true);
    expect(stats.missingTracks).toEqual(['Chefe']);
    expect(ctx.warnings.list.map((w) => w.code)).toEqual(['media.external']);
    // Volumes relativos ao maior (30): faixa Tensa = 1; padrão 20 → 0,667.
    expect(d.project.tracks).toEqual([
      { id: 'Abertura', asset: 'a'.repeat(16), title: 'Abertura', volume: 0.667, origin: 'Data/Musicas/Abertura' },
      { id: 'Fim', asset: 'c'.repeat(16), title: 'Fim', volume: 0.667, origin: 'Data/Musicas/Fim' },
      { id: 'Tensa', asset: 'b'.repeat(16), title: 'Tensa', origin: 'Data/Musicas/Tensa' },
    ]);
  });

  it('volume por zona relativo ao da faixa; faixa sem repetição (noLoop)', () => {
    const ctx = fakeImportContext({ profile: PROFILE });
    const d = draft({ ep1: [slide('ep1', 1), slide('ep1', 3), slide('ep1', 5)] });
    const z: MusicZone[] = [
      { from: 1, to: 1, track: 'Uma', volume: 40, order: 0 },
      { from: 3, to: 5, track: 'Uma', order: 1 },
    ];
    applyMusicZones(d, ctx, { zones: { ep1: z }, resolveTrack: () => 'd'.repeat(16) });
    expect(d.sections[0]?.slides.map((s) => s.bgm)).toEqual([
      { track: 'Uma' },
      { track: 'Uma', volume: 0.5 },
      { track: 'Uma', volume: 0.5 },
    ]);
    expect(d.project.tracks[0]).toMatchObject({ id: 'Uma', loop: false });
    expect(d.project.tracks[0]?.volume).toBeUndefined();
  });
});

describe('tabelas .lab e valores iniciais', () => {
  const data = files({
    'Itens.lab': '﻿{"Espada": {"Poder": 3}}',
    'Rivais.lab': '{"Lobo": [10, 50, "Mordida", "Uivo"]}',
    'Loja.lab': '[["Espada", 100], ["Escudo", 80]]',
    'Default/Stats.lab': '﻿{"Dinheiro": 0, "Flag": true}',
    'Default/Inv.lab': '["Espada"]',
    'P1.lab': '6',
    'Estranho.lab': '{}',
    'Musicas/Abertura.mp3': MP3(1),
  });

  it('converte tabelas (campos, chave, BOM) e lê os iniciais de Default/', () => {
    const ctx = fakeImportContext({ profile: PROFILE });
    const lab = convertLabData(ctx, data);
    expect(lab.tables).toEqual([
      { id: 'itens', file: 'data/itens.json', origin: 'Data/Itens.lab' },
      { id: 'rivais', file: 'data/rivais.json', origin: 'Data/Rivais.lab' },
      { id: 'loja', file: 'data/loja.json', key: 'name', origin: 'Data/Loja.lab' },
    ]);
    expect(lab.data['rivais']).toEqual({ Lobo: { hp: 10, reward: 50, deck: ['Mordida', 'Uivo'] } });
    expect(lab.data['loja']).toEqual([
      { name: 'Espada', price: 100 },
      { name: 'Escudo', price: 80 },
    ]);
    expect(lab.hashes['itens']).toMatch(/^[0-9a-f]{16}$/);
    expect(lab.initials).toEqual({
      Dinheiro: { initial: 0, origin: 'Data/Default/Stats.lab#Dinheiro' },
      Flag: { initial: true, origin: 'Data/Default/Stats.lab#Flag' },
      deck: { initial: ['Espada'], origin: 'Data/Default/Inv.lab' },
    });
    expect(ctx.warnings.list.map((w) => `${w.code}:${w.message.slice(0, 18)}`)).toEqual([
      'data.ignored:Data/P1.lab: estad',
      'data.file:Data/Estranho.lab:',
    ]);
  });

  it('runLogicProjectPasses: variáveis do perfil + iniciais + tabelas + faixas do Data/Musicas; projeto íntegro', () => {
    const ctx = fakeImportContext({ profile: PROFILE });
    const ep1 = [slide('ep1', 1), slide('ep1', 2)];
    const d = draft({ ep1 });
    const r = runLogicProjectPasses(d, ctx, { files: [], data });
    expect(d.project.variables.map((v) => [v.name, v.initial])).toEqual([
      ['Dinheiro', 0],
      ['deck', ['Espada']],
      ['Flag', true],
    ]);
    expect(Object.keys(r.tables)).toEqual(['itens', 'rivais', 'loja']);
    expect(d.project.tables.map((t) => t.id)).toEqual(['itens', 'rivais', 'loja']);
    // Game over (slide 2) toca "Fim", que não existe em Musicas → removido com aviso.
    expect(d.sections[0]?.slides[1]?.bgm).toBeUndefined();
    expect(r.music.missingTracks).toEqual(['Fim']);
    d.project.assets = ctx.assets.entries();
    expect(validateProject(d.project).ok).toBe(true);
    expect(checkProjectIntegrity(d.project, d.sections).filter((i) => i.severity === 'error')).toEqual([]);
  });

  it('imagens por linha (alias do perfil para nome divergente), tabela de pasta e imagem ausente', () => {
    const profile: MacroRuleProfile = {
      ...PROFILE,
      params: {
        data: {
          tables: [
            { file: 'Itens.lab', id: 'itens', images: { dir: 'Itens' } },
            {
              file: 'Loja.lab',
              id: 'loja',
              fields: ['name', 'price'],
              key: 'name',
              images: { dir: 'Itens/', field: 'foto' },
            },
          ],
          variables: [],
          ignore: [],
          imageAliases: { Escudo: 'Escudo velho' },
          imageTables: [{ id: 'icones', dir: 'Icones', description: 'Ícones' }],
        },
      },
    };
    const ctx = fakeImportContext({ profile });
    const lab = convertLabData(
      ctx,
      files({
        'Itens.lab': '{"Espada": {"Poder": 3}, "Escudo": {"Poder": 1}, "Arco": {"Poder": 2}}',
        'Loja.lab': '[["Espada", 100], ["Escudo", 80]]',
        'Itens/espada.PNG': PNG(1),
        'Itens/Escudo velho.png': PNG(2),
        'Icones/Vento.png': PNG(3),
        'Icones/Pedra.jpg': PNG(4),
        'Icones/sub/Ignorado.png': PNG(5),
        'Icones/leia-me.txt': 'x',
      }),
    );
    const itens = lab.data['itens'] as Record<string, Record<string, unknown>>;
    expect(itens['Espada']?.['image']).toMatch(/^[0-9a-f]{16}$/);
    expect(itens['Escudo']?.['image']).toMatch(/^[0-9a-f]{16}$/);
    expect(itens['Arco']?.['image']).toBeUndefined();
    expect((lab.data['loja'] as Record<string, unknown>[])[1]).toEqual({
      name: 'Escudo',
      price: 80,
      foto: itens['Escudo']?.['image'],
    });
    // Mesmo arquivo nas duas tabelas = mesmo asset, registrado uma vez; origem relativa a Data/.
    expect(ctx.assets.get(itens['Espada']?.['image'] as string)).toMatchObject({
      kind: 'image',
      file: expect.stringMatching(/^assets\/[0-9a-f]{16}\.png$/),
      originalName: 'espada.PNG',
      origin: [{ file: 'Itens/espada.PNG' }],
    });
    expect(Object.keys(ctx.assets.entries())).toHaveLength(4);
    expect(lab.data['icones']).toEqual({
      Pedra: { image: expect.stringMatching(/^[0-9a-f]{16}$/) },
      Vento: { image: expect.stringMatching(/^[0-9a-f]{16}$/) },
    });
    expect(lab.tables.map((t) => [t.id, t.origin])).toEqual([
      ['itens', 'Data/Itens.lab'],
      ['loja', 'Data/Loja.lab'],
      ['icones', 'Data/Icones/'],
    ]);
    expect(lab.hashes['icones']).toMatch(/^[0-9a-f]{16}$/);
    expect(lab.images).toEqual({ linked: 6, aliased: ['itens:Escudo', 'loja:Escudo'], missing: ['itens:Arco'] });
    // Nome divergente resolvido pelo alias: aviso com código em CADA tabela (DIRECAO #15).
    const viaAlias = { row: 'Escudo', file: 'Itens/Escudo velho.png', via: 'alias', distance: 6 };
    expect(ctx.warnings.list.map((w) => [w.code, w.data])).toEqual([
      ['data.imageApprox', { table: 'itens', ...viaAlias }],
      ['image.missing', { table: 'itens', row: 'Arco' }],
      ['data.imageApprox', { table: 'loja', ...viaAlias }],
      // o registro REAL de assets (apoio de testes desde o fim da onda 1) avisa o PNG com extensão .jpg
      ['image.disguisedFormat', expect.objectContaining({ file: 'Icones/Pedra.jpg', real: 'png' })],
    ]);
  });

  it('images.approx: nome divergente acha o ÚNICO arquivo livre a até N edições (sem acento/maiúscula); empate ou longe → ausente', () => {
    const profile: MacroRuleProfile = {
      format: 'novelo-profile/1',
      id: 'p',
      title: 'P',
      macros: [],
      shapes: [],
      params: {
        data: {
          tables: [{ file: 'Itens.lab', id: 'itens', images: { dir: 'Itens', approx: 2 } }],
          variables: [],
          ignore: [],
        },
      },
    };
    const ctx = fakeImportContext({ profile });
    const lab = convertLabData(
      ctx,
      files({
        'Itens.lab':
          '{"Espada": {}, "Escudoo": {}, "Poção mágica": {}, "Arco": {}, "Lanca": {}, "Elmo": {}, "Xyz": {}}',
        'Itens/Espada.png': PNG(1), // exato: não entra na busca aproximada
        'Itens/Escudo.png': PNG(2), // 1 edição de "Escudoo"
        'Itens/pocao magica.png': PNG(3), // só acentos/maiúsculas
        'Itens/Arcos.png': PNG(4), // "Arco": 1 edição
        'Itens/Lanço.png': PNG(5), // "Lanca" está a 1 edição de "lanco"…
        'Itens/Lance.png': PNG(6), // …e de "lance": EMPATE → ausente (não chuta)
        'Itens/Elmos e mais.png': PNG(7), // longe demais
      }),
    );
    const itens = lab.data['itens'] as Record<string, Record<string, unknown>>;
    const origin = (n: string): string | undefined => ctx.assets.get(itens[n]?.['image'] as string)?.origin[0]?.file;
    expect(origin('Espada')).toBe('Itens/Espada.png');
    expect(origin('Escudoo')).toBe('Itens/Escudo.png');
    expect(origin('Poção mágica')).toBe('Itens/pocao magica.png');
    expect(origin('Arco')).toBe('Itens/Arcos.png');
    expect(itens['Lanca']?.['image']).toBeUndefined();
    expect(itens['Elmo']?.['image']).toBeUndefined();
    expect(lab.images.aliased).toEqual(['itens:Escudoo', 'itens:Poção mágica', 'itens:Arco']);
    expect(lab.images.missing).toEqual(['itens:Lanca', 'itens:Elmo', 'itens:Xyz']);
    // Cada aproximação vira aviso `data.imageApprox` (info) com a distância; nada só no log.
    const approx = ctx.warnings.list.filter((w) => w.code === 'data.imageApprox');
    expect(approx.map((w) => [w.severity, w.data])).toEqual([
      ['info', { table: 'itens', row: 'Escudoo', file: 'Itens/Escudo.png', via: 'approx', distance: 1 }],
      ['info', { table: 'itens', row: 'Poção mágica', file: 'Itens/pocao magica.png', via: 'approx', distance: 0 }],
      ['info', { table: 'itens', row: 'Arco', file: 'Itens/Arcos.png', via: 'approx', distance: 1 }],
    ]);
    expect(approx[0]?.message).toBe(
      'tabela itens: "Escudoo" usa a imagem Data/Itens/Escudo.png (nome aproximado, 1 edição(ões); DECISOES #10)',
    );
    expect(editDistance('kitten', 'sitting')).toBe(3);
    expect(editDistance('', 'abc')).toBe(3);
  });

  it('faixa encontrada em Data/Musicas vira asset de áudio + TrackDef', () => {
    const ctx = fakeImportContext({ profile: PROFILE });
    const d = draft({ ep1: [slide('ep1', 1)] });
    applyMusicZones(d, ctx, {
      zones: { ep1: [{ from: 1, to: 1, track: 'abertura', order: 0 }] },
      resolveTrack: (n) =>
        n === 'abertura' ? ctx.assets.add(MP3(2), { file: 'Musicas/Abertura.mp3' }, 'Abertura.mp3') : undefined,
    });
    const t = d.project.tracks[0];
    expect(t?.id).toBe('abertura');
    expect(ctx.assets.get(t?.asset as string)?.kind).toBe('audio');
  });
});

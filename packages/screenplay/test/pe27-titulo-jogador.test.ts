/**
 * PE27 (ROTEIRO v0.6): `roteiro.json > titulo` (a cena cujo 1º slide é o título desenhado, `Project.titleSlide`) e
 * `roteiro.json > jogador` (os campos de `PlayerSettings` sem efeito de história). Até a v0.5 as duas chaves davam
 * `roteiro.chave` e nada no projeto. Roteiro SINTÉTICO.
 */
import { DEFAULT_PLAYER_SETTINGS } from '@vnbobo/format';
import { describe, expect, it } from 'vitest';
import {
  compileScreenplay,
  type CompileResult,
  type ScreenplayConfig,
  type ScreenplayDiagnostic,
} from '../src/index.ts';
import { CONFIG_PLAYER_KEYS, playerSettingsOf } from '../src/screens-config.ts';
import { errorsOf, formatProblems, miniInput } from './support.ts';

const SCENES: Record<string, string> = {
  'um.vnr': '@cena um\n@fundo fundo_a\n> Um começa.\n',
  'capa.vnr':
    '@cena capa\n@fundo fundo_a\n@botao "Começar" em=50%,60%,30%,12% acao=novo_jogo como=comecar\n@clique botoes\n',
};
const config = (extra: Partial<ScreenplayConfig> = {}, capaTipo: 'launcher' | 'story' = 'launcher'): ScreenplayConfig =>
  ({
    capitulos: [
      { id: 'cap1', cenas: ['um.vnr'] },
      { id: 'telas', tipo: capaTipo, cenas: ['capa.vnr'] },
    ],
    ...extra,
  }) as ScreenplayConfig;
const compile = (extra: Partial<ScreenplayConfig> = {}, capaTipo: 'launcher' | 'story' = 'launcher'): CompileResult =>
  compileScreenplay(miniInput(SCENES, { aliases: ['fundo_a'], config: config(extra, capaTipo) }));
const codes = (r: CompileResult, code: string): ScreenplayDiagnostic[] => r.diagnostics.filter((d) => d.code === code);
const capaFirst = (r: CompileResult): string => r.sections.find((s) => s.chapter === 'telas')?.slides[0]?.id as string;

describe('PE27 — titulo e jogador no roteiro.json', () => {
  it('titulo → titleSlide = 1º slide da cena (launcher, sem aviso); jogador → PlayerSettings; formato válido', () => {
    const r = compile({
      titulo: 'capa',
      jogador: {
        idleHintMs: 1500,
        autoFitSpeech: true,
        saveSlots: 12,
        replayUntil: 'section',
        lastChapterEnd: 'title',
      },
    });
    expect(errorsOf(r)).toEqual([]);
    expect(formatProblems(r.project, r.sections)).toEqual([]);
    expect(r.project.titleSlide).toBe(capaFirst(r));
    expect(codes(r, 'roteiro.chave')).toEqual([]);
    expect(codes(r, 'roteiro.titulo')).toEqual([]);
    expect(r.project.player).toEqual({
      ...DEFAULT_PLAYER_SETTINGS,
      idleHintMs: 1500,
      autoFitSpeech: true,
      saveSlots: 12,
      replayUntil: 'section',
      lastChapterEnd: 'title',
    });
  });

  it('titulo fora de launcher: aviso roteiro.titulo e vale como escrito; cena desconhecida: aviso e sem titleSlide', () => {
    const s = compile({ titulo: 'capa' }, 'story');
    expect(codes(s, 'roteiro.titulo')).toHaveLength(1);
    expect(s.project.titleSlide).toBe(capaFirst(s));
    const u = compile({ titulo: 'nenhuma' });
    expect(codes(u, 'roteiro.titulo').map((d) => d.severity)).toEqual(['warning']);
    expect(u.project.titleSlide).toBeUndefined();
    expect(errorsOf(u)).toEqual([]);
    const bad = compile({ titulo: 3 as unknown as string });
    expect(codes(bad, 'roteiro.titulo')).toHaveLength(1);
    expect(bad.project.titleSlide).toBeUndefined();
  });

  it('jogador: chave fora da lista = roteiro.chave com "quis dizer"; valor inválido = aviso com a mensagem do validador', () => {
    const r = compile({
      jogador: { idleHintMS: 1500, saveSlots: 500, letterboxColor: 'azul', minBoxOpacity: 0.5, _nota: 'x' },
    });
    const chave = codes(r, 'roteiro.chave').map((d) => d.message);
    expect(chave).toEqual(['jogador.idleHintMS: chave desconhecida — quis dizer idleHintMs?']);
    const inval = codes(r, 'roteiro.jogador').map((d) => d.message);
    expect(inval).toHaveLength(2);
    expect(inval[0]).toMatch(/^jogador\.saveSlots: saveSlots: .+ — ignorado, fica o padrão$/);
    expect(inval[1]).toMatch(/^jogador\.letterboxColor: /);
    expect(r.project.player.saveSlots).toBe(DEFAULT_PLAYER_SETTINGS.saveSlots);
    expect(r.project.player.letterboxColor).toBe(DEFAULT_PLAYER_SETTINGS.letterboxColor);
    expect(r.project.player.minBoxOpacity).toBe(0.5);
    expect(formatProblems(r.project, r.sections)).toEqual([]);
    const notObj: ScreenplayDiagnostic[] = [];
    expect(playerSettingsOf([1], (d) => notObj.push(d))).toEqual({});
    expect(notObj.map((d) => d.code)).toEqual(['roteiro.jogador']);
    expect(CONFIG_PLAYER_KEYS).toContain('theme');
  });

  it('sem as chaves: sem titleSlide e o player padrão (os mesmos bytes de antes)', () => {
    const r = compile();
    expect(r.project.titleSlide).toBeUndefined();
    expect(r.project.player).toEqual(DEFAULT_PLAYER_SETTINGS);
    expect(JSON.stringify(compile({ jogador: {} }).project)).toBe(JSON.stringify(r.project));
  });
});

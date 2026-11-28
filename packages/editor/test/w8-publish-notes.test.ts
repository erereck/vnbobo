// @vitest-environment node
/**
 * W8 (arquiteto de plantão, Pedido 12 da trilha de ÁUDIO): as notas do áudio que o `vnbobo build` repete
 * (`@vnbobo/assets` `report.audio.notices` — música publicada sem o conversor, conversão que falhou) chegam ao
 * Publicar do editor em pt-BR sem jargão (ffmpeg, AAC), com a frase do guia ("Peso do site e música", §2.10).
 * As notas de entrada copiam o molde de `packages/assets/src/build.ts` (`buildMedia`).
 */
import { describe, expect, it } from 'vitest';
import { COVER_NOT_MADE_NOTE, userNotes } from '../dev/publish-route.ts';

describe('Publicar: notas do áudio para quem usa o editor', () => {
  it('sem o conversor (pacote portátil): frase do guia, com quantos arquivos e o peso', () => {
    const note =
      'áudio sem conversão — sem o conversor de áudio (pacote ffmpeg-static) nesta instalação — normal no pacote ' +
      'portátil: 3 arquivo(s) publicado(s) como está(ão), 12,3 MB (1 WAV) (o site funciona igual; só a música fica ' +
      'mais pesada)';
    const [out] = userNotes([note]);
    expect(out).toBe(
      'A música foi publicada sem compressão (3 arquivo(s), 12,3 MB): este computador não tem o conversor de áudio — ' +
        'normal no pacote portátil. O jogo funciona igual, só fica mais pesado para baixar (veja "Peso do site e ' +
        'música" no guia).',
    );
    expect(out).not.toMatch(/ffmpeg|AAC/);
  });

  it('o motivo vira uma frase simples: desligado, ausente ou não funcionou', () => {
    const of = (reason: string): string =>
      userNotes([`áudio sem conversão — ${reason}: 1 arquivo(s) publicado(s) como está(ão), 0,8 MB (1 WAV)`])[0] ?? '';
    expect(of('conversão de áudio desligada (VNBOBO_FFMPEG=off)')).toContain(
      'a compressão de música está desligada neste computador.',
    );
    expect(of('binário do ffmpeg não encontrado (env)')).toContain('este computador não tem o conversor de áudio');
    expect(of('o pacote ffmpeg-static não tem binário para este sistema')).toContain('não tem o conversor de áudio');
    expect(of('o ffmpeg (option) não respondeu à versão (código 9)')).toContain(
      'o conversor de áudio não funcionou neste computador.',
    );
    for (const r of ['desligada', 'binário', 'não respondeu']) expect(of(r)).toMatch(/^A música foi publicada/);
  });

  it('conversão que falhou: o original foi publicado (sem o motivo técnico)', () => {
    const note =
      'áudio: 2 conversão(ões) falhou(aram) e o original foi publicado: aaa0000000000005: ffmpeg terminou com ' +
      'código 1: <entrada>: Invalid data found when processing input; aaa0000000000006: a saída do ffmpeg não tem duração';
    expect(userNotes([note])).toEqual([
      '2 música(s) não puderam ser comprimidas e foram publicadas como estão: o jogo funciona igual, só fica mais ' +
        'pesado para baixar.',
    ]);
  });

  it('as outras notas continuam como antes (capa, og:image, notas de quem desenvolve somem)', () => {
    expect(
      userNotes([
        'relatório do projeto: …',
        'sem capa para a prévia de link',
        'áudio: 3 de 4 arquivo(s) em AAC 96 kbps (.m4a)', // nota do relatório de assets (não chega aqui, mas não quebra)
      ]),
    ).toEqual([
      'O link do jogo vai aparecer sem imagem (WhatsApp, Discord): escolha uma capa em Jogo › Tela de Título.',
      'áudio: 3 de 4 arquivo(s) em AAC 96 kbps (.m4a)',
    ]);
  });

  it('capa em Project.cover sem imagem que sirva: a nota diz a causa (o conteúdo), não culpa o computador — W15', () => {
    const [out] = userNotes(['sem capa para a prévia de link: nenhuma imagem com conteúdo'], { coverChosen: true });
    expect(out).toBe(COVER_NOT_MADE_NOTE);
    expect(out).not.toMatch(/escolha uma capa|neste computador/);
    expect(out).toMatch(/o slide da capa não tem imagem[\s\S]*Escolha outro slide ou imagem em Jogo › Tela de Título/);
  });

  it('og:image relativa: a nota manda publicar por um destino — sem o PUBLICAR.md nem terminal (W15)', () => {
    const [out] = userNotes(['og:image RELATIVA (sem o endereço do site)']);
    expect(out).toMatch(/Jogo › Publicar ▾ › GitHub Pages, Cloudflare ou Vercel/);
    expect(out).not.toMatch(/PUBLICAR\.md|--site-url|npm/);
  });
});

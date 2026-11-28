/**
 * I1 (F7): o gerador de `.pptx` SINTÉTICO (`test/gen/pptx.ts`) — determinístico, e o que ele gera importa num
 * projeto VÁLIDO com o que se pediu: slides, imagens (únicas + uma compartilhada, deduplicada), áudio embutido,
 * hyperlinks (próximo, salto, URL), macro resolvida pelo perfil sintético, transição, animação, seções, oculto
 * alcançável/rascunho e a tabela de imagens da pasta de dados sintética.
 */
import { readImageHeader } from '@vnbobo/assets/sniff';
import { collectAssetIds, forEachAction, forEachObject, validateProject, type Slide } from '@vnbobo/format';
import { unzipSync } from 'fflate';
import { describe, expect, it } from 'vitest';
import { bufferByteSource, importProject as importCore, memoryDataDir } from '../src/core.ts';
import { NODE_DIGEST } from '../src/index.ts';
import { generateDataDir, generatePptx, pngImage, seededRng, syntheticProfile, wavAudio } from './gen/pptx.ts';

const NOW = (): Date => new Date('2026-10-17T00:00:00Z');

describe('gerador de .pptx sintético', () => {
  it('é determinístico pela semente', () => {
    const a = generatePptx({ slides: 10, seed: 3 });
    const b = generatePptx({ slides: 10, seed: 3 });
    const c = generatePptx({ slides: 10, seed: 4 });
    expect(Buffer.from(a.bytes).equals(Buffer.from(b.bytes))).toBe(true);
    expect(Buffer.from(a.bytes).equals(Buffer.from(c.bytes))).toBe(false);
    const parts = Object.keys(unzipSync(a.bytes));
    expect(parts).toContain('ppt/presentation.xml');
    expect(parts.filter((p) => /^ppt\/slides\/slide\d+\.xml$/.test(p))).toHaveLength(10);
  });

  it('mídia gerada é válida (PNG com cabeçalho lido pelo leitor do build; WAV reconhecido)', () => {
    const png = pngImage(20, 10, seededRng(1));
    expect(readImageHeader(png)).toMatchObject({ w: 20, h: 10 });
    const wav = wavAudio(100, seededRng(1));
    expect(new TextDecoder().decode(wav.subarray(0, 4))).toBe('RIFF');
    expect(wav.length).toBe(144);
  });

  it(
    'importa num projeto válido com o que foi gerado (+ pasta de dados e perfil sintéticos)',
    { timeout: 60_000 },
    async () => {
      const n = 20;
      const gen = generatePptx({
        slides: n,
        seed: 11,
        imageEvery: 1,
        audioEvery: 5,
        macroEvery: 3,
        urlEvery: 4,
        hidden: [7],
      });
      const r = await importCore({
        projectId: 'sintetico',
        title: 'Sintético',
        profile: syntheticProfile(),
        sources: [{ chapter: 'c1', title: 'Capítulo 1', name: 'jogo.pptx', bytes: bufferByteSource(gen.bytes) }],
        dataDir: memoryDataDir('Data', generateDataDir(11)),
        digest: NODE_DIGEST,
        now: NOW,
      });
      expect(validateProject(r.project).ok).toBe(true);
      const slides: Slide[] = r.sections.flatMap((s) => s.slides);
      // o oculto 7 é rascunho (nada salta para ele) e sai, com aviso
      expect(slides).toHaveLength(n - 1);
      expect(r.report.warnings.some((w) => w.code === 'privacy.draftDropped')).toBe(true);
      expect(r.project.chapters[0]?.sections.map((s) => s.title)).toEqual(['Parte 1', 'Parte 2']);
      // imagens únicas (19 dos slides que ficaram) + compartilhada (1, deduplicada) + áudio (4) + ícone do áudio (1)
      // + 6 ícones da pasta de dados
      const kinds = Object.values(r.project.assets).reduce<Record<string, number>>(
        (m, a) => ((m[a.kind] = (m[a.kind] ?? 0) + 1), m),
        {},
      );
      expect(kinds['audio']).toBe(4);
      expect(kinds['image']).toBe(19 + 1 + 1 + 6);
      // a compartilhada é UM asset (mesma parte) citado pelos 19 slides
      const sharedId = Object.entries(r.project.assets).find(([, a]) => a.w === 32 && a.h === 32)?.[0] as string;
      expect(slides.filter((s) => collectAssetIds(s).has(sharedId))).toHaveLength(n - 1);
      // ações: próximo, salto para o 1º, URL e a macro do perfil
      const actions = new Set<string>();
      for (const s of slides) forEachAction(s, (a) => actions.add(a.do));
      expect([...actions]).toEqual(expect.arrayContaining(['next', 'goto', 'url']));
      expect(r.report.macros.find((m) => m.macro === 'Avancar')?.resolved).toBeGreaterThan(0);
      // transição e animação em todos os slides
      expect(slides.every((s) => s.transition?.type === 'fade')).toBe(true);
      expect(slides.every((s) => (s.timeline?.main.length ?? 0) > 0)).toBe(true);
      let media = 0;
      for (const s of slides) forEachObject(s.objects, (o) => void (o.kind === 'media' && media++));
      expect(media).toBe(4);
      // tabela de imagens da pasta de dados
      expect(r.project.tables.map((t) => t.id)).toEqual(['icones']);
      expect(Object.keys((r.data?.['data/icones.json'] ?? {}) as object)).toHaveLength(6);
    },
  );
});

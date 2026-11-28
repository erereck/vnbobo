/**
 * Depois da F8 — pedidos PE47–PE50 do jogo de teste (`docs/CONTRATO_MUDANCAS.md`, "Pedidos da adoção do itch.io
 * (PE47–PE50)"): o campo OPCIONAL `MediaPackInfo.sections` (PE49 — as seções que usam o pacote), a regra cruzada dele em
 * `mediaPackIssues` e o atalho `mediaPacksForSections`. Compatibilidade: sem o campo, tudo igual ao PE43. Tudo SINTÉTICO.
 */
import { describe, expect, it } from 'vitest';
import {
  MEDIA_PACK_DIR,
  mediaPackIssues,
  mediaPacksForSections,
  validateBuildManifest,
  type BuildManifest,
} from '../src/index.ts';

const SHA = 'b'.repeat(64);
const P1 = `${MEDIA_PACK_DIR}1.11111111.bin`;
const P2 = `${MEDIA_PACK_DIR}2.22222222.bin`;

function packed(): BuildManifest {
  return {
    format: 'novelo-build/1',
    projectId: 'demo',
    builtAt: '2026-10-31T00:00:00.000Z',
    engineVersion: '0.0.0',
    images: {
      '0123456789abcdef': {
        file: 'media/0123456789abcdef.webp',
        mime: 'image/webp',
        bytes: 10,
        pack: { file: P1, offset: 0 },
      },
      '1123456789abcdef': {
        file: 'media/1123456789abcdef.webp',
        mime: 'image/webp',
        bytes: 20,
        pack: { file: P2, offset: 0 },
      },
    },
    media: {},
    fontsCss: 'fonts/fonts.css',
    sections: { 'cap1/a': ['chapters/cap1/a.0.12345678.json'], 'cap2/a': ['chapters/cap2/a.0.12345678.json'] },
    chunkSlides: 50,
    tables: {},
    totalBytes: 30,
    packs: { [P1]: { bytes: 10, sha256: SHA, sections: ['cap1/a'] }, [P2]: { bytes: 20, sha256: SHA } },
  };
}

describe('PE49 — MediaPackInfo.sections (opcional)', () => {
  it('com e sem o índice: valida sem aviso e as regras cruzadas não reclamam', () => {
    const m = packed();
    const v = validateBuildManifest(m);
    expect(v.ok).toBe(true);
    expect(v.warnings).toEqual([]);
    expect(mediaPackIssues(m)).toEqual([]);
  });

  it('negativo: seção vazia na lista recusada pelo validador; seção fora do manifesto ou repetida = regra cruzada', () => {
    const bad = packed();
    (bad.packs as Record<string, { sections?: string[] }>)[P1]!.sections = [''];
    expect(validateBuildManifest(bad).ok).toBe(false);
    const cross = packed();
    (cross.packs as Record<string, { sections?: string[] }>)[P1]!.sections = ['cap1/a', 'cap9/z', 'cap1/a'];
    const issues = mediaPackIssues(cross);
    expect(issues.some((i) => i.includes('cap9/z') && i.includes('não está em sections'))).toBe(true);
    expect(issues.some((i) => i.includes('cap1/a') && i.includes('duas vezes'))).toBe(true);
  });

  it('mediaPacksForSections: só os pacotes com índice que cita a seção; sem packs = vazio', () => {
    const m = packed();
    expect(mediaPacksForSections(m, ['cap1/a'])).toEqual([P1]);
    expect(mediaPacksForSections(m, ['cap2/a'])).toEqual([]);
    expect(mediaPacksForSections({}, ['cap1/a'])).toEqual([]);
  });
});

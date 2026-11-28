/**
 * Depois da F8 — pedidos PE43–PE46 do jogo de teste (`docs/CONTRATO_MUDANCAS.md`, "Pedidos da validação D7
 * (PE43–PE46)"): os campos OPCIONAIS do formato para os pacotes de mídia (PE43) — `BuiltFile.pack`,
 * `BuildManifest.packs` — e as regras puras `builtFileFetchPath`/`mediaPackIssues`. Positivo, negativo do validador e a
 * compatibilidade (sem os campos = igual a hoje). Tudo SINTÉTICO.
 */
import { describe, expect, it } from 'vitest';
import {
  builtFileFetchPath,
  MEDIA_PACK_DIR,
  mediaPackIssues,
  validateBuildManifest,
  type BuildManifest,
} from '../src/index.ts';

const SHA = 'a'.repeat(64);

function manifest(): BuildManifest {
  return {
    format: 'novelo-build/1',
    projectId: 'demo',
    builtAt: '2026-10-31T00:00:00.000Z',
    engineVersion: '0.0.0',
    images: {
      '0123456789abcdef': { file: 'media/0123456789abcdef.11111111.webp', mime: 'image/webp', bytes: 10, w: 4, h: 4 },
      '0123456789abcdef|g': { file: 'media/0123456789abcdef.22222222.webp', mime: 'image/webp', bytes: 20, w: 4, h: 4 },
    },
    media: { fedcba9876543210: { file: 'media/fedcba9876543210.mp3', mime: 'audio/mpeg', bytes: 99 } },
    fontsCss: 'fonts/fonts.css',
    sections: { 'demo/main': ['chapters/demo/main.0.12345678.json'] },
    chunkSlides: 50,
    tables: {},
    totalBytes: 129,
    thumbs: { '0123456789abcdef': { file: 'media/0123456789abcdef.t.webp', mime: 'image/webp', bytes: 5 } },
  };
}

/** O mesmo manifesto com as imagens e a miniatura num pacote só (10 + 20 + 5 bytes). */
function packed(): BuildManifest {
  const m = manifest();
  const pack = `${MEDIA_PACK_DIR}0.abcdef12.bin`;
  const a = m.images['0123456789abcdef'];
  const b = m.images['0123456789abcdef|g'];
  const t = m.thumbs?.['0123456789abcdef'];
  if (!a || !b || !t) throw new Error('fixture');
  a.pack = { file: pack, offset: 0 };
  b.pack = { file: pack, offset: 10 };
  t.pack = { file: pack, offset: 30 };
  m.packs = { [pack]: { bytes: 35, sha256: SHA } };
  return m;
}

describe('PE43 — pacotes de mídia no BuildManifest', () => {
  it('sem os campos: valida e nenhuma regra cruzada reclama (igual a hoje)', () => {
    const m = manifest();
    expect(validateBuildManifest(m).ok).toBe(true);
    expect(mediaPackIssues(m)).toEqual([]);
    expect(builtFileFetchPath(m.images['0123456789abcdef'] as never)).toBe('media/0123456789abcdef.11111111.webp');
  });

  it('com pacote: valida, regras ok, e o caminho de rede é o do pacote', () => {
    const m = packed();
    const r = validateBuildManifest(m);
    expect(r.ok ? [] : r.errors.map((e) => e.message)).toEqual([]);
    expect(mediaPackIssues(m)).toEqual([]);
    expect(builtFileFetchPath(m.images['0123456789abcdef|g'] as never)).toBe('media/packs/0.abcdef12.bin');
    expect(builtFileFetchPath(m.media['fedcba9876543210'] as never)).toBe('media/fedcba9876543210.mp3');
  });

  it('validador: offset negativo/fracionário, sha256 inválido e caminho absoluto = erro', () => {
    const m = packed();
    (m.images['0123456789abcdef'] as { pack: { offset: number } }).pack.offset = -1;
    expect(validateBuildManifest(m).ok).toBe(false);
    const n = packed();
    (n.packs as Record<string, { sha256: string }>)[`${MEDIA_PACK_DIR}0.abcdef12.bin`] = { sha256: 'x' } as never;
    expect(validateBuildManifest(n).ok).toBe(false);
    const o = packed();
    (o.images['0123456789abcdef'] as { pack: { file: string } }).pack.file = '/abs.bin';
    expect(validateBuildManifest(o).ok).toBe(false);
  });

  it('regras cruzadas: pacote ausente, passa do fim, sobreposição, soma errada, pacote sem arquivo', () => {
    const missing = packed();
    (missing.images['0123456789abcdef'] as { pack: { file: string } }).pack.file = 'media/packs/x.bin';
    expect(mediaPackIssues(missing).join('\n')).toMatch(/não está em packs/);
    const over = packed();
    (over.thumbs?.['0123456789abcdef'] as { pack: { offset: number } }).pack.offset = 31;
    expect(mediaPackIssues(over).join('\n')).toMatch(/passa do fim/);
    const overlap = packed();
    (overlap.images['0123456789abcdef|g'] as { pack: { offset: number } }).pack.offset = 5;
    expect(mediaPackIssues(overlap).join('\n')).toMatch(/sobrepõe|somam/);
    const sum = packed();
    (sum.packs as Record<string, { bytes: number }>)[`${MEDIA_PACK_DIR}0.abcdef12.bin`] = {
      bytes: 40,
      sha256: SHA,
    } as never;
    expect(mediaPackIssues(sum).join('\n')).toMatch(/somam 35 bytes/);
    const orphan = packed();
    (orphan.packs as Record<string, unknown>)['media/packs/9.bin'] = { bytes: 0, sha256: SHA };
    expect(mediaPackIssues(orphan).join('\n')).toMatch(/nenhum arquivo mora/);
  });

  it('duas chaves de variante → o MESMO arquivo lógico no mesmo lugar: aceito (não conta duas vezes)', () => {
    const m = packed();
    const g = m.images['0123456789abcdef|g'];
    if (!g) throw new Error('fixture');
    m.images['0123456789abcdef|alias'] = { ...g };
    expect(mediaPackIssues(m)).toEqual([]);
  });
});

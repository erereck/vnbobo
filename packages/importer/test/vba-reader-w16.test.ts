/**
 * W16 (D 2 — pedido 7 da I2): sem o leitor de CFB no AMBIENTE (o `cfb` empacotado vazio — o caso do Worker `iife` do
 * editor achado pela I2), a importação de um arquivo COM VBA para com `VbaReaderMissingError` e uma mensagem que diz
 * que o problema é do VNbobo — nunca mais um aviso `vba.parse` por arquivo ("não é um arquivo CFB") e um projeto sem
 * macros nem músicas. Arquivo SEM VBA importa normalmente. O `cfb` é trocado por `{}` só neste arquivo de teste.
 */
import { unzipSync, zipSync } from 'fflate';
import { describe, expect, it, vi } from 'vitest';
import { bufferByteSource, importProject as importCore } from '../src/core.ts';
import { assertCfbReader, readVbaProject, VbaFormatError, VbaReaderMissingError } from '../src/vba/vba.ts';
import { generatePptx, syntheticProfile } from './gen/pptx.ts';

vi.mock('cfb', () => ({ default: {} }));

const GEN = generatePptx({ slides: 4, seed: 7 });

/** O `.pptx` sintético com um `ppt/vbaProject.bin` dentro (bytes quaisquer: sem leitor, nem chega a ser lido). */
function withVbaPart(pptx: Uint8Array): Uint8Array {
  const files = unzipSync(pptx);
  files['ppt/vbaProject.bin'] = new Uint8Array(512).fill(7);
  return zipSync(files, { level: 6, mtime: new Date('2026-10-22T00:00:00Z') });
}

const run = (bytes: Uint8Array) =>
  importCore({
    projectId: 'vba',
    title: 'VBA',
    profile: syntheticProfile(),
    now: () => new Date('2026-10-22T00:00:00Z'),
    sources: [{ chapter: 'c1', name: 'vba.pptm', bytes: bufferByteSource(bytes) }],
  });

describe('W16 — leitor de CFB ausente: falha ALTO', () => {
  it('assertCfbReader: sem `parse` lança VbaReaderMissingError; com `parse`, passa', async () => {
    expect(() => assertCfbReader({})).toThrow(VbaReaderMissingError);
    expect(() => assertCfbReader(undefined)).toThrow(VbaReaderMissingError);
    expect(() => assertCfbReader({ parse: () => ({}) })).not.toThrow();
    const real = (await vi.importActual<{ default: unknown }>('cfb')).default;
    expect(() => assertCfbReader(real)).not.toThrow();
  });

  it('readVbaProject sem o leitor: VbaReaderMissingError (não VbaFormatError)', () => {
    let err: unknown;
    try {
      readVbaProject(new Uint8Array(64));
    } catch (e) {
      err = e;
    }
    expect(err).toBeInstanceOf(VbaReaderMissingError);
    expect(err).not.toBeInstanceOf(VbaFormatError);
    expect((err as Error).message).toMatch(/problema do VNbobo/);
  });

  it('arquivo COM VBA: a importação PARA com a mensagem do ambiente', { timeout: 60_000 }, async () => {
    await expect(run(withVbaPart(GEN.bytes))).rejects.toThrow(VbaReaderMissingError);
    await expect(run(withVbaPart(GEN.bytes))).rejects.toThrow(/leitor do VBA \(cfb\) não foi carregado/);
  });

  it('arquivo SEM VBA importa normalmente (o leitor nem é pedido)', { timeout: 60_000 }, async () => {
    const r = await run(GEN.bytes);
    expect(r.sections.flatMap((s) => s.slides)).toHaveLength(4);
    expect(r.report.warnings.some((w) => w.code === 'vba.parse')).toBe(false);
  });
});

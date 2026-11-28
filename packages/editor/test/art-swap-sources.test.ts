// @vitest-environment node
/**
 * A1 — de onde vêm as candidatas (`src/art-swap/sources.ts`): uma PASTA de imagens (lista do `<input
 * webkitdirectory>` ou um handle percorrido SÓ PARA LEITURA) e um `.pptx` lido pelo leitor de ZIP do NÚCLEO DO
 * IMPORTADOR (o `ZipReader` da I1, de verdade, sobre um `Blob`, pelo MESMO módulo do navegador — `zip-core.ts`).
 * Pacote SINTÉTICO gerado aqui (fflate); nada dos jogos.
 */
import { strToU8 } from 'fflate';
import { bufferByteSource, resolvePartTarget, ZipReader } from '@vnbobo/importer';
import { describe, expect, it } from 'vitest';
import { svgSize } from '../src/art-swap/analyze.ts';
import { ART_SWAP } from '../src/art-swap/config.ts';
import {
  folderCandidates,
  isPresentationName,
  parseRels,
  pptxCandidates,
  resolveTarget,
  svgBlipPairs,
  walkImageFolder,
  type DirectoryHandleLike,
  type FileHandleLike,
} from '../src/art-swap/sources.ts';
import { openZip } from '../src/art-swap/zip-core.ts';
import { syntheticPptx } from './art-swap-support.ts';

const bytesOf = (n: number, fill = 7): Uint8Array => new Uint8Array(n).fill(fill);
const svgText = (w: number, h: number): Uint8Array =>
  strToU8(
    `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}"><rect width="${w}" height="${h}"/></svg>`,
  );

describe('pptx: o ZipReader do núcleo do importador (I1) sobre um Blob, só leitura', () => {
  const pkg = syntheticPptx({
    'image1.png': bytesOf(10),
    'image2.svg': svgText(80, 40),
    'image3.jpeg': bytesOf(11),
    'image4.svg': svgText(10, 10),
    'image5.emf': bytesOf(12),
    'image6.png': bytesOf(13),
    'hdphoto1.wdp': bytesOf(14),
  });
  it('raster + SVG juntos pelas relações do slide; SVG solto vira candidata vetorial; EMF/WDP ficam fora', async () => {
    const zip = await openZip(new Blob([pkg as Uint8Array<ArrayBuffer>]));
    const origin = await pptxCandidates('Artes.pptx', zip);
    expect(origin.kind).toBe('pptx');
    expect(
      origin.candidates.map((c) => ({ key: c.key, raster: c.raster?.path ?? null, svg: c.svg?.path ?? null })),
    ).toEqual([
      { key: 'ppt/media/image1.png', raster: 'ppt/media/image1.png', svg: 'ppt/media/image2.svg' },
      { key: 'ppt/media/image3.jpeg', raster: 'ppt/media/image3.jpeg', svg: null },
      { key: 'ppt/media/image4.svg', raster: null, svg: 'ppt/media/image4.svg' },
      // rId9 não existe nas relações: a raster fica sozinha
      { key: 'ppt/media/image6.png', raster: 'ppt/media/image6.png', svg: null },
    ]);
    expect(origin.skipped).toEqual([
      { path: 'ppt/media/hdphoto1.wdp', reason: 'type' },
      { path: 'ppt/media/image5.emf', reason: 'type' },
    ]);
    // os bytes vêm do pacote (descomprimidos), na hora da leitura
    expect([...(await (origin.candidates[0]?.raster?.read() as Promise<Uint8Array>))]).toEqual([...bytesOf(10)]);
    expect(svgSize(new TextDecoder().decode(await origin.candidates[0]?.svg?.read()))).toEqual({ w: 80, h: 40 });
    await origin.close();
  });

  it('o mesmo pelo buffer (bufferByteSource) — e um pacote quebrado recusa ao abrir', async () => {
    const origin = await pptxCandidates('x.pptm', await ZipReader.open(bufferByteSource(pkg)));
    expect(origin.candidates).toHaveLength(4);
    await expect(ZipReader.open(bufferByteSource(strToU8('não é um zip')))).rejects.toThrow();
  });

  it('peças: relações (relativas, absolutas, externas fora) e os pares <a:blip> × svgBlip', () => {
    expect(resolveTarget('ppt/slides/slide1.xml', '../media/a.png')).toBe('ppt/media/a.png');
    expect(resolveTarget('ppt/slides/slide1.xml', '/ppt/media/b.png')).toBe('ppt/media/b.png');
    expect(resolveTarget('ppt/slideLayouts/l1.xml', './../media/c&amp;d.png')).toBe('ppt/media/c&amp;d.png');
    // a MESMA regra do importador (cópia de 10 linhas para o bundle principal não levar o leitor de ZIP — CONTRACT)
    for (const [from, to] of [
      ['ppt/slides/slide1.xml', '../media/a.png'],
      ['ppt/slides/slide1.xml', '/ppt/media/b.png'],
      ['ppt/slideMasters/m.xml', './../../ppt/media//x.svg'],
      ['ppt/slides/slide1.xml', '../../../fora.png'],
    ] as const) {
      expect(resolveTarget(from, to)).toBe(resolvePartTarget(from, to));
    }
    const rels = parseRels(
      'ppt/slides/slide1.xml',
      '<Relationships><Relationship Id="r1" Target="../media/c&amp;d.png"/><Relationship Id="r2" TargetMode="External" Target="http://x"/></Relationships>',
    );
    expect([...rels]).toEqual([['r1', 'ppt/media/c&d.png']]);
    expect(svgBlipPairs('<a:blip r:embed="A"/><x:blip r:embed="B"><y:svgBlip r:embed="C"/></x:blip>')).toEqual([
      ['B', 'C'],
    ]);
    expect(isPresentationName('Artes.PPTM')).toBe(true);
    expect(isPresentationName('foto.png')).toBe(false);
  });
});

describe('pasta: lista de arquivos e handle percorrido SÓ PARA LEITURA', () => {
  const file = (n: number) => ({ size: n, arrayBuffer: async () => new Uint8Array(n).fill(1).buffer });

  it('raster + SVG do mesmo nome viram uma candidata; outros tipos, vazios e grandes ficam fora', () => {
    const origin = folderCandidates('Artes', [
      { path: 'fundos/castelo.png', file: file(10) },
      { path: 'fundos/castelo.svg', file: file(20) },
      { path: 'fundos/Floresta.JPG', file: file(30) },
      { path: 'logo.svg', file: file(5) },
      { path: 'leia-me.txt', file: file(5) },
      { path: 'vazio.png', file: file(0) },
      { path: 'enorme.png', file: file(ART_SWAP.maxFileBytes + 1) },
    ]);
    expect(origin.candidates.map((c) => [c.key, c.raster?.path ?? null, c.svg?.path ?? null])).toEqual([
      ['fundos/castelo.png', 'fundos/castelo.png', 'fundos/castelo.svg'],
      ['fundos/Floresta.JPG', 'fundos/Floresta.JPG', null],
      ['logo.svg', null, 'logo.svg'],
    ]);
    expect(origin.skipped).toEqual([
      { path: 'enorme.png', reason: 'size' },
      { path: 'leia-me.txt', reason: 'type' },
      { path: 'vazio.png', reason: 'size' },
    ]);
  });

  it('o handle só é LISTADO e lido (`values`/`getFile`): qualquer outra chamada (escrita, permissão) quebraria o teste', async () => {
    const calls: string[] = [];
    /** Handle que só tem o permitido: tocar em qualquer outra propriedade lança. */
    const strict = <T extends object>(name: string, allowed: T): T =>
      new Proxy(allowed, {
        get(target, prop) {
          if (typeof prop === 'string' && !(prop in target) && prop !== 'then') {
            throw new Error(`a troca de artes tocou em ${name}.${prop}`);
          }
          return Reflect.get(target, prop) as unknown;
        },
      });
    const fh = (name: string, size: number): FileHandleLike =>
      strict(name, {
        kind: 'file' as const,
        name,
        getFile: async () => {
          calls.push(`getFile ${name}`);
          return file(size);
        },
      });
    const dh = (name: string, items: (FileHandleLike | DirectoryHandleLike)[]): DirectoryHandleLike =>
      strict(name, {
        kind: 'directory' as const,
        name,
        values: async function* () {
          calls.push(`values ${name}`);
          yield* items;
        },
      });
    const root = dh('Artes', [fh('a.png', 4), fh('notas.txt', 3), dh('sub', [fh('b.svg', 2), fh('b.png', 6)])]);
    const walked = await walkImageFolder(root);
    expect(walked.truncated).toBe(false);
    expect(walked.files.map((f) => f.path)).toEqual(['a.png', 'sub/b.svg', 'sub/b.png']);
    // o .txt nem é aberto
    expect(calls).toEqual(['values Artes', 'getFile a.png', 'values sub', 'getFile b.svg', 'getFile b.png']);
    const origin = folderCandidates('Artes', walked.files, walked.truncated);
    expect(origin.candidates.map((c) => c.key)).toEqual(['a.png', 'sub/b.png']);
  });

  it('pasta enorme: para no limite (escolher "Documentos" por engano não lê o disco inteiro)', async () => {
    let opened = 0;
    const many: FileHandleLike[] = Array.from({ length: ART_SWAP.maxFolderFiles + 50 }, (_, i) => ({
      kind: 'file',
      name: `f${i}.png`,
      getFile: async () => {
        opened++;
        return file(1);
      },
    }));
    const walked = await walkImageFolder({
      kind: 'directory',
      name: 'Documentos',
      values: async function* () {
        yield* many;
      },
    });
    expect(walked.truncated).toBe(true);
    expect(opened).toBe(ART_SWAP.maxFolderFiles);
    expect(folderCandidates('Documentos', walked.files, true).skipped).toEqual([{ path: '…', reason: 'limit' }]);
  });

  it('cancelar no meio da pasta para (AbortSignal)', async () => {
    const ctl = new AbortController();
    const items: FileHandleLike[] = Array.from({ length: 10 }, (_, i) => ({
      kind: 'file',
      name: `f${i}.png`,
      getFile: async () => {
        if (i === 3) ctl.abort();
        return file(1);
      },
    }));
    await expect(
      walkImageFolder(
        {
          kind: 'directory',
          name: 'x',
          values: async function* () {
            yield* items;
          },
        },
        ctl.signal,
      ),
    ).rejects.toThrow();
  });
});

// @vitest-environment node
/**
 * A1 — a conferência de SEGURANÇA dos SVG candidatos (`src/art-swap/svg-safety.ts`): o SVG de uma pasta qualquer vira
 * arquivo do projeto, servido na origem do editor — o que tiver script, evento, `foreignObject` ou que busque fora é
 * RECUSADO (a raster que veio junto continua; só o SVG fica de fora). Os SVG do jeito que o PowerPoint grava (formas,
 * recortes, imagem embutida `data:image/png`) e as artes sintéticas passam. A análise tira o SVG recusado e o plano é a
 * segunda trava. SVGs SINTÉTICOS.
 */
import { describe, expect, it } from 'vitest';
import { analyzeArtSwap } from '../src/art-swap/analyze.ts';
import { mediaEntry } from '../src/art-swap/apply.ts';
import { folderCandidates } from '../src/art-swap/sources.ts';
import { svgUnsafeReason } from '../src/art-swap/svg-safety.ts';
import {
  artPng,
  artSvg,
  assetIdOf,
  derive,
  imageObject,
  imageProject,
  projectImage,
  sharpDecode,
  slideWith,
} from './art-swap-support.ts';

const enc = (s: string): Uint8Array => new TextEncoder().encode(s);
const SVG = (inner: string, attrs = ''): string =>
  `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" width="100" height="100"${attrs}>${inner}</svg>`;
const PNG_1PX = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==';

describe('o que PASSA', () => {
  it.each([
    ['arte sintética (degradê por url(#g))', artSvg(7, 300, 200)],
    [
      'como o PowerPoint grava: recorte, imagem embutida PNG, <use> local',
      `<?xml version="1.0" encoding="UTF-8" standalone="no"?>${SVG(
        `<defs><clipPath id="clip0"><rect x="0" y="0" width="100" height="100"/></clipPath><image width="10" height="10" xlink:href="data:image/png;base64,${PNG_1PX}" preserveAspectRatio="none" id="img1"></image></defs><g clip-path="url(#clip0)"><use xlink:href="#img1" transform="scale(10)"/></g>`,
        ' overflow="hidden"',
      )}`,
    ],
    ['estilo interno sem nada de fora', SVG('<style>.a{fill:url(#g)}</style><rect class="a" width="9" height="9"/>')],
    ['href moderno local', SVG('<use href="#x"/><rect id="x" width="1" height="1"/>')],
    ['texto com "one" (não é atributo de evento)', SVG('<text x="1" y="9">done = one</text>')],
  ])('%s', (_label, svg) => {
    expect(svgUnsafeReason(enc(svg))).toBeNull();
  });
});

describe('o que é RECUSADO (e por quê)', () => {
  it.each([
    ['script', SVG('<script>alert(1)</script>'), /<script>/],
    [
      'script com prefixo e maiúsculas',
      SVG('<svg:SCRIPT xmlns:svg="http://www.w3.org/2000/svg">x</svg:SCRIPT>'),
      /<script>/,
    ],
    [
      'foreignObject',
      SVG('<foreignObject><div xmlns="http://www.w3.org/1999/xhtml">x</div></foreignObject>'),
      /foreignobject/,
    ],
    ['iframe / embed / object', SVG('<iframe src="x"/>'), /iframe/],
    ['atributo de evento', SVG('<rect width="9" height="9" onclick="alert(1)"/>'), /evento/],
    ['onload no próprio <svg>', SVG('<rect/>', ' onload="x()"'), /evento/],
    ['link para fora (href)', SVG('<image href="https://exemplo.invalido/a.png" width="9" height="9"/>'), /fora/],
    ['link para fora (xlink, caminho relativo)', SVG('<image xlink:href="../segredo.png"/>'), /fora/],
    ['javascript:', SVG('<a xlink:href="javascript:alert(1)"><rect/></a>'), /javascript/],
    ['entidade disfarçando o endereço', SVG('<a href="&#106;avascript:alert(1)"><rect/></a>'), /fora/],
    [
      'SVG embutido em data: (só raster embutida vale)',
      SVG('<image href="data:image/svg+xml;base64,PHN2Zz4="/>'),
      /fora/,
    ],
    ['url() de CSS para fora', SVG('<rect style="fill:url(https://exemplo.invalido/x.svg#p)"/>'), /url\(\)/],
    ['@import', SVG('<style>@import "x.css";</style>'), /@import/],
    ['animação que troca o link', SVG('<a href="#a"><set attributeName="href" to="#b"/></a>'), /animação/],
    ['DOCTYPE com entidades', `<?xml version="1.0"?><!DOCTYPE svg [<!ENTITY x "y">]>${SVG('<rect/>')}`, /DOCTYPE/],
    ['folha de estilo externa', `<?xml-stylesheet href="x.css"?>${SVG('<rect/>')}`, /estilo/],
    ['<link> / <base>', SVG('<link rel="stylesheet" href="#x"/>'), /<link>/],
  ])('%s', (_label, svg, reason) => {
    expect(svgUnsafeReason(enc(svg))).toMatch(reason);
  });

  it('não é texto UTF-8 simples: UTF-16, NUL, bytes inválidos', () => {
    expect(svgUnsafeReason(new Uint8Array([0xff, 0xfe, 0x3c, 0x00]))).toMatch(/UTF-16/);
    expect(svgUnsafeReason(new Uint8Array([0x3c, 0x73, 0x00, 0x76]))).toMatch(/nulos/);
    expect(svgUnsafeReason(new Uint8Array([0x3c, 0xc3, 0x28, 0x3e]))).toMatch(/UTF-8/);
  });
});

describe('na troca: o SVG recusado fica de fora, a raster continua', () => {
  it('a análise tira o SVG perigoso (a candidata segue raster); SVG perigoso sozinho fica fora; o plano recusa de novo', async () => {
    const big = await artPng(21, 900, 1200, { transparent: true });
    const small = await projectImage(await derive(big, { side: 200 }), 'heroi.png');
    const doc = imageProject([small], [slideWith('c.s1', [imageObject('c.s1/1', small.id, 100, 50, 300, 400)])]);
    const evil = enc(
      artSvg(21, 900, 1200, { transparent: true }).replace('</svg>', '<script>fetch("/x")</script></svg>'),
    );
    const file = (b: Uint8Array) => ({ size: b.byteLength, arrayBuffer: async () => b.slice().buffer });
    const origin = folderCandidates('Artes', [
      { path: 'heroi-grande.png', file: file(big) },
      { path: 'heroi-grande.svg', file: file(evil) },
      { path: 'so-vetor.svg', file: file(evil) },
    ]);
    const p = await analyzeArtSwap({ doc, origin, readAsset: async () => small.bytes, decode: sharpDecode, assetIdOf });
    const raster = p.candidates.find((c) => c.key === 'heroi-grande.png');
    expect(raster).toMatchObject({ vector: false, svgRefused: 'elemento ativo <script>', problem: null });
    expect(raster?.source.svg).toBeUndefined();
    expect(p.candidates.find((c) => c.key === 'so-vetor.svg')?.problem).toMatch(/SVG recusado/);
    expect(p.stats.svgRefused).toBe(2);
    // a linha continua — pela raster, marcada como maior (sem o vetor)
    expect(p.rows.map((r) => [r.candidate, r.marked, r.reason])).toEqual([['heroi-grande.png', true, 'bigger']]);
    await expect(mediaEntry(evil, 'x.svg', { file: 'x.svg' }, assetIdOf)).rejects.toThrow(/não pode entrar/);
  }, 60_000);
});

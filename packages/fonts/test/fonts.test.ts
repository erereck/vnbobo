import { existsSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  DEFAULT_SUBSTITUTIONS,
  WEB_FONTS,
  cssFontStack,
  findSubstitution,
  requiredFaces,
  substitutionsFor,
} from '../src/index.ts';
import { fontFaceCss, locateFontFiles } from '../src/node.ts';

describe('substituições', () => {
  it('toda substituta padrão é uma fonte web instalada', () => {
    for (const [authored, s] of Object.entries(DEFAULT_SUBSTITUTIONS)) {
      expect(WEB_FONTS[s.family], `${authored} → ${s.family}`).toBeDefined();
    }
  });

  it('nenhuma substituta é fonte da Microsoft', () => {
    const proibidas = [
      'comic sans ms',
      'arial',
      'calibri',
      'cambria',
      'segoe ui',
      'trebuchet ms',
      'times new roman',
      'consolas',
      'impact',
    ];
    for (const s of Object.values(DEFAULT_SUBSTITUTIONS)) expect(proibidas).not.toContain(s.family.toLowerCase());
  });

  it('busca sem diferenciar maiúsculas e monta a pilha CSS', () => {
    expect(findSubstitution('comic sans ms')?.family).toBe('Comic Relief');
    expect(cssFontStack('Comic Sans MS', DEFAULT_SUBSTITUTIONS, 'cursive')).toBe(
      '"Comic Relief", "Comic Sans MS", cursive, sans-serif',
    );
    expect(cssFontStack('Rubik', DEFAULT_SUBSTITUTIONS)).toBe('"Rubik", sans-serif');
    expect(cssFontStack('Fonte Inexistente', {})).toBe('"Fonte Inexistente", sans-serif');
  });

  it('separa famílias conhecidas e desconhecidas', () => {
    const r = substitutionsFor(['Comic Sans MS', 'DFKai-SB', 'Comic Sans MS']);
    expect(Object.keys(r.substitutions)).toEqual(['Comic Sans MS']);
    expect(r.unknown).toEqual(['DFKai-SB']);
  });

  it('faces necessárias incluem regular e negrito', () => {
    const faces = requiredFaces({ 'Comic Sans MS': DEFAULT_SUBSTITUTIONS['Comic Sans MS']! });
    expect(faces).toEqual([
      { family: 'Comic Relief', weight: 400, style: 'normal' },
      { family: 'Comic Relief', weight: 700, style: 'normal' },
    ]);
  });
});

describe('arquivos (Node)', () => {
  it('localiza woff2 de todas as faces necessárias da tabela padrão', () => {
    const faces = requiredFaces(DEFAULT_SUBSTITUTIONS);
    for (const face of faces) {
      const files = locateFontFiles(face);
      expect(files.length, `${face.family} ${face.weight} ${face.style}`).toBeGreaterThan(0);
      for (const f of files) {
        expect(existsSync(f.path)).toBe(true);
        expect(existsSync(f.licensePath)).toBe(true);
      }
    }
  });

  it('gera @font-face com unicode-range', () => {
    const files = locateFontFiles({ family: 'Comic Relief', weight: 400, style: 'normal' });
    const css = fontFaceCss(files, (f) => `fonts/${f.family}-${f.subset}.woff2`);
    expect(css).toContain('font-family: "Comic Relief"');
    expect(css).toContain('unicode-range');
  });
});

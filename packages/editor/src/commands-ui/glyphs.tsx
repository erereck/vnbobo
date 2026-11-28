/**
 * Glifos de LETRA dos botões de formatação, como no Office em português: **N** (negrito),
 * *I* (itálico), S̲ (sublinhado) — os ícones do Fluent são B/U (inglês). Mesmo tamanho dos ícones
 * (1em), fonte da interface (nada de fonte hospedada).
 */
import type { CSSProperties } from 'react';

const BASE: CSSProperties = {
  display: 'inline-flex',
  width: '1em',
  height: '1em',
  alignItems: 'center',
  justifyContent: 'center',
  lineHeight: 1,
  fontFamily: 'inherit',
};

function glyph(text: string, style: CSSProperties, name: string) {
  function Glyph({ className, fontSize }: { className?: string; fontSize?: number | string }) {
    return (
      <span
        aria-hidden="true"
        className={className}
        data-glyph={name}
        style={{ ...BASE, fontSize: fontSize ?? '20px', ...style }}
      >
        {text}
      </span>
    );
  }
  Glyph.displayName = `Glyph(${name})`;
  return Glyph;
}

export const BoldGlyph = glyph('N', { fontWeight: 700 }, 'negrito');
export const ItalicGlyph = glyph('I', { fontStyle: 'italic', fontFamily: 'serif' }, 'italico');
export const UnderlineGlyph = glyph('S', { textDecoration: 'underline', textUnderlineOffset: '2px' }, 'sublinhado');

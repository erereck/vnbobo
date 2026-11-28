/**
 * Testes de TIPO do validador: as linhas com `@ts-expect-error` precisam dar erro de
 * compilação (`npm run typecheck` falha se o erro sumir). Garante que tipo TS e
 * validador não divergem silenciosamente.
 */
import { describe, expect, it } from 'vitest';
import { runValidator, v, type Validator } from '../src/index.ts';

interface Exemplo {
  a: string;
  b?: number;
  c: 'x' | 'y';
}

describe('validador tipado', () => {
  it('shape exata compila e valida', () => {
    const ok = v.object<Exemplo>('exemplo', { a: v.string(), b: v.optional(v.number()), c: v.literal('x', 'y') });
    expect(runValidator(ok, { a: '1', c: 'x' }).ok).toBe(true);
    expect(runValidator(ok, { a: '1', c: 'z' }).ok).toBe(false);
  });

  it('divergências são erros de compilação', () => {
    // @ts-expect-error falta o campo obrigatório `a`
    v.object<Exemplo>('x', { b: v.optional(v.number()), c: v.literal('x', 'y') });
    // @ts-expect-error campo opcional sem optional()
    v.object<Exemplo>('x', { a: v.string(), b: v.number(), c: v.literal('x', 'y') });
    // @ts-expect-error literal incompleto
    v.object<Exemplo>('x', { a: v.string(), b: v.optional(v.number()), c: v.literal('x') });
    // @ts-expect-error campo extra
    v.object<Exemplo>('x', { a: v.string(), b: v.optional(v.number()), c: v.literal('x', 'y'), d: v.string() });
    // @ts-expect-error tipo errado
    const wrong: Validator<number> = v.string();
    void wrong;
    expect(true).toBe(true);
  });
});

/**
 * W15 (AC1, achado de produto): as frases de falha que o amigo lê sem inglês cru — o "fetch failed" do Node some, os
 * códigos de rede viram pt-BR, a resposta da hospedagem vai como "detalhe técnico" e some quando só repete o código.
 */
import { describe, expect, it } from 'vitest';
import { createRedactor } from '../src/redact.ts';
import { httpError, isReasonPhrase, networkCause, networkError } from '../src/errors.ts';
import { CANARY_TOKEN, findCanary } from '../testing/canary.ts';

const withCode = (message: string, code: string): Error => Object.assign(new Error(message), { code });

describe('frases de falha sem inglês cru (W15)', () => {
  it('rede: "fetch failed" some; o código do Node (no cause) vira pt-BR', () => {
    expect(networkError(null, 'api.github.com', new TypeError('fetch failed')).message).toBe(
      'A conexão com api.github.com caiu.',
    );
    const refused = new TypeError('fetch failed', {
      cause: withCode('connect ECONNREFUSED 127.0.0.1:9', 'ECONNREFUSED'),
    });
    expect(networkError(null, 'api.github.com', refused).message).toBe(
      'A conexão com api.github.com caiu (a conexão foi recusada).',
    );
    expect(networkCause(null, new TypeError('fetch failed', { cause: withCode('x', 'ENOTFOUND') }))).toMatch(
      /sem internet/,
    );
    expect(networkCause(null, new Error('socket hang up'))).toBe(' (a conexão foi cortada no meio)');
    expect(networkCause(null, withCode('x', 'UND_ERR_CONNECT_TIMEOUT'))).toBe(' (demorou demais para responder)');
    expect(networkCause(null, undefined)).toBe('');
    // o que não se conhece vai como detalhe técnico, redigido
    const r = createRedactor({ isolated: true });
    r.add(CANARY_TOKEN);
    const odd = networkCause(r, new Error(`algo estranho ${CANARY_TOKEN}`));
    expect(odd).toMatch(/^ \(detalhe técnico: algo estranho \[token\]\)$/);
    expect(findCanary(odd)).toEqual([]);
  });

  it('HTTP: a resposta que só repete o código não aparece; a que diz algo vai como detalhe técnico', () => {
    expect(isReasonPhrase(404, 'Not Found')).toBe(true);
    expect(isReasonPhrase(404, '404 Not Found')).toBe(true);
    expect(isReasonPhrase(401, 'Bad credentials')).toBe(false);
    const nf = httpError(null, 'github', 404, { resource: 'eu/jogo', hostMessage: 'Not Found' });
    expect(nf.message).toBe('O repositório (eu/jogo) não existe ou o token não o alcança.');
    expect(nf.message).not.toMatch(/resposta|Not Found/);
    const bad = httpError(null, 'github', 401, { hostMessage: 'Bad credentials' });
    expect(bad.message).toMatch(/recusou o token[\s\S]* \(detalhe técnico: "Bad credentials"\)$/);
  });
});

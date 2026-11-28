/**
 * `publish.json` (F7_DESENHO §2): dado NÃO confiável — validação por regex fixa, padrões, avisos de campo
 * desconhecido, recusa de qualquer coisa com cara de token, e a serialização canônica (ida e volta estável).
 */
import { describe, expect, it } from 'vitest';
import { serializePublishFile, siteUrlProblem, validatePublishFile } from '../src/publish-file.ts';
import { CANARY_OPAQUE, CANARY_SECRETS, CANARY_TOKEN, findCanary, findCanaryFragments } from '../testing/index.ts';

const CF = `cloudflare:${'0a'.repeat(16)}`;

const full = {
  version: 1,
  default: 'gh',
  hideFromSearch: true,
  targets: [
    {
      id: 'gh',
      kind: 'github-pages',
      account: 'github:fulano/subteste',
      owner: 'fulano',
      repo: 'subteste',
      branch: 'main',
      mode: 'branch',
      history: 'current-only',
      visibility: 'public',
      siteUrl: 'https://fulano.github.io/subteste/',
      cname: null,
      last: {
        at: '2026-10-20T18:02:11Z',
        commit: 'a'.repeat(40),
        files: 959,
        bytes: 140378221,
        buildJson: 'b'.repeat(64),
      },
    },
    {
      id: 'cf',
      kind: 'cloudflare-workers',
      account: CF,
      script: 'subteste',
      siteUrl: 'https://subteste.fulano.workers.dev/',
    },
    { id: 'vc', kind: 'vercel', account: 'vercel:fulano', project: 'jantar', siteUrl: 'https://jantar.vercel.app/' },
    { id: 'itch', kind: 'itch-zip', page: 'https://fulano.itch.io/jogo' },
    { id: 'zip', kind: 'zip' },
  ],
};

describe('validatePublishFile', () => {
  it('aceita o exemplo do desenho (§2) e a serialização é estável (ida e volta)', () => {
    const r = validatePublishFile(full);
    expect(r.ok, JSON.stringify(r)).toBe(true);
    if (!r.ok) return;
    expect(r.warnings).toEqual([]);
    expect(r.value.targets.map((t) => t.kind)).toEqual([
      'github-pages',
      'cloudflare-workers',
      'vercel',
      'itch-zip',
      'zip',
    ]);
    const text = serializePublishFile(r.value);
    expect(text.endsWith('\n')).toBe(true);
    const again = validatePublishFile(JSON.parse(text));
    expect(again.ok && serializePublishFile(again.value)).toBe(text);
    // ordem fixa das chaves
    expect(Object.keys(JSON.parse(text))).toEqual(['version', 'default', 'hideFromSearch', 'targets']);
    expect(Object.keys(JSON.parse(text).targets[0]).slice(0, 4)).toEqual(['id', 'kind', 'account', 'owner']);
  });

  it('padrões: hideFromSearch true, branch main, mode branch, history current-only', () => {
    const r = validatePublishFile({
      version: 1,
      targets: [{ id: 'gh', kind: 'github-pages', account: 'github:fulano/jogo', owner: 'fulano', repo: 'jogo' }],
    });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.value.hideFromSearch).toBe(true);
    expect(r.value.targets[0]).toMatchObject({ branch: 'main', mode: 'branch', history: 'current-only' });
  });

  it('campo desconhecido = aviso (nunca usado); alvo de tipo desconhecido = aviso e fica de fora', () => {
    const r = validatePublishFile({
      version: 1,
      novidade: 1,
      targets: [
        { id: 'zip', kind: 'zip', extra: true },
        { id: 'x', kind: 'hospedagem-nova' },
      ],
    });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.value.targets.map((t) => t.id)).toEqual(['zip']);
    expect(r.warnings.map((w) => w.path)).toEqual(['$.novidade', '$.targets[0].extra', '$.targets[1]']);
    expect(JSON.stringify(r.value)).not.toContain('extra');
  });

  it('recusa: versão, ids repetidos, default inexistente, conta de outra hospedagem, conta ≠ owner/repo, repo "."/".."', () => {
    const bad: [unknown, RegExp][] = [
      [{ version: 2, targets: [] }, /versão/],
      [
        {
          version: 1,
          targets: [
            { id: 'z', kind: 'zip' },
            { id: 'z', kind: 'zip' },
          ],
        },
        /repetido/,
      ],
      [{ version: 1, default: 'gh', targets: [] }, /não existe/],
      [{ version: 1, targets: [{ id: 'vc', kind: 'vercel', account: CF, project: 'p' }] }, /outra hospedagem/],
      [
        { version: 1, targets: [{ id: 'gh', kind: 'github-pages', account: 'github:a/b', owner: 'a', repo: 'c' }] },
        /github:<owner>\/<repo>/,
      ],
      [
        { version: 1, targets: [{ id: 'gh', kind: 'github-pages', account: 'github:a/..', owner: 'a', repo: '..' }] },
        /repositório/,
      ],
      [
        { version: 1, targets: [{ id: 'gh', kind: 'github-pages', account: 'github:a/.', owner: 'a', repo: '.' }] },
        /repositório/,
      ],
      [{ version: 1, targets: [{ id: 'G H', kind: 'zip' }] }, /id do alvo/],
      [
        {
          version: 1,
          targets: [{ id: 'gh', kind: 'github-pages', account: 'github:a/b', owner: 'a', repo: 'b', branch: '../x' }],
        },
        /branch/,
      ],
      [
        { version: 1, targets: [{ id: 'cf', kind: 'cloudflare-workers', account: CF, script: 'Com Espaço' }] },
        /script/,
      ],
      [
        { version: 1, targets: [{ id: 'z', kind: 'zip', last: { at: 'ontem', files: 1, bytes: 1, buildJson: 'x' } }] },
        /data|sha256/,
      ],
      ['texto', /objeto/],
    ];
    for (const [json, re] of bad) {
      const r = validatePublishFile(json);
      expect(r.ok, JSON.stringify(json)).toBe(false);
      if (!r.ok) expect(r.errors.map((e) => e.message).join(' | ')).toMatch(re);
    }
  });

  it('siteUrl: só https://…/ sem usuário, senha, consulta ou fragmento', () => {
    expect(siteUrlProblem('https://fulano.github.io/jogo/')).toBeNull();
    expect(siteUrlProblem('https://jogos.exemplo.com/')).toBeNull();
    expect(siteUrlProblem('http://fulano.github.io/jogo/')).toMatch(/https/);
    expect(siteUrlProblem('https://fulano.github.io/jogo')).toMatch(/terminar/);
    expect(siteUrlProblem('https://u:s@exemplo.com/')).toMatch(/usuário/);
    expect(siteUrlProblem('https://exemplo.com/?x=1/')).toMatch(/\?/);
    expect(siteUrlProblem('https://exemplo.com/a/../')).toMatch(/válido/);
    expect(siteUrlProblem('https://exem plo.com/')).toMatch(/válido/);
  });

  it('NUNCA guarda segredo: texto com cara de token em qualquer campo = erro', () => {
    for (const leak of [CANARY_TOKEN, `ghp_${'a'.repeat(36)}`, 'Bearer abcdefghijklmnopqrstuvwxyz']) {
      const r = validatePublishFile({ version: 1, targets: [{ id: 'zip', kind: 'zip', nota: leak }] });
      expect(r.ok, leak).toBe(false);
      if (!r.ok) expect(r.errors[0]?.message).toMatch(/nunca guarda segredo/);
    }
  });

  it('token como CHAVE (na raiz ou num alvo) = erro, e o caminho não traz a chave', () => {
    for (const json of [
      { version: 1, [CANARY_TOKEN]: 1, targets: [] },
      { version: 1, targets: [{ id: 'zip', kind: 'zip', [CANARY_TOKEN]: true }] },
      { version: 1, targets: [{ id: 'zip', kind: 'zip', extra: { [`ghp_${'b'.repeat(36)}`]: 'x' } }] },
    ]) {
      const r = validatePublishFile(json);
      expect(r.ok).toBe(false);
      if (r.ok) continue;
      expect(r.errors.some((e) => /nunca guarda segredo/.test(e.message))).toBe(true);
      const all = JSON.stringify(r);
      expect([...findCanary(all), ...findCanaryFragments(all)]).toEqual([]);
      expect(all).not.toContain('b'.repeat(12));
    }
  });

  it('as mensagens NUNCA ecoam valor do arquivo (credencial opaca no lugar de qualquer campo)', () => {
    // token opaco sem prefixo (como os do Cloudflare/Vercel): nenhuma regex o reconhece — só a regra "não ecoar" protege
    const opaque41 = `${CANARY_OPAQUE.slice(0, 41)}`;
    for (const secret of [...CANARY_SECRETS, opaque41]) {
      const variants: unknown[] = [
        { version: secret, targets: [] },
        { version: 1, default: secret, targets: [] },
        { version: 1, [secret]: 1, targets: [] },
        { version: 1, targets: [{ id: secret, kind: 'zip' }] },
        { version: 1, targets: [{ id: 'z', kind: secret }] },
        { version: 1, targets: [{ id: 'z', kind: 'zip', [secret]: 1 }] },
        { version: 1, targets: [{ id: 'z', kind: 'zip', siteUrl: secret }] },
        { version: 1, targets: [{ id: 'cf', kind: 'cloudflare-workers', account: CF, script: secret }] },
        { version: 1, targets: [{ id: 'vc', kind: 'vercel', account: secret, project: 'p' }] },
        { version: 1, targets: [{ id: 'vc', kind: 'vercel', account: 'vercel:fulano', project: secret }] },
        { version: 1, targets: [{ id: 'gh', kind: 'github-pages', account: 'github:a/b', owner: secret, repo: 'b' }] },
        // owner/repo VÁLIDOS pelas regex mas diferentes da conta: a mensagem não repete os valores
        {
          version: 1,
          targets: [{ id: 'gh', kind: 'github-pages', account: 'github:a/b', owner: 'a', repo: secret.slice(0, 40) }],
        },
        {
          version: 1,
          targets: [{ id: 'gh', kind: 'github-pages', account: 'github:a/b', owner: 'a', branch: secret }],
        },
        {
          version: 1,
          targets: [{ id: 'z', kind: 'zip', last: { at: secret, files: 1, bytes: 1, buildJson: secret } }],
        },
        { version: 1, targets: [{ id: 'i', kind: 'itch-zip', page: secret }] },
      ];
      for (const json of variants) {
        const r = validatePublishFile(json);
        const issues = JSON.stringify(r.ok ? r.warnings : [r.errors, r.warnings]);
        expect([...findCanary(issues, [secret]), ...findCanaryFragments(issues, [secret])], issues).toEqual([]);
      }
    }
  });

  it('nome de campo/tipo curto e de identificador ainda aparece no aviso (útil para arquivo de editor mais novo)', () => {
    const r = validatePublishFile({ version: 1, novidade: 1, targets: [{ id: 'x', kind: 'netlify' }] });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.warnings.map((w) => w.path)).toEqual(['$.novidade', '$.targets[0]']);
    expect(r.warnings[1]?.message).toContain('"netlify"');
  });
});

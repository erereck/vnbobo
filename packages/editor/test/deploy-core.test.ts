// @vitest-environment node
/**
 * Publicação com 1 clique (F7) — as partes PURAS do editor e do servidor: o endereço do GitHub Pages igual ao do
 * `@vnbobo/deploy`, os endereços do GitHub com o formulário PREENCHIDO (parâmetros conferidos na documentação em
 * 19/10/2026), montar um alvo, a validade do token ("vence em N dias", aviso a 14), o resumo da confirmação (DESTINO
 * primeiro), a "Versão publicada", o QR (o texto codificado é EXATAMENTE o endereço — conferido pela API do `qrcode`),
 * as notas do build em pt-BR (sem jargão, sem ecoar o `publish.json`) e o aviso "convertendo as músicas".
 */
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import * as QRCode from 'qrcode';
import { describe, expect, it } from 'vitest';
import { validatePublishFile, type PlanSummary, type PublishFile } from '@vnbobo/deploy';
import { defaultPagesUrl } from '../../deploy/src/github.ts';
import { AUDIO_COLD_NOTE, childEnv, userNotes, watchAudioConversion } from '../dev/publish-route.ts';
import { parseTestHosts, sameOrigin, siteFingerprint, syncCname } from '../dev/deploy-route.ts';
import { qrDataUrl, QR_OPTIONS } from '../src/deploy/qr.ts';
import {
  buildTarget,
  destinationText,
  expiryOf,
  githubNewRepoUrl,
  githubTokenUrl,
  latestPublished,
  pagesUrl,
  rememberedDestination,
  suggestedName,
  summaryLines,
  targetReady,
  withDefault,
  withTarget,
} from '../src/deploy/targets.ts';
import { FOLDER_DESTINATION, type DeploySettings } from '../src/deploy/protocol.ts';
import { describeNeutralized, neutralizedDescriber } from '../src/publish/sanitize.ts';

/** Matriz de módulos do QR a partir do caminho do SVG do `qrcode` (`M x y`, `m dx 0`, `h n`). */
function svgModules(svg: string): { size: number; data: boolean[] } {
  const vb = /viewBox="0 0 (\d+) \1"/.exec(svg);
  const path = /<path [^>]*stroke="[^"]*"[^>]* d="([^"]+)"/.exec(svg)?.[1] ?? '';
  const total = Number(vb?.[1]);
  const margin = QR_OPTIONS.margin;
  const size = total - 2 * margin;
  const data = new Array<boolean>(size * size).fill(false);
  let x = 0;
  let y = 0;
  for (const m of path.matchAll(/([Mmh])(-?[\d.]+)(?: (-?[\d.]+))?/g)) {
    const [, cmd, a, b] = m;
    if (cmd === 'M') {
      x = Number(a);
      y = Number(b) - 0.5;
    } else if (cmd === 'm') x += Number(a);
    else {
      for (let i = 0; i < Number(a); i++) data[(y - margin) * size + (x - margin + i)] = true;
      x += Number(a);
    }
  }
  return { size, data };
}

describe('endereços e alvos', () => {
  it('o endereço do GitHub Pages é o MESMO do @vnbobo/deploy', () => {
    for (const [o, r, c] of [
      ['fulano-teste', 'jogo-teste', null],
      ['Fulano', 'fulano.github.io', null],
      ['fulano', 'Jogo', 'jogos.exemplo.com'],
    ] as const)
      expect(pagesUrl(o, r, c)).toBe(defaultPagesUrl(o, r, c));
  });

  it('github.com/new e o formulário do token fine-grained PREENCHIDOS (nome ≤ 40, dono, validade, Contents e Pages)', () => {
    const repoUrl = new URL(githubNewRepoUrl('meu-jogo', 'Meu Jogo'));
    expect(repoUrl.origin + repoUrl.pathname).toBe('https://github.com/new');
    expect(Object.fromEntries(repoUrl.searchParams)).toEqual({
      name: 'meu-jogo',
      description: 'Meu Jogo',
      visibility: 'public',
    });
    const tok = new URL(githubTokenUrl('fulano', `um-nome-de-repositorio-bem-comprido-${'x'.repeat(30)}`));
    expect(tok.origin + tok.pathname).toBe('https://github.com/settings/personal-access-tokens/new');
    const q = Object.fromEntries(tok.searchParams);
    expect(q['name']!.length).toBeLessThanOrEqual(40);
    expect(q).toMatchObject({ target_name: 'fulano', expires_in: '90', contents: 'write', pages: 'write' });
    expect(q['description']).toMatch(/só este repositório/);
  });

  it('buildTarget: GitHub com o endereço calculado; recusa o que está errado (pt-BR); o publish.json passa na validação', () => {
    const gh = buildTarget({ kind: 'github-pages', owner: 'fulano', repo: 'jogo', cname: '' });
    if ('error' in gh) throw new Error(gh.error);
    expect(gh.target).toMatchObject({
      id: 'gh',
      account: 'github:fulano/jogo',
      branch: 'main',
      mode: 'branch',
      history: 'current-only',
      siteUrl: 'https://fulano.github.io/jogo/',
      cname: null,
    });
    const own = buildTarget({ kind: 'github-pages', owner: 'fulano', repo: 'jogo', cname: 'Jogos.Exemplo.com' });
    expect('target' in own && own.target.siteUrl).toBe('https://jogos.exemplo.com/');
    expect(buildTarget({ kind: 'github-pages', owner: '', repo: 'jogo' })).toMatchObject({ error: /usuário/ });
    expect(buildTarget({ kind: 'github-pages', owner: 'f', repo: 'x.git' })).toMatchObject({ error: /repositório/ });
    expect(buildTarget({ kind: 'github-pages', owner: 'f', repo: 'j', cname: 'não é domínio' })).toMatchObject({
      error: /domínio/,
    });
    expect(buildTarget({ kind: 'vercel', project: 'jogo' })).toMatchObject({ error: /Conecte/ });
    const vc = buildTarget({ kind: 'vercel', account: 'vercel:fulano', project: 'jogo' });
    const cf = buildTarget({ kind: 'cloudflare-workers', account: `cloudflare:${'a'.repeat(32)}`, script: 'jogo' });
    const itch = buildTarget({ kind: 'itch-zip', page: 'https://fulano.itch.io/jogo' });
    const zip = buildTarget({ kind: 'zip' });
    let file: PublishFile | null = null;
    for (const t of [gh, vc, cf, itch, zip]) {
      if ('error' in t) throw new Error(t.error);
      file = withTarget(file, t.target, true);
    }
    const v = validatePublishFile(JSON.parse(JSON.stringify(file)));
    expect(v.ok, JSON.stringify(v)).toBe(true);
    expect(file?.default).toBe('zip');
    expect(file?.targets.map((t) => t.id)).toEqual(['gh', 'vc', 'cf', 'itch', 'zip']);
  });

  it('withTarget guarda o registro (last) só do MESMO alvo; withDefault("pasta") tira o default', () => {
    const t = buildTarget({ kind: 'github-pages', owner: 'fulano', repo: 'jogo' });
    if ('error' in t) throw new Error(t.error);
    const last = { at: '2026-10-19T10:00:00Z', commit: 'a'.repeat(40), files: 3, bytes: 10, buildJson: 'b'.repeat(64) };
    const file: PublishFile = { version: 1, default: 'gh', hideFromSearch: true, targets: [{ ...t.target, last }] };
    expect(withTarget(file, t.target, true).targets[0]?.last).toEqual(last);
    const other = buildTarget({ kind: 'github-pages', owner: 'fulano', repo: 'outro' });
    if ('error' in other) throw new Error(other.error);
    expect(withTarget(file, other.target, true).targets[0]?.last).toBeUndefined();
    expect(withDefault(file, FOLDER_DESTINATION).default).toBeUndefined();
    expect(suggestedName('Meu Jogo!!')).toBe('meu-jogo');
  });

  it('destino lembrado e "pronto neste PC" (a conta no cofre daqui; GitHub sem diferenciar maiúsculas)', () => {
    const t = buildTarget({ kind: 'github-pages', owner: 'Fulano', repo: 'Jogo' });
    if ('error' in t) throw new Error(t.error);
    const meta = {
      account: 'github:fulano/jogo' as const,
      host: 'github' as const,
      login: 'fulano',
      last4: 'abcd',
      expiresAt: null,
      scopesOk: true,
      problems: [],
      savedAt: '',
    };
    const settings: DeploySettings = {
      file: { version: 1, default: 'gh', hideFromSearch: true, targets: [t.target] },
      invalid: false,
      problems: [],
      accounts: [meta],
      vault: 'memory',
      readOnly: false,
    };
    expect(rememberedDestination(settings)).toBe('gh');
    expect(rememberedDestination(null)).toBe(FOLDER_DESTINATION);
    expect(targetReady(t.target, settings)).toBe(true);
    expect(targetReady(t.target, { ...settings, accounts: [] })).toBe(false);
  });

  it('validade do token: "vence em N dias", aviso a partir de 14, vencido', () => {
    const now = Date.parse('2026-10-19T12:00:00Z');
    const at = (days: number): string => new Date(now + days * 86_400_000).toISOString();
    expect(expiryOf({ expiresAt: at(60) }, now)).toMatchObject({ days: 60, warn: false, expired: false });
    expect(expiryOf({ expiresAt: at(60) }, now).text).toMatch(/^vence em 60 dias/);
    expect(expiryOf({ expiresAt: at(14) }, now)).toMatchObject({ days: 14, warn: true });
    expect(expiryOf({ expiresAt: at(1) }, now).text).toMatch(/^vence em 1 dia /);
    expect(expiryOf({ expiresAt: at(-1) }, now)).toMatchObject({ warn: true, expired: true });
    expect(expiryOf({ expiresAt: null }, now)).toMatchObject({ days: null, warn: false });
  });
});

describe('o resumo da confirmação', () => {
  const summary: PlanSummary = {
    destination: {
      kind: 'github-pages',
      host: 'github',
      login: 'fulano',
      owner: 'fulano',
      repo: 'jogo',
      branch: 'main',
    },
    siteUrl: 'https://fulano.github.io/jogo/',
    visibility: 'public',
    hideFromSearch: true,
    history: 'current-only',
    files: { new: 1, changed: 2, removed: 0, kept: 900 },
    bytesOnWire: 45_000,
    bytesTotal: 140_000_000,
    foreign: { files: 0, needsTypedConfirm: false },
    warnings: [],
    excluded: ['PUBLICAR.md', 'vercel.json'],
  };
  it('DESTINO primeiro (conta + repositório), endereço, buscadores, arquivos, MB na rede — sem jargão', () => {
    const lines = summaryLines(summary);
    // a branch padrão não aparece (jargão para quem não programa); outra branch, sim
    expect(lines[0]).toEqual({
      label: 'Destino',
      value: 'GitHub Pages · conta fulano · repositório fulano/jogo',
      strong: true,
    });
    expect(destinationText({ ...summary, destination: { ...summary.destination, branch: 'gh-pages' } })).toBe(
      'GitHub Pages · conta fulano · repositório fulano/jogo (branch gh-pages)',
    );
    const byLabel = Object.fromEntries(lines.map((l) => [l.label, l.value]));
    expect(byLabel['Endereço']).toBe('https://fulano.github.io/jogo/');
    expect(byLabel['Esconder dos buscadores']).toMatch(/^ligado/);
    expect(byLabel['Arquivos']).toBe('1 novo(s), 2 alterado(s), 0 removido(s), 900 igual(is)');
    expect(byLabel['Na rede']).toMatch(/^45(,0)? KB \(o site inteiro: 140(,0)? MB\)$/);
    // o que fica fora: em palavras; os nomes só nos "Detalhes"
    const out = lines.find((l) => l.label === 'Fica fora do envio');
    expect(out?.value).toBe('2 arquivos de instruções e configuração que o GitHub Pages não usa');
    expect(out?.details).toEqual(['PUBLICAR.md', 'vercel.json']);
    expect(out?.value).not.toMatch(/PUBLICAR|vercel|\.github|branch/);
    expect(destinationText({ ...summary, destination: { kind: 'zip', host: 'local', outFile: 'C:/x/jogo.zip' } })).toBe(
      'Arquivo .zip em C:/x/jogo.zip',
    );
  });
});

describe('Versão publicada e o QR do site', () => {
  it('latestPublished: a publicação mais recente NA INTERNET com endereço (zip/itch não contam)', () => {
    const file: PublishFile = {
      version: 1,
      hideFromSearch: true,
      targets: [
        { id: 'zip', kind: 'zip', last: { at: '2026-10-19T12:00:00Z', files: 1, bytes: 1, buildJson: 'a'.repeat(64) } },
        {
          id: 'gh',
          kind: 'github-pages',
          account: 'github:f/j',
          owner: 'f',
          repo: 'j',
          branch: 'main',
          mode: 'branch',
          history: 'current-only',
          siteUrl: 'https://f.github.io/j/',
          last: { at: '2026-10-18T12:00:00Z', files: 1, bytes: 1, buildJson: 'a'.repeat(64) },
        },
      ],
    };
    expect(latestPublished(file)).toMatchObject({ siteUrl: 'https://f.github.io/j/', at: '2026-10-18T12:00:00Z' });
    expect(latestPublished(null)).toBeNull();
  });

  it('o QR codifica EXATAMENTE o endereço (segmentos e módulos conferidos pela API do qrcode)', async () => {
    for (const url of [
      'https://fulano-teste.github.io/jogo-teste/',
      'https://jogos.exemplo.com/',
      'https://a.b/c?d=1',
    ]) {
      const qr = QRCode.create(url, { errorCorrectionLevel: QR_OPTIONS.errorCorrectionLevel });
      const text = qr.segments
        .map((s) => {
          const data = (s as unknown as { data: unknown }).data;
          return typeof data === 'string' ? data : Buffer.from(data as Uint8Array).toString('utf8');
        })
        .join('');
      expect(text).toBe(url);
      const dataUrl = await qrDataUrl(url);
      const svg = decodeURIComponent(dataUrl.replace(/^data:image\/svg\+xml;charset=utf-8,/, ''));
      const m = svgModules(svg);
      expect(m.size).toBe(qr.modules.size);
      expect(m.data).toEqual([...qr.modules.data].map(Boolean));
    }
  });
});

describe('servidor: guardas e utilidades puras', () => {
  it('Origin do próprio editor; hospedagens falsas só de 127.0.0.1', () => {
    const req = (headers: Record<string, string>) => ({ headers }) as never;
    expect(sameOrigin(req({ host: '127.0.0.1:5', origin: 'http://127.0.0.1:5' }))).toBe(true);
    expect(sameOrigin(req({ host: '127.0.0.1:5' }))).toBe(false);
    expect(sameOrigin(req({ host: '127.0.0.1:5', origin: 'http://evil.example' }))).toBe(false);
    expect(sameOrigin(req({ host: '127.0.0.1:5', origin: 'null' }))).toBe(false);
    expect(
      parseTestHosts(
        JSON.stringify({
          github: { 'api.github.com': 'http://127.0.0.1:9/', 'github.com': 'https://github.com' },
          live: { 'https://f.github.io/j/': 'http://127.0.0.1:10' },
        }),
      ),
    ).toEqual({
      github: { 'api.github.com': 'http://127.0.0.1:9' },
      live: { 'https://f.github.io/j/': 'http://127.0.0.1:10' },
    });
    expect(parseTestHosts('não é json')).toEqual({});
  });

  it('filho da rota (Explorador) com ambiente EXPLÍCITO e mínimo: nada além da lista passa', () => {
    const env = childEnv({
      Path: 'C:\\Windows\\System32',
      SystemRoot: 'C:\\Windows',
      USERPROFILE: 'C:\\Users\\x',
      VNBOBO_GITHUB_TOKEN: 'github_pat_NAOPODEPASSAR_00000000000000000000',
      VNBOBO_DEPLOY_TEST_HOSTS: '{}',
      SECRET: 'x',
    });
    expect(env).toEqual({ PATH: 'C:\\Windows\\System32', SystemRoot: 'C:\\Windows', USERPROFILE: 'C:\\Users\\x' });
  });

  it('impressão da pasta do site muda com o conteúdo/data; o CNAME do domínio próprio', () => {
    const dir = mkdtempSync(join(tmpdir(), 'vnbobo-d2-fp-'));
    try {
      mkdirSync(join(dir, 'game'));
      writeFileSync(join(dir, 'index.html'), 'a');
      const a = siteFingerprint(dir);
      expect(siteFingerprint(dir)).toBe(a);
      writeFileSync(join(dir, 'game', 'x.json'), '{}');
      expect(siteFingerprint(dir)).not.toBe(a);
      const gh = buildTarget({ kind: 'github-pages', owner: 'f', repo: 'j', cname: 'jogos.exemplo.com' });
      if ('error' in gh) throw new Error(gh.error);
      syncCname(dir, gh.target);
      expect(siteFingerprint(dir)).not.toBe(a);
      const none = buildTarget({ kind: 'github-pages', owner: 'f', repo: 'j', cname: '' });
      if ('error' in none) throw new Error(none.error);
      syncCname(dir, none.target);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe('notas do build para quem não programa (F7)', () => {
  it('link tirado numa Regra do Capítulo: a janela mostra o TÍTULO do capítulo (sem título conhecido, o ID)', () => {
    const n = { chapter: 'ep3', what: 'goto', target: 'ep3.s999' };
    const titled = neutralizedDescriber((id) => (id === 'ep3' ? 'A Volta' : undefined));
    expect(titled(n)).toBe('"Ir para" (Regras do Capítulo "A Volta") → um slide que não existe (ep3.s999)');
    expect(describeNeutralized(n)).toBe('"Ir para" (Regras do Capítulo ep3) → um slide que não existe (ep3.s999)');
    expect([n].map(describeNeutralized)).toEqual([describeNeutralized(n)]);
    expect(neutralizedDescriber(() => 'X')({ slide: 'ep3.s1', chapter: 'ep3', what: 'goto', target: 'ep3.s999' })).toBe(
      '"Ir para" → um slide que não existe (ep3.s999)',
    );
  });

  it('publish.json, retenção, versão do conteúdo, links tirados: frases sem jargão e sem ecoar o arquivo', () => {
    const notes = userNotes([
      '2 link(s) quebrado(s) fora da versão publicada (o projeto não muda): "Ir para" → um slide que não existe (demo.s999)',
      'publish.json inválido — ignorado (endereço do site não lembrado; buscadores escondidos): $.targets[0].repo: parece um token: o publish.json nunca guarda segredo (ele fica no cofre do PC) (apague o token de lá: ele fica só no cofre do Windows; o publish.json viaja com a pasta)',
      'publish.json: alvo "cf" não existe — endereço do site não lembrado',
      '3 pedaço(s) da versão publicada não estão no cache deste PC: quem estiver jogando a versão anterior relê a nova (recuperação do player)',
      'cópia da versão publicada (alvo gh) ilegível — sem retenção dela',
      'versão do conteúdo mantida em 4, a do site publicado nesta pasta (o projeto tinha 2)',
      'cache de pedaços não gravado (EPERM): a próxima reconstrução não retém esta versão',
    ]);
    expect(notes).toHaveLength(6);
    const all = notes.join('\n');
    expect(all).not.toMatch(/publish\.json|\$\.|demo\.s999|cache|PC\b|pedaço|EPERM/);
    expect(notes[0]).toMatch(/^As configurações de publicação deste projeto estão com problema/);
    expect(notes[0]).toMatch(/token colado/);
    expect(notes).toContain(
      'Versão do conteúdo mantida em 4, a do site já publicado (o projeto tinha 2; ela nunca volta).',
    );
    expect(all).toMatch(/recarregar o jogo/);
  });

  it('"convertendo as músicas" aparece quando o conversor começa (cache de áudio frio) — e só uma vez', async () => {
    const cache = mkdtempSync(join(tmpdir(), 'vnbobo-d2-audio-'));
    try {
      const seen: number[] = [];
      const w = watchAudioConversion(cache, () => seen.push(Date.now()), 20);
      await new Promise((d) => setTimeout(d, 80));
      expect(seen).toEqual([]);
      mkdirSync(join(cache, 'tmp'));
      writeFileSync(join(cache, 'tmp', '0123456789abcdef.999.dead.in.mp3'), 'x');
      await new Promise((d) => setTimeout(d, 120));
      w.stop();
      expect(seen).toHaveLength(1);
      expect(w.seen).toBe(true);
      expect(AUDIO_COLD_NOTE).toMatch(/só na 1ª vez/);
      // cache quente (nada convertido): nenhum aviso
      const quiet: number[] = [];
      const w2 = watchAudioConversion(join(cache, 'outro'), () => quiet.push(1), 20);
      await new Promise((d) => setTimeout(d, 60));
      w2.stop();
      expect(quiet).toEqual([]);
    } finally {
      rmSync(cache, { recursive: true, force: true });
    }
  });
});

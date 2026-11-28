// @vitest-environment node
/**
 * "Jogar no Celular" — o SERVIDOR (E12, `dev/preview-route.ts`) montado no servidor do editor de
 * verdade (`createProjectMiddleware`), com a fixture sintética (somente leitura) e um "player"
 * sintético: só o editor deste PC abre a prévia; o celular entra com o TOKEN (sem ele, 403); o jogo
 * sai com as regras do build (manifesto válido, pedaços, variantes, sem `.map`); as alterações NÃO
 * gravadas chegam ao celular pela sobreposição em memória (o disco não muda) e ele recarrega pelo
 * SSE; "Celular conectado" = conexões SSE; fechar/esquecer a janela derruba a prévia; e o servidor do
 * editor continua recusando quem vem da rede.
 */
import { mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  validateBuildManifest,
  validateProject,
  validateSectionFile,
  type SectionFile,
  type ShapeObject,
} from '@vnbobo/format';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { createProjectMiddleware, EDITOR_WRITE_HEADER } from '../dev/project-server.ts';
import {
  createPreviewRoute,
  lanAddresses,
  parseNetworkReport,
  rankAddresses,
  type PreviewRoute,
  type PreviewRouteOptions,
} from '../dev/preview-route.ts';
import type { PhoneNetwork } from '../src/preview/network.ts';
import type { PhoneStart, PhoneStatus } from '../src/preview/phone-protocol.ts';
import { FIXTURE_DIR } from './support.ts';

let player: string;
let work: string;

beforeAll(() => {
  work = mkdtempSync(join(tmpdir(), 'vnbobo-e12-route-'));
  player = join(work, 'player');
  mkdirSync(join(player, 'assets'), { recursive: true });
  writeFileSync(
    join(player, 'index.html'),
    '<!doctype html><html><head><title>VNbobo</title><script type="module" src="./assets/app.js"></script></head><body><div id="app"></div></body></html>',
  );
  writeFileSync(join(player, 'assets', 'app.js'), 'console.log("player")');
  writeFileSync(join(player, 'sw.js.map'), '{"sources":["C:/Users/alguem/segredo.js"]}');
});

afterAll(() => rmSync(work, { recursive: true, force: true }));

interface Running {
  base: string;
  route: PreviewRoute;
  server: Server;
  close(): Promise<void>;
}

async function editorServer(
  opts: {
    host?: string;
    routeHost?: string;
    expireMs?: number;
    playerDist?: string;
    network?: PreviewRouteOptions['network'];
    networkRecheckMs?: number;
  } = {},
): Promise<Running> {
  const route = createPreviewRoute({
    host: opts.routeHost ?? '127.0.0.1',
    ...(opts.expireMs ? { expireMs: opts.expireMs } : {}),
    addresses: async () => [{ address: '127.0.0.1', name: 'teste', primary: true, virtual: false }],
    // sem consultar o Windows de verdade (o teste da consulta injeta a resposta)
    network: opts.network ?? (async () => null),
    ...(opts.networkRecheckMs !== undefined ? { networkRecheckMs: opts.networkRecheckMs } : {}),
  });
  const mw = createProjectMiddleware({
    roots: { local: join(work, 'projects'), fixture: join(FIXTURE_DIR, '..') },
    cacheDir: join(work, 'cache'),
    playerDist: opts.playerDist ?? player,
    routes: [route],
    noRouteFiles: true,
    log: (m: string) => console.log('LOG', m),
  });
  const server = createServer((req, res) =>
    mw(req, res, () => {
      res.statusCode = 404;
      res.end();
    }),
  );
  await new Promise<void>((ok) => server.listen(0, opts.host ?? '127.0.0.1', () => ok()));
  const port = (server.address() as AddressInfo).port;
  return {
    base: `http://127.0.0.1:${port}`,
    route,
    server,
    close: async () => {
      await route.closeAll();
      server.closeAllConnections();
      await new Promise<void>((done) => server.close(() => done()));
    },
  };
}

const trusted = (base: string) => ({
  'content-type': 'application/json',
  [EDITOR_WRITE_HEADER]: '1',
  origin: base,
});

async function post<T>(
  r: Running,
  action: string,
  body: unknown,
): Promise<{ status: number; json: T | null; text: string }> {
  const res = await fetch(`${r.base}/__vnbobo/preview/${action}`, {
    method: 'POST',
    headers: trusted(r.base),
    body: JSON.stringify(body),
  });
  const text = await res.text();
  let json: T | null = null;
  try {
    json = JSON.parse(text) as T;
  } catch {
    json = null;
  }
  return { status: res.status, json, text };
}

async function status(r: Running, session: string): Promise<{ code: number; body: PhoneStatus | null }> {
  const res = await fetch(`${r.base}/__vnbobo/preview/status?session=${session}`, { headers: trusted(r.base) });
  return { code: res.status, body: res.ok ? ((await res.json()) as PhoneStatus) : null };
}

/** Lê eventos SSE até `want` aparecer. */
async function sseUntil(
  reader: ReadableStreamDefaultReader<Uint8Array>,
  want: (d: { type: string; v: number }) => boolean,
  buf: { text: string },
): Promise<{ type: string; v: number }> {
  const dec = new TextDecoder();
  for (;;) {
    const m = /data: (\{[^\n]*\})\n\n/.exec(buf.text);
    if (m) {
      buf.text = buf.text.slice((m.index ?? 0) + m[0].length);
      const d = JSON.parse(m[1] as string) as { type: string; v: number };
      if (want(d)) return d;
      continue;
    }
    const { value, done } = await reader.read();
    if (done) throw new Error('SSE fechou');
    buf.text += dec.decode(value, { stream: true });
  }
}

const running: Running[] = [];
afterEach(async () => {
  for (const r of running.splice(0)) await r.close();
});

async function start(
  opts: Parameters<typeof editorServer>[0] = {},
): Promise<{ r: Running; s: PhoneStart; phone: string }> {
  const r = await editorServer(opts);
  running.push(r);
  const res = await post<PhoneStart>(r, 'start', { root: 'fixture', id: 'minimal' });
  expect(res.status).toBe(200);
  const s = res.json as PhoneStart;
  return { r, s, phone: `http://127.0.0.1:${s.port}/${s.session}` };
}

describe('Jogar no Celular — rota do servidor do editor', () => {
  it('só o editor aberto neste PC abre a prévia (sem o cabeçalho/origem = 403); projeto inválido = 400/404', async () => {
    const r = await editorServer();
    running.push(r);
    const plain = await fetch(`${r.base}/__vnbobo/preview/start`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ root: 'fixture', id: 'minimal' }),
    });
    expect(plain.status).toBe(403);
    const other = await fetch(`${r.base}/__vnbobo/preview/start`, {
      method: 'POST',
      headers: { ...trusted(r.base), origin: 'http://site-mal.example' },
      body: JSON.stringify({ root: 'fixture', id: 'minimal' }),
    });
    expect(other.status).toBe(403);
    expect((await post(r, 'start', { root: 'local', id: '../x' })).status).toBe(400);
    expect((await post(r, 'start', { root: 'fixture', id: 'nao-existe' })).status).toBe(404);
    expect((await post(r, 'push', { session: 'f'.repeat(32), project: null, sections: [] })).status).toBe(404);
    expect(r.route.sessions()).toHaveLength(0);
  });

  it('sem o player construído: 409 com a instrução', async () => {
    const r = await editorServer({ playerDist: join(work, 'sem-player') });
    running.push(r);
    const res = await post(r, 'start', { root: 'fixture', id: 'minimal' });
    expect(res.status).toBe(409);
    expect(res.text).toContain('npm run build -w @vnbobo/player');
  });

  it('o celular entra com o token: player empacotado + recarga; sem token = 403; sem mapas', async () => {
    const { s, phone } = await start();
    expect(s.session).toMatch(/^[0-9a-f]{32}$/);
    expect(s.addresses[0]?.primary).toBe(true);
    const index = await fetch(`${phone}/`);
    expect(index.status).toBe(200);
    const html = await index.text();
    expect(html).toContain('./assets/app.js');
    // F6 (L04-B): a recarga é um ARQUIVO e a página sai com a CSP do site antes de qualquer script (nada embutido)
    expect(html).toContain('<script src="./__live.js?v=0"></script>');
    expect(html).toContain(`content="script-src 'self'; object-src 'none'; base-uri 'self'; worker-src 'self'"`);
    expect(html.indexOf('Content-Security-Policy')).toBeLessThan(html.indexOf('<script'));
    expect(html).not.toMatch(/<script(?![^>]*\bsrc=)[^>]*>/);
    const liveJs = await fetch(`${phone}/__live.js?v=0`);
    expect(liveJs.status).toBe(200);
    expect(liveJs.headers.get('content-type')).toContain('javascript');
    expect(await liveJs.text()).toContain("new EventSource('./__live')");
    expect((await fetch(`${phone}/assets/app.js`)).status).toBe(200);
    const root = `http://127.0.0.1:${s.port}`;
    expect((await fetch(`${root}/`)).status).toBe(403);
    expect((await fetch(`${root}/assets/app.js`)).status).toBe(403);
    expect((await fetch(`${root}/${'0'.repeat(32)}/`)).status).toBe(403);
    expect((await fetch(`${root}/${s.session.slice(0, 31)}/`)).status).toBe(403);
    expect((await fetch(`${phone}/sw.js.map`)).status).toBe(404);
    expect((await fetch(`${phone}/..%2f..%2fpackage.json`)).status).toBeGreaterThanOrEqual(400);
    expect((await fetch(`${phone}/game/../project.json`)).status).not.toBe(200);
    const redirect = await fetch(phone, { redirect: 'manual' });
    expect(redirect.status).toBe(301);
    expect((await fetch(`${phone}/game/project.json`, { method: 'POST' })).status).toBe(405);
  });

  it('o jogo sai com as regras do build: projeto, manifesto válido, pedaços e imagens', async () => {
    const { phone } = await start();
    const project = await (await fetch(`${phone}/game/project.json`)).json();
    expect(validateProject(project).ok).toBe(true);
    const manifest = await (await fetch(`${phone}/game/build.json`)).json();
    const mv = validateBuildManifest(manifest);
    expect(mv.ok).toBe(true);
    if (!mv.ok) return;
    expect(mv.value.sections['demo/main']).toEqual(['chapters/demo/main.0.json']);
    const chunk = await (await fetch(`${phone}/game/chapters/demo/main.0.json`)).json();
    const cv = validateSectionFile(chunk);
    expect(cv.ok).toBe(true);
    if (cv.ok) expect(cv.value.slides.map((x) => x.id)).toEqual(['demo.s256', 'demo.s257', 'demo.s258', 'demo.s259']);
    const keys = Object.keys(mv.value.images);
    expect(keys.length).toBeGreaterThan(0);
    const img = await fetch(`${phone}/game/${mv.value.images[keys[0] as string]?.file}`);
    expect(img.status).toBe(200);
    expect(img.headers.get('content-type')).toMatch(/^image\//);
    expect((await img.arrayBuffer()).byteLength).toBeGreaterThan(0);
    expect((await fetch(`${phone}/game/variant/zzz`)).status).toBe(400);
    expect((await fetch(`${phone}/game/${mv.value.fontsCss}`)).status).toBe(200);
    expect((await fetch(`${phone}/game/nada.json`)).status).toBe(404);
  });

  it('alteração NÃO gravada chega ao celular (sobreposição em memória, disco intacto) e ele recarrega', async () => {
    const { r, s, phone } = await start();
    const file = join(FIXTURE_DIR, 'chapters', 'demo', 'main.json');
    const before = { text: readFileSync(file, 'utf8'), mtime: statSync(file).mtimeMs };
    // o celular abre a página e o SSE
    const ctl = new AbortController();
    const live = await fetch(`${phone}/__live`, { signal: ctl.signal });
    expect(live.headers.get('content-type')).toContain('text/event-stream');
    const reader = live.body!.getReader();
    const buf = { text: '' };
    expect(await sseUntil(reader, (d) => d.type === 'hello', buf)).toEqual({ type: 'hello', v: 0 });
    const st1 = await status(r, s.session);
    expect(st1.body).toEqual({ phones: 1, ever: true, version: 0 });
    // o editor manda a seção com o texto mudado
    const section = JSON.parse(before.text) as SectionFile;
    const fala = section.slides[1]!.objects.find((o) => o.id === 'demo.s257/5') as ShapeObject;
    fala.text!.paragraphs[0]!.runs[0]!.text = 'Texto editado no editor';
    const pushed = await post<PhoneStatus>(r, 'push', {
      session: s.session,
      project: null,
      sections: [section],
      slide: 'demo.s257',
    });
    expect(pushed.status).toBe(200);
    expect(pushed.json).toMatchObject({ phones: 1, version: 1 });
    expect(await sseUntil(reader, (d) => d.type === 'reload', buf)).toEqual({ type: 'reload', v: 1 });
    const chunk = (await (await fetch(`${phone}/game/chapters/demo/main.0.json`)).json()) as SectionFile;
    expect(JSON.stringify(chunk)).toContain('Texto editado no editor');
    // a página servida de novo já sabe a versão (o "hello" não recarrega à toa) — no endereço do script de recarga
    expect(await (await fetch(`${phone}/`)).text()).toContain('<script src="./__live.js?v=1"></script>');
    expect(await (await fetch(`${phone}/__live.js?v=1`)).text()).toContain('var v=1;');
    expect(readFileSync(file, 'utf8')).toBe(before.text);
    expect(statSync(file).mtimeMs).toBe(before.mtime);
    // envio vazio = volta ao gravado
    await post(r, 'push', { session: s.session, project: null, sections: [], slide: null });
    const back = (await (await fetch(`${phone}/game/chapters/demo/main.0.json`)).json()) as SectionFile;
    expect(JSON.stringify(back)).not.toContain('Texto editado no editor');
    ctl.abort();
    await new Promise((ok) => setTimeout(ok, 100));
    expect((await status(r, s.session)).body).toMatchObject({ phones: 0, ever: true, version: 2 });
  });

  it('envio inválido é recusado (422) e não muda o que o celular vê', async () => {
    const { r, s, phone } = await start();
    const bad = await post(r, 'push', {
      session: s.session,
      project: null,
      sections: [{ format: 'novelo/1', slides: 3 }],
    });
    expect(bad.status).toBe(422);
    const badProject = await post(r, 'push', { session: s.session, project: { id: 1 }, sections: [] });
    expect(badProject.status).toBe(422);
    expect((await status(r, s.session)).body?.version).toBe(0);
    expect((await fetch(`${phone}/game/project.json`)).status).toBe(200);
  });

  it('W19 (fechamento): o que o build não publica (asset `other`, ex. EMF) sai do celular como da versão publicada', async () => {
    const { r, s, phone } = await start();
    const project = JSON.parse(readFileSync(join(FIXTURE_DIR, 'project.json'), 'utf8')) as {
      assets: Record<string, { kind: string; mime: string }>;
    };
    const id = 'b0bddbff73a4d537';
    // antes: a imagem do slide 1 é publicada (vai ao celular)
    const before = (await (await fetch(`${phone}/game/chapters/demo/main.0.json`)).json()) as SectionFile;
    expect(before.slides[0]!.objects.find((o) => o.id === 'demo.s256/2')?.kind).toBe('image');
    // o editor manda o projeto com o asset num formato que o navegador não mostra (o importador marca `other`)
    project.assets[id] = { ...project.assets[id]!, kind: 'other', mime: 'image/emf' };
    const pushed = await post<PhoneStatus>(r, 'push', { session: s.session, project, sections: [], slide: null });
    expect(pushed.status).toBe(200);
    const chunk = (await (await fetch(`${phone}/game/chapters/demo/main.0.json`)).json()) as SectionFile;
    expect(validateSectionFile(chunk).ok).toBe(true);
    const obj = chunk.slides[0]!.objects.find((o) => o.id === 'demo.s256/2');
    expect(obj?.kind).toBe('shape'); // forma vazia na mesma caixa, sem pedir o arquivo
    expect(JSON.stringify(chunk)).not.toContain(id);
    const pj = await (await fetch(`${phone}/game/project.json`)).json();
    expect(validateProject(pj).ok).toBe(true);
    // o disco não mudou: sem a sobreposição, a imagem volta
    await post(r, 'push', { session: s.session, project: null, sections: [], slide: null });
    const back = (await (await fetch(`${phone}/game/chapters/demo/main.0.json`)).json()) as SectionFile;
    expect(back.slides[0]!.objects.find((o) => o.id === 'demo.s256/2')?.kind).toBe('image');
  });

  it('fechar a janela derruba a prévia; abrir de novo troca o token (o QR antigo deixa de valer)', async () => {
    const { r, s, phone } = await start();
    expect((await fetch(`${phone}/`)).status).toBe(200);
    const again = await post<PhoneStart>(r, 'start', { root: 'fixture', id: 'minimal' });
    const s2 = again.json as PhoneStart;
    expect(s2.session).not.toBe(s.session);
    await expect(fetch(`${phone}/`)).rejects.toThrow();
    expect(r.route.sessions()).toHaveLength(1);
    const stop = await post(r, 'stop', { session: s2.session });
    expect(stop.status).toBe(204);
    await expect(fetch(`http://127.0.0.1:${s2.port}/${s2.session}/`)).rejects.toThrow();
    expect((await status(r, s2.session)).code).toBe(404);
    expect(r.route.sessions()).toHaveLength(0);
  });

  it('sem notícia do editor (aba fechada sem avisar), a prévia fecha sozinha', async () => {
    const { r, s } = await start({ expireMs: 400 });
    await new Promise((ok) => setTimeout(ok, 1500));
    expect(r.route.sessions()).toHaveLength(0);
    await expect(fetch(`http://127.0.0.1:${s.port}/${s.session}/`)).rejects.toThrow();
  });

  it('rede/firewall do Windows: o adaptador do QR é consultado na abertura, o estado traz o aviso e reconsulta sem celular', async () => {
    const asked: (string | null)[] = [];
    let answer: PhoneNetwork = {
      name: 'Casa',
      category: 'public',
      firewall: { public: 'blocked', private: 'none', domain: 'none' },
    };
    const { r, s } = await start({
      network: async (adapter) => {
        asked.push(adapter);
        return answer;
      },
      networkRecheckMs: 50,
    });
    expect(asked).toEqual(['teste']);
    await new Promise((ok) => setTimeout(ok, 20));
    expect((await status(r, s.session)).body?.network).toEqual(answer);
    // o autor troca a rede para Privada com a janela aberta: a próxima consulta traz o novo estado
    answer = { name: 'Casa', category: 'private', firewall: { public: 'blocked', private: 'allowed', domain: 'none' } };
    await new Promise((ok) => setTimeout(ok, 80));
    await status(r, s.session);
    await new Promise((ok) => setTimeout(ok, 20));
    expect((await status(r, s.session)).body?.network?.category).toBe('private');
    expect(asked.length).toBeGreaterThanOrEqual(2);
  });

  it('lê a consulta do PowerShell (lista ou objeto único; registro ilegível = regras nulas)', () => {
    expect(
      parseNetworkReport(
        '{"profiles":{"alias":"Wi-Fi","name":"Casa","category":"Public"},"rules":["v2.10|Action=Block|Dir=In"]}',
      ),
    ).toEqual({
      profiles: [{ alias: 'Wi-Fi', name: 'Casa', category: 'Public' }],
      rules: ['v2.10|Action=Block|Dir=In'],
    });
    expect(parseNetworkReport('{"profiles":[],"rules":null}')).toEqual({ profiles: [], rules: null });
    expect(parseNetworkReport('{"profiles":[],"rules":"v2.10|Action=Allow"}')?.rules).toEqual(['v2.10|Action=Allow']);
    expect(parseNetworkReport('')).toBeNull();
    expect(parseNetworkReport('aviso do PowerShell')).toBeNull();
  });

  it('endereços: o da rota padrão primeiro, os virtuais por último', () => {
    const ranked = rankAddresses(
      [
        { address: '172.20.0.1', name: 'vEthernet (WSL)', virtual: true },
        { address: '10.0.0.5', name: 'Ethernet 2', virtual: false },
        { address: '192.168.15.4', name: 'Wi-Fi', virtual: false },
        { address: '169.254.3.3', name: 'Bluetooth', virtual: true },
      ],
      '10.0.0.5',
    );
    expect(ranked.map((a) => a.address)).toEqual(['10.0.0.5', '192.168.15.4', '172.20.0.1', '169.254.3.3']);
    expect(ranked.map((a) => a.primary)).toEqual([true, false, false, false]);
    expect(rankAddresses([{ address: '192.168.0.2', name: 'Wi-Fi', virtual: false }], null)[0]?.primary).toBe(false);
  });
});

/** O PC tem um endereço de rede de verdade (não só o loopback)? */
const lan = (await lanAddresses()).find((a) => !a.virtual) ?? null;

describe.skipIf(!lan)('Jogar no Celular — pela REDE (IP deste PC)', () => {
  it('a prévia responde pelo IP da rede COM token (sem token = 403) e o servidor do editor recusa quem vem da rede', async () => {
    const address = (lan as { address: string }).address;
    // o servidor do editor escutando em TODAS as interfaces (pior caso): a guarda é por endereço
    const { s } = await start({ host: '0.0.0.0', routeHost: '0.0.0.0' });
    const r = running[0] as Running;
    const editorPort = (r.server.address() as AddressInfo).port;
    const t0 = performance.now();
    const page = await fetch(`http://${address}:${s.port}/${s.session}/`);
    const html = await page.text();
    const js = await fetch(`http://${address}:${s.port}/${s.session}/assets/app.js`);
    const ms = performance.now() - t0;
    expect(page.status).toBe(200);
    expect(html).toContain('__live');
    expect(js.status).toBe(200);
    expect(ms).toBeLessThan(5000);
    expect((await fetch(`http://${address}:${s.port}/`)).status).toBe(403);
    // token errado = o certo com o último dígito TROCADO (garantidamente diferente)
    const wrong = s.session.slice(0, -1) + (s.session.endsWith('0') ? '1' : '0');
    expect((await fetch(`http://${address}:${s.port}/${wrong}/`)).status).toBe(403);
    // o editor (mesma máquina, mas chegando pelo IP da rede — como um celular chegaria): 403
    const ed = await fetch(`http://${address}:${editorPort}/__vnbobo/api/projects`);
    expect(ed.status).toBe(403);
    const edPreview = await fetch(`http://${address}:${editorPort}/__vnbobo/preview/status?session=${s.session}`, {
      headers: { [EDITOR_WRITE_HEADER]: '1' },
    });
    expect(edPreview.status).toBe(403);
  });
});

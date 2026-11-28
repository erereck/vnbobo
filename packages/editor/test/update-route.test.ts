// @vitest-environment node
/**
 * Rota `/__vnbobo/update/…` (F7, U1 — PLANO_F7 U1 (h), F7_DESENHO §18) montada no servidor de verdade do lançador
 * (`startLauncher` com `routes`): leitura livre; todo pedido de escrita (Atualizar, Voltar, Procurar, Opções) só
 * com a guarda de gravação — sem o cabeçalho do editor, de outro site (`Origin`/`Sec-Fetch-Site`) → 403 e o
 * atualizador NEM é consultado. Fora do pacote com versões: `mode: 'repo'` e escrita recusada.
 */
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, afterEach, describe, expect, it, vi } from 'vitest';
import { createUpdateRoute, ROUTE } from '../dev/update-route.ts';
import type { RouteContext } from '../dev/project-server.ts';
import { startLauncher, type RunningLauncher } from '../launcher/server.ts';
import type { Updater } from '../launcher/update/updater.ts';
import type { UpdateStartReply, UpdateStatus } from '../src/update/protocol.ts';
import { updateScenario, type UpdateScenario } from './update-support.ts';
import { readCurrent } from '../launcher/update/layout.ts';

const root = mkdtempSync(join(tmpdir(), 'vnbobo-update-route-'));
const dist = join(root, 'dist');
mkdirSync(dist, { recursive: true });
writeFileSync(join(dist, 'index.html'), '<!doctype html><title>VNbobo</title>');
const running: RunningLauncher[] = [];
let sc: UpdateScenario | null = null;

afterEach(async () => {
  for (const r of running.splice(0)) await r.close();
  await sc?.cleanup();
  sc = null;
});
afterAll(() => rmSync(root, { recursive: true, force: true }));

async function launch(resolve: () => Updater | null): Promise<string> {
  const r = await startLauncher({
    dist,
    projectsDir: join(root, 'Projetos'),
    cacheDir: join(root, 'cache'),
    port: 0,
    log: () => undefined,
    routes: [createUpdateRoute(resolve)],
  });
  running.push(r);
  return `http://127.0.0.1:${r.port}/__vnbobo/update`;
}

const EDITOR = { 'X-VNbobo-Editor': '1', 'Content-Type': 'application/json' };

describe('guarda de gravação', () => {
  it('POST sem o cabeçalho do editor, com Origin de outro site ou Sec-Fetch-Site cross-site → 403; o atualizador nem é consultado', async () => {
    const resolve = vi.fn<() => Updater | null>(() => null);
    const base = await launch(resolve);
    for (const action of ['apply', 'rollback', 'check', 'settings']) {
      const attempts: Record<string, string>[] = [
        {},
        { ...EDITOR, Origin: 'https://site-malicioso.example' },
        { ...EDITOR, 'Sec-Fetch-Site': 'cross-site' },
        { ...EDITOR, 'Sec-Fetch-Site': 'same-site' },
      ];
      for (const headers of attempts) {
        const r = await fetch(`${base}/${action}`, { method: 'POST', headers, body: '{"enabled":false}' });
        expect(r.status, `${action} ${JSON.stringify(headers)}`).toBe(403);
      }
    }
    expect(resolve).not.toHaveBeenCalled();
  });

  it('pedido de fora do próprio PC (trusted = false no contexto) → 403 sem chamar o atualizador', async () => {
    const resolve = vi.fn<() => Updater | null>(() => null);
    const route = createUpdateRoute(resolve);
    const sent: number[] = [];
    const ctx = {
      parts: ['apply'],
      trusted: false,
      send: (status: number) => void sent.push(status),
    } as unknown as RouteContext;
    await route.handle({ method: 'POST' } as IncomingMessage, {} as ServerResponse, ctx);
    expect(sent).toEqual([403]);
    expect(resolve).not.toHaveBeenCalled();
  });

  it('ação desconhecida = 404; GET numa ação de escrita = 405; POST no status = 405', async () => {
    const base = await launch(() => null);
    expect((await fetch(`${base}/instalar-tudo`)).status).toBe(404);
    expect((await fetch(`${base}/apply`)).status).toBe(405);
    expect((await fetch(`${base}/status`, { method: 'POST', headers: EDITOR })).status).toBe(405);
  });
});

describe('fora do pacote com versões', () => {
  it('status = repo; escrita confiável = 409 not-portable', async () => {
    const base = await launch(() => null);
    const s = (await (await fetch(`${base}/status`)).json()) as UpdateStatus;
    expect(s.mode).toBe('repo');
    const r = await fetch(`${base}/apply`, { method: 'POST', headers: EDITOR, body: '{}' });
    expect(r.status).toBe(409);
    expect(((await r.json()) as UpdateStartReply).error?.code).toBe('not-portable');
  });

  it('a ROTA de verdade no repositório (`repoRoot` = raiz do repositório) responde repo', async () => {
    const r = await startLauncher({
      dist,
      projectsDir: join(root, 'Projetos2'),
      cacheDir: join(root, 'cache'),
      port: 0,
      log: () => undefined,
      routes: [ROUTE],
    });
    running.push(r);
    const s = (await (await fetch(`http://127.0.0.1:${r.port}/__vnbobo/update/status`)).json()) as UpdateStatus;
    expect(s).toMatchObject({ mode: 'repo', available: null, version: null });
  });
});

describe('no pacote', () => {
  it('status com a versão nova; Procurar; Opções; Atualizar = 202 e reinício pedido', async () => {
    sc = await updateScenario({ version: '0.8.0' });
    await sc.release({ version: '0.9.0', notes: ['Novidade'] });
    const u = sc.updater('0.8.0');
    const base = await launch(() => u);
    let s = (await (await fetch(`${base}/status`)).json()) as UpdateStatus;
    expect(s).toMatchObject({ mode: 'portable', version: '0.8.0', configured: true, available: null });
    s = (await (await fetch(`${base}/check`, { method: 'POST', headers: EDITOR, body: '{}' })).json()) as UpdateStatus;
    expect(s.available?.version).toBe('0.9.0');
    // Opções: corpo inválido = 400; válido = grava
    expect(
      (await fetch(`${base}/settings`, { method: 'POST', headers: EDITOR, body: '{"enabled":"sim"}' })).status,
    ).toBe(400);
    s = (await (
      await fetch(`${base}/settings`, { method: 'POST', headers: EDITOR, body: '{"enabled":false}' })
    ).json()) as UpdateStatus;
    expect(s.enabled).toBe(false);
    // Atualizar
    const r = await fetch(`${base}/apply`, { method: 'POST', headers: EDITOR, body: '{}' });
    expect(r.status).toBe(202);
    expect(((await r.json()) as UpdateStartReply).started).toBe(true);
    await u.idle();
    s = (await (await fetch(`${base}/status`)).json()) as UpdateStatus;
    expect(s.restarting).toEqual({ to: '0.9.0' });
    expect(readCurrent(sc.layout)).toBe('0.9.0');
    expect(sc.restarts).toEqual([{ from: '0.8.0', to: '0.9.0' }]);
    // 2º pedido durante/depois do reinício = 409 busy
    const again = await fetch(`${base}/apply`, { method: 'POST', headers: EDITOR, body: '{}' });
    expect(again.status).toBe(409);
    expect(((await again.json()) as UpdateStartReply).error?.code).toBe('busy');
  });
});

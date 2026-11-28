// @vitest-environment happy-dom
/**
 * Registro dos módulos da engine no player (F2b — dono: arquiteto dos minigames, `docs/PLANO_F2.md`):
 * por padrão só os módulos PRONTOS de `@vnbobo/modules` entram no jogo (o resto vira o cartão do modo
 * história); `?dev=1&modules=…` registra também os em teste; sem `?dev=1` o parâmetro é ignorado.
 *
 * Fixture `minimal` (o slide `demo.s258` é um desafio com `module: battle`). O teste NÃO depende do status da
 * batalha (que vira `ready` quando a G8 aplicar o perfil): a declaração `battle` do projeto é apontada para um
 * módulo ESQUELETO do registro (status `stub`: o `create` lança `NotImplementedError` por contrato) — hoje o
 * `hovermaze`, mantido no registro como reservado (decisão W5 do arquiteto, pedido 6 da G5). Sem nenhum
 * esqueleto no registro, os 2 casos que precisam dele são pulados e o 1º caso avisa.
 */
import type { BuildManifest } from '@vnbobo/format';
import { BUILTIN_MODULES } from '@vnbobo/modules';
import { createMemoryBackend, type AudioContextLike } from '@vnbobo/runtime';
import { afterEach, describe, expect, it } from 'vitest';
import project from '../../format/fixtures/minimal/project.json' with { type: 'json' };
import section from '../../format/fixtures/minimal/chapters/demo/main.json' with { type: 'json' };
import { bootPlayer, parsePlayerUrl, type PlayerApp } from '../src/index.ts';

/** Um módulo esqueleto do registro (`stub`): o `create` lança por contrato. */
const STUB = BUILTIN_MODULES.find((m) => m.status === 'stub');
/** O projeto da fixture com a declaração `battle` (o ID do projeto fica) apontando para o esqueleto. */
const stubProject = {
  ...project,
  modules: project.modules.map((d) => (d.id === 'battle' && STUB ? { ...d, entry: `builtin:${STUB.name}` } : d)),
};

const manifest: BuildManifest = {
  format: 'novelo-build/1',
  projectId: 'minimal',
  builtAt: '2026-10-12T00:00:00.000Z',
  engineVersion: '0.0.0',
  images: {
    b0bddbff73a4d537: { file: 'media/b0bddbff73a4d537.webp', mime: 'image/webp', bytes: 10, w: 4, h: 4 },
  },
  media: {},
  fontsCss: 'fonts/fonts.css',
  sections: { 'demo/main': ['chapters/demo/main.0.json'] },
  chunkSlides: 50,
  tables: {},
  totalBytes: 10,
};
const files: Record<string, unknown> = {
  'project.json': stubProject,
  'build.json': manifest,
  'chapters/demo/main.0.json': section,
};
const fakeFetch = (url: string) => {
  const body = files[url.replace(/^.*\/game\//, '')];
  return Promise.resolve({
    ok: body !== undefined,
    status: body !== undefined ? 200 : 404,
    json: () => Promise.resolve(JSON.parse(JSON.stringify(body)) as unknown),
  });
};
const audioContext = (): AudioContextLike => {
  const param = () => ({ value: 1, setValueAtTime() {}, linearRampToValueAtTime() {}, cancelScheduledValues() {} });
  return {
    state: 'running',
    currentTime: 0,
    destination: {},
    resume: () => Promise.resolve(),
    suspend: () => Promise.resolve(),
    close: () => Promise.resolve(),
    createGain: () => ({ gain: param(), connect() {} }),
    decodeAudioData: () => Promise.resolve({}),
    createBufferSource: () => ({ connect() {}, start() {}, stop() {} }),
    createMediaElementSource: () => ({ connect() {} }),
  } as unknown as AudioContextLike;
};

const apps: PlayerApp[] = [];
afterEach(() => {
  for (const a of apps.splice(0)) a.destroy();
  document.body.innerHTML = '';
});

async function boot(search: string): Promise<{ app: PlayerApp; root: HTMLElement }> {
  const root = document.createElement('div');
  root.style.width = '800px';
  root.style.height = '360px';
  document.body.appendChild(root);
  const app = await bootPlayer({
    root,
    params: parsePlayerUrl(search),
    deps: { fetch: fakeFetch, backend: createMemoryBackend(), audioContext, skipTransitions: true, fonts: false },
  });
  apps.push(app);
  await app.hooks.ready;
  await app.hooks.tapToPlay?.();
  return { app, root };
}

async function until(cond: () => boolean, ms = 3000): Promise<void> {
  const t0 = Date.now();
  while (!cond()) {
    if (Date.now() - t0 > ms) throw new Error('condição não chegou');
    await new Promise((r) => setTimeout(r, 10));
  }
}

describe('módulos da engine no player', () => {
  it('?modules= é lido da URL', () => {
    expect(parsePlayerUrl('?dev=1&modules=heli,bird').modules).toBe('heli,bird');
    expect('modules' in parsePlayerUrl('?dev=1')).toBe(false);
  });

  it('há um módulo esqueleto (stub) no registro para os casos abaixo', () => {
    expect(STUB, 'nenhum módulo stub no registro: aponte estes testes para outro esqueleto').toBeDefined();
  });

  it.skipIf(!STUB)('padrão: módulo ainda não pronto NÃO é registrado — o desafio mostra o cartão', async () => {
    const { root } = await boot('?slide=demo.s258&modules=battle');
    // sem ?dev=1 o parâmetro é ignorado
    await until(() => root.querySelector('[data-nv-action="win"]') !== null);
  });

  it.skipIf(!STUB)(
    '?dev=1&modules=battle registra o esqueleto (pelo ID do projeto): o módulo roda no lugar do cartão; a falha vai para os erros e conta como PULAR (o jogo segue)',
    async () => {
      const { app, root } = await boot('?slide=demo.s258&dev=1&modules=battle');
      await until(() => (app.hooks.game?.()?.errors() ?? []).some((e) => e.includes('módulo battle')));
      expect(root.querySelector('[data-nv-action="win"]')).toBeNull();
      const errors = app.hooks.game?.()?.errors().join('\n');
      expect(errors).toContain('módulo battle');
      expect(errors).toContain('Não implementado');
      // pular = vencer: as ações do resultado rodam (recompensa + destino), como no cartão
      await until(() => app.hooks.slide() === 'demo.s259');
      expect(app.hooks.game?.()?.state.vars['money']).toBe(250);
    },
  );
});

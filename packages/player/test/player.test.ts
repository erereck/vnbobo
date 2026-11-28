import { emptyPlayerProfile, type BuildManifest, type Project, type SectionFile, type Slide } from '@vnbobo/format';
import { createMemoryBackend, type AudioContextLike } from '@vnbobo/runtime';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import project from '../../format/fixtures/minimal/project.json' with { type: 'json' };
import section from '../../format/fixtures/minimal/chapters/demo/main.json' with { type: 'json' };
import {
  bootPlayer,
  createBuildAssetResolver,
  parsePlayerUrl,
  profileCondition,
  type PlayerApp,
} from '../src/index.ts';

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

describe('parâmetros de URL', () => {
  it('padrões', () => {
    expect(parsePlayerUrl('')).toEqual({ mode: 'static', dev: false, game: './game/' });
  });
  it('still/mode/dev/seed/game', () => {
    expect(parsePlayerUrl('?still=ep3.s300&mode=end&dev=1&seed=abc&game=/x')).toEqual({
      still: 'ep3.s300',
      mode: 'end',
      dev: true,
      seed: 'abc',
      game: '/x/',
    });
  });
});

describe('resolver de assets do build', () => {
  it('usa a variante do manifesto e cai para media/ quando falta', () => {
    const r = createBuildAssetResolver(manifest, 'https://x.test/jogo/game/');
    expect(r.imageUrl({ asset: 'b0bddbff73a4d537' })).toBe('https://x.test/jogo/game/media/b0bddbff73a4d537.webp');
    expect(r.mediaUrl('0123456789abcdef')).toBe('https://x.test/jogo/game/media/0123456789abcdef');
  });
});

describe('desbloqueio de capítulos (perfil)', () => {
  it('unlockWhen avaliado contra o perfil: completed()/flag(); condição inválida libera', () => {
    const p = emptyPlayerProfile('minimal');
    const cond = profileCondition(p);
    expect(cond('completed("demo")')).toBe(false);
    p.completedChapters.push('demo');
    expect(profileCondition(p)('completed("demo") && !flag("x")')).toBe(true);
    expect(cond('???')).toBe(true);
  });
});

// ---------------------------------------------------------------------------
// bootPlayer em happy-dom (fetch falso servindo a fixture)
// ---------------------------------------------------------------------------

const files: Record<string, unknown> = {
  'project.json': project,
  'build.json': manifest,
  'chapters/demo/main.0.json': section,
};

function fakeFetch(url: string): Promise<{ ok: boolean; status: number; json(): Promise<unknown> }> {
  const key = url.replace(/^.*\/game\//, '');
  const body = files[key];
  return Promise.resolve({
    ok: body !== undefined,
    status: body !== undefined ? 200 : 404,
    json: () => Promise.resolve(JSON.parse(JSON.stringify(body)) as unknown),
  });
}

function fakeAudioContext(): AudioContextLike {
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
}

let apps: PlayerApp[] = [];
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
    deps: {
      fetch: fakeFetch,
      backend: createMemoryBackend(),
      audioContext: fakeAudioContext,
      skipTransitions: true,
      fonts: false,
      // o desafio do fixture (`builtin:battle` sem `params.enemy`) é o CARTÃO destes testes: sem módulos registrados
      // (com a batalha `ready` — W6 —, o registro padrão a rodaria no lugar do cartão)
      modules: [],
    },
  });
  apps.push(app);
  return { app, root };
}

const click = (root: HTMLElement, action: string): void => {
  const b = root.querySelector(`[data-nv-action="${action}"]`) as HTMLButtonElement | null;
  if (!b) throw new Error(`botão ${action} não está na tela (${root.ownerDocument.body.innerHTML.slice(0, 300)})`);
  b.click();
};

async function until(cond: () => boolean, ms = 3000): Promise<void> {
  const t0 = Date.now();
  while (!cond()) {
    if (Date.now() - t0 > ms) throw new Error('condição não chegou');
    await new Promise((r) => setTimeout(r, 10));
  }
}

describe('bootPlayer (happy-dom)', () => {
  it('"Toque para jogar" → título → Novo jogo → slide inicial; botão de pausa ≥ 44 px na tela', async () => {
    const { app, root } = await boot('');
    await app.hooks.ready;
    expect(app.hooks.screen?.()).toBe('tap');
    click(root, 'tap-to-play');
    await until(() => app.hooks.screen?.() === 'title');
    expect(root.querySelector('[data-nv-action="continue"]')).toBeNull();
    click(root, 'new-game');
    await until(() => app.hooks.slide() === 'demo.s256');
    expect(app.hooks.screen?.()).toBe('game');
    expect(root.querySelector('.nvp-pausebtn')).not.toBeNull();
    expect(window.__vnbobo).toBe(app.hooks);
    // pausa nativa (a fixture não tem pauseSlide): menu com Continuar
    click(root, 'pause');
    await until(() => root.querySelector('[data-nv-action="resume"]') !== null);
    expect(app.hooks.game?.()?.paused).toBe(true);
    click(root, 'resume');
    await until(() => app.hooks.game?.()?.paused === false);
    // salvar no slot 1 pela pausa e aparecer "Continuar" no título
    click(root, 'pause');
    await until(() => root.querySelector('[data-nv-action="save"]') !== null);
    click(root, 'save');
    await until(() => root.querySelector('[data-nv-action="slot-1"]') !== null);
    click(root, 'slot-1');
    await until(() => root.querySelector('.nvp-toast') !== null);
    click(root, 'quit');
    await until(() => app.hooks.screen?.() === 'title' && root.querySelector('[data-nv-action="continue"]') !== null);
    click(root, 'continue');
    await until(() => app.hooks.slide() === 'demo.s256' && app.hooks.screen?.() === 'game');
  });

  it('?slide= começa direto no slide depois do toque; cartão de desafio Vencer/Perder/Pular', async () => {
    const { app, root } = await boot('?slide=demo.s258');
    await app.hooks.ready;
    await app.hooks.tapToPlay?.();
    await until(() => root.querySelector('[data-nv-action="win"]') !== null);
    expect(root.textContent).toContain('Batalha de teste');
    click(root, 'win');
    await until(() => app.hooks.slide() === 'demo.s259');
    expect(app.hooks.game?.()?.state.vars['money']).toBe(250);
  });

  it('?still= monta o slide sem interface e resolve ready', async () => {
    const { app, root } = await boot('?still=demo.s257&mode=end');
    await app.hooks.ready;
    expect(app.hooks.screen?.()).toBe('still');
    expect(root.querySelector('.nvp-screen')).toBeNull();
    expect(root.querySelector('[data-nv-slide="demo.s257"]')).not.toBeNull();
  });

  it('projeto inválido: tela de erro clara (sem quebrar)', async () => {
    files['project.json'] = { format: 'novelo/1' };
    try {
      await expect(boot('')).rejects.toThrow();
      expect(document.body.textContent).toContain('Não foi possível abrir o jogo');
    } finally {
      files['project.json'] = project;
    }
  });

  it('alvos de interface ≥ 44 px (CSS)', () => {
    const css = readFileSync(resolve(import.meta.dirname, '../src/style.css'), 'utf8');
    expect(css).toMatch(/--vnbobo-touch-min:\s*44px/);
    expect(css).toMatch(/\.nvp-btn\s*\{[^}]*min-height:\s*var\(--vnbobo-touch-min\)/);
    expect(css).toMatch(/\.nvp-pausebtn\s*\{[^}]*width:\s*var\(--vnbobo-touch-min\)/);
  });

  it('pausa sobreposta: "Salvar" da pausa abre os slots e volta PARA A PAUSA; Voltar do Android fecha os slots primeiro', async () => {
    // fixture + slide de pausa do capítulo (oculto) com "Despausar" e "Salvar" (save sem slot = seletor)
    const p = JSON.parse(JSON.stringify(project)) as Project;
    const sec = JSON.parse(JSON.stringify(section)) as SectionFile;
    const btn = (id: string, x: number, click: Slide['onEnter']): Slide['objects'][number] =>
      ({
        id,
        name: id,
        kind: 'shape',
        x,
        y: 10,
        w: 120,
        h: 60,
        ui: true,
        geometry: { preset: 'rect' },
        fill: { type: 'solid', color: '#334455' },
        on: { click: click ?? [] },
      }) as Slide['objects'][number];
    sec.slides.push({
      id: 'demo.s260',
      hidden: true,
      background: { type: 'solid', color: '#000000' },
      objects: [btn('demo.s260/1', 10, [{ do: 'resume' }]), btn('demo.s260/2', 200, [{ do: 'save' }])],
      advance: { onClick: false },
    } as Slide);
    const ch = p.chapters[0] as Project['chapters'][number];
    ch.sections[0]?.slides.push('demo.s260');
    const main = ch.sections[0] as Project['chapters'][number]['sections'][number];
    main.hidden = [...(main.hidden ?? []), 'demo.s260'];
    ch.pauseSlide = 'demo.s260';
    const saved = { project: files['project.json'], chunk: files['chapters/demo/main.0.json'] };
    files['project.json'] = p;
    files['chapters/demo/main.0.json'] = sec;
    try {
      const { app, root } = await boot('?slide=demo.s256');
      await app.hooks.ready;
      await app.hooks.tapToPlay?.();
      await until(() => app.hooks.slide() === 'demo.s256');
      const game = () => app.hooks.game?.();
      const hasSlots = (): boolean => root.querySelector('[data-nv-action="slot-1"]') !== null;
      click(root, 'pause');
      await until(() => game()?.view?.slide.id === 'demo.s260');
      // "Salvar" da sobreposição → slots → Voltar: a pausa CONTINUA aberta
      game()?.input({ type: 'click', object: 'demo.s260/2', t: 0 });
      await until(hasSlots);
      click(root, 'back');
      await until(() => !hasSlots());
      expect(game()?.paused).toBe(true);
      expect(game()?.view?.slide.id).toBe('demo.s260');
      // salvar no slot 1: grava o slide de BAIXO e volta para a pausa
      game()?.input({ type: 'click', object: 'demo.s260/2', t: 0 });
      await until(hasSlots);
      click(root, 'slot-1');
      await until(() => root.querySelector('.nvp-toast') !== null);
      expect(game()?.paused).toBe(true);
      expect(game()?.view?.slide.id).toBe('demo.s260');
      // Voltar do Android com os slots abertos: fecha os slots (pausa continua); de novo: fecha a pausa
      game()?.input({ type: 'click', object: 'demo.s260/2', t: 0 });
      await until(hasSlots);
      window.dispatchEvent(new PopStateEvent('popstate'));
      await until(() => !hasSlots());
      expect(game()?.paused).toBe(true);
      window.dispatchEvent(new PopStateEvent('popstate'));
      await until(() => game()?.paused === false);
      expect(app.hooks.slide()).toBe('demo.s256');
      expect(root.querySelector('.nvp-screen')).toBeNull();
    } finally {
      files['project.json'] = saved.project;
      files['chapters/demo/main.0.json'] = saved.chunk;
    }
  });

  it('cartão de desafio aberto fecha (sem resultado) quando o slide sai', async () => {
    const { app, root } = await boot('?slide=demo.s258');
    await app.hooks.ready;
    await app.hooks.tapToPlay?.();
    await until(() => root.querySelector('[data-nv-action="win"]') !== null);
    await app.hooks.goto('demo.s256');
    await until(() => root.querySelector('[data-nv-action="win"]') === null);
    expect(app.hooks.slide()).toBe('demo.s256');
    expect(app.hooks.game?.()?.stats().runningLists).toBe(0);
  });

  it('aceitação da F0: o 1º slide que não carrega mostra "Tentar de novo"/"Voltar ao título" (nunca tela preta)', async () => {
    const chunk = files['chapters/demo/main.0.json'];
    delete files['chapters/demo/main.0.json']; // 404 (definitivo: sem novas tentativas)
    try {
      const { app, root } = await boot('');
      await app.hooks.ready;
      click(root, 'tap-to-play');
      await until(() => app.hooks.screen?.() === 'title');
      click(root, 'new-game');
      await until(() => root.querySelector('[data-nv-action="retry-start"]') !== null);
      expect(root.querySelector('.nvp-start-error-screen')?.textContent).toContain('Não foi possível carregar');
      expect(root.querySelector('.nvp-pausebtn')).toBeNull();
      expect(app.hooks.game?.()?.halted).toBe(true);
      expect(app.hooks.slide()).toBeNull();
      // Voltar do Android: volta ao título
      window.dispatchEvent(new PopStateEvent('popstate'));
      await until(() => root.querySelector('[data-nv-action="new-game"]') !== null);
      expect(root.querySelector('.nvp-start-error-screen')).toBeNull();
      // de novo, agora a rede volta e "Tentar de novo" começa o jogo
      click(root, 'new-game');
      await until(() => root.querySelector('[data-nv-action="retry-start"]') !== null);
      files['chapters/demo/main.0.json'] = chunk;
      click(root, 'retry-start');
      await until(() => app.hooks.slide() === 'demo.s256' && app.hooks.screen?.() === 'game');
      expect(root.querySelector('.nvp-start-error-screen')).toBeNull();
      expect(root.querySelector('.nvp-pausebtn')).not.toBeNull();
    } finally {
      files['chapters/demo/main.0.json'] = chunk;
    }
  });

  it('pausa sobreposta legível: véu escuro (com desfoque) entre o slide congelado e o pauseSlide (CSS)', () => {
    const css = readFileSync(resolve(import.meta.dirname, '../src/style.css'), 'utf8');
    expect(css).toMatch(/\.nv-slide\.nv-overlay::before\s*\{[^}]*background:\s*rgba\(0, 0, 0, 0\.5\)/);
    expect(css).toMatch(/\.nv-slide\.nv-overlay::before\s*\{[^}]*backdrop-filter:\s*blur/);
    // o HUD do capítulo (F6) também é sobreposição, mas sem o véu (W13 onda 2, Pedido 1 da L08)
    expect(css).toMatch(/\.nv-slide\.nv-overlay\[data-nv-hud\]::before\s*\{[^}]*content:\s*none/);
  });

  it('a fixture tem o que o teste usa', () => {
    const p = project as unknown as Project;
    expect((section as unknown as SectionFile).slides.map((s) => s.id)).toEqual(p.chapters[0]?.sections[0]?.slides);
  });
});

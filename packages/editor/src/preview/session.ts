/**
 * Uma PRÉVIA F5 (E12; docs/EDITOR.md §9): o MESMO jogo do celular (`createGame` do
 * `@vnbobo/runtime`, o mesmo `@vnbobo/render`) montado por cima do editor, com:
 *
 * - slides do DOCUMENTO EM MEMÓRIA (`createDocSlideSource` — nada é gravado antes);
 * - as imagens pelo `AssetResolver` do editor (inclusive as inseridas e ainda não gravadas);
 * - saves num backend de MEMÓRIA e um perfil NOVO (a prévia não suja os saves do jogador);
 * - `devMode` (F2: ir para um slide, variáveis, vencer minigame) e os módulos de minigame PRONTOS e EM
 *   TESTE (`modulesForProject(project, { include: 'beta' })`);
 * - Esc é do editor (fecha a prévia): as teclas do jogo vêm sem o `Escape` (a pausa fica no P e no ❚❚).
 *
 * Limpeza total no `dispose()`: jogo (laço, entrada, visões, temporizadores), áudio (contexto e
 * vozes), palco e telas — 100 aberturas não deixam ouvintes nem áudio para trás (teste).
 *
 * F6 (L01): os `PREVIEW_HOOKS` das tarefas (`ext.ts`) entram aqui — módulos e opções EXTRAS do jogo (os scripts
 * da L10), ouvintes de `GameEvent` (Console, "Valor agora") e SEÇÕES do painel F2 (o "disparou/esperando" das
 * regras); um gancho que lança vai para o log da prévia e é ignorado. A partida aberta é publicada para os
 * painéis do editor (`current-game.ts`, `usePreviewGame()`) e tirada no `dispose()`.
 */
import {
  compileExpr,
  emptyPlayerProfile,
  isTruthy,
  type InputBinding,
  type PlayerProfile,
  type Project,
  type SaveSlotId,
  type SlideId,
} from '@vnbobo/format';
import { modulesForProject } from '@vnbobo/modules';
import { createStage, type AssetResolver } from '@vnbobo/render';
import {
  createAudioEngine,
  createGame,
  createProfileEvalContext,
  createMemoryBackend,
  createSaveStore,
  DEFAULT_BINDINGS,
  type AudioContextLike,
  type ChallengeCard,
  type ControlsOptions,
  type Game,
  type GameEvent,
  type GameModule,
  type GameScheduler,
  type ModuleOutcome,
} from '@vnbobo/runtime';
import type { EditorDoc } from '../doc/model.ts';
import { clearPreviewGame, setPreviewGame } from './current-game.ts';
import { createDocSlideSource, type ReadJson } from './doc-source.ts';
import type { PreviewDevRow, PreviewHookDef, PreviewHookSession, PreviewSetupContext } from './ext.ts';
import { PREVIEW_HOOK_DEFS } from './hooks.ts';
import { button, h, PreviewUi } from './ui.ts';
import type { PreviewStart } from './view.ts';

/** Teclas do jogo na prévia: as do projeto, sem o Esc (no editor, Esc fecha a apresentação). */
export function previewBindings(project: Pick<Project, 'input'>): Record<string, InputBinding> {
  const all: Record<string, InputBinding> = { ...DEFAULT_BINDINGS, ...(project.input?.bindings ?? {}) };
  const out: Record<string, InputBinding> = {};
  for (const [action, b] of Object.entries(all)) out[action] = { ...b, keys: b.keys.filter((k) => k !== 'Escape') };
  return out;
}

/** Nome curto de uma tecla (`KeyP` → "P", `Digit1` → "1", `Space` → "Espaço"). */
function keyName(code: string): string {
  const m = /^(?:Key|Digit|Numpad)(.+)$/.exec(code);
  if (m?.[1]) return m[1];
  return code === 'Space' ? 'Espaço' : code;
}

/**
 * Texto de aviso/mensagem do jogo NA PRÉVIA: o Esc saiu das teclas (no editor ele encerra a
 * apresentação), então "Esc" num aviso que manda pausar (ex.: o do submarino, "Esc pausa sem mexer o
 * submarino") vira a tecla de pausa que sobrou (P) — senão o autor fecharia a prévia sem querer.
 */
export function previewMessageText(text: string, project: Pick<Project, 'input'>): string {
  const pause = { ...DEFAULT_BINDINGS, ...(project.input?.bindings ?? {}) }['pause'];
  if (!pause?.keys.includes('Escape') || !/\bEsc\b/.test(text)) return text;
  const other = pause.keys.find((k) => k !== 'Escape');
  return text.replace(/\bEsc\b/g, other ? keyName(other) : '❚❚');
}

/** Uma linha da tela Capítulos da prévia. */
export interface PreviewChapterRow {
  readonly chapter: Project['chapters'][number];
  /** Liberado pelo `Chapter.unlockWhen` no PERFIL da prévia (sem condição = liberado). */
  readonly unlocked: boolean;
}

/**
 * W19 (correção final do autor-02): a tela Capítulos da PRÉVIA trava como a do jogo — `Chapter.unlockWhen` avaliado no
 * PERFIL da prévia (só `completed`/`flag`, `createProfileEvalContext` do runtime; condição que falha = liberado, a
 * mesma regra do player). Antes a prévia listava todos como botões ativos e o autor não via a trava "liberar só depois de
 * terminar…". O perfil é o da partida da prévia: terminar o capítulo anterior nela libera o seguinte.
 */
export function previewChapterRows(project: Pick<Project, 'chapters'>, profile: PlayerProfile): PreviewChapterRow[] {
  const ctx = createProfileEvalContext(profile);
  return project.chapters.map((chapter) => {
    const expr = chapter.unlockWhen?.trim();
    if (!expr) return { chapter, unlocked: true };
    let unlocked = true;
    try {
      unlocked = isTruthy(compileExpr(expr).evaluate(ctx));
    } catch {
      unlocked = true;
    }
    return { chapter, unlocked };
  });
}

export interface PreviewSessionOptions {
  /** Elemento do palco (a prévia ocupa o tamanho dele). */
  host: HTMLElement;
  /** Onde ficam as telas (irmão do palco, por cima). */
  layer: HTMLElement;
  /** Instantâneo do documento. */
  doc: EditorDoc;
  /** Leitura da fonte do projeto (seções ainda não carregadas, tabelas). */
  read: ReadJson | null;
  assets: AssetResolver;
  start: PreviewStart;
  /** O jogo entrou num slide. */
  onSlide?(slide: SlideId): void;
  /** "Voltar ao editor" de uma tela da prévia. */
  onClose(): void;
  /** F6: os ganchos das tarefas (`*.preview.ts`); padrão = os recolhidos (`PREVIEW_HOOK_DEFS`). Testes dão os seus. */
  hooks?: readonly PreviewHookDef[];
  /** Dependências injetáveis (testes). */
  deps?: {
    audioContext?: () => AudioContextLike;
    scheduler?: GameScheduler;
    skipTransitions?: boolean;
    modules?: readonly GameModule[];
    attachInput?: boolean;
    seed?: string;
    readyTimeoutMs?: number;
  };
}

/**
 * Dependências da prévia montada pela JANELA (testes em happy-dom: relógio manual, áudio falso, sem
 * transições). `null` = as do navegador.
 */
export const PREVIEW_TEST_DEPS: {
  current: PreviewSessionOptions['deps'] | null;
  /** Avisado a cada prévia criada pela janela (testes). */
  onSession?: ((s: PreviewSession) => void) | undefined;
} = { current: null };

export interface PreviewSession {
  readonly game: Game;
  readonly ui: PreviewUi;
  /** O começo terminou (entrou no 1º slide, mostrou o título ou a falha). */
  readonly started: Promise<void>;
  /** Slide em que o jogo está (`null` = título/antes do 1º). */
  readonly slide: SlideId | null;
  fit(): void;
  togglePause(): void;
  toggleDev(): void;
  errors(): string[];
  dispose(): void;
}

function message(e: unknown): string {
  return e instanceof Error ? e.message : String(e);
}

export function createPreviewSession(opts: PreviewSessionOptions): PreviewSession {
  const deps = opts.deps ?? {};
  const project = opts.doc.project;
  const doc = opts.host.ownerDocument;
  const stage = createStage(
    opts.host,
    project,
    project.player.letterboxColor ? { letterboxColor: project.player.letterboxColor } : {},
  );
  const ui = new PreviewUi(opts.layer);
  const log: string[] = [];
  const note = (level: string, m: string): void => {
    if (level !== 'warn' && level !== 'error') return;
    log.push(`${level}: ${m}`);
    if (log.length > 300) log.splice(0, log.length - 300);
  };
  const storage = createSaveStore(project.id, createMemoryBackend(), { log: (l, m) => note(l, m) });
  const audio = createAudioEngine({
    ...(deps.audioContext ? { context: deps.audioContext } : {}),
    log: (l, m) => note(l === 'warn' ? 'warn' : 'debug', m),
  });
  // --- F6: ganchos das tarefas (módulos/opções extras antes do jogo; sessões depois) -------------------------
  const hooks = opts.hooks ?? PREVIEW_HOOK_DEFS;
  const setup: PreviewSetupContext = { doc: opts.doc, project, read: opts.read };
  const hookLog = (def: PreviewHookDef, e: unknown): void =>
    note('error', `extensão da prévia ${def.id}: ${message(e)}`);
  const extraModules: GameModule[] = [];
  let extraOptions: Record<string, unknown> = {};
  for (const def of hooks) {
    try {
      if (def.modules) extraModules.push(...def.modules(setup));
      if (def.gameOptions) extraOptions = { ...extraOptions, ...def.gameOptions(setup) };
    } catch (e) {
      hookLog(def, e);
    }
  }
  const baseModules = deps.modules ?? modulesForProject(project, { include: 'beta' });
  const modules = extraModules.length ? [...baseModules, ...extraModules] : baseModules;
  let current: SlideId | null = null;
  let pauseOpen = false;
  let disposed = false;
  let controls: HTMLElement | null = null;
  let devPanel: HTMLElement | null = null;
  /** F6: as sessões dos ganchos desta prévia (criadas logo depois do jogo). */
  const hookSessions: { def: PreviewHookDef; session: PreviewHookSession }[] = [];

  // o perfil da prévia (novo a cada abertura): o jogo grava nele (capítulos concluídos) e a tela Capítulos lê
  const profile = emptyPlayerProfile(project.id);
  const game = createGame({
    // F6: as opções extras dos ganchos (o carregador de scripts) — as da prévia, abaixo, vencem
    ...extraOptions,
    project,
    slides: createDocSlideSource(opts.doc, opts.read),
    stage,
    assets: opts.assets,
    storage,
    audio,
    profile,
    modules,
    devMode: true,
    bindings: previewBindings(project),
    ...(deps.scheduler ? { scheduler: deps.scheduler } : {}),
    ...(deps.skipTransitions ? { skipTransitions: true } : {}),
    ...(deps.attachInput === false ? { attachInput: false } : {}),
    ...(deps.seed ? { seed: deps.seed } : {}),
    ...(deps.readyTimeoutMs !== undefined ? { readyTimeoutMs: deps.readyTimeoutMs } : {}),
    ui: {
      message: (raw, style, ms, signal) => {
        const text = previewMessageText(raw, project);
        return style === 'modal' ? ui.modal(text, signal) : (ui.toast(text, ms), Promise.resolve());
      },
      prompt: (req, signal) => ui.prompt(req, signal),
      challenge: (card, signal) => challenge(card, signal),
      controls: (spec, press, o) => setControls(spec, press, o),
    },
  });

  // ---------------------------------------------------------------------------------------------
  // telas
  // ---------------------------------------------------------------------------------------------

  const run = (fn: () => Promise<void>): Promise<void> =>
    fn().catch((e: unknown) => {
      if (!disposed) showError(e);
    });

  const backToEditor = (): HTMLButtonElement =>
    button(doc, { label: 'Voltar ao editor (Esc)', id: 'close', onClick: () => opts.onClose() });

  function showError(e: unknown): void {
    ui.closeScreens();
    ui.screen(
      'error',
      h(doc, 'h2', { class: 'nve-pv-title', text: 'Não foi possível jogar' }),
      h(doc, 'p', { class: 'nve-pv-text', text: message(e) }),
      h(doc, 'div', { class: 'nve-pv-row' }, backToEditor()),
    );
  }

  async function showTitle(): Promise<void> {
    ui.closeScreens();
    const latest = await storage.latest().catch(() => null);
    if (disposed || current) return;
    ui.screen(
      'title',
      h(doc, 'h2', { class: 'nve-pv-title', text: project.title }),
      h(doc, 'p', { class: 'nve-pv-small', text: 'Prévia: os saves ficam só nesta janela.' }),
      h(
        doc,
        'div',
        { class: 'nve-pv-col' },
        latest
          ? button(doc, {
              label: 'Continuar',
              id: 'continue',
              onClick: () => void run(() => game.start({ save: latest })),
            })
          : null,
        button(doc, { label: 'Novo Jogo', primary: true, id: 'new-game', onClick: () => void run(() => game.start()) }),
        project.chapters.length > 1
          ? button(doc, { label: 'Capítulos', id: 'chapters', onClick: () => showChapters() })
          : null,
        backToEditor(),
      ),
    );
  }

  function showChapters(): void {
    ui.closeScreens();
    ui.screen(
      'chapters',
      h(doc, 'h2', { class: 'nve-pv-title', text: 'Capítulos' }),
      h(
        doc,
        'div',
        { class: 'nve-pv-col' },
        ...previewChapterRows(project, profile).map(({ chapter: c, unlocked }) => {
          const open = (): void => void run(() => game.start({ chapter: { id: c.id, mode: 'start' } }));
          if (unlocked) return button(doc, { label: c.title || c.id, id: `chapter-${c.id}`, onClick: open });
          // travado como no jogo; o autor ainda abre pela prévia
          return h(
            doc,
            'div',
            { class: 'nve-pv-row nve-pv-locked', attrs: { 'data-locked': c.id } },
            button(doc, {
              label: `${c.title || c.id} (bloqueado)`,
              id: `chapter-${c.id}`,
              disabled: true,
              onClick: open,
            }),
            button(doc, { label: 'Abrir mesmo assim (prévia)', id: `chapter-force-${c.id}`, onClick: open }),
          );
        }),
        button(doc, { label: 'Voltar', id: 'back', onClick: () => void showTitle() }),
      ),
    );
  }

  function showPause(): void {
    ui.closeScreens('pause');
    const s = ui.screen(
      'pause',
      h(doc, 'h2', { class: 'nve-pv-title', text: 'Pausado' }),
      h(
        doc,
        'div',
        { class: 'nve-pv-col' },
        button(doc, { label: 'Continuar', primary: true, id: 'resume', onClick: () => game.resume() }),
        game.slide
          ? button(doc, {
              label: 'Salvar',
              id: 'save',
              onClick: () => {
                s.el.style.display = 'none';
                void showSlots('save', () => (s.el.style.display = ''));
              },
            })
          : null,
        button(doc, {
          label: 'Carregar',
          id: 'load',
          onClick: () => {
            s.el.style.display = 'none';
            void showSlots('load', () => (s.el.style.display = ''));
          },
        }),
        backToEditor(),
      ),
    );
  }

  async function showSlots(mode: 'save' | 'load', onBack: () => void): Promise<void> {
    const infos = await storage.list().catch(() => []);
    if (disposed) return;
    const bySlot = new Map(infos.map((i) => [i.slot, i]));
    const slots: SaveSlotId[] = Array.from({ length: Math.max(1, project.player.saveSlots || 3) }, (_, i) =>
      String(i + 1),
    );
    if (mode === 'load') for (const i of infos) if (i.slot === 'quick' || i.slot.startsWith('auto')) slots.push(i.slot);
    const label = (slot: SaveSlotId): string => {
      const i = bySlot.get(slot);
      const name = slot.startsWith('auto') ? 'Automático' : slot === 'quick' ? 'Rápido' : `Slot ${slot}`;
      return i ? `${name}\n${i.label ?? i.slideId}` : `${name}\nvazio`;
    };
    const sub = ui.screen(
      'slots',
      h(doc, 'h2', { class: 'nve-pv-title', text: mode === 'save' ? 'Salvar' : 'Carregar' }),
      h(
        doc,
        'div',
        { class: 'nve-pv-col' },
        ...slots.map((slot) =>
          button(doc, {
            label: label(slot),
            id: `slot-${slot}`,
            disabled: mode === 'load' && !bySlot.has(slot),
            onClick: () => {
              sub.close();
              if (mode === 'save')
                void game.save(slot).then(
                  () => onBack(),
                  (e: unknown) => {
                    ui.toast(`Não foi possível salvar: ${message(e)}`);
                    onBack();
                  },
                );
              else void run(() => game.request({ kind: 'load', slot }));
            },
          }),
        ),
        button(doc, {
          label: 'Voltar',
          id: 'back',
          onClick: () => {
            sub.close();
            onBack();
          },
        }),
      ),
    );
  }

  function showGameOver(offerRetry: boolean): void {
    ui.closeScreens();
    ui.screen(
      'gameover',
      h(doc, 'h2', { class: 'nve-pv-title', text: 'Fim de jogo' }),
      h(
        doc,
        'div',
        { class: 'nve-pv-col' },
        offerRetry
          ? button(doc, {
              label: 'Tentar de novo',
              primary: true,
              id: 'retry',
              onClick: () => void run(() => game.request({ kind: 'retry' })),
            })
          : null,
        button(doc, { label: 'Tela de título', id: 'title', onClick: () => void game.halt('title') }),
        backToEditor(),
      ),
    );
  }

  function challenge(card: ChallengeCard, signal?: AbortSignal): Promise<ModuleOutcome | null> {
    return ui.dialog<ModuleOutcome | null>(null, signal, (pick) =>
      ui.screen(
        'challenge',
        h(doc, 'h2', { class: 'nve-pv-title', text: card.title }),
        card.description ? h(doc, 'p', { class: 'nve-pv-text', text: card.description }) : null,
        h(doc, 'p', {
          class: 'nve-pv-small',
          text: 'Este minigame ainda não está disponível (ou o modo história está ligado). Escolha como o desafio termina.',
        }),
        h(
          doc,
          'div',
          { class: 'nve-pv-row' },
          button(doc, { label: 'Vencer', primary: true, id: 'win', onClick: () => pick('win') }),
          button(doc, { label: 'Perder', id: 'lose', onClick: () => pick('lose') }),
          button(doc, { label: 'Pular', id: 'skip', onClick: () => pick('skip') }),
          ...(card.outcomes ?? []).map((o) => button(doc, { label: o, id: `outcome-${o}`, onClick: () => pick(o) })),
        ),
      ),
    );
  }

  function setControls(
    spec: Readonly<Record<string, string>> | null,
    press: (action: string, down: boolean) => void,
    _o?: ControlsOptions,
  ): void {
    controls?.remove();
    controls = null;
    if (!spec || disposed) return;
    const row = h(doc, 'div', { class: 'nve-pv-controls', attrs: { 'data-testid': 'preview-controls' } });
    for (const [action, label] of Object.entries(spec)) {
      const b = button(doc, { label, id: `control-${action}`, onClick: () => undefined });
      let down = false;
      const release = (): void => {
        if (!down) return;
        down = false;
        press(action, false);
      };
      b.addEventListener('pointerdown', (e) => {
        e.preventDefault();
        e.stopPropagation();
        down = true;
        press(action, true);
        try {
          b.setPointerCapture?.(e.pointerId);
        } catch {
          // ponteiro já solto
        }
      });
      b.addEventListener('pointerup', release);
      b.addEventListener('pointercancel', release);
      b.addEventListener('lostpointercapture', release);
      row.appendChild(b);
    }
    controls = row;
    ui.el.appendChild(row);
  }

  // --- painel de depuração (F2) --------------------------------------------------------------------

  function devValue(v: unknown): string {
    return typeof v === 'string' ? v : JSON.stringify(v);
  }

  function updateDev(): void {
    if (!devPanel) return;
    const info = devPanel.querySelector<HTMLElement>('[data-dev="slide"]');
    if (info) info.textContent = current ? `Slide: ${current}` : 'Sem slide (título)';
    let vars: Record<string, unknown> | null = null;
    try {
      vars = game.state.vars as Record<string, unknown>;
    } catch {
      vars = null;
    }
    for (const input of devPanel.querySelectorAll<HTMLInputElement>('input[data-var]')) {
      if (doc.activeElement === input) continue;
      const name = input.dataset['var'] as string;
      input.value = vars ? devValue(vars[name]) : '';
    }
    updateDevSections();
  }

  // --- F6: seções das extensões no painel F2 (linhas só leitura) --------------------------------------------

  const TONE: Readonly<Record<NonNullable<PreviewDevRow['tone']>, string>> = {
    neutral: '',
    success: 'color:#107c10',
    warning: 'color:#a4262c',
  };

  function updateDevSections(): void {
    const host = devPanel?.querySelector<HTMLElement>('[data-dev="ext"]');
    if (!host) return;
    const blocks: HTMLElement[] = [];
    for (const { def, session } of hookSessions) {
      const section = session.devSection;
      if (!section) continue;
      let rows: readonly PreviewDevRow[] = [];
      try {
        rows = section.rows();
      } catch (e) {
        hookLog(def, e);
      }
      blocks.push(
        h(
          doc,
          'div',
          { attrs: { 'data-dev-section': def.id, role: 'group', 'aria-label': section.title } },
          h(doc, 'strong', { text: section.title }),
          ...(rows.length
            ? rows.map((r) =>
                h(doc, 'div', {
                  attrs: { 'data-dev-row': r.id, ...(r.tone && TONE[r.tone] ? { style: TONE[r.tone] } : {}) },
                  text: r.value !== undefined ? `${r.label}: ${r.value}` : r.label,
                }),
              )
            : [h(doc, 'span', { text: '(nada agora)' })]),
        ),
      );
    }
    host.replaceChildren(...blocks);
  }

  let devFrame: number | null = null;
  /** Redesenha as linhas das extensões no próximo quadro (vários pedidos = um). */
  function refreshDev(): void {
    if (disposed || devFrame !== null || !devPanel) return;
    const win = doc.defaultView;
    const run = (): void => {
      devFrame = null;
      if (!disposed) updateDevSections();
    };
    devFrame = win?.requestAnimationFrame ? win.requestAnimationFrame(run) : (setTimeout(run, 16) as unknown as number);
  }

  function toggleDev(): void {
    if (devPanel) {
      devPanel.remove();
      devPanel = null;
      return;
    }
    const goto = h(doc, 'input', {
      attrs: { placeholder: 'ID do slide (ex. ep3.s2680)', 'aria-label': 'Ir para o slide' },
    });
    const rows = project.variables.map((v) => {
      const input = h(doc, 'input', { attrs: { 'data-var': v.name, 'aria-label': v.name } });
      input.addEventListener('change', () => {
        const raw = input.value;
        let value: unknown = raw;
        if (v.type !== 'string') {
          try {
            value = JSON.parse(raw);
          } catch {
            value = raw;
          }
        }
        try {
          game.setVar(v.name, value as never);
        } catch (e) {
          ui.toast(message(e));
        }
      });
      return h(doc, 'tr', {}, h(doc, 'td', { text: v.name }), h(doc, 'td', {}, input));
    });
    devPanel = h(
      doc,
      'div',
      { class: 'nve-pv-dev', attrs: { 'data-testid': 'preview-dev', role: 'region', 'aria-label': 'Depuração' } },
      h(doc, 'strong', { text: 'Depuração (F2)' }),
      h(doc, 'span', { attrs: { 'data-dev': 'slide' } }),
      h(
        doc,
        'div',
        { class: 'nve-pv-row' },
        goto,
        button(doc, {
          label: 'Ir',
          id: 'dev-goto',
          onClick: () => {
            const id = goto.value.trim();
            if (id) void game.goto(id).catch((e: unknown) => ui.toast(message(e)));
          },
        }),
      ),
      button(doc, {
        label: 'Vencer minigame',
        id: 'dev-win',
        onClick: () => {
          if (!game.devWinModule()) ui.toast('Nenhum minigame rodando agora.');
        },
      }),
      rows.length ? h(doc, 'table', {}, h(doc, 'tbody', {}, ...rows)) : h(doc, 'span', { text: 'Sem variáveis.' }),
      // F6: as seções das extensões (ex.: "Regras" — disparou / esperando)
      h(doc, 'div', { attrs: { 'data-dev': 'ext' } }),
    );
    devPanel.addEventListener('pointerdown', (e) => e.stopPropagation());
    // Esc num campo sai do campo (o próximo Esc encerra a apresentação); Enter no "Ir" vai
    devPanel.addEventListener('keydown', (e) => {
      const t = e.target as HTMLElement;
      if (t.tagName !== 'INPUT') return;
      if (e.key === 'Escape') {
        e.preventDefault();
        t.blur();
      } else if (e.key === 'Enter' && t === goto) {
        const id = goto.value.trim();
        if (id) void game.goto(id).catch((err: unknown) => ui.toast(message(err)));
      }
    });
    ui.el.appendChild(devPanel);
    updateDev();
  }

  // ---------------------------------------------------------------------------------------------
  // eventos do jogo
  // ---------------------------------------------------------------------------------------------

  function onMenu(menu: string): void {
    // aberto de DENTRO da pausa: voltar = a pausa continua; aberto por uma ação no slide: retomar
    const back = pauseOpen ? () => undefined : () => game.resume();
    switch (menu) {
      case 'pause':
        showPause();
        break;
      case 'save':
      case 'load':
        void showSlots(menu, back);
        break;
      case 'settings':
        ui.toast('Configurações do jogador: no jogo publicado (a prévia usa o volume do computador).');
        back();
        break;
      case 'inventory':
        ui.toast('Inventário: em breve.');
        back();
        break;
      case 'dev':
        toggleDev();
        break;
      default:
        break;
    }
  }

  function onEvent(e: GameEvent): void {
    if (disposed) return;
    switch (e.type) {
      case 'slide':
        current = e.slide;
        for (const id of ['title', 'chapters', 'gameover', 'error']) ui.closeScreens(id);
        opts.onSlide?.(e.slide);
        updateDev();
        break;
      case 'pause':
        pauseOpen = e.open;
        if (!e.open) {
          ui.closeScreens('pause');
          ui.closeScreens('slots');
        }
        break;
      case 'menu':
        onMenu(e.menu);
        break;
      case 'gameOver':
        showGameOver(e.offerRetry);
        break;
      case 'halt':
        current = null;
        pauseOpen = false;
        ui.closeScreens();
        if (e.reason === 'chapters') showChapters();
        else if (e.reason === 'load') void showSlots('load', () => void showTitle());
        else void showTitle();
        break;
      case 'saved':
        if (!e.slot.startsWith('auto')) ui.toast('Jogo salvo (só nesta prévia).');
        break;
      case 'log':
        note(e.level, e.message);
        break;
      default:
        break;
    }
    // F6: os ouvintes das extensões (depois do tratamento da própria prévia)
    if (hookSessions.length) {
      let sections = false;
      for (const { def, session } of hookSessions) {
        if (session.devSection) sections = true;
        if (!session.onEvent) continue;
        try {
          session.onEvent(e);
        } catch (err) {
          hookLog(def, err);
        }
      }
      if (sections) refreshDev();
    }
  }

  const off = game.on(onEvent);

  // --- F6: as sessões das extensões (o jogo existe e ainda não começou) e a partida para os painéis ----------
  for (const def of hooks) {
    if (!def.start) continue;
    try {
      const session = def.start({
        ...setup,
        game,
        refreshDev,
        log: (level, m) => note(level, m),
      });
      if (session) hookSessions.push({ def, session });
    } catch (e) {
      hookLog(def, e);
    }
  }
  setPreviewGame(game);

  const fit = (): void => {
    if (disposed) return;
    stage.fit(opts.host.clientWidth || project.stage.w, opts.host.clientHeight || project.stage.h);
  };
  fit();
  const win = doc.defaultView as (Window & typeof globalThis) | null;
  const ro = win && typeof win.ResizeObserver === 'function' ? new win.ResizeObserver(() => fit()) : null;
  ro?.observe(opts.host);
  // a tecla/clique que abriu a prévia é o gesto do usuário: o áudio destrava já
  void audio.unlock().catch(() => undefined);

  const start = opts.start;
  const started: Promise<void> =
    start.kind === 'title'
      ? showTitle()
      : start.kind === 'chapter'
        ? run(() => game.start({ chapter: { id: start.chapter, mode: 'start' } }))
        : run(() => game.start({ slide: start.slide }));

  return {
    game,
    ui,
    started,
    get slide() {
      return current;
    },
    fit,
    togglePause() {
      if (disposed) return;
      if (game.paused) game.resume();
      else game.pause();
    },
    toggleDev,
    errors: () => [...log, ...game.errors()],
    dispose() {
      if (disposed) return;
      disposed = true;
      off();
      // F6: as extensões limpam o que é delas; a partida sai dos painéis do editor
      for (const { def, session } of hookSessions.splice(0)) {
        try {
          session.dispose?.();
        } catch (e) {
          hookLog(def, e);
        }
      }
      if (devFrame !== null) {
        const win = doc.defaultView;
        if (win?.cancelAnimationFrame) win.cancelAnimationFrame(devFrame);
        else clearTimeout(devFrame);
        devFrame = null;
      }
      clearPreviewGame(game);
      ro?.disconnect();
      controls?.remove();
      controls = null;
      devPanel?.remove();
      devPanel = null;
      ui.destroy();
      game.destroy();
      audio.destroy();
      stage.destroy();
    },
  };
}

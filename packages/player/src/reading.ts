/**
 * MODO LEITURA EM RETRATO (F5, P02 — `docs/PLANO_F5.md` §P02; pergunta 4 do §5, o padrão): no celular EM PÉ, um
 * slide de FALA mostra o palco em cima (na largura da tela) e a fala grande embaixo, numa FOLHA DE LEITURA — sem
 * girar. Os outros slides continuam pedindo para girar (o aviso "Gire o celular" e a pausa de sempre, `app.ts`).
 *
 * - Slide de fala = "tocar em qualquer lugar" avança, sem escolhas, sem minigame/desafio, sem campo de texto, e com
 *   pelo menos uma caixa de fala VISÍVEL no palco (`speechBlocks` do leitor: a vaga `dialogue` de um layout F5 ou a
 *   caixa `text.role: 'dialogue'` da Fala v0 dos jogos importados), com o nome da etiqueta mais perto.
 * - O texto não aparece duas vezes: as caixas de fala e as etiquetas (e, com layout, todas as VAGAS dele) somem do
 *   palco (`opacity: 0 !important` — a caixa continua lá para o runtime medir, animar e testar o toque).
 * - A folha segue a MESMA máquina de escrever: a cada quadro, cada letra da folha copia a visibilidade/opacidade da
 *   letra correspondente do palco (`.nv-ch`, as partes que o runtime anima); a caixa ainda oculta (entrada animada)
 *   deixa o bloco oculto. Tocar na folha = tocar no palco (`Game.tap()`, o mesmo pipeline): o 1º toque completa
 *   (DECISOES #8), o seguinte avança.
 * - Letra ≥ 18 px CSS (`--nvp-read-size`), nome numa etiqueta na cor do falante.
 */
import type { Project, Slide } from '@vnbobo/format';
import type { Game } from '@vnbobo/runtime';
import { nameInk } from './backlog.ts';
import { shownNow } from './controlspot.ts';
import { h } from './ui.ts';
import { speechBlocks, type SpeechBlock } from './vnreader.ts';

export interface ReadingHost {
  root: HTMLElement;
  /** Contêiner do palco (`.nvp-host`): o modo leitura o encolhe para a faixa de cima. */
  host: HTMLElement;
  project: Project;
  game(): Game | null;
  /** O aparelho está em pé (retrato, toque) e o jogo é de paisagem? */
  portrait(): boolean;
  /** Jogo na tela (não título/capítulos)? */
  inGame(): boolean;
  /** O `host` mudou de tamanho: reencaixe o palco. */
  refit(): void;
  /**
   * Depois da F8 (PE45 — aditivo): a pausa DESENHADA está aberta por cima do slide? Então o modo leitura NÃO vale (a
   * folha olharia o slide de BAIXO e a pausa ficaria espremida na faixa de cima, com botões < 44 px): em pé, o aviso
   * "Gire o celular" de sempre cobre a tela (o jogo já está pausado). Ausente = nunca.
   */
  pauseOverlay?(): boolean;
}

interface SheetBlock {
  block: SpeechBlock;
  el: HTMLElement;
  letters: HTMLElement[];
}

/** O slide é "de fala" para o modo leitura (regra no topo)? Devolve as caixas de fala visíveis ou `null`. */
export function readingBlocks(game: Game, slide: Slide): SpeechBlock[] | null {
  if (slide.advance.tapAnywhere !== true || slide.choices || slide.module || slide.challenge) return null;
  let textInput = false;
  const walk = (objs: Slide['objects']): void => {
    for (const o of objs) {
      if (o.kind === 'control' && o.control.type === 'textInput') textInput = true;
      if (o.kind === 'group') walk(o.children);
    }
  };
  walk(slide.objects);
  if (textInput) return null;
  let world;
  try {
    world = game.state.world;
  } catch {
    world = undefined;
  }
  const blocks = speechBlocks(slide, world ? { world } : {});
  return blocks.length ? blocks : null;
}

/** Quebra o texto em letras (unidades de grafema, sem os espaços) — a mesma conta das partes `.nv-ch` do render. */
function graphemes(text: string): string[] {
  const Seg = (
    Intl as unknown as {
      Segmenter?: new (l?: string, o?: object) => { segment(t: string): Iterable<{ segment: string }> };
    }
  ).Segmenter;
  if (Seg) return [...new Seg(undefined, { granularity: 'grapheme' }).segment(text)].map((s) => s.segment);
  return Array.from(text);
}

export class ReadingMode {
  private readonly r: ReadingHost;
  private sheet: HTMLElement | null = null;
  private blocks: SheetBlock[] = [];
  private hidden: HTMLElement[] = [];
  private slideId: string | null = null;
  /**
   * A ENTRADA de slide atual (a ordem que a camada de VN dá a cada evento `slide`) e a da folha montada: entrar de
   * novo no MESMO slide (goto/laço para si mesmo, voltar fala para o mesmo ID) monta uma visão NOVA no palco — a folha
   * é refeita e as caixas da visão nova somem (o ID igual não basta).
   */
  private entrySeq = 0;
  private builtSeq = -1;
  private frame: number | null = null;
  /** A fala do slide terminou (`lineComplete`): uma última cópia e o laço para. */
  private settled = false;

  constructor(r: ReadingHost) {
    this.r = r;
  }

  get active(): boolean {
    return this.sheet !== null;
  }

  /** O slide ATUAL pede o modo leitura agora (para o `app.ts` não pausar com "Gire o celular")? */
  wanted(): boolean {
    const g = this.r.game();
    if (!g || !this.r.inGame() || !this.r.portrait() || this.r.project.player.orientation !== 'landscape') return false;
    if (this.r.pauseOverlay?.() === true) return false;
    const slide = g.slide;
    return !!slide && readingBlocks(g, slide) !== null;
  }

  /**
   * Recalcula (slide novo, giro, pausa): liga, refaz a folha do slide novo ou desliga. `entry` = a entrada de slide
   * que chamou (o evento `slide`); sem ela (giro, redimensionar) vale a última.
   */
  update(entry?: number): void {
    if (entry !== undefined) this.entrySeq = entry;
    const g = this.r.game();
    const slide = g?.slide ?? null;
    const blocks =
      g &&
      slide &&
      this.r.inGame() &&
      this.r.portrait() &&
      this.r.project.player.orientation === 'landscape' &&
      this.r.pauseOverlay?.() !== true
        ? readingBlocks(g, slide)
        : null;
    if (!g || !slide || !blocks) {
      this.teardown();
      return;
    }
    if (this.sheet && this.slideId === slide.id && this.builtSeq === this.entrySeq) {
      this.layout();
      return;
    }
    this.build(g, slide.id, blocks);
    this.builtSeq = this.entrySeq;
  }

  /** A fala do slide completou (`lineComplete`): copia uma última vez e para o laço. */
  complete(slideId: string): void {
    if (slideId !== this.slideId) return;
    this.sync();
    this.settled = true;
  }

  private build(g: Game, slideId: string, blocks: SpeechBlock[]): void {
    const doc = this.r.root.ownerDocument;
    this.unhide();
    this.slideId = slideId;
    this.settled = false;
    const sheet =
      this.sheet ??
      h(doc, 'div', { class: 'nvp-readsheet', attrs: { 'data-nv-ui': '', role: 'log', 'aria-live': 'polite' } });
    if (!this.sheet) {
      // tocar na folha = tocar no palco (o mesmo pipeline do runtime: completa, depois avança)
      sheet.addEventListener('click', () => this.r.game()?.tap());
      sheet.addEventListener('pointerdown', (e) => e.stopPropagation());
      this.r.root.appendChild(sheet);
      this.r.root.classList.add('nvp-reading');
      this.sheet = sheet;
    }
    this.blocks = blocks.map((b) => {
      const text = h(doc, 'p', { class: 'nvp-read-text' });
      const letters: HTMLElement[] = [];
      for (const gph of graphemes(b.text)) {
        if (/^\s+$/u.test(gph)) text.appendChild(doc.createTextNode(gph));
        else {
          const s = h(doc, 'span', { class: 'nvp-read-ch', text: gph });
          letters.push(s);
          text.appendChild(s);
        }
      }
      const el = h(doc, 'div', { class: 'nvp-read-block', attrs: { 'data-nv-read': b.object } });
      if (b.name) {
        const name = h(doc, 'span', { class: 'nvp-read-name', text: b.name });
        if (b.color) {
          name.style.backgroundColor = b.color.slice(0, 7);
          name.style.color = nameInk(b.color);
        }
        el.appendChild(name);
      }
      el.appendChild(text);
      return { block: b, el, letters };
    });
    sheet.replaceChildren(...this.blocks.map((b) => b.el));
    // o texto não aparece duas vezes: as caixas/etiquetas de fala (e as vagas do layout) somem do palco
    const view = g.view;
    const ids = new Set<string>();
    for (const b of blocks) {
      ids.add(b.object);
      if (b.speakerObject) ids.add(b.speakerObject);
    }
    for (const id of g.resolved?.layoutObjects ?? []) ids.add(id);
    for (const id of ids) {
      const el = view?.get(id)?.el;
      if (!el) continue;
      el.classList.add('nvp-readhide');
      this.hidden.push(el);
    }
    this.layout();
    this.sync();
    this.loop();
  }

  /** Palco na faixa de cima (largura inteira, 16:9 do projeto); a folha embaixo. */
  private layout(): void {
    const sheet = this.sheet;
    if (!sheet) return;
    const w = this.r.root.clientWidth || this.r.root.ownerDocument.defaultView?.innerWidth || 360;
    const { w: sw, h: sh } = this.r.project.stage;
    const stageH = Math.round((w * sh) / sw);
    const host = this.r.host;
    if (host.style.height !== `${stageH}px`) {
      host.style.bottom = 'auto';
      host.style.height = `${stageH}px`;
      this.r.refit();
    }
    sheet.style.top = `${stageH}px`;
  }

  /** Copia a máquina de escrever do palco para a folha (letra a letra). */
  private sync(): void {
    const view = this.r.game()?.view;
    for (const b of this.blocks) {
      const el = view?.get(b.block.object)?.el ?? null;
      b.el.style.visibility = el && !shownNow(el) ? 'hidden' : '';
      if (!el) continue;
      const stage = el.querySelectorAll<HTMLElement>('.nv-ch');
      if (stage.length !== b.letters.length) {
        // sem partes por letra (fala sem máquina de escrever) ou texto diferente: a fala inteira
        for (const l of b.letters) {
          l.style.visibility = '';
          l.style.opacity = '';
        }
        continue;
      }
      for (let i = 0; i < stage.length; i++) {
        const src = stage[i] as HTMLElement;
        const dst = b.letters[i] as HTMLElement;
        if (dst.style.visibility !== src.style.visibility) dst.style.visibility = src.style.visibility;
        if (dst.style.opacity !== src.style.opacity) dst.style.opacity = src.style.opacity;
      }
    }
  }

  private loop(): void {
    const win = this.r.root.ownerDocument.defaultView;
    if (this.frame !== null || !win?.requestAnimationFrame) return;
    const tick = (): void => {
      this.frame = null;
      if (!this.sheet) return;
      this.sync();
      if (!this.settled) this.frame = win.requestAnimationFrame(tick);
    };
    this.frame = win.requestAnimationFrame(tick);
  }

  private unhide(): void {
    for (const el of this.hidden) el.classList.remove('nvp-readhide');
    this.hidden = [];
  }

  /** Estado para os testes (`window.__vnbobo.vn().reading`). */
  state(): { active: boolean; slide: string | null; blocks: { object: string; name?: string; text: string }[] } {
    return {
      active: this.active,
      slide: this.slideId,
      blocks: this.blocks.map((b) => ({
        object: b.block.object,
        ...(b.block.name !== undefined ? { name: b.block.name } : {}),
        text: b.block.text,
      })),
    };
  }

  teardown(): void {
    const win = this.r.root.ownerDocument.defaultView;
    if (this.frame !== null) win?.cancelAnimationFrame?.(this.frame);
    this.frame = null;
    this.unhide();
    if (!this.sheet) return;
    this.sheet.remove();
    this.sheet = null;
    this.blocks = [];
    this.slideId = null;
    this.builtSeq = -1;
    this.r.root.classList.remove('nvp-reading');
    const host = this.r.host;
    host.style.height = '';
    host.style.bottom = '0';
    this.r.refit();
  }
}

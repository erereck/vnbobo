/**
 * **Pincel de Animação** (Alt+Shift+C; dono: E10 — docs/EDITOR.md §10): copia as animações de um
 * objeto para outro OU para os objetos SEMELHANTES (`doc/similar.ts`, E06) nos slides selecionados nas
 * miniaturas — UMA entrada (a dor dos 2.084 typewriters feitos à mão).
 *
 * Como no PowerPoint: com o objeto de origem selecionado, o botão (ou Alt+Shift+C) ARMA o pincel; o
 * próximo objeto clicado no palco recebe e o pincel desarma (duplo clique no botão = continua armado).
 * Clicar no vazio do slide, no botão de novo ou apertar Alt+Shift+C sem outro slide selecionado
 * desarma. O que o PowerPoint não tem: armado, selecionar slides nas miniaturas (Ctrl/Shift+clique) e
 * apertar Alt+Shift+C (ou o botão) aplica nos SEMELHANTES de todos eles.
 */
import type { ObjectId, SlideId } from '@vnbobo/format';
import type { EditorEnv } from '../app/env.tsx';
import { paintAnimations } from '../doc/commands/animation.ts';
import type { EditorDoc } from '../doc/model.ts';
import type { Selection } from '../doc/selection.ts';
import { findSimilar } from '../doc/similar.ts';
import { timelineSlide, viewSlide } from '../doc/slide-view.ts';
import type { EditorStore } from '../doc/store.ts';
import { allEffects, MAIN_SEQ } from './timing.ts';
import { animationExt, selectingFromPane, setAnimationExt, type AnimationPainter } from './view.ts';

/** O objeto de origem: UM objeto selecionado com animação na sequência principal. */
export function painterSource(doc: EditorDoc | null, sel: Selection): { slide: SlideId; object: ObjectId } | null {
  if (!doc || !sel.slide || sel.objects.length !== 1) return null;
  const object = sel.objects[0] as ObjectId;
  const s = timelineSlide(doc, sel.slide);
  const has = allEffects(s?.timeline).some((f) => f.ref.seq === MAIN_SEQ && f.effect.target.object === object);
  return has ? { slide: sel.slide, object } : null;
}

const ARMED_TEXT =
  'Pincel de Animação: clique no objeto que vai receber a animação — ou selecione slides nas miniaturas e aperte ' +
  'Alt+Shift+C para aplicar nos objetos semelhantes. Clique no vazio do slide para cancelar.';

/** A mensagem `ARMED_TEXT` de cada editor (store → ID): sai da barra quando o pincel desarma. */
const armedNotice = new WeakMap<object, number>();

export function armPainter(env: Pick<EditorEnv, 'store'>, sticky = false): boolean {
  const st = env.store.getState();
  const src = painterSource(st.doc, st.selection);
  if (!src) {
    st.notify('info', 'Selecione um objeto com animação para copiar (Pincel de Animação).');
    return false;
  }
  setAnimationExt(env, { painter: { ...src, sticky } });
  st.notify('info', ARMED_TEXT);
  // a instrução só vale enquanto o pincel está armado: `disarmPainter` fecha a mensagem
  const msg = [...env.store.getState().messages].reverse().find((m) => m.text === ARMED_TEXT);
  if (msg) armedNotice.set(env.store, msg.id);
  return true;
}

export function disarmPainter(env: Pick<EditorEnv, 'store'>): void {
  if (animationExt(env.store.getState().view).painter) setAnimationExt(env, { painter: null });
  const id = armedNotice.get(env.store);
  if (id === undefined) return;
  armedNotice.delete(env.store);
  if (env.store.getState().messages.some((m) => m.id === id)) env.store.getState().dismiss(id);
}

function done(env: Pick<EditorEnv, 'store'>, p: AnimationPainter): void {
  if (!p.sticky) disarmPainter(env);
}

/** Aplica nos objetos dados (clique no palco). */
export function paintObjects(env: Pick<EditorEnv, 'store'>, slide: SlideId, ids: readonly ObjectId[]): boolean {
  const st = env.store.getState();
  const p = animationExt(st.view).painter;
  if (!p) return false;
  const targets = ids.filter((id) => !(slide === p.slide && id === p.object));
  if (!targets.length) return false;
  const ok = st.dispatch(paintAnimations, {
    source: { slide: p.slide, object: p.object },
    targets: [{ slide, ids: targets }],
  });
  done(env, p);
  return ok;
}

/** Aplica nos SEMELHANTES dos slides selecionados nas miniaturas (uma entrada). */
export function paintSimilar(env: Pick<EditorEnv, 'store'>, slides: readonly SlideId[]): boolean {
  const st = env.store.getState();
  const p = animationExt(st.view).painter;
  if (!p || !st.doc) return false;
  const found = findSimilar(st.doc, { slide: p.slide, id: p.object }, { slides });
  const hits = found.hits
    .map((h) => ({ slide: h.slide, ids: h.ids.filter((id) => !(h.slide === p.slide && id === p.object)) }))
    .filter((h) => h.ids.length);
  if (!hits.length) {
    st.notify('info', `Nenhum objeto semelhante nos ${slides.length} slides selecionados.`);
    done(env, p);
    return false;
  }
  const n = hits.reduce((a, h) => a + h.ids.length, 0);
  const ok = st.dispatch(paintAnimations, { source: { slide: p.slide, object: p.object }, targets: hits });
  if (ok)
    st.notify(
      'info',
      `Animação copiada para ${n} objeto${n > 1 ? 's' : ''} semelhante${n > 1 ? 's' : ''} em ${hits.length} slide${hits.length > 1 ? 's' : ''} (Ctrl+Z desfaz).`,
    );
  done(env, p);
  return ok;
}

/** Alt+Shift+C / botão: arma; armado, aplica nos semelhantes dos slides selecionados ou desarma. */
export function togglePainter(env: Pick<EditorEnv, 'store'>, sticky = false): void {
  const st = env.store.getState();
  const p = animationExt(st.view).painter;
  if (!p) {
    armPainter(env, sticky);
    return;
  }
  const slides = st.selection.slides.length ? st.selection.slides : st.selection.slide ? [st.selection.slide] : [];
  const onlySource = slides.length === 1 && slides[0] === p.slide;
  if (slides.length && !onlySource) paintSimilar(env, slides);
  else disarmPainter(env);
}

/**
 * Armado, o clique no palco aplica: quando a seleção passa a ter objetos (outros que não a origem)
 * aplica neles; clique no vazio do MESMO slide (objetos → nenhum) desarma. Trocar de slide pelas
 * miniaturas mantém armado; selecionar pelo Painel de Animação (`selectEffects`) é ignorado. Devolve
 * o "parar de ouvir".
 */
export function watchPainter(env: { store: EditorStore }): () => void {
  let prev = env.store.getState().selection;
  return env.store.subscribe((s) => {
    const sel = s.selection;
    if (sel === prev) return;
    const before = prev;
    prev = sel;
    // clique numa linha do Painel de Animação também troca a seleção de objetos: não é um clique no
    // slide — o pincel continua armado e não aplica (no PowerPoint ele só aplica num objeto do slide)
    if (selectingFromPane()) return;
    const p = animationExt(s.view).painter;
    if (!p || !sel.slide) return;
    if (!viewSlide(s.doc, p.slide)) {
      disarmPainter(env);
      return;
    }
    const same = sel.objects.length === before.objects.length && sel.objects.every((o, i) => o === before.objects[i]);
    if (same && sel.slide === before.slide) return;
    if (sel.objects.length) {
      if (sel.slide === p.slide && sel.objects.length === 1 && sel.objects[0] === p.object) return;
      queueMicrotask(() => paintObjects(env, sel.slide as SlideId, sel.objects));
    } else if (sel.slide === before.slide && before.objects.length && sel.slides.length <= 1) disarmPainter(env);
  });
}

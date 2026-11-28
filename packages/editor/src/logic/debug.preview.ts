/**
 * Painel **F2 da prévia** — seção "Regras" (dono: L06 — PLANO_F6 regra 8 e L06 (h); F6_DESENHO §D5.7; ponto de
 * extensão `PREVIEW_HOOKS` do esqueleto): o que dispara sozinho nunca é invisível, também JOGANDO —
 *
 * - **esperando**: cada regra (do capítulo e do slide) e o "Só deixar avançar quando…" do slide atual, avaliados com o
 *   estado VIVO do jogo ("esperando Placar ≥ 3 — agora 2"; "Quando Vida ≤ 0 — verdadeira");
 * - os **temporizadores** do slide ("⏱ Após 3 s: Ir para: Falhou (slide 6)") e os slides seguintes que a sequência
 *   vai PULAR agora ("↷ Bônus (slide 5): pulado na sequência — Placar ≥ 3 ainda é falsa");
 * - **disparou**: os últimos disparos que o runtime anuncia (`GameEvent 'trigger'`, FORMATO §5.9.2 item 10 — chega
 *   com a L02 m2; antes disso a seção mostra só o que está esperando).
 *
 * As condições são avaliadas pelo contexto do RUNTIME (`createEvalContext` — `logic/evaluate.ts`), as frases pelas
 * mesmas de toda a interface (`logic/phrases.ts`). Nada daqui muda o jogo nem o documento.
 */
import { resolveSequential, type SlideId, type Watch } from '@vnbobo/format';
import type { GameEvent } from '@vnbobo/runtime';
import { docIndex } from '../doc/model.ts';
import type { PreviewDevRow, PreviewHookDef, PreviewRunContext } from '../preview/ext.ts';
import { previewWorld, testCondition } from './evaluate.ts';
import { slidePhrase } from '../actions/context.ts';
import { conditionPhrase, nowText, timerPhrase, watchPhrase } from './phrases.ts';

/** Quantos disparos a seção guarda. */
const FIRED_MAX = 5;
/** De quanto em quanto tempo as linhas são refeitas com a prévia aberta (ms) — as variáveis mudam sem evento. */
const REFRESH_MS = 400;
/** Quantos slides seguintes a seção olha ("↷ pulado na sequência"). */
const AHEAD = 3;

/**
 * O anúncio de disparo do runtime (FORMATO §5.9.2 item 10; o `LogicEvent` da L02: `{ id, kind, owner, ownerId, fired,
 * waiting?, now? }`) — lido com cuidado (campo ausente = o desenho do F6_DESENHO §D3.5: `waiting` presente = espera).
 */
interface TriggerEvent {
  type: 'trigger';
  id: string;
  kind?: 'watch' | 'timer' | 'advance';
  owner?: 'chapter' | 'slide';
  ownerId?: string;
  fired?: boolean;
  waiting?: string;
}

function isTrigger(e: GameEvent | { type: string }): e is TriggerEvent {
  return (e as { type: string }).type === 'trigger' && typeof (e as { id?: unknown }).id === 'string';
}

/** O anúncio é de um DISPARO (não de uma espera)? */
const firedNow = (e: TriggerEvent): boolean => (e.fired !== undefined ? e.fired : e.waiting === undefined);

/** As linhas da seção "Regras" com o jogo como está agora. */
export function logicDevRows(ctx: Pick<PreviewRunContext, 'doc' | 'game'>, fired: readonly string[]): PreviewDevRow[] {
  const { doc, game } = ctx;
  const rows: PreviewDevRow[] = [];
  fired.forEach((f, i) => rows.push({ id: `fired.${i}`, label: `disparou: ${f}`, tone: 'success' }));
  // antes do 1º slide (ou fora dele) não há o que esperar
  const world = previewWorld(game);
  const slide = world?.slide;
  if (!world || !slide) return rows;
  const vars = world.state.vars as Readonly<Record<string, unknown>>;
  const defs = doc.project.variables;
  const chapter = doc.project.chapters.find((c) => c.id === world.state.chapterId);
  const watch = (w: Watch, where: 'capítulo' | 'slide'): void => {
    const id = `${where}.${w.id}`;
    const phrase = watchPhrase(w, doc, slide.id).replace(/:.*$/, '');
    if (w.when === undefined) {
      rows.push({
        id,
        label: `✦ ${phrase} (${where})`,
        value: `agora ${nowText(w.vars?.join(' + ') ?? '', vars, defs)}`,
      });
      return;
    }
    const r = testCondition(doc, w.when, world);
    if (r.ok && r.value) rows.push({ id, label: `✦ ${phrase} (${where})`, value: 'verdadeira', tone: 'success' });
    else
      rows.push({
        id,
        label: `esperando ${conditionPhrase(w.when, doc)} (${where})`,
        value: r.ok ? `agora ${nowText(w.when, vars, defs)}` : `erro: ${r.error}`,
        tone: 'warning',
      });
  };
  for (const w of chapter?.watches ?? []) watch(w, 'capítulo');
  for (const w of slide.watches ?? []) watch(w, 'slide');
  if (slide.advance.when !== undefined) {
    const r = testCondition(doc, slide.advance.when, world);
    rows.push(
      r.ok && r.value
        ? {
            id: 'advance.when',
            label: `⛔ Só deixar avançar quando ${conditionPhrase(slide.advance.when, doc)}`,
            value: 'pode avançar',
            tone: 'success',
          }
        : {
            id: 'advance.when',
            label: `esperando ${conditionPhrase(slide.advance.when, doc)} para avançar`,
            value: r.ok ? `agora ${nowText(slide.advance.when, vars, defs)}` : `erro: ${r.error}`,
            tone: 'warning',
          },
    );
  }
  for (const t of slide.timers ?? []) rows.push({ id: `timer.${t.id}`, label: `⏱ ${timerPhrase(t, doc, slide.id)}` });
  // os próximos slides da sequência que a condição pula AGORA
  try {
    const index = docIndex(doc.project);
    let from: SlideId = slide.id;
    for (let i = 0; i < AHEAD; i++) {
      const to = resolveSequential(index, from, 'next');
      if (!to) break;
      const cond = index.conditional.get(to);
      if (cond !== undefined) {
        const r = testCondition(doc, cond, world);
        rows.push({
          id: `skip.${to}`,
          label: `↷ ${slidePhrase(doc, to)}`,
          value: r.ok
            ? r.value
              ? 'aparece na sequência'
              : `pulado na sequência — ${conditionPhrase(cond, doc)} ainda é falsa`
            : `erro: ${r.error}`,
          ...(r.ok && !r.value ? { tone: 'warning' as const } : {}),
        });
      }
      from = to;
    }
  } catch {
    // índice sem o slide (prévia de um slide solto): nada a mostrar
  }
  return rows;
}

/** A frase do que disparou (regra/temporizador pelo ID no slide ou no capítulo). */
function firedPhrase(ctx: Pick<PreviewRunContext, 'doc' | 'game'>, e: TriggerEvent): string {
  const { doc, game } = ctx;
  const world = previewWorld(game);
  const slide = world?.slide ?? null;
  if (e.kind === 'advance' && slide?.advance.when !== undefined)
    return `Só deixar avançar quando ${conditionPhrase(slide.advance.when, doc)}`;
  const chapter = doc.project.chapters.find(
    (c) => c.id === (e.owner === 'chapter' && e.ownerId ? e.ownerId : world?.state.chapterId),
  );
  const w =
    e.owner === 'chapter'
      ? chapter?.watches?.find((x) => x.id === e.id)
      : (slide?.watches?.find((x) => x.id === e.id) ?? chapter?.watches?.find((x) => x.id === e.id));
  if (w) return watchPhrase(w, doc, slide?.id ?? null);
  const t = slide?.timers?.find((x) => x.id === e.id);
  if (t) return timerPhrase(t, doc, slide?.id ?? null);
  return e.id;
}

export const PREVIEW_HOOKS: readonly PreviewHookDef[] = [
  {
    id: 'logic.rules',
    order: 20,
    start(ctx) {
      const fired: string[] = [];
      const timer = setInterval(() => ctx.refreshDev(), REFRESH_MS);
      return {
        onEvent(e) {
          if (isTrigger(e) && firedNow(e)) {
            fired.unshift(firedPhrase(ctx, e));
            fired.length = Math.min(fired.length, FIRED_MAX);
          }
        },
        devSection: { title: 'Regras', rows: () => logicDevRows(ctx, fired) },
        dispose() {
          clearInterval(timer);
        },
      };
    },
  },
];

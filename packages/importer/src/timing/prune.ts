/**
 * Poda de referências da timeline a objetos que deixaram de existir no slide.
 *
 * `convertTiming` só gera alvos que existem no mapa `spid → ObjectId`, mas passos POSTERIORES
 * removem objetos (regras `remove` do perfil em `applyShapeRules`, limpeza de shapes técnicos).
 * Quem remove chama `pruneTimeline` para não deixar alvo pendurado (o `checkProjectIntegrity`
 * recusaria o slide) e relata o que saiu com o próprio código de aviso (ex. `cleanup.removed`).
 *
 * Regras: efeito cujo alvo sumiu sai inteiro; comportamento com `target` próprio que sumiu sai;
 * sequência interativa cujo gatilho sumiu sai; entrada de `build` do objeto sai; grupos ficam
 * (mesmo vazios: um grupo `click` ainda conta como passo do auto-avanço). Timeline sem efeitos,
 * sem grupo `click`, sem sequência interativa e sem `build` → `undefined`. Puro (não altera a
 * entrada).
 *
 * Dono: agente IMPORTER-TIMING.
 */
import type { Effect, EffectGroup, ObjectId, Timeline } from '@vnbobo/format';

export interface PruneResult {
  timeline?: Timeline;
  /** Quantos efeitos, comportamentos, sequências interativas e entradas de `build` saíram. */
  removed: { effects: number; behaviors: number; sequences: number; build: number };
}

export function pruneTimeline(timeline: Timeline, exists: (id: ObjectId) => boolean): PruneResult {
  const removed = { effects: 0, behaviors: 0, sequences: 0, build: 0 };
  const pruneEffect = (e: Effect): Effect | null => {
    if (!exists(e.target.object)) {
      removed.effects++;
      return null;
    }
    const behaviors = e.behaviors.filter((b) => !b.target || exists(b.target.object));
    removed.behaviors += e.behaviors.length - behaviors.length;
    return behaviors.length === e.behaviors.length ? e : { ...e, behaviors };
  };
  const pruneGroups = (groups: readonly EffectGroup[]): EffectGroup[] =>
    groups.map((g) => ({ ...g, effects: g.effects.map(pruneEffect).filter((e): e is Effect => e !== null) }));

  const main = pruneGroups(timeline.main);
  const interactive = (timeline.interactive ?? []).flatMap((q) => {
    if (exists(q.trigger)) return [{ ...q, groups: pruneGroups(q.groups) }];
    removed.sequences++;
    removed.effects += q.groups.reduce((n, g) => n + g.effects.length, 0);
    return [];
  });
  const build = Object.fromEntries(Object.entries(timeline.build ?? {}).filter(([id]) => exists(id)));
  removed.build = Object.keys(timeline.build ?? {}).length - Object.keys(build).length;

  const hasEffects = [...main, ...interactive.flatMap((q) => q.groups)].some((g) => g.effects.length);
  const hasClickStep = main.some((g) => g.trigger === 'click');
  if (!hasEffects && !hasClickStep && !interactive.length && !Object.keys(build).length) return { removed };
  return {
    timeline: {
      main,
      ...(interactive.length ? { interactive } : {}),
      ...(Object.keys(build).length ? { build } : {}),
    },
    removed,
  };
}

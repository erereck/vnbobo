/**
 * "FANTASMA" do passo de movimento (V02 — PLANO_F5 "Novo passo de movimento", EDITOR §12.2): num passo
 * de encenação (slide VINCULADO e SEM fala — o que o Novo passo de movimento cria), a pose ANTERIOR de cada
 * objeto que mudou de pose aqui: o contorno dele como aparece no slide de onde este herda
 * (`inherits.from`), para o autor ver de onde o sprite sai (o Morph anda da pose anterior até esta).
 *
 * PURO (sem DOM): lê o slide visto dos dois (resolvidos) e devolve os cantos no referencial do palco.
 * Memoizado pelas referências dos dois slides vistos (estáveis enquanto a cadeia não muda).
 */
import type { ObjectId, SceneObject, Slide, SlideId } from '@vnbobo/format';
import { objectCorners } from '../canvas/pick.ts';
import type { EditorDoc } from '../doc/model.ts';
import { rawSlide, viewSlide } from '../doc/slide-view.ts';

export interface GhostPose {
  readonly id: ObjectId;
  readonly name: string;
  /** Cantos (pt do palco) do objeto na pose anterior. */
  readonly corners: readonly { readonly x: number; readonly y: number }[];
}

const NONE: readonly GhostPose[] = Object.freeze([]);

/** Chaves de pose que o passo de movimento muda (as que o Morph anda). */
const POSE_KEYS = ['x', 'y', 'w', 'h', 'rot', 'flipH', 'flipV'] as const;

const memo = new WeakMap<Slide, WeakMap<Slide, readonly GhostPose[]>>();

function samePose(a: SceneObject, b: SceneObject): boolean {
  return POSE_KEYS.every((k) => (a[k] ?? null) === (b[k] ?? null));
}

/**
 * As poses anteriores dos objetos de TOPO que mudaram de pose neste passo (`[]` = não é passo de
 * encenação, ou nada mudou). Um grupo conta como um (os filhos andam com ele).
 */
export function ghostPoses(doc: EditorDoc | null | undefined, slide: SlideId | null | undefined): readonly GhostPose[] {
  if (!doc || !slide) return NONE;
  const raw = rawSlide(doc, slide);
  const from = raw?.inherits?.from;
  if (!raw || from === undefined || raw.line !== undefined) return NONE;
  const now = viewSlide(doc, slide);
  const before = viewSlide(doc, from);
  if (!now || !before) return NONE;
  let byBefore = memo.get(now);
  if (!byBefore) memo.set(now, (byBefore = new WeakMap()));
  const hit = byBefore.get(before);
  if (hit) return hit;
  const prev = new Map(before.objects.map((o) => [o.id, o] as const));
  const out: GhostPose[] = [];
  for (const o of now.objects) {
    const p = prev.get(o.id);
    if (!p || samePose(o, p)) continue;
    const corners = objectCorners(before.objects, o.id);
    if (corners) out.push({ id: o.id, name: o.name || o.id, corners });
  }
  const result = out.length ? Object.freeze(out) : NONE;
  byBefore.set(before, result);
  return result;
}

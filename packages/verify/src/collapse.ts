/**
 * F5: um objeto HERDADO (ou de LAYOUT) aparece em cada slide da cadeia que o usa — o mesmo botão
 * pequeno, o mesmo link quebrado, o mesmo clique sem `ui` num slide de fala apareceriam N vezes.
 * O relatório cita o achado UMA vez, no slide onde o objeto é DEFINIDO (o mais perto da raiz da
 * cadeia; empate = ordem do projeto), e lista os outros slides em `VerifyIssue.alsoIn`.
 *
 * Só se junta o que tem a MESMA CAUSA — uma correção só, na definição, resolve todos os slides do
 * grupo. Não basta a mensagem coincidir (com estimativas por número de linhas, falas longas
 * diferentes dão a mesma altura; dois irmãos podem gravar a mesma sobrescrita, cada um a sua):
 *
 * - mesmo código, severidade, objeto e mensagem (no `flow.inertNav`, sem os destinos do toque, que
 *   mudam de slide para slide: o motivo — o botão sem `ui` — é o mesmo), E
 * - objeto do PALCO (herdado): o representante está na cadeia do slide (o slide herda DELE) e o
 *   objeto chega sem mudança — o MESMO objeto resolvido (referência; o resolvedor só copia o que uma
 *   sobrescrita muda), com os mesmos grupos acima. Dois irmãos com a sua própria sobrescrita, ou que
 *   tiram cada um o seu objeto do palco, ficam separados: cada um tem a sua correção;
 * - objeto do LAYOUT: o objeto do layout sem mudança (a mesma referência), ou o MESMO objeto
 *   resolvido (igualdade de JSON) com a MESMA origem das sobrescritas (o slide mais perto da cadeia
 *   que sobrescreve o objeto, ou nenhum). A vaga `dialogue` (o texto é a fala do slide) e a vaga de
 *   nome com `line.name` próprio nunca se juntam: o conteúdo é do slide;
 * - `vn.portraitMissing`: a causa está na mensagem (o personagem sem imagem para a expressão, no
 *   layout) — a correção é uma só, no personagem.
 *
 * Um achado que muda de um slide para outro (uma pose sobrescrita encosta noutro objeto, um texto
 * sobrescrito transborda) continua separado: é outro achado. Sem F5 (`model.shared` vazio) nada muda.
 */
import { forEachObject, type ObjectId, type SceneObject, type SlideId } from '@vnbobo/format';
import type { ProjectModel } from './model.ts';
import { chainLength } from './model.ts';
import { sameJson } from './same.ts';
import type { VerifyCode, VerifyIssue } from './types.ts';

export interface CollapsedIssue {
  issue: VerifyIssue;
  /** Posição, na lista de entrada, do achado que ficou (para quem guarda dados em paralelo — links mortos). */
  index: number;
}

/** Códigos cuja causa está toda na mensagem (agrupam pela chave, sem olhar o objeto resolvido). */
const CAUSE_IN_MESSAGE: ReadonlySet<VerifyCode> = new Set<VerifyCode>(['vn.portraitMissing']);

function keyOf(issue: VerifyIssue): string {
  const message =
    issue.code === 'flow.inertNav' ? issue.message.replace(/ \(o toque leva a [^)]*\)/, '') : issue.message;
  return `${issue.code}\u0000${issue.severity}\u0000${issue.objectId ?? ''}\u0000${message}`;
}

/** Grupos acima + o objeto, no slide resolvido. */
type ObjectPath = readonly SceneObject[];

function sameRefs(a: ObjectPath, b: ObjectPath): boolean {
  return a.length === b.length && a.every((o, i) => o === b[i]);
}

/** Quem decide se dois achados de slides diferentes têm a mesma causa (memo por slide). */
class Causes {
  private readonly paths = new Map<SlideId, Map<ObjectId, ObjectPath>>();
  private readonly model: ProjectModel;

  constructor(model: ProjectModel) {
    this.model = model;
  }

  private chainOf(slide: SlideId): readonly SlideId[] {
    return this.model.resolutions.get(slide)?.chain ?? [slide];
  }

  private pathIn(slide: SlideId, id: ObjectId): ObjectPath | undefined {
    let m = this.paths.get(slide);
    if (!m) {
      const map = new Map<ObjectId, ObjectPath>();
      forEachObject(this.model.slides.get(slide)?.objects ?? [], (o, ancestors) => {
        if (!map.has(o.id)) map.set(o.id, [...ancestors, o]);
      });
      this.paths.set(slide, (m = map));
    }
    return m.get(id);
  }

  /** O conteúdo do objeto do layout vem do PRÓPRIO slide (a fala; o nome gravado na fala)? */
  private perSlideContent(slide: SlideId, id: ObjectId): boolean {
    const slot = this.model.resolutions.get(slide)?.layout?.slots?.find((s) => s.object === id);
    if (!slot) return false;
    if (slot.role === 'dialogue') return true;
    return slot.role === 'speaker' && this.model.raw.get(slide)?.line?.name !== undefined;
  }

  /** Slide mais perto na cadeia que sobrescreve (ou tira) o objeto do layout; `''` = nenhum. */
  private overrideSource(slide: SlideId, id: ObjectId): string {
    for (const s of this.chainOf(slide)) {
      const raw = this.model.raw.get(s);
      if (raw?.overrides?.[id] !== undefined || raw?.removed?.includes(id)) return s;
    }
    return '';
  }

  /** `b` (de outro slide, mesma chave) tem a MESMA causa que o representante `a`? */
  same(a: VerifyIssue, b: VerifyIssue): boolean {
    if (CAUSE_IN_MESSAGE.has(a.code)) return true;
    const id = a.objectId as ObjectId;
    const sa = a.slideId as SlideId;
    const sb = b.slideId as SlideId;
    const pa = this.pathIn(sa, id);
    const pb = this.pathIn(sb, id);
    if (!pa || !pb) return false;
    // palco: o slide herda do representante e o objeto chega sem mudança
    if ((this.model.shared.get(id) ?? null) === null) return sameRefs(pa, pb) && this.chainOf(sb).includes(sa);
    // layout: o objeto do layout como está, ou o mesmo resultado vindo da mesma sobrescrita
    if (sameRefs(pa, pb)) return true;
    if (this.perSlideContent(sa, id) || this.perSlideContent(sb, id)) return false;
    return this.overrideSource(sa, id) === this.overrideSource(sb, id) && sameJson(pa, pb);
  }
}

interface Cluster {
  /** Achado representante (o que fica) e o slide dele. */
  rep: VerifyIssue;
  slide: SlideId;
  others: Set<SlideId>;
}

/** Junta os achados repetidos (mesma causa) dos objetos compartilhados (herdados/de layout), na ordem de entrada. */
export function collapseShared(model: ProjectModel, issues: readonly VerifyIssue[]): CollapsedIssue[] {
  if (model.shared.size === 0) return issues.map((issue, index) => ({ issue, index }));
  const byKey = new Map<string, number[]>();
  const candidate = new Array<boolean>(issues.length).fill(false);
  issues.forEach((issue, i) => {
    if (issue.objectId === undefined || issue.slideId === undefined || !model.shared.has(issue.objectId)) return;
    candidate[i] = true;
    const k = keyOf(issue);
    const g = byKey.get(k);
    if (g) g.push(i);
    else byKey.set(k, [i]);
  });
  const pos = (i: number): number => model.order.get(issues[i]?.slideId ?? '') ?? Number.MAX_SAFE_INTEGER;
  const depth = (i: number): number => chainLength(model, issues[i]?.slideId ?? '');
  const causes = new Causes(model);
  /** Achado → grupo (mesma chave e mesma causa); o 1º de cada grupo, o mais perto da raiz, representa. */
  const clusterOf = new Map<number, Cluster>();
  for (const members of byKey.values()) {
    if (members.length < 2) continue;
    const local: Cluster[] = [];
    for (const m of [...members].sort((a, b) => depth(a) - depth(b) || pos(a) - pos(b) || a - b)) {
      const issue = issues[m] as VerifyIssue;
      const slide = issue.slideId as SlideId;
      let c = local.find((x) => x.slide === slide || causes.same(x.rep, issue));
      if (!c) local.push((c = { rep: issue, slide, others: new Set() }));
      else if (c.slide !== slide) c.others.add(slide);
      clusterOf.set(m, c);
    }
  }
  const layoutIndex = new Map((model.project.layouts ?? []).map((l, i) => [l.id, i] as const));
  const out: CollapsedIssue[] = [];
  issues.forEach((issue, i) => {
    if (!candidate[i]) {
      out.push({ issue, index: i });
      return;
    }
    const c = clusterOf.get(i);
    // ficam os achados do slide representante (a multiplicidade dele); os dos outros slides viram `alsoIn`
    if (c && issue.slideId !== c.slide) return;
    let kept: VerifyIssue = issue;
    const layout = model.shared.get(issue.objectId as string);
    const li = layout ? layoutIndex.get(layout) : undefined;
    if (li !== undefined && kept.path === undefined) kept = { ...kept, path: `project.json#$.layouts[${li}]` };
    if (c?.others.size)
      kept = {
        ...kept,
        alsoIn: [...c.others].sort((a, b) => (model.order.get(a) ?? 0) - (model.order.get(b) ?? 0)),
      };
    out.push({ issue: kept, index: i });
  });
  return out;
}

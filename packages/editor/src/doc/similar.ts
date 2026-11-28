/**
 * "SEMELHANTE" (docs/EDITOR.md §10; dono: E06) — PURO. Acha, nos slides do projeto, os objetos que
 * fazem o MESMO PAPEL que um objeto de referência: as caixas de fala, as etiquetas de nome, o ▶ de
 * avançar… Usado por Página Inicial › Selecionar ▾ › "Selecionar Semelhantes em Todos os Slides",
 * pelo Pincel de Formatação em todos os semelhantes (E06), pelo Pincel de Animação (E10) e pelo
 * Falante da Fala v0 (E15).
 *
 * Regra (um objeto é semelhante à referência se QUALQUER uma vale):
 *
 * 1. **mesmo papel no mesmo kit** — os dois têm `TextBody.role` `dialogue` (caixa de fala) ou
 *    `speaker` (etiqueta do nome), é o mesmo papel e o mesmo KIT: mesmo tipo, mesma geometria e a mesma
 *    largura (caixa de fala) ou a mesma altura (etiqueta: a largura segue o nome), a ±1 pt — em qualquer
 *    lugar do slide (W9: com os papéis da importação, só o papel juntava todos os kits do jogo);
 * 2. **mesma forma no mesmo lugar** — mesmo tipo de objeto, mesma geometria (o mesmo preset — os
 *    ajustes não contam —, o mesmo caminho livre, ou nenhuma) e a caixa no MESMO lugar do slide a
 *    ±1 pt (`SIMILAR_TOLERANCE_PT`): x, y e largura no referencial do SLIDE (pela matriz de mundo:
 *    um filho de grupo conta onde aparece) e a mesma rotação (±0,5°). A ALTURA só conta em objeto
 *    SEM texto: a altura de uma caixa de texto acompanha o texto (no JANTAR, 4 das 798 caixas de
 *    fala têm 69,2 pt em vez de 111,5 pt por terem uma linha só);
 * 3. **mesmo nome** — mas só nome DADO por alguém. Nome automático (o do PowerPoint, "<Tipo> <n>":
 *    "Retângulo de cantos arredondados 14", "Imagem 3", "CaixaDeTexto 2"; o do editor, "Grupo 4") não
 *    diz nada: no JANTAR (contado em `local/projects`) as 798 caixas de fala têm 8 nomes automáticos,
 *    e o "Retângulo de cantos arredondados 8" também está em 35 botões que não são caixas de fala.
 *
 * Só o nome não basta (EDITOR §10) e os importados não têm `role` (pedido 12 ao importador): a regra
 * 2 é a que acha as caixas dos jogos importados. Só slides CARREGADOS entram (seção ainda lendo = fora
 * — `findSimilar` diz quantos slides olhou).
 */
import {
  multiply,
  objectMatrix,
  IDENTITY,
  type Matrix2D,
  type ObjectId,
  type SceneObject,
  type SlideId,
} from '@vnbobo/format';
import { orderedSlideIds, type EditorDoc } from './model.ts';
import { readObject, walkObjects, type ReadonlyObject } from './slide-view.ts';

/** Folga (pt) da caixa na regra "mesma forma no mesmo lugar". */
export const SIMILAR_TOLERANCE_PT = 1;
/** Folga (graus) da rotação na mesma regra. */
export const SIMILAR_TOLERANCE_DEG = 0.5;

/** Papéis de texto que valem como "mesmo papel" (os outros — `data`, `ui` — são genéricos demais). */
export const SIMILAR_ROLES: ReadonlySet<string> = new Set(['dialogue', 'speaker']);

/** Objeto de referência (ou candidato): slide + ID. */
export interface SimilarRef {
  readonly slide: SlideId;
  readonly id: ObjectId;
}

/** Objetos semelhantes num slide (na ordem de desenho). */
export interface SimilarHit {
  readonly slide: SlideId;
  readonly ids: readonly ObjectId[];
}

/** O que a comparação precisa de um objeto (calculado uma vez por objeto). */
export interface SimilarProbe {
  readonly kind: SceneObject['kind'];
  /** Assinatura da geometria (`p:<preset>`, `c:<caminho>` ou `-`). */
  readonly geometry: string;
  /** Papel do texto (`dialogue`/`speaker`) ou `null`. */
  readonly role: string | null;
  /** Tem corpo de texto (a altura acompanha o texto). */
  readonly text: boolean;
  /** Nome DADO (nome automático = `null`). */
  readonly name: string | null;
  /** Caixa no referencial do SLIDE: canto da caixa SEM giro, tamanho e giro (graus em [0, 360)). */
  readonly x: number;
  readonly y: number;
  readonly w: number;
  readonly h: number;
  readonly rot: number;
}

/**
 * Nome automático: "<Tipo> <número>" — como o PowerPoint nomeia tudo o que se insere ("Imagem 3",
 * "Retângulo 12", "CaixaDeTexto 5", "Agrupar 2", "Picture 4", "TextBox 7") e o editor nomeia os grupos
 * ("Grupo 4"). Um nome que alguém deu ("Fala", "Nome do falante", "Botão Voltar") não termina em
 * número solto. Nome vazio ou só número ("12") também não conta.
 */
export function isAutoName(name: string | undefined): boolean {
  const n = (name ?? '').trim();
  return !n || /^\d+$/.test(n) || /^\S.*\s\d+$/u.test(n);
}

const geometryMemo = new WeakMap<object, string>();

/** Assinatura da geometria: o preset (sem os ajustes), o caminho livre, ou `-` (sem geometria). */
export function geometrySignature(o: ReadonlyObject | SceneObject): string {
  const g = 'geometry' in o ? o.geometry : undefined;
  if (!g) return '-';
  if ('preset' in g) return `p:${g.preset}`;
  let sig = geometryMemo.get(g);
  if (sig === undefined) {
    sig = `c:${JSON.stringify(g)}`;
    geometryMemo.set(g, sig);
  }
  return sig;
}

/** Graus em [0, 360) a partir da matriz de mundo (o espelho não conta). */
function worldPose(m: Matrix2D, w: number, h: number): { x: number; y: number; rot: number } {
  // a 1ª coluna da parte linear é R(rot)·S(sx): o ângulo dela (com o sinal do espelho tirado pela
  // 2ª coluna) dá o giro na tela; o centro da caixa vai para o mundo pela matriz inteira
  const det = m[0] * m[3] - m[1] * m[2];
  const sx = det < 0 ? -1 : 1;
  let rot = (Math.atan2(m[1] * sx, m[0] * sx) * 180) / Math.PI;
  rot = ((rot % 360) + 360) % 360;
  if (rot > 360 - 1e-9) rot = 0;
  const cx = m[0] * (w / 2) + m[2] * (h / 2) + m[4];
  const cy = m[1] * (w / 2) + m[3] * (h / 2) + m[5];
  return { x: cx - w / 2, y: cy - h / 2, rot };
}

/** Dados de comparação de um objeto, dada a matriz de MUNDO dele. */
export function probeFrom(object: ReadonlyObject | SceneObject, world: Matrix2D): SimilarProbe {
  // os tipos `Immutable` do Immer são fundos demais para o TS estreitar a união: lido como o objeto comum
  const o = object as SceneObject;
  const pose = worldPose(world, o.w, o.h);
  const text = o.kind === 'shape' ? o.text : undefined;
  const role = text?.role && SIMILAR_ROLES.has(text.role) ? text.role : null;
  return {
    kind: o.kind,
    geometry: geometrySignature(o),
    role,
    text: !!text,
    name: isAutoName(o.name) ? null : o.name.trim(),
    x: pose.x,
    y: pose.y,
    w: o.w,
    h: o.h,
    rot: pose.rot,
  };
}

/** Dados de comparação de um objeto do documento (`null` se ele não está no slide carregado). */
export function probeOf(doc: EditorDoc, ref: SimilarRef): SimilarProbe | null {
  let found: SimilarProbe | null = null;
  if (!readObject(doc, ref.slide, ref.id)) return null;
  const worlds = new Map<ObjectId | null, Matrix2D>([[null, IDENTITY]]);
  walkObjects(doc, ref.slide, (o, place) => {
    if (found) return;
    const world = multiply(worlds.get(place.parent) ?? IDENTITY, objectMatrix(o));
    if (o.kind === 'group') worlds.set(o.id, world);
    if (o.id === ref.id) found = probeFrom(o, world);
  });
  return found;
}

const near = (a: number, b: number, tol: number): boolean => Math.abs(a - b) <= tol + 1e-9;

function angleNear(a: number, b: number): boolean {
  const d = Math.abs(a - b) % 360;
  return Math.min(d, 360 - d) <= SIMILAR_TOLERANCE_DEG + 1e-9;
}

/**
 * Mesmo KIT de fala (regra 1, W9 — pedido 6 da I01): o mesmo tipo e a mesma geometria e, na caixa de fala
 * (`dialogue`), a mesma LARGURA (a altura acompanha o texto); na etiqueta do nome (`speaker`), a mesma ALTURA (a
 * largura acompanha o nome). Sem isso, com os papéis que o importador marca, "o mesmo papel" juntava todos os kits
 * do jogo (SUB: balão, caixa A e B; Salve: as 4 caixas). Medido nos 3 jogos reimportados: SUB caixa A 1.291, B
 * 41/76, balão 73; Salve caixa padrão 543, narração 44; JANTAR 799 caixas (um kit) e 733 etiquetas (um kit de
 * altura 34 pt com 7 larguras — pela largura seriam só 640).
 */
function sameKit(a: SimilarProbe, b: SimilarProbe, tolerancePt: number): boolean {
  if (a.kind !== b.kind || a.geometry !== b.geometry) return false;
  return a.role === 'speaker' ? near(a.h, b.h, tolerancePt) : near(a.w, b.w, tolerancePt);
}

/** `b` é semelhante a `a`? (a regra do topo do arquivo; simétrica). */
export function isSimilar(a: SimilarProbe, b: SimilarProbe, tolerancePt = SIMILAR_TOLERANCE_PT): boolean {
  if (a.role && a.role === b.role && sameKit(a, b, tolerancePt)) return true;
  if (a.name && a.name === b.name && a.kind === b.kind) return true;
  if (a.kind !== b.kind || a.geometry !== b.geometry) return false;
  if (!near(a.x, b.x, tolerancePt) || !near(a.y, b.y, tolerancePt) || !near(a.w, b.w, tolerancePt)) return false;
  if (!(a.text && b.text) && !near(a.h, b.h, tolerancePt)) return false;
  return angleNear(a.rot, b.rot);
}

/** Os objetos de UM slide semelhantes à referência (ordem de desenho; o próprio objeto entra). */
export function similarInSlide(
  doc: EditorDoc,
  slide: SlideId,
  probe: SimilarProbe,
  tolerancePt = SIMILAR_TOLERANCE_PT,
): ObjectId[] {
  if (!doc.slides[slide]) return [];
  const out: ObjectId[] = [];
  const worlds = new Map<ObjectId | null, Matrix2D>([[null, IDENTITY]]);
  walkObjects(doc, slide, (o, place) => {
    const parent = worlds.get(place.parent) ?? IDENTITY;
    // filtros baratos antes da matriz: tipo + (papel ou nome ou geometria)
    const isGroup = o.kind === 'group';
    const cheap =
      o.kind === probe.kind &&
      ((probe.role !== null && 'text' in o && o.text?.role === probe.role) ||
        (probe.name !== null && o.name.trim() === probe.name) ||
        geometrySignature(o) === probe.geometry);
    if (!cheap && !isGroup) return;
    const world = multiply(parent, objectMatrix(o));
    if (isGroup) worlds.set(o.id, world);
    if (cheap && isSimilar(probe, probeFrom(o, world), tolerancePt)) out.push(o.id);
  });
  return out;
}

export interface FindSimilarOptions {
  /** Só estes slides (Pincel de Animação "nos slides selecionados"); padrão: todos os carregados. */
  slides?: Iterable<SlideId>;
  tolerancePt?: number;
}

export interface SimilarResult {
  /** Slides com algum semelhante, na ordem do projeto. */
  hits: SimilarHit[];
  /** Total de objetos achados (o de referência entra). */
  total: number;
  /** Slides olhados (os carregados) e os que ficaram de fora (seção ainda lendo). */
  scanned: number;
  unloaded: number;
}

/**
 * Semelhantes à referência em todos os slides carregados (ou só em `opts.slides`), na ordem do
 * projeto. Referência inexistente = nada achado.
 */
export function findSimilar(doc: EditorDoc, ref: SimilarRef, opts: FindSimilarOptions = {}): SimilarResult {
  const probe = probeOf(doc, ref);
  const empty: SimilarResult = { hits: [], total: 0, scanned: 0, unloaded: 0 };
  if (!probe) return empty;
  const wanted = opts.slides ? new Set(opts.slides) : null;
  const hits: SimilarHit[] = [];
  let total = 0;
  let scanned = 0;
  let unloaded = 0;
  for (const slide of orderedSlideIds(doc.project)) {
    if (wanted && !wanted.has(slide)) continue;
    if (!doc.slides[slide]) {
      unloaded++;
      continue;
    }
    scanned++;
    const ids = similarInSlide(doc, slide, probe, opts.tolerancePt);
    if (ids.length) {
      hits.push({ slide, ids });
      total += ids.length;
    }
  }
  return { hits, total, scanned, unloaded };
}

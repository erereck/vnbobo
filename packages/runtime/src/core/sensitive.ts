/**
 * Conteúdo sensível (F8_DESENHO §5.6): com a opção do jogo de `role: 'sensitive'` ligada, cada
 * `ImageObject.sensitive` do slide RESOLVIDO troca pelo `alt` (ou some) ANTES do render — o texto do jogo não muda.
 * PURO. O jogo (`dom/game-runtime.ts#loadResolved`) chama `sensitiveSlide` em todo slide resolvido (entrada, pausa
 * desenhada, HUD, captura), depois das preferências de leitura (`effect-filter.ts#prefsSlide`); a composição das duas
 * é o gancho `transformResolvedSlide` do `game-runtime.ts`.
 *
 * Regras (F8.15):
 * - Ligada = a flag de PERFIL `option.id` (a `GameOption` de `role: 'sensitive'`, `sensitiveOptionOf`); a flag ainda
 *   não gravada vale `option.default`. Sem a opção no projeto, ou sem o contexto (`ctx`), nada muda.
 * - Com `alt`: a imagem passa a ser o `alt` NA MESMA CAIXA (x/y/w/h, rotação, máscara, `alpha` e interações ficam); o
 *   recorte, as operações de cor e a versão vetorial eram da imagem sensível e saem; o `imageExpr` sai (a expressão
 *   poderia devolver a imagem sensível).
 * - Sem `alt`: a imagem some — `visibleWhen: 'false'` (nem a timeline nem o mundo a mostram: `forcedHidden` do render)
 *   e o `imageExpr` sai.
 * - Cada troca vai ao registro (`ctx.onSwap`, a cada chamada — o jogo conta pelo seu `log`).
 * - O resolvido pode vir do CACHE da fonte de slides: nunca muta o recebido; devolve o MESMO objeto quando nada muda
 *   (opção desligada, nenhuma imagem marcada) e o MESMO objeto novo para a mesma entrada (memória fraca por slide),
 *   para que a identidade do slide continue estável entre as chamadas do jogo.
 *
 * Dono depois do S1: F8.15 (onda 2b). A ligação do contexto no `game-runtime.ts` é do arquiteto de plantão (pedido 1
 * da F8.15 no `CONTRACT.md` do runtime).
 */
import type {
  AssetId,
  GameOption,
  ImageObject,
  ObjectId,
  PlayerPrefs,
  PlayerProfile,
  PlayerSettings,
  ResolvedSlide,
  SceneObject,
  SlideId,
} from '@vnbobo/format';
import { sensitiveOptionOf } from '@vnbobo/format';

/** Uma troca feita (o que o registro do jogo recebe). `alt` ausente = a imagem foi ocultada. */
export interface SensitiveSwap {
  slide: SlideId;
  object: ObjectId;
  alt?: AssetId;
}

/** O que a função pura precisa saber do projeto e do jogo (montado por `sensitiveContextOf`). */
export interface SensitiveContext {
  /** A opção de `role: 'sensitive'` do projeto (`sensitiveOptionOf`); ausente = o projeto não tem a opção. */
  option?: Pick<GameOption, 'id' | 'default'>;
  /** Registro de cada troca (o jogo manda para o seu `log`). */
  onSwap?: (swap: SensitiveSwap) => void;
}

/** Contexto a partir das configurações do player do projeto (`project.player`). */
export function sensitiveContextOf(
  player: Pick<PlayerSettings, 'options'>,
  onSwap?: (swap: SensitiveSwap) => void,
): SensitiveContext {
  const option = sensitiveOptionOf(player);
  return { ...(option ? { option } : {}), ...(onSwap ? { onSwap } : {}) };
}

/** A opção "Reduzir conteúdo sensível" está ligada neste perfil? (flag de perfil; ausente = o padrão da opção) */
export function sensitiveReduced(
  option: Pick<GameOption, 'id' | 'default'> | undefined,
  profile: Readonly<Pick<PlayerProfile, 'flags'>>,
): boolean {
  if (!option) return false;
  const v = profile.flags[option.id];
  if (v === undefined) return option.default;
  // mesma leitura das condições (`flag("x")` verdadeira): `true`, número ≠ 0, texto não vazio
  return v === true || (typeof v === 'number' && v !== 0) || (typeof v === 'string' && v !== '');
}

/** Mensagem de uma troca para o registro do jogo (pt-BR). */
export function describeSensitiveSwap(s: SensitiveSwap): string {
  return s.alt !== undefined
    ? `conteúdo sensível: ${s.object} trocado pela alternativa ${s.alt}`
    : `conteúdo sensível: ${s.object} oculto (sem alternativa)`;
}

/** Memória por slide resolvido de ENTRADA: o mesmo objeto de saída e as trocas (para registrar a cada chamada). */
const memo = new WeakMap<ResolvedSlide, { out: ResolvedSlide; swaps: readonly SensitiveSwap[] }>();

/** A imagem sensível trocada (objeto NOVO): o `alt` na mesma caixa, ou oculta. */
function swapImage(o: ImageObject): ImageObject {
  const alt = o.sensitive?.alt;
  const { imageExpr: _expr, ...rest } = o;
  void _expr;
  if (alt !== undefined) {
    const image = { asset: alt, ...(o.image.alpha !== undefined ? { alpha: o.image.alpha } : {}) };
    return { ...rest, image };
  }
  return { ...rest, visibleWhen: 'false' };
}

function mapObjects(objects: readonly SceneObject[], slide: SlideId, swaps: SensitiveSwap[]): SceneObject[] | null {
  let out: SceneObject[] | null = null;
  for (let i = 0; i < objects.length; i++) {
    const o = objects[i]!;
    let next: SceneObject = o;
    if (o.kind === 'image' && o.sensitive) {
      next = swapImage(o);
      swaps.push({ slide, object: o.id, ...(o.sensitive.alt !== undefined ? { alt: o.sensitive.alt } : {}) });
    } else if (o.kind === 'group') {
      const children = mapObjects(o.children, slide, swaps);
      if (children) next = { ...o, children };
    }
    if (next !== o) {
      out ??= objects.slice();
      out[i] = next;
    }
  }
  return out;
}

/** Gancho (F8.15): o slide resolvido com o conteúdo sensível trocado. Sem `ctx` ou com a opção desligada, o MESMO. */
export function sensitiveSlide(
  slide: ResolvedSlide,
  prefs: Readonly<PlayerPrefs>,
  profile: Readonly<PlayerProfile>,
  ctx?: SensitiveContext,
): ResolvedSlide {
  void prefs; // a opção é flag de PERFIL (GameOption), não preferência
  if (!ctx || !sensitiveReduced(ctx.option, profile)) return slide;
  let m = memo.get(slide);
  if (!m) {
    const swaps: SensitiveSwap[] = [];
    const objects = mapObjects(slide.slide.objects, slide.slide.id, swaps);
    m = { out: objects ? { ...slide, slide: { ...slide.slide, objects } } : slide, swaps };
    memo.set(slide, m);
  }
  if (ctx.onSwap) for (const s of m.swaps) ctx.onSwap(s);
  return m.out;
}

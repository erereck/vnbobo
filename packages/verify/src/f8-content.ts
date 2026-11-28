/**
 * F8.16 — avisos novos do Verificar sobre o CONTEÚDO dos slides (sem o grafo):
 *
 * - `asset.distorted` (aviso; INFO em projeto importado — a imagem esticada é a do original, a fidelidade pede igual):
 *   imagem cuja caixa tem proporção diferente da do arquivo (já recortado por `image.crop`, na área de
 *   `stretchInsets`) além de `VERIFY_CONFIG.distortionTolerance`. Por slide RESOLVIDO, como o resto do verificador: o
 *   `collapse.ts` junta os slides que herdam a imagem (ou a recebem do layout) num achado só, com `alsoIn`.
 * - `content.sensitive` vale o mesmo (um achado por imagem marcada, agrupado).
 * - `object.underDialogue` (aviso): objeto do palco com mais da metade da área sob a caixa de fala do slide RESOLVIDO
 *   (as vagas `box`/`dialogue` do layout, só em slide com fala). Nos tamanhos de texto 1,0 e 1,5 a caixa é a mesma: o
 *   render não a aumenta, encolhe o texto dentro dela (`fitSpeech`) — por isso UMA conta vale para os dois.
 * - `content.intensity` (info): tremores e flashes (`Effect.intensity`) por seção e por minuto estimado de leitura,
 *   marcando os que caem num slide com tela cheia aberta.
 * - `content.sensitive` (info): cada imagem marcada como sensível, com ou sem `alt`; AVISO (mesmo código) quando o
 *   projeto marca imagens e não declara a opção do jogo `role: 'sensitive'` (sem ela a troca nunca acontece).
 */
import { forEachObject, type ObjectId, type Rect, type SceneObject, type Slide, type SlideId } from '@vnbobo/format';
import { VERIFY_CONFIG, VERIFY_CODES } from './config.ts';
import { fullscreenAssets, isFullscreenImage, stageRect } from './f8-flow.ts';
import type { ProjectModel } from './model.ts';
import type { VerifyCode, VerifyIssue } from './types.ts';

function issue(
  code: VerifyCode,
  message: string,
  at: { slideId?: SlideId | undefined; objectId?: ObjectId | undefined } = {},
  severity = VERIFY_CODES[code].severity,
): VerifyIssue {
  return {
    code,
    severity,
    message,
    ...(at.slideId !== undefined && at.slideId !== '' ? { slideId: at.slideId } : {}),
    ...(at.objectId !== undefined ? { objectId: at.objectId } : {}),
  };
}

const pct = (x: number): string => `${Math.round(x * 100)} %`;

// ---------------------------------------------------------------------------------------------------------------
// asset.distorted
// ---------------------------------------------------------------------------------------------------------------

export function checkDistorted(model: ProjectModel): VerifyIssue[] {
  const out: VerifyIssue[] = [];
  // projeto IMPORTADO: a imagem esticada é a do original (a fidelidade pede igual) — informação, não aviso
  const severity = model.project.import !== undefined ? 'info' : VERIFY_CODES['asset.distorted'].severity;
  for (const [slideId, slide] of model.slides)
    forEachObject(slide.objects, (o) => {
      if (o.kind !== 'image' || o.w <= 0 || o.h <= 0) return;
      const a = model.project.assets[o.image.asset];
      if (!a || a.kind !== 'image' || !a.w || !a.h) return;
      const c = o.image.crop ?? { l: 0, t: 0, r: 0, b: 0 };
      const fw = a.w * (1 - c.l - c.r);
      const fh = a.h * (1 - c.t - c.b);
      const s = o.stretchInsets ?? { l: 0, t: 0, r: 0, b: 0 };
      const bw = o.w * (1 - s.l - s.r);
      const bh = o.h * (1 - s.t - s.b);
      if (fw <= 0 || fh <= 0 || bw <= 0 || bh <= 0) return;
      const dev = bw / bh / (fw / fh) - 1;
      if (Math.abs(dev) <= VERIFY_CONFIG.distortionTolerance) return;
      out.push(
        issue(
          'asset.distorted',
          `imagem ${dev > 0 ? 'esticada na largura' : 'esticada na altura'} (${pct(Math.abs(dev))} fora da proporção do arquivo ${a.file}) — ajuste a caixa à proporção ou recorte a imagem`,
          { slideId, objectId: o.id },
          severity,
        ),
      );
    });
  return out;
}

// ---------------------------------------------------------------------------------------------------------------
// object.underDialogue
// ---------------------------------------------------------------------------------------------------------------

const overlapArea = (a: Rect, b: Rect): number =>
  Math.max(0, Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x)) *
  Math.max(0, Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y));

export function checkUnderDialogue(model: ProjectModel): VerifyIssue[] {
  const out: VerifyIssue[] = [];
  // projeto IMPORTADO: a caixa e o que está sob ela são os do PowerPoint original (a fidelidade pede igual), e o
  // "Compactar em layout" do editor não pode criar achado que o slide copiado não tinha — fica de fora
  if (model.project.import !== undefined) return out;
  const rolesOf = new Map<string, Set<ObjectId>>();
  for (const [id, res] of model.resolutions) {
    if (!res.line || !res.layout) continue;
    // NVL: o painel cobre a tela e é translúcido POR DESENHO — o que está sob ele continua à vista (plantão da onda
    // 2a, pedido da F8.03a-fix)
    if (res.layout.behavior === 'nvl') continue;
    let roles = rolesOf.get(res.layout.id);
    if (!roles) {
      roles = new Set(
        (res.layout.slots ?? []).filter((s) => s.role === 'box' || s.role === 'dialogue').map((s) => s.object),
      );
      rolesOf.set(res.layout.id, roles);
    }
    if (roles.size === 0) continue;
    const boxes: Rect[] = [];
    const candidates: { o: SceneObject; r: Rect }[] = [];
    forEachObject(res.slide.objects, (o, ancestors) => {
      if (roles.has(o.id)) {
        boxes.push(stageRect(o, ancestors));
        return;
      }
      if (o.kind === 'group' || res.layoutObjects.has(o.id)) return;
      if (o.hidden === true || ancestors.some((a) => a.hidden === true || res.layoutObjects.has(a.id))) return;
      if (isFullscreenImage(model, o, ancestors)) return;
      candidates.push({ o, r: stageRect(o, ancestors) });
    });
    if (boxes.length === 0) continue;
    const box: Rect = boxes.reduce((u, b) => {
      const x = Math.min(u.x, b.x);
      const y = Math.min(u.y, b.y);
      return { x, y, w: Math.max(u.x + u.w, b.x + b.w) - x, h: Math.max(u.y + u.h, b.y + b.h) - y };
    });
    for (const { o, r } of candidates) {
      const area = r.w * r.h;
      if (area <= 0) continue;
      const f = overlapArea(r, box) / area;
      if (f <= VERIFY_CONFIG.underDialogueFraction) continue;
      out.push(
        issue(
          'object.underDialogue',
          `${pct(f)} do objeto «${o.name}» fica sob a caixa de fala (nos tamanhos de texto 1,0 e 1,5) — o jogador não o vê; suba-o ou mude a camada`,
          { slideId: id, objectId: o.id },
        ),
      );
    }
  }
  return out;
}

// ---------------------------------------------------------------------------------------------------------------
// content.intensity
// ---------------------------------------------------------------------------------------------------------------

function intensityCounts(slide: Slide): { shake: number; flash: number } {
  const n = { shake: 0, flash: 0 };
  const groups = [...(slide.timeline?.main ?? []), ...(slide.timeline?.interactive ?? []).flatMap((s) => s.groups)];
  for (const g of groups)
    for (const e of g.effects) if (e.intensity === 'shake' || e.intensity === 'flash') n[e.intensity]++;
  return n;
}

function estimatedMs(raw: Slide | undefined, slide: Slide): number {
  const chars = (raw?.line?.runs ?? []).reduce((s, r) => s + r.text.length, 0);
  const read = (chars / VERIFY_CONFIG.readingCharsPerSecond) * 1000;
  const auto = slide.advance.afterMs ?? 0;
  return Math.max(VERIFY_CONFIG.minSlideMs, read, auto);
}

export function checkIntensity(model: ProjectModel): VerifyIssue[] {
  const out: VerifyIssue[] = [];
  for (const ch of model.project.chapters)
    for (const sec of ch.sections) {
      let shake = 0;
      let flash = 0;
      let ms = 0;
      let first: SlideId | undefined;
      const onFull: SlideId[] = [];
      for (const id of sec.slides) {
        const slide = model.slides.get(id);
        if (!slide) continue;
        ms += estimatedMs(model.raw.get(id), slide);
        const n = intensityCounts(slide);
        if (n.shake + n.flash === 0) continue;
        first ??= id;
        shake += n.shake;
        flash += n.flash;
        if (fullscreenAssets(model, slide, true).size > 0) onFull.push(id);
      }
      if (first === undefined) continue;
      const min = ms / 60000;
      const rate = (shake + flash) / Math.max(min, 1 / 60);
      const max = VERIFY_CONFIG.maxListedInMessage;
      const full =
        onFull.length === 0
          ? ''
          : `; com tela cheia aberta em ${onFull.length} slide${onFull.length > 1 ? 's' : ''} (${onFull.slice(0, max).join(', ')}${onFull.length > max ? ` e mais ${onFull.length - max}` : ''})`;
      out.push(
        issue(
          'content.intensity',
          `seção ${ch.id}/${sec.id}: ${shake} tremor${shake === 1 ? '' : 'es'} e ${flash} flash${flash === 1 ? '' : 'es'} em ~${min.toFixed(1).replace('.', ',')} min de leitura (${rate.toFixed(1).replace('.', ',')} por minuto)${full}`,
          { slideId: first },
        ),
      );
    }
  return out;
}

// ---------------------------------------------------------------------------------------------------------------
// content.sensitive
// ---------------------------------------------------------------------------------------------------------------

export function checkSensitive(model: ProjectModel): VerifyIssue[] {
  const out: VerifyIssue[] = [];
  let marked = 0;
  let withoutAlt = 0;
  const ids = new Set<ObjectId>();
  for (const [slideId, slide] of model.slides)
    forEachObject(slide.objects, (o) => {
      if (o.kind !== 'image' || o.sensitive === undefined) return;
      if (!ids.has(o.id)) {
        ids.add(o.id);
        marked++;
        if (o.sensitive.alt === undefined) withoutAlt++;
      }
      const alt = o.sensitive.alt;
      out.push(
        issue(
          'content.sensitive',
          alt !== undefined
            ? `imagem «${o.name}» marcada como sensível, com alternativa ${alt}${model.project.assets[alt]?.file ? ` (${model.project.assets[alt]?.file})` : ''}`
            : `imagem «${o.name}» marcada como sensível, sem alternativa (com a opção ligada ela some)`,
          { slideId, objectId: o.id },
        ),
      );
    });
  if (marked > 0 && !(model.project.player.options ?? []).some((g) => g.role === 'sensitive'))
    out.push(
      issue(
        'content.sensitive',
        `o projeto marca ${marked} imagem${marked > 1 ? 'ns' : ''} como sensível${marked > 1 ? 'is' : ''} (${withoutAlt} sem alternativa) e não declara a opção do jogo "Reduzir conteúdo sensível" (role: "sensitive") — sem ela a troca nunca acontece`,
        {},
        'warn',
      ),
    );
  return out;
}

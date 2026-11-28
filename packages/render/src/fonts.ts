/**
 * Fontes: injetar o `fonts.css` do build (só fontes LIVRES — DECISOES #7) e esperar as faces
 * usadas por um slide carregarem (`document.fonts.load`), para que a medição/captura não
 * aconteça com a fonte de reserva.
 */
import { findSubstitution } from '@vnbobo/fonts';
import { forEachObject, type Paragraph, type Project, type RunStyle, type Slide } from '@vnbobo/format';

const installed = new WeakMap<Document, Map<string, Promise<void>>>();

/** Injeta o CSS de `@font-face` (do build) no documento. Idempotente por URL. */
export function installFontCss(doc: Document, cssUrl: string): Promise<void> {
  let perDoc = installed.get(doc);
  if (!perDoc) {
    perDoc = new Map();
    installed.set(doc, perDoc);
  }
  const existing = perDoc.get(cssUrl);
  if (existing) return existing;
  const link = doc.createElement('link');
  link.rel = 'stylesheet';
  link.href = cssUrl;
  link.dataset['nvFonts'] = cssUrl;
  const p = new Promise<void>((done) => {
    link.addEventListener('load', () => done(), { once: true });
    link.addEventListener('error', () => {
      console.warn(`[vnbobo/render] não foi possível carregar ${cssUrl} (fontes de reserva serão usadas)`);
      done();
    });
  });
  perDoc.set(cssUrl, p);
  (doc.head ?? doc.documentElement).appendChild(link);
  return p;
}

/** Face CSS (`font` abreviado) de um estilo de trecho, com a família SUBSTITUTA. */
export interface FaceSpec {
  family: string;
  weight: number;
  style: 'normal' | 'italic';
}

function faceOf(style: RunStyle, project: Pick<Project, 'fonts'>): FaceSpec {
  const sub = findSubstitution(style.font, project.fonts?.substitutions ?? {});
  const base = sub?.weight ?? 400;
  return {
    family: sub?.family ?? style.font,
    weight: style.bold ? Math.max(700, base) : base,
    style: style.italic ? 'italic' : 'normal',
  };
}

function addParagraphs(
  paragraphs: readonly Paragraph[],
  project: Pick<Project, 'fonts'>,
  out: Map<string, FaceSpec>,
): void {
  for (const p of paragraphs) {
    const styles: RunStyle[] = [...p.runs];
    if (p.endStyle) styles.push(p.endStyle);
    if (p.bullet && p.bullet.type !== 'none' && p.bullet.font && p.runs[0]) {
      styles.push({ ...p.runs[0], font: p.bullet.font });
    }
    for (const s of styles) {
      const f = faceOf(s, project);
      out.set(`${f.family}|${f.weight}|${f.style}`, f);
    }
  }
}

/** Faces usadas pelo texto de um slide (substitutas, peso e estilo efetivos). */
export function slideFaces(slide: Slide, project: Pick<Project, 'fonts'>): FaceSpec[] {
  const out = new Map<string, FaceSpec>();
  forEachObject(slide.objects, (o) => {
    if (o.kind === 'shape' && o.text) addParagraphs(o.text.paragraphs, project, out);
    if (o.kind === 'control' && o.control.style) {
      const f = faceOf(o.control.style, project);
      out.set(`${f.family}|${f.weight}|${f.style}`, f);
    }
  });
  return [...out.values()];
}

/** Espera as famílias usadas por um slide carregarem (`document.fonts.load`). */
export async function waitForSlideFonts(doc: Document, slide: Slide, project: Pick<Project, 'fonts'>): Promise<void> {
  const fonts = (doc as Document & { fonts?: FontFaceSet }).fonts;
  if (!fonts || typeof fonts.load !== 'function') return;
  const faces = slideFaces(slide, project);
  await Promise.all(
    faces.map((f) =>
      fonts.load(`${f.style} ${f.weight} 16px "${f.family.replace(/["\\]/g, '')}"`).catch(() => undefined),
    ),
  );
}

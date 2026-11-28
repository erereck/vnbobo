/**
 * Fontes (CLAUDE.md #4, DECISOES #7): NUNCA publicar fonte da Microsoft/Monotype — nem como
 * substituta, nem como face própria, nem as `.fntdata` embutidas. E risco de transbordo de
 * texto quando a substituta NÃO tem a mesma métrica.
 */
import { forEachObject, type FontSubstitution, type Project, type SceneObject, type Slide } from '@vnbobo/format';
import { VERIFY_CONFIG, VERIFY_CODES, isProprietaryFont } from './config.ts';
import type { VerifyIssue } from './types.ts';

const FONT_FILE = /\.(?:fntdata|ttf|otf|woff2?|eot|ttc)$/i;

function isFontAsset(entry: { kind: string; mime: string; originalName: string }): boolean {
  return (
    entry.kind === 'font' ||
    entry.mime.startsWith('font/') ||
    entry.mime === 'application/vnd.ms-fontobject' ||
    entry.mime === 'application/x-font-ttf' ||
    FONT_FILE.test(entry.originalName)
  );
}

/**
 * Fontes que seriam publicadas: substitutas (`fonts.substitutions[*].family`), faces próprias
 * (`fonts.faces`) e assets de fonte. `freeFamilies` (opcional) = famílias com arquivo livre
 * conhecido (ex. `WEB_FONTS` de `@vnbobo/fonts`, passado pela CLI).
 */
export function checkFonts(project: Project, freeFamilies?: Iterable<string>): VerifyIssue[] {
  const issues: VerifyIssue[] = [];
  const add = (severity: VerifyIssue['severity'], message: string, path: string): void => {
    issues.push({ code: 'font.unlicensed', severity, message, path });
  };
  const free = freeFamilies ? new Set([...freeFamilies].map((f) => f.toLowerCase())) : null;
  const faces = project.fonts.faces ?? [];
  const faceFamilies = new Set(faces.map((f) => f.family.toLowerCase()));

  for (const [authored, s] of Object.entries(project.fonts.substitutions)) {
    const path = `project.json#$.fonts.substitutions[${JSON.stringify(authored)}].family`;
    if (isProprietaryFont(s.family))
      add('error', `"${authored}" é substituída por "${s.family}", fonte proprietária (Microsoft/Monotype)`, path);
    else if (free && !free.has(s.family.toLowerCase()) && !faceFamilies.has(s.family.toLowerCase()))
      add('warn', `substituta "${s.family}" (de "${authored}") sem arquivo livre conhecido nem face declarada`, path);
  }

  const referenced = new Set<string>();
  faces.forEach((f, i) => {
    referenced.add(f.asset);
    const path = `project.json#$.fonts.faces[${i}]`;
    if (isProprietaryFont(f.family))
      add('error', `face própria "${f.family}" é fonte proprietária (Microsoft/Monotype): nunca publicar`, path);
    else if (!f.license?.trim()) add('warn', `face própria "${f.family}" sem licença declarada`, `${path}.license`);
  });

  for (const [id, entry] of Object.entries(project.assets))
    if (isFontAsset(entry) && !referenced.has(id))
      add(
        'warn',
        `asset de fonte ${id} (${entry.originalName}) sem face declarada com licença: não publicar (fontes embutidas do PowerPoint são da Microsoft/Monotype)`,
        `project.json#$.assets.${id}`,
      );
  return issues;
}

// ---------------------------------------------------------------------------
// Risco de transbordo
// ---------------------------------------------------------------------------

function substitutionOf(project: Project, family: string): FontSubstitution | undefined {
  const subs = project.fonts.substitutions;
  if (subs[family]) return subs[family];
  const key = family.trim().toLowerCase();
  for (const [name, s] of Object.entries(subs)) if (name.toLowerCase() === key) return s;
  return undefined;
}

function charWidth(family: string): number {
  return VERIFY_CONFIG.charWidthEm[family.trim().toLowerCase()] ?? VERIFY_CONFIG.defaultCharWidthEm;
}

interface Estimate {
  height: number;
  width: number;
}

/** Altura (texto quebrado em `availW`) e largura da linha mais longa, com a largura média de cada trecho. */
function estimate(
  o: Extract<SceneObject, { kind: 'shape' }>,
  availW: number,
  substituted: boolean,
  project: Project,
): Estimate {
  const body = o.text;
  if (!body) return { height: 0, width: 0 };
  const scale = body.autofit === 'normal' ? (body.fontScale ?? 1) : 1;
  let height = 0;
  let widest = 0;
  for (const p of body.paragraphs) {
    const size0 = (p.runs[0]?.size ?? p.endStyle?.size ?? 18) * scale;
    // linhas lógicas do parágrafo (\n = a:br); cada uma com a soma das larguras dos caracteres
    const lines: { width: number; size: number }[] = [{ width: 0, size: size0 }];
    for (const r of p.runs) {
      const fam = substituted ? (substitutionOf(project, r.font)?.family ?? r.font) : r.font;
      const em = charWidth(fam) * r.size * scale;
      const parts = r.text.split('\n');
      parts.forEach((part, i) => {
        if (i > 0) lines.push({ width: 0, size: r.size * scale });
        const line = lines[lines.length - 1] as { width: number; size: number };
        line.width += [...part].length * em + Math.max(0, [...part].length - 1) * (r.spacing ?? 0);
        line.size = Math.max(line.size, r.size * scale);
      });
    }
    const spacing = p.lineSpacing;
    for (const l of lines) {
      const lineH = spacing && 'pt' in spacing ? spacing.pt : l.size * VERIFY_CONFIG.lineHeightEm * (spacing?.pct ?? 1);
      const indent = (p.marginLeft ?? 0) + Math.max(0, p.indent ?? 0);
      const w = Math.max(1, availW - indent);
      const count = body.wrap ? Math.max(1, Math.ceil(l.width / w)) : 1;
      height += count * lineH;
      widest = Math.max(widest, l.width + indent);
    }
    const sp = (v: typeof p.spaceBefore): number =>
      v ? ('pt' in v ? v.pt : v.pct * size0 * VERIFY_CONFIG.lineHeightEm) : 0;
    height += sp(p.spaceBefore) + sp(p.spaceAfter);
  }
  return { height, width: widest };
}

/**
 * Texto que cabia com a fonte AUTORADA e deixa de caber com a SUBSTITUTA (largura média de
 * caractere por família, `VERIFY_CONFIG.charWidthEm`). Só formas com `autofit` `none`/`normal`
 * (`shape` cresce sozinha), sem `raster` válido, com alguma substituta sem a mesma métrica.
 * É estimativa: a medida real vem da fidelidade (T12).
 */
export function checkTextOverflow(project: Project, slide: Slide): VerifyIssue[] {
  const issues: VerifyIssue[] = [];
  const tol = 1 + VERIFY_CONFIG.overflowTolerance;
  forEachObject(slide.objects, (o) => {
    if (o.kind !== 'shape' || !o.text || o.text.autofit === 'shape' || o.text.role === 'data') return;
    if (o.raster && !o.raster.stale) return;
    const runs = o.text.paragraphs.flatMap((p) => p.runs).filter((r) => r.text.trim() !== '');
    const risky = runs.filter((r) => substitutionOf(project, r.font)?.metricCompatible === false);
    if (risky.length === 0) return;
    const { insets } = o.text;
    const vertical = o.text.vert !== undefined && o.text.vert !== 'horz';
    const availW = (vertical ? o.h : o.w) - insets.l - insets.r;
    const availH = (vertical ? o.w : o.h) - insets.t - insets.b;
    if (availW <= 0 || availH <= 0) return;
    const before = estimate(o, availW, false, project);
    const after = estimate(o, availW, true, project);
    const fonts = [...new Set(risky.map((r) => `${r.font} → ${substitutionOf(project, r.font)?.family}`))].join(', ');
    const fmt = (n: number): string => String(Math.round(n));
    if (o.text.wrap && after.height > availH * tol && before.height <= availH * tol)
      issues.push({
        code: 'text.overflowRisk',
        severity: VERIFY_CODES['text.overflowRisk'].severity,
        message: `texto estimado em ${fmt(after.height)} pt de altura com a substituta (cabia: ${fmt(before.height)} pt) numa caixa de ${fmt(availH)} pt — ${fonts}`,
        slideId: slide.id,
        objectId: o.id,
      });
    else if (!o.text.wrap && after.width > availW * tol && before.width <= availW * tol)
      issues.push({
        code: 'text.overflowRisk',
        severity: VERIFY_CODES['text.overflowRisk'].severity,
        message: `linha estimada em ${fmt(after.width)} pt de largura com a substituta (cabia: ${fmt(before.width)} pt) numa caixa de ${fmt(availW)} pt sem quebra — ${fonts}`,
        slideId: slide.id,
        objectId: o.id,
      });
  });
  return issues;
}

/**
 * Integração com um projeto REAL importado (só na máquina do autor; dados privados em `local/`).
 * Pulado quando o projeto não existe. Padrão: `local/projects/subteste` (gravado por
 * `vnbobo import subteste`); `VNBOBO_RENDER_PROJECT=<pasta>` aponta para outra pasta de projeto.
 *
 * Confere, em TODOS os slides: a montagem não lança, há um handle por objeto (inclusive filhos
 * de grupos), o teste de toque roda numa grade do palco, `textParts()` divide o texto pela
 * definição normativa (`iterationUnits`) e o `dispose()` limpa o contêiner.
 */
import { existsSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { countIterationUnits, forEachObject, type Project, type SectionFile, type Slide } from '@vnbobo/format';
import { describe, expect, it } from 'vitest';
import { renderSlide, type AssetResolver } from '../src/index.ts';

const ROOT = resolve(import.meta.dirname, '..', '..', '..');
const DIR = process.env['VNBOBO_RENDER_PROJECT'] ?? join(ROOT, 'local', 'projects', 'subteste');
const HAS = existsSync(join(DIR, 'project.json'));

function load(): { project: Project; slides: Slide[] } {
  const project = JSON.parse(readFileSync(join(DIR, 'project.json'), 'utf8')) as Project;
  const slides: Slide[] = [];
  for (const c of project.chapters)
    for (const s of c.sections) {
      const file = JSON.parse(readFileSync(join(DIR, s.file), 'utf8')) as SectionFile;
      slides.push(...file.slides);
    }
  return { project, slides };
}

describe.skipIf(!HAS)('projeto real importado (local/, privado)', () => {
  it('todos os slides montam com um handle por objeto, toque, partes de texto e dispose', () => {
    const { project, slides } = load();
    const assets: AssetResolver = {
      imageUrl: (r) => `data:,${r.asset}`,
      mediaUrl: (a) => `data:,${a}`,
    };
    const host = document.createElement('div');
    document.body.appendChild(host);
    let objects = 0;
    let letters = 0;
    let linked = 0;
    let reachable = 0;
    const t0 = performance.now();
    for (const slide of slides) {
      const view = renderSlide(host, slide, { project, assets, mode: 'still' });
      const ids = new Set<string>();
      forEachObject(slide.objects, (o) => {
        ids.add(o.id);
      });
      // links de trecho (`Run.link`): o teste de toque no centro do texto acha o link (sem layout,
      // a área é o texto inteiro) quando a forma está visível e por cima
      forEachObject(slide.objects, (o) => {
        if (o.kind !== 'shape' || o.hidden || !o.text) return;
        if (!o.text.paragraphs.some((p) => p.runs.some((r) => r.link?.click?.length && /\S/u.test(r.text)))) return;
        linked++;
        const b = view.get(o.id)?.baseBounds();
        const r = b ? (view.hitTest(b.x + b.w / 2, b.y + b.h / 2) as { link?: unknown } | null) : null;
        if (r?.link) reachable++;
      });
      expect(view.objects.size, slide.id).toBe(ids.size);
      for (const id of ids) expect(view.get(id)?.el.isConnected, `${slide.id} ${id}`).toBe(true);
      for (let y = 15; y < 540; y += 90)
        for (let x = 20; x < 960; x += 120) {
          view.hitTest(x, y);
          view.hitTest(x, y, { interaction: 'hover' });
          view.hitTest(x, y, { touch: true, minTargetPt: 33, uiOnly: !!slide.advance?.tapAnywhere });
        }
      forEachObject(slide.objects, (o) => {
        if (o.kind !== 'shape' || !o.text) return;
        const parts = view.get(o.id)?.textParts();
        const n = countIterationUnits(o.text.paragraphs, 'letter');
        expect(parts?.letters.length, `${o.id}`).toBe(n);
        letters += n;
      });
      objects += ids.size;
      view.dispose();
      expect(host.childElementCount).toBe(0);
    }
    host.remove();
    if (linked > 0) expect(reachable).toBeGreaterThan(0);
    console.log(
      `[render] ${slides.length} slides, ${objects} objetos, ${letters} letras, links de trecho ${reachable}/${linked} ` +
        `alcançáveis em ${Math.round(performance.now() - t0)} ms (happy-dom)`,
    );
  }, 600_000);
});

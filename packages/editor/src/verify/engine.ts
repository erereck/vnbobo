/**
 * Motor do Verificar Jogo (E13) — PURO (sem DOM): roda DENTRO do Worker (`verify.worker.ts`) e, sem
 * Worker (testes, navegador sem módulo de Worker), na própria página (`runner.ts`).
 *
 * Guarda o projeto e os slides por ID (recebidos em lotes — `protocol.ts`) e verifica com o MESMO
 * verificador e as MESMAS opções do `vnbobo build` (`verifyProject` + famílias de fonte livres), mais
 * a integridade com links pendurados como AVISO (o critério do Salvar, docs/EDITOR.md §8.3: link para
 * slide/objeto que não existe não impede gravar nem publicar — aparece aqui).
 */
import {
  checkProjectIntegrity,
  FORMAT_ID,
  type Project,
  type SectionFile,
  type Slide,
  type SlideId,
} from '@vnbobo/format';
import { WEB_FONTS } from '@vnbobo/fonts';
import { verifyProject } from '@vnbobo/verify';
import type { EngineResult, FromVerifyWorker, ToVerifyWorker, VerifyEngineOptions } from './protocol.ts';

export interface VerifyEngine {
  reset(): void;
  setProject(project: Project): void;
  putSlides(slides: readonly Slide[]): void;
  /** F6 (L10): tabelas lidas e variáveis dos scripts (`VerifyOptions.tables`/`scriptVars`). */
  setOptions(options: VerifyEngineOptions): void;
  /** Slides guardados agora (diagnóstico). */
  size(): number;
  run(opts?: { now?: () => Date }): EngineResult;
  /** Trata uma mensagem do protocolo (`null` = não há resposta). */
  handle(msg: ToVerifyWorker): FromVerifyWorker | null;
}

const FREE_FONTS = Object.keys(WEB_FONTS);

export function createVerifyEngine(): VerifyEngine {
  let project: Project | null = null;
  const slides = new Map<SlideId, Slide>();
  let extra: VerifyEngineOptions = {};

  const engine: VerifyEngine = {
    reset() {
      project = null;
      slides.clear();
      extra = {};
    },
    setOptions(o) {
      extra = o;
    },
    setProject(p) {
      project = p;
    },
    putSlides(list) {
      for (const s of list) slides.set(s.id, s);
    },
    size: () => slides.size,
    run(opts = {}) {
      if (!project) throw new Error('Verificar: o projeto ainda não chegou ao verificador.');
      const t0 = performance.now();
      const sections: SectionFile[] = [];
      const used = new Set<SlideId>();
      let missing = 0;
      for (const c of project.chapters) {
        for (const sec of c.sections) {
          const list: Slide[] = [];
          for (const id of sec.slides) {
            const s = slides.get(id);
            if (s) {
              list.push(s);
              used.add(id);
            } else missing++;
          }
          sections.push({ format: FORMAT_ID, chapter: c.id, section: sec.id, slides: list });
        }
      }
      // slides que saíram do projeto (excluídos, outro projeto) não ficam ocupando memória
      if (used.size !== slides.size) for (const id of [...slides.keys()]) if (!used.has(id)) slides.delete(id);
      const t1 = performance.now();
      const report = verifyProject(project, sections, {
        freeFontFamilies: FREE_FONTS,
        ...(extra.tables !== undefined ? { tables: extra.tables } : {}),
        ...(extra.scriptVars !== undefined ? { scriptVars: extra.scriptVars } : {}),
        ...(opts.now ? { now: opts.now } : {}),
      });
      const t2 = performance.now();
      const integrity = checkProjectIntegrity(project, sections, { danglingSeverity: 'warning' });
      const t3 = performance.now();
      return {
        issues: report.issues,
        integrity,
        chapters: report.chapters ?? [],
        slides: used.size,
        missing,
        ms: { build: t1 - t0, verify: t2 - t1, integrity: t3 - t2 },
      };
    },
    handle(msg) {
      switch (msg.type) {
        case 'reset':
          engine.reset();
          return null;
        case 'project':
          engine.setProject(msg.project);
          return null;
        case 'slides':
          engine.putSlides(msg.slides);
          return null;
        case 'options':
          engine.setOptions(msg.options);
          return null;
        case 'run':
          try {
            const now = msg.now;
            return {
              type: 'result',
              id: msg.id,
              result: engine.run(now === undefined ? {} : { now: () => new Date(now) }),
            };
          } catch (e) {
            return { type: 'error', id: msg.id, message: e instanceof Error ? e.message : String(e) };
          }
      }
    },
  };
  return engine;
}

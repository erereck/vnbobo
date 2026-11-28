/// <reference lib="dom" />
/// <reference lib="dom.iterable" />
/**
 * O DOM do `vnbobo caminhos` (F8.13b; F8_DESENHO §4): o runtime DE VERDADE (`createGame` com o `@vnbobo/render`) roda
 * em Node sob o **happy-dom** (a versão que a raiz já tem, dependência da CLI desde o S0 marco 0). Dono: F8.13b.
 *
 * O render e o runtime usam os globais do navegador (`document`, `HTMLElement`, `getComputedStyle`…): `installDom`
 * põe os de uma janela do happy-dom em `globalThis` SÓ onde o Node não tem um (os do Node — `Event`, `performance`,
 * `setTimeout` — ficam), e `dispose` devolve tudo como estava. Nada de rede: scripts, CSS e iframes desligados.
 */
import { Window } from 'happy-dom';

/** Globais do navegador que o render/runtime podem usar. `navigator` é trocado mesmo existindo (o do Node é outro). */
const DOM_GLOBALS = [
  'window',
  'document',
  'navigator',
  'location',
  'HTMLElement',
  'HTMLImageElement',
  'HTMLCanvasElement',
  'HTMLMediaElement',
  'HTMLVideoElement',
  'HTMLAudioElement',
  'HTMLDivElement',
  'HTMLSpanElement',
  'HTMLButtonElement',
  'SVGSVGElement',
  'CustomEvent',
  'SVGElement',
  'Element',
  'Node',
  'Text',
  'DocumentFragment',
  'DOMParser',
  'Image',
  'KeyboardEvent',
  'PointerEvent',
  'MouseEvent',
  'getComputedStyle',
  'matchMedia',
  'ResizeObserver',
  'MutationObserver',
  'FontFace',
  'CSS',
  'requestAnimationFrame',
  'cancelAnimationFrame',
] as const;

const REPLACE = new Set<string>(['navigator']);

export interface DomEnv {
  readonly document: Document;
  dispose(): void;
}

/** Instala o DOM do happy-dom em `globalThis` (para o render e o runtime). Chame `dispose` no fim. */
export function installDom(): DomEnv {
  const win = new Window({
    url: 'http://localhost/',
    width: 960,
    height: 540,
    settings: {
      disableJavaScriptFileLoading: true,
      disableJavaScriptEvaluation: true,
      disableCSSFileLoading: true,
      disableIframePageLoading: true,
      navigator: { userAgent: 'vnbobo-caminhos' },
    },
  });
  const g = globalThis as unknown as Record<string, unknown>;
  const w = win as unknown as Record<string, unknown>;
  const saved: { key: string; had: boolean; desc: PropertyDescriptor | undefined }[] = [];
  for (const key of DOM_GLOBALS) {
    const had = key in g;
    if (had && !REPLACE.has(key)) continue;
    saved.push({ key, had, desc: Object.getOwnPropertyDescriptor(g, key) });
    Object.defineProperty(g, key, { value: w[key], configurable: true, writable: true });
  }
  return {
    document: win.document as unknown as Document,
    dispose() {
      for (const s of saved.reverse()) {
        if (s.desc) Object.defineProperty(g, s.key, s.desc);
        else delete g[s.key];
      }
      void win.happyDOM.close();
    },
  };
}

/**
 * As preferências de LEITURA das Configurações: "Velocidade do texto" e as do player de VN (F5, P02 — `vn.ts`: tamanho
 * do texto da fala, velocidade do Auto, "pular também o que ainda não li"). Extraído de `screens.ts`
 * (`PlayerScreens.speedSelect`/`vnSettings`) na F8 (S1, extração mecânica — nada mudou). Dono depois do S1: F8.07
 * (onda 2b: opacidade da caixa, alto contraste, tela cheia, texto contínuo).
 */
import { minBoxOpacityOf } from '@vnbobo/format';
import type { ScreensHost, ToggleFn } from '../screens.ts';
import { h } from '../ui.ts';
import { AUTO_SPEEDS, TEXT_SCALES, type VnLayer } from '../vn.ts';
import { rangeControl } from './controls.ts';
import { announcePrefs, fullscreenSupported, requestFullscreen } from './prefs.ts';

/** F8.07: a faixa do tamanho CONTÍNUO do texto da fala (o 1 é o de sempre; os 3 níveis continuam como atalhos). */
export const TEXT_SCALE_RANGE = { min: 1, max: 2 } as const;

/** A caixa de seleção que grava na hora (`controls.ts#selectControl` com o host já ligado). */
export type SelectFn = (
  label: string,
  id: string,
  options: readonly string[],
  current: number,
  onPick: (i: number) => void,
) => HTMLElement;

/** "Velocidade do texto" (relógio dos slides de fala; 1 = tempos do PowerPoint). */
export function speedSelect(host: ScreensHost): HTMLElement {
  const doc = host.doc;
  const prefs = host.prefs();
  const select = h(doc, 'select', {
    class: 'nvp-input',
    attrs: { 'data-nv-ui': '', 'data-nv-action': 'text-speed' },
  });
  const current = prefs.typewriterSpeed ?? host.project.player.typewriterSpeed ?? 1;
  let index = -1;
  for (const [label, v] of [
    ['Lenta', 0.75],
    ['Normal', 1],
    ['Rápida', 1.5],
    ['Muito rápida', 2.5],
  ] as const) {
    const o = h(doc, 'option', { text: label, attrs: { value: String(v) } });
    if (Math.abs(current - v) < 1e-6) index = select.options.length;
    select.appendChild(o);
  }
  // depois de anexar as opções (marcar `selected` antes de anexar não vale em todo DOM — o happy-dom ignorava)
  if (index >= 0) select.selectedIndex = index;
  select.addEventListener('change', () => {
    prefs.typewriterSpeed = Number(select.value);
    host.persistProfile();
  });
  return h(doc, 'label', { class: 'nvp-range' }, h(doc, 'span', { text: 'Velocidade do texto' }), select);
}

/**
 * Preferências do player de VN (F5, P02 — `vn.ts`): tamanho do texto da fala (3 níveis, `PlayerPrefs.textScale`; o
 * render reajusta a caixa), velocidade do Auto (`autoDelayMs`/`autoPerLetterMs`) e "pular também o que ainda não
 * li" (`skipUnread`; padrão: só o lido).
 */
export function vnSettings(host: ScreensHost, vn: VnLayer, select: SelectFn, toggle: ToggleFn): HTMLElement[] {
  const prefs = host.prefs();
  const scale = vn.textScale();
  const sizeIndex = TEXT_SCALES.findIndex((t) => Math.abs(t.scale - scale) < 1e-6);
  const normal = AUTO_SPEEDS[1];
  const autoIndex = AUTO_SPEEDS.findIndex(
    (a) =>
      a.delayMs === (prefs.autoDelayMs ?? normal?.delayMs) &&
      a.perLetterMs === (prefs.autoPerLetterMs ?? normal?.perLetterMs),
  );
  let sizeSelect: HTMLSelectElement | null = null;
  let fine: HTMLInputElement | null = null;
  const sizeRow = select(
    'Tamanho do texto da fala',
    'text-size',
    TEXT_SCALES.map((t) => t.label),
    sizeIndex,
    (i) => {
      const s = TEXT_SCALES[i]?.scale ?? 1;
      vn.setTextScale(s);
      if (fine) fine.value = String(Math.round(s * 100));
    },
  );
  sizeSelect = sizeRow.querySelector('select');
  // F8.07: tamanho CONTÍNUO (1 % a cada passo); o nível da caixa acima acompanha quando bate com um dos 3
  const fineRow = rangeControl(
    host,
    'Ajuste fino do tamanho',
    () => vn.textScale(),
    (v) => {
      const s = Math.min(TEXT_SCALE_RANGE.max, Math.max(TEXT_SCALE_RANGE.min, v));
      vn.setTextScale(s);
      if (sizeSelect) sizeSelect.selectedIndex = TEXT_SCALES.findIndex((t) => Math.abs(t.scale - s) < 1e-6);
      announcePrefs(host.doc, 'textScale');
    },
    'text-scale',
    TEXT_SCALE_RANGE,
  );
  fine = fineRow.querySelector('input');
  return [
    sizeRow,
    fineRow,
    select(
      'Velocidade do Auto',
      'auto-speed',
      AUTO_SPEEDS.map((a) => a.label),
      autoIndex,
      (i) => {
        const a = AUTO_SPEEDS[i];
        if (!a) return;
        prefs.autoDelayMs = a.delayMs;
        prefs.autoPerLetterMs = a.perLetterMs;
      },
    ),
    toggle(
      'Pular também o que ainda não li',
      () => prefs.skipUnread === true,
      (v) => {
        if (v) prefs.skipUnread = true;
        else delete prefs.skipUnread;
      },
      'skip-unread',
    ),
  ];
}

/**
 * F8.07 — "Opacidade da caixa de fala" (`PlayerPrefs.boxOpacity`): de `minBoxOpacityOf(player)` (nunca abaixo do mínimo
 * do projeto) a 100 %. Vale no próximo slide (o runtime aplica no slide resolvido — `core/effect-filter.ts#prefsSlide`).
 */
export function boxOpacityRange(host: ScreensHost): HTMLElement {
  const prefs = host.prefs();
  const min = Math.min(1, Math.max(0, minBoxOpacityOf(host.project.player)));
  return rangeControl(
    host,
    'Opacidade da caixa de fala',
    () => prefs.boxOpacity ?? 1,
    (v) => {
      prefs.boxOpacity = Math.min(1, Math.max(min, v));
      announcePrefs(host.doc, 'boxOpacity');
    },
    'box-opacity',
    { min, max: 1 },
  );
}

/**
 * F8.07 — "Tela cheia" (onde houver a Fullscreen API): entra/sai na hora (o clique é o gesto) e fica GRAVADA
 * (`prefs.fullscreen`): ao reabrir o jogo, volta no 1º clique (`prefs.ts#attachFullscreenPref`). `null` sem a API.
 */
export function fullscreenToggle(host: ScreensHost, toggle: ToggleFn): HTMLElement | null {
  const doc = host.doc;
  if (!fullscreenSupported(doc)) return null;
  const prefs = host.prefs();
  return toggle(
    'Tela cheia',
    () => prefs.fullscreen === true || !!doc.fullscreenElement,
    (v) => {
      if (v) prefs.fullscreen = true;
      else delete prefs.fullscreen;
      if (v && !doc.fullscreenElement) void requestFullscreen(doc);
      else if (!v && doc.fullscreenElement) void doc.exitFullscreen?.().catch(() => undefined);
      announcePrefs(doc, 'fullscreen');
    },
    'fullscreen-pref',
  );
}

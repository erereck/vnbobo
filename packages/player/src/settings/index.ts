/**
 * A tela de CONFIGURAÇÕES. Cada mudança é GRAVADA na hora (interruptores, velocidade; volumes no fim do arrasto e,
 * durante, com limite) — antes só o fechamento gravava, e a aba morta pelo Android (ou recarregada) antes do
 * "Voltar" perdia a escolha sem aviso (nota 8 da G3). Fechar grava de novo (o mesmo perfil).
 *
 * Ordem dos itens: "Pular minigames", os extras de ANTES (opções dos minigames — `settingsExtras`), "Reduzir flashes",
 * os volumes (`audio.ts`), "Velocidade do texto" (`display.ts`), os extras de DEPOIS (as preferências de VN) e, desde a
 * F8.07 (F8_DESENHO §5.4), "Leitura e acessibilidade" (opacidade da caixa, tela cheia, alto contraste, reduzir
 * movimento/tremores, vibração) e as opções PRÓPRIAS do jogo (`player.options[]`, por grupo). Foco: ao abrir, o 1º
 * controle; ao fechar, volta ao controle de origem (navegação só por teclado). Extraído de `screens.ts` na F8 (S1).
 * Estilo: `settings.css`. Dono: F8.07 (menos `audio.ts`, da F8.08).
 */
import type { PlayerProfile } from '@vnbobo/format';
import type { PlayerScreens, ScreensHost } from '../screens.ts';
import { button, h } from '../ui.ts';
import { volumeRanges } from './audio.ts';
import { boxOpacityRange, fullscreenToggle, speedSelect } from './display.ts';
import { gameOptionToggles, intensityToggles, reduceFlashesToggle, storyModeToggle } from './options.ts';

/**
 * F8.07 (contorno até o pedido ao plantão): o host das telas com o PERFIL vivo — as opções do jogo gravam as flags
 * dele. O `ScreensHost` de hoje não tem `profile`; sem ele, as opções do jogo não aparecem (registro no CONTRACT).
 */
export type SettingsHost = ScreensHost & { profile?: () => PlayerProfile };

/** Abre as Configurações (`screens` = as telas que o `settingsExtras` do host recebe; `onBack` = o "Voltar"). */
export function showSettings(screens: PlayerScreens, host: SettingsHost, onBack: () => void): void {
  const doc = host.doc;
  const origin = doc.activeElement as HTMLElement | null;
  const extras = host.settingsExtras?.(screens) ?? { before: [], after: [] };
  const fullscreen = fullscreenToggle(host, screens.toggle);
  const profile = host.profile?.();
  const reading: HTMLElement[] = [
    h(doc, 'h3', { class: 'nvp-settings-group', text: 'Leitura e acessibilidade' }),
    boxOpacityRange(host),
    ...(fullscreen ? [fullscreen] : []),
    ...intensityToggles(host, screens.toggle),
  ];
  const s = host.ui.screen(
    'nvp-settings',
    h(doc, 'h2', { class: 'nvp-subtitle', text: 'Configurações' }),
    h(
      doc,
      'div',
      { class: 'nvp-col' },
      storyModeToggle(host, screens.toggle),
      ...extras.before,
      reduceFlashesToggle(host, screens.toggle),
      ...volumeRanges(host, (label, get, set, id) => screens.range(label, get, set, id)),
      speedSelect(host),
      ...extras.after,
      ...reading,
      ...(profile ? gameOptionToggles(doc, host.project, profile.flags, screens.toggle) : []),
    ),
    button(doc, { label: 'Voltar', primary: true, id: 'back', onClick: () => sub.back() }),
  );
  s.el.setAttribute('aria-label', 'Configurações');
  // fechar por qualquer caminho (Voltar, Voltar do Android, a pausa fechou) grava o perfil de novo e devolve o foco
  const sub = host.track(s, onBack, () => {
    host.persistProfile();
    // depois do Voltar (a tela de origem — a pausa — volta a aparecer só depois do fechamento)
    if (origin && origin !== doc.body)
      setTimeout(() => {
        if (origin.isConnected) origin.focus({ preventScroll: true });
      }, 0);
  });
  // foco inicial: o 1º controle (teclado e leitor de tela começam dentro da tela)
  const first = s.el.querySelector<HTMLElement>('input, select, button');
  first?.focus({ preventScroll: true });
}

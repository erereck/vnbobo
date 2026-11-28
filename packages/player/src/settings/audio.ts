/**
 * O ÁUDIO das Configurações (F8.08): "Volume geral", "Música" e "Efeitos" (deslizantes 0..1 — `controls.ts#rangeControl`;
 * o app aplica no motor de áudio a cada mudança, `ScreensHost.applyVolumes` → `setMasterVolume`/`setChannelVolume`). Os
 * valores moram em `PlayerPrefs.volume` (`master`, `music`, `sfx`; ausente = 1) e o perfil grava como sempre — sem campo
 * novo no formato.
 *
 * ESTADO VAZIO HONESTO: a tela só mostra os canais que o projeto usa (`projectAudioChannels`); sem nenhum, mostra o
 * aviso `NO_AUDIO_TEXT` e NENHUM deslizante (nem o geral). O host diz os canais pelo gancho `audioChannels()`
 * (`AudioSettingsHost`, ligado no `app.ts` pelo arquiteto de plantão — pedido da F8.08 no `CONTRACT.md`); host sem o
 * gancho = a tela de antes (Música e Efeitos sempre) mais o Volume geral.
 *
 * Extraído de `screens.ts` (`PlayerScreens.settings`) na F8 (S1); dono depois do S1: F8.08. Canais ambiente e voz → F9.
 */
import type { PlayerPrefs, Project } from '@vnbobo/format';
import type { ScreensHost } from '../screens.ts';
import { h } from '../ui.ts';

/** O deslizante que grava (`controls.ts#rangeControl` com o host já ligado). */
export type RangeFn = (label: string, get: () => number, set: (v: number) => void, id: string) => HTMLElement;

/** Os canais de volume que o projeto usa (os do motor: `runtime/src/dom/audio.ts`). */
export interface AudioChannels {
  music: boolean;
  sfx: boolean;
}

/** O aviso das Configurações num projeto sem nenhuma faixa de áudio. */
export const NO_AUDIO_TEXT = 'Este jogo não tem áudio nesta versão';

/** Host das Configurações com o gancho dos canais (opcional: sem ele, a tela de antes — `LEGACY_CHANNELS`). */
export interface AudioSettingsHost extends ScreensHost {
  /** Os canais que o projeto usa (`projectAudioChannels(project)` no app). */
  audioChannels?(): AudioChannels;
}

/** Host sem o gancho: Música e Efeitos, como antes da F8.08. */
const LEGACY_CHANNELS: AudioChannels = { music: true, sfx: true };

/**
 * Os canais que o projeto usa, só pelo `project.json` (as seções não estão nele):
 * - `music`: há faixa (`project.tracks`) OU há mídia de áudio/vídeo fora das faixas — a mídia de slide cai na Música
 *   quando é `loop` ou levada entre slides com ≥ 30 s (`GameRuntime.mediaChannel`), e isso só se sabe no slide;
 * - `sfx`: há mídia de áudio/vídeo fora das faixas (sons de `sound`, de transição, de script e a mídia de slide).
 * Projeto sem nenhum asset de áudio/vídeo = `{ music: false, sfx: false }` (o estado vazio).
 */
export function projectAudioChannels(project: Pick<Project, 'tracks' | 'assets'>): AudioChannels {
  const trackAssets = new Set(project.tracks.map((t) => t.asset));
  let other = false;
  for (const [id, a] of Object.entries(project.assets))
    if ((a.kind === 'audio' || a.kind === 'video') && !trackAssets.has(id)) {
      other = true;
      break;
    }
  return { music: trackAssets.size > 0 || other, sfx: other };
}

/**
 * Os itens de áudio da tela, na ordem: Volume geral, Música, Efeitos (só os canais usados); sem canal nenhum, só o
 * aviso (`data-nv-action="audio-empty"`).
 */
export function volumeRanges(host: ScreensHost, range: RangeFn): HTMLElement[] {
  const channels = (host as AudioSettingsHost).audioChannels?.() ?? LEGACY_CHANNELS;
  if (!channels.music && !channels.sfx)
    return [
      h(host.doc, 'p', {
        class: 'nvp-text',
        text: NO_AUDIO_TEXT,
        attrs: { role: 'note', 'data-nv-action': 'audio-empty' },
      }),
    ];
  const prefs = host.prefs();
  const vol = (): NonNullable<PlayerPrefs['volume']> => (prefs.volume ??= {});
  const channel = (label: string, key: 'master' | 'music' | 'sfx'): HTMLElement =>
    range(
      label,
      () => vol()[key] ?? 1,
      (v) => {
        vol()[key] = v;
        host.applyVolumes();
      },
      `volume-${key}`,
    );
  const out = [channel('Volume geral', 'master')];
  if (channels.music) out.push(channel('Música', 'music'));
  if (channels.sfx) out.push(channel('Efeitos', 'sfx'));
  return out;
}

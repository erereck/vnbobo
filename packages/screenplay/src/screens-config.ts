/**
 * ROTEIRO v0.6, rodada 2 (depois da F8: PE27, PE29, PE35) — as partes PURAS das chaves novas dos dados:
 * `roteiro.json > titulo` (o título desenhado), `roteiro.json > jogador` (as configurações do player sem efeito de
 * história), `roteiro.json > pausa` (a pausa desenhada padrão dos capítulos story) e `palco*.json > retrato` (a vaga do
 * retrato nos layouts `fala`/`pensamento`, com o encaixe sem distorcer). A montagem (`build.ts`) resolve as cenas e
 * emite os slides; aqui só a leitura, os avisos de valor e as contas. Sem as chaves, nada muda (os mesmos bytes).
 */
import {
  runValidator,
  schemas,
  type AssetEntry,
  type LayoutDef,
  type LayoutSlot,
  type PlayerSettings,
  type SceneObject,
} from '@vnbobo/format';
import { checkObjectKeys, isCommentKey, suggestKey } from './config-keys.ts';
import { SCREENPLAY_CONFIG } from './constants.ts';
import type { ScreenplayDiagnostic } from './types.ts';

const AT = { file: 'roteiro.json', line: 1, column: 1 } as const;

const isObject = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);

// ---------------------------------------------------------------------------------------------
// PE27 — `jogador` e `titulo`
// ---------------------------------------------------------------------------------------------

/** Código do aviso de valor inválido em `jogador`. */
export const CONFIG_PLAYER = 'roteiro.jogador';
/** Código do aviso do `titulo` (cena desconhecida, fora do projeto gerado ou fora de um `launcher`). */
export const CONFIG_TITLE = 'roteiro.titulo';
/** Código do aviso da `pausa` do topo (cena desconhecida ou valor inválido). */
export const CONFIG_PAUSE = 'roteiro.pausa';

/**
 * As chaves de `roteiro.json > jogador` (PE27): as de `PlayerSettings` que não mudam a história — os nomes do
 * formato, como estão. As outras (`kiosk`, `autosave`, `options`…) ficam com o padrão do gerador (`opcoes` tem chave
 * própria).
 */
export const CONFIG_PLAYER_KEYS: readonly string[] = Object.freeze([
  'idleHintMs',
  'autoFitSpeech',
  'minBoxOpacity',
  'saveSlots',
  'theme',
  'letterboxColor',
  'lastChapterEnd',
  'replayUntil',
]);

/**
 * `roteiro.json > jogador` → os campos de `PlayerSettings` (PE27). Chave fora de `CONFIG_PLAYER_KEYS` = aviso
 * `roteiro.chave` (com o "quis dizer"); valor que o validador do formato recusa = aviso `roteiro.jogador` com a
 * mensagem dele, e o campo fica de fora (o padrão). Ausente/`null` = `{}` (os bytes de antes).
 */
export function playerSettingsOf(
  raw: unknown,
  diag: (d: ScreenplayDiagnostic) => void,
): Partial<Pick<PlayerSettings, (typeof CONFIG_PLAYER_KEYS)[number] & keyof PlayerSettings>> {
  if (raw === undefined || raw === null) return {};
  if (!isObject(raw)) {
    diag({
      severity: 'warning',
      code: CONFIG_PLAYER,
      message: `jogador: precisa ser um objeto (veio ${JSON.stringify(raw)}) — ignorado`,
      at: AT,
    });
    return {};
  }
  checkObjectKeys(raw, CONFIG_PLAYER_KEYS, 'jogador', diag);
  const out: Record<string, unknown> = {};
  for (const key of CONFIG_PLAYER_KEYS) {
    if (!Object.hasOwn(raw, key) || raw[key] === undefined || raw[key] === null) continue;
    // o MESMO validador do projeto (só os problemas deste campo)
    const r = runValidator(schemas.projectV, { player: { [key]: raw[key] } });
    const issues = [...(r.ok ? [] : r.errors), ...r.warnings].filter(
      (i) =>
        i.path === `$.player.${key}` || i.path.startsWith(`$.player.${key}.`) || i.path.startsWith(`$.player.${key}[`),
    );
    const errors = issues.filter((i) => i.severity === 'error');
    if (errors.length) {
      diag({
        severity: 'warning',
        code: CONFIG_PLAYER,
        message: `jogador.${key}: ${errors.map((i) => `${i.path.replace(/^\$\.player\./, '')}: ${i.message}`).join('; ')} — ignorado, fica o padrão`,
        at: AT,
      });
      continue;
    }
    out[key] = raw[key];
  }
  return out as Partial<PlayerSettings>;
}

/** Um texto não vazio (aparado) ou `undefined`; outro tipo = aviso com `code`. */
function sceneRefOf(
  raw: unknown,
  key: string,
  code: string,
  diag: (d: ScreenplayDiagnostic) => void,
): string | undefined {
  if (raw === undefined || raw === null) return undefined;
  if (typeof raw === 'string' && raw.trim()) return raw.trim();
  diag({
    severity: 'warning',
    code,
    message: `${key} inválido no roteiro.json: ${JSON.stringify(raw)} (o ID de uma cena) — ignorado`,
    at: AT,
  });
  return undefined;
}

/** `roteiro.json > titulo` (PE27): o ID da cena cujo 1º slide é o título desenhado (`Project.titleSlide`). */
export const titleSceneOf = (raw: unknown, diag: (d: ScreenplayDiagnostic) => void): string | undefined =>
  sceneRefOf(raw, 'titulo', CONFIG_TITLE, diag);

/** `roteiro.json > pausa` (PE35): o ID da cena da pausa PADRÃO dos capítulos story sem `pausa` própria. */
export const topPauseOf = (raw: unknown, diag: (d: ScreenplayDiagnostic) => void): string | undefined =>
  sceneRefOf(raw, 'pausa', CONFIG_PAUSE, diag);

/**
 * A pausa de UM capítulo (PE35): `pausa` própria (texto) vence; `"pausa": null` = a pausa NATIVA (sem a do topo);
 * ausente num `story` = a do topo (`inherited`); `launcher` nunca herda.
 */
export function chapterPauseOf(
  own: unknown,
  kind: 'story' | 'launcher',
  top: string | undefined,
): { pause?: string; pauseInherited?: true } {
  if (typeof own === 'string' && own) return { pause: own };
  // null = a nativa; outro valor = ignorado como na v0.5 (sem pausa desenhada)
  if (own !== undefined) return {};
  return kind === 'story' && top !== undefined ? { pause: top, pauseInherited: true } : {};
}

// ---------------------------------------------------------------------------------------------
// PE29 — `palco*.json > retrato`
// ---------------------------------------------------------------------------------------------

/** Os layouts padrão que ganham a vaga do retrato (os de fala com nome). */
export const PORTRAIT_LAYOUTS: readonly string[] = Object.freeze(['fala', 'pensamento']);

/**
 * `palco*.json > retrato` → o encaixe da vaga `portrait`: `{ "encaixe": "cobrir" | "conter" }` (`true` = cobrir;
 * `false` = desligado; objeto sem `encaixe` = cobrir). Ausente = `undefined` (os layouts de antes). Inválido = `warn` e
 * desligado. Chave desconhecida dentro do objeto (salvo `_comentário`) = `warn` com "quis dizer" e ignorada.
 */
export function portraitFitOf(raw: unknown, warn: (message: string) => void): LayoutSlot['fit'] | undefined {
  if (raw === undefined || raw === null || raw === false) return undefined;
  if (raw === true) return 'cover';
  if (isObject(raw))
    for (const k of Object.keys(raw)) {
      if (k === 'encaixe' || isCommentKey(k)) continue;
      const hint = suggestKey(k, ['encaixe']);
      warn(`chave desconhecida "retrato.${k}"${hint ? ` — quis dizer "${hint}"?` : ''} (ignorada)`);
    }
  const e = isObject(raw) ? raw['encaixe'] : undefined;
  if (e === undefined && isObject(raw)) return 'cover';
  if (e === 'cobrir') return 'cover';
  if (e === 'conter') return 'contain';
  warn(`"retrato" inválido: use { "encaixe": "cobrir" } ou { "encaixe": "conter" } (ou true) — sem retrato`);
  return undefined;
}

/** A caixa do retrato nos layouts `fala`/`pensamento` (palco 960 × 540): à esquerda, dentro da caixa de fala. */
const PORTRAIT_BOX = [52, 396, 120, 120] as const;
/** O texto da fala com o retrato: começa depois dele. */
const TEXT_WITH_PORTRAIT = [184, 408, 714, 100] as const;

/**
 * PE29: o layout padrão `fala`/`pensamento` com a vaga `portrait` (uma forma sem preenchimento: o resolvedor põe a
 * imagem do retrato com o encaixe `fit`) e o texto deslocado para a direita dela. Outros layouts: iguais.
 */
export function withPortraitSlot(def: LayoutDef, fit: NonNullable<LayoutSlot['fit']>, w: number, h: number): LayoutDef {
  if (!PORTRAIT_LAYOUTS.includes(def.id)) return def;
  const sx = w / SCREENPLAY_CONFIG.stage.w;
  const sy = h / SCREENPLAY_CONFIG.stage.h;
  const textId = def.slots?.find((s) => s.role === 'dialogue')?.object;
  const objects: SceneObject[] = (def.objects ?? []).map((o) =>
    o.id === textId
      ? ({
          ...o,
          x: TEXT_WITH_PORTRAIT[0] * sx,
          y: TEXT_WITH_PORTRAIT[1] * sy,
          w: TEXT_WITH_PORTRAIT[2] * sx,
          h: TEXT_WITH_PORTRAIT[3] * sy,
        } as SceneObject)
      : o,
  );
  const id = `layout:${def.id}/5`;
  objects.push({
    id,
    name: 'Retrato',
    kind: 'shape',
    x: PORTRAIT_BOX[0] * sx,
    y: PORTRAIT_BOX[1] * sy,
    w: PORTRAIT_BOX[2] * sx,
    h: PORTRAIT_BOX[3] * sy,
    geometry: { preset: 'rect' },
    fill: { type: 'none' },
  } as SceneObject);
  return { ...def, objects, slots: [...(def.slots ?? []), { role: 'portrait', object: id, fit }] };
}

/** O layout tem vaga `portrait` com encaixe `cover`? */
export const hasCoverPortrait = (def: LayoutDef | undefined): boolean =>
  !!def?.slots?.some((s) => s.role === 'portrait' && s.fit === 'cover');

/**
 * PE29: o foco (`AssetEntry.focus`) de um retrato do catálogo — `x` = o centro da arte útil, `y` = a linha dos olhos
 * (frações da imagem, 6 casas). O recorte `cover` se centra nele.
 */
export function portraitFocus(img: {
  readonly w: number;
  readonly h: number;
  readonly art: { readonly x: number; readonly w: number };
  readonly eyes: number;
}): NonNullable<AssetEntry['focus']> {
  const c = (v: number): number => Math.round(Math.min(1, Math.max(0, v)) * 1e6) / 1e6;
  return { x: c((img.art.x + img.art.w / 2) / img.w), y: c(img.eyes / img.h) };
}

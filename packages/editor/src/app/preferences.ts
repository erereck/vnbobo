/**
 * Preferências POR PESSOA guardadas no navegador (não vão para o projeto — EDITOR §0 regra 2):
 * perfil de teclado, unidades, guia Desenvolvedor, faixa recolhida (Ctrl+F1), tamanhos dos
 * painéis (miniaturas, Anotações, painel de tarefas) e dicas já dispensadas — Arquivo › Opções e o
 * layout da janela (E03). Toda leitura/escrita tolera armazenamento bloqueado (janela anônima,
 * dados limpos, cota): sem ele, vale o padrão só nesta sessão.
 */
import { cmToPt, PT_PER_INCH, ptToCm } from '@vnbobo/format';
import type { EditorStore, KeyboardProfile, ViewState } from '../doc/store.ts';

const PROFILE_KEY = 'novelo.editor.keyboardProfile';
const PREFS_KEY = 'novelo.editor.prefs';

/** Armazenamento mínimo (o `localStorage` ou um falso nos testes). */
export type PrefsStorage = Pick<Storage, 'getItem' | 'setItem'>;

function storage(): PrefsStorage | null {
  try {
    return globalThis.localStorage ?? null;
  } catch {
    return null;
  }
}

export function storedKeyboardProfile(store: PrefsStorage | null = storage()): KeyboardProfile | null {
  try {
    const v = store?.getItem(PROFILE_KEY);
    return v === 'pt' || v === 'en' ? v : null;
  } catch {
    return null;
  }
}

/** Escolha do usuário (Opções): vale já e fica guardada para as próximas aberturas. */
export function chooseKeyboardProfile(
  store: EditorStore,
  profile: KeyboardProfile,
  prefs: PrefsStorage | null = storage(),
): void {
  store.getState().setView({ keyboardProfile: profile });
  try {
    prefs?.setItem(PROFILE_KEY, profile);
  } catch {
    // sem armazenamento: vale só nesta sessão
  }
}

/** Visão: a janela Arquivo › Opções está aberta (`view.ext[OPTIONS_EXT] === true`; E03). */
export const OPTIONS_EXT = 'options.open';

// --- unidades -------------------------------------------------------------------------

/** Unidade das medidas na interface (Arquivo › Opções › Geral). Padrão: cm (EDITOR §3.7). */
export type LengthUnit = 'cm' | 'in' | 'pt';
export const DEFAULT_UNIT: LengthUnit = 'cm';
/** `view.ext[UNITS_EXT]`: a unidade em uso (leia com `unitsOf`). */
export const UNITS_EXT = 'units';

export const UNIT_LABELS: Readonly<Record<LengthUnit, string>> = {
  cm: 'Centímetros',
  in: 'Polegadas',
  pt: 'Pontos',
};

const UNIT_SUFFIX: Readonly<Record<LengthUnit, string>> = { cm: 'cm', in: '"', pt: 'pt' };

export function unitsOf(view: Pick<ViewState, 'ext'>): LengthUnit {
  const u = view.ext[UNITS_EXT];
  return u === 'cm' || u === 'in' || u === 'pt' ? u : DEFAULT_UNIT;
}

/**
 * Medida do formato (pt) como texto da interface: "2,54 cm", "1" ", "72 pt" — vírgula decimal e
 * 2 casas, como o PowerPoint em português. As caixas do Formatar (E08) usam isto e `parseLength`.
 */
export function formatLength(pt: number, unit: LengthUnit): string {
  const v = unit === 'cm' ? ptToCm(pt) : unit === 'in' ? pt / PT_PER_INCH : pt;
  const text = (Math.round(v * 100) / 100).toLocaleString('pt-BR', { maximumFractionDigits: 2 });
  return `${text} ${UNIT_SUFFIX[unit]}`;
}

/**
 * Texto digitado → pt. Aceita vírgula ou ponto e uma unidade explícita ("3 cm", "1,5"", "20pt");
 * sem unidade, a da interface. `null` = não é uma medida.
 */
export function parseLength(text: string, unit: LengthUnit): number | null {
  const m = /^\s*(-?\d+(?:[.,]\d+)?)\s*(cm|pol|in|"|pt)?\s*$/i.exec(text);
  if (!m) return null;
  const v = Number((m[1] as string).replace(',', '.'));
  const u = (m[2] ?? '').toLowerCase();
  const as: LengthUnit = u === 'cm' ? 'cm' : u === 'pt' ? 'pt' : u ? 'in' : unit;
  return as === 'cm' ? cmToPt(v) : as === 'in' ? v * PT_PER_INCH : v;
}

// --- preferências da janela ------------------------------------------------------------

/** Tamanhos dos painéis da janela (px), como o usuário deixou. */
export interface PanelSizes {
  thumbnails?: number;
  notes?: number;
  task?: number;
}

export interface WindowPrefs {
  units?: LengthUnit;
  developer?: boolean;
  ribbonCollapsed?: boolean;
  panels?: PanelSizes;
  /** Dicas já dispensadas (IDs). */
  dismissed?: readonly string[];
}

const isNum = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v) && v > 0 && v < 10_000;

/** Lê as preferências (só os campos válidos — dado corrompido vira padrão). */
export function loadPrefs(store: PrefsStorage | null = storage()): WindowPrefs {
  let raw: unknown;
  try {
    raw = JSON.parse(store?.getItem(PREFS_KEY) ?? '{}');
  } catch {
    return {};
  }
  if (!raw || typeof raw !== 'object') return {};
  const r = raw as Record<string, unknown>;
  const out: WindowPrefs = {};
  if (r['units'] === 'cm' || r['units'] === 'in' || r['units'] === 'pt') out.units = r['units'];
  if (typeof r['developer'] === 'boolean') out.developer = r['developer'];
  if (typeof r['ribbonCollapsed'] === 'boolean') out.ribbonCollapsed = r['ribbonCollapsed'];
  const p = r['panels'];
  if (p && typeof p === 'object') {
    const panels: PanelSizes = {};
    for (const k of ['thumbnails', 'notes', 'task'] as const) {
      const v = (p as Record<string, unknown>)[k];
      if (isNum(v)) panels[k] = Math.round(v);
    }
    out.panels = panels;
  }
  if (Array.isArray(r['dismissed'])) out.dismissed = r['dismissed'].filter((x) => typeof x === 'string');
  return out;
}

/** Junta `patch` às preferências guardadas. `false` = sem armazenamento (vale só na sessão). */
export function savePrefs(patch: WindowPrefs, store: PrefsStorage | null = storage()): boolean {
  if (!store) return false;
  const next = { ...loadPrefs(store), ...patch };
  if (patch.panels) next.panels = { ...loadPrefs(store).panels, ...patch.panels };
  try {
    store.setItem(PREFS_KEY, JSON.stringify(next));
    return true;
  } catch {
    return false;
  }
}

/** Aplica as preferências guardadas ao store (abertura do app). */
export function applyStoredPrefs(store: EditorStore, prefs: PrefsStorage | null = storage()): void {
  const st = store.getState();
  const p = loadPrefs(prefs);
  const profile = storedKeyboardProfile(prefs);
  const patch: Partial<ViewState> = {};
  if (profile && profile !== st.view.keyboardProfile) patch.keyboardProfile = profile;
  if (p.developer !== undefined && p.developer !== st.view.developer) patch.developer = p.developer;
  if (p.ribbonCollapsed !== undefined && p.ribbonCollapsed !== st.view.ribbonCollapsed) {
    patch.ribbonCollapsed = p.ribbonCollapsed;
  }
  if (Object.keys(patch).length) st.setView(patch);
  if (p.units && p.units !== unitsOf(st.view)) st.setViewExt(UNITS_EXT, p.units);
}

/**
 * Guarda as preferências que mudam na própria janela (Ctrl+F1, guia Desenvolvedor, unidades)
 * sempre que o store muda. Devolve o "parar".
 */
export function persistViewPrefs(store: EditorStore, prefs: PrefsStorage | null = storage()): () => void {
  let last = store.getState().view;
  return store.subscribe((s) => {
    const v = s.view;
    if (v === last) return;
    const prev = last;
    last = v;
    const patch: WindowPrefs = {};
    if (v.developer !== prev.developer) patch.developer = v.developer;
    if (v.ribbonCollapsed !== prev.ribbonCollapsed) patch.ribbonCollapsed = v.ribbonCollapsed;
    if (unitsOf(v) !== unitsOf(prev)) patch.units = unitsOf(v);
    if (Object.keys(patch).length) savePrefs(patch, prefs);
  });
}

/** A dica `id` já foi dispensada? */
export function isDismissed(id: string, prefs: PrefsStorage | null = storage()): boolean {
  return loadPrefs(prefs).dismissed?.includes(id) === true;
}

export function dismiss(id: string, prefs: PrefsStorage | null = storage()): void {
  const list = loadPrefs(prefs).dismissed ?? [];
  if (!list.includes(id)) savePrefs({ dismissed: [...list, id] }, prefs);
}

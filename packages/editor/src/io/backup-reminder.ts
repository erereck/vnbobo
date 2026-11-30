/**
 * W20 (R1-02) — lembrete de cópia de segurança no editor como site: os projetos vivem no armazenamento do navegador,
 * que pode ser apagado (o Edge/Chrome quase nunca concedem "armazenamento permanente"). Guarda a data do último
 * .zip exportado (por navegador, não por projeto) e diz quando já faz tempo. `localStorage` só como conveniência:
 * sem ele (janela privada, bloqueado) o lembrete simplesmente não aparece.
 */

export const BACKUP_KEY = 'vnbobo.lastBackup';
/** Dias sem exportar até o lembrete aparecer. */
export const BACKUP_AFTER_DAYS = 7;
const DAY_MS = 86_400_000;

type Store = Pick<Storage, 'getItem' | 'setItem'>;

function store(): Store | null {
  try {
    return typeof localStorage === 'undefined' ? null : localStorage;
  } catch {
    return null;
  }
}

/** Marca "agora" como a data da cópia de segurança (exportou um .zip). */
export function markBackup(now: number = Date.now(), s: Store | null = store()): void {
  try {
    s?.setItem(BACKUP_KEY, String(now));
  } catch {
    /* sem armazenamento: sem lembrete */
  }
}

/** Primeira vez que há projetos: começa a contar daqui (não cobra cópia de quem acabou de criar o primeiro). */
export function startBackupClock(now: number = Date.now(), s: Store | null = store()): void {
  try {
    if (s && !s.getItem(BACKUP_KEY)) s.setItem(BACKUP_KEY, String(now));
  } catch {
    /* idem */
  }
}

/** Dias desde a última cópia (`null` = não sabe). */
export function daysSinceBackup(now: number = Date.now(), s: Store | null = store()): number | null {
  try {
    const v = Number(s?.getItem(BACKUP_KEY));
    return Number.isFinite(v) && v > 0 ? Math.floor((now - v) / DAY_MS) : null;
  } catch {
    return null;
  }
}

/** O texto do lembrete (`null` = ainda não precisa). */
export function backupReminderText(days: number | null): string | null {
  if (days === null || days < BACKUP_AFTER_DAYS) return null;
  return `Faz ${days} dias que você não exporta uma cópia (.zip). Exporte agora um .zip de cada projeto: é o que protege seu trabalho se o navegador apagar os dados.`;
}

/** Como pedir ao navegador para não apagar os projetos (quando ele não concedeu). */
export const PERSIST_TIP =
  'Para o navegador não apagar sozinho: adicione esta página aos favoritos (Ctrl+D) ou instale-a como aplicativo (ícone na barra de endereço) e abra de novo.';

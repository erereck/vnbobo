// @vitest-environment happy-dom
/**
 * W20 (fechamento) — correções da verificação adversarial R1: cota no Salvar (R1-01), aviso de pedaço que não carregou
 * (R1-03), lembrete de cópia (R1-02), cópia com id/título novos (R1-04), asset faltando no zip (R1-05), tela "só no
 * computador" (R1-06), cosméticos (R1-07).
 */
import { render } from '@testing-library/react';
import { createElement } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { DesktopNotice, isNarrowScreen } from '../src/app/DesktopNotice.tsx';
import { shownLabel } from '../src/app/Shell.tsx';
import { backupReminderText, daysSinceBackup, markBackup, startBackupClock } from '../src/io/backup-reminder.ts';
import { friendlyIoError, QUOTA_TEXT } from '../src/io/errors.ts';
import { quotaFriendly } from '../src/io/browser-projects.ts';
import { createMemoryFs, textBytes } from '../src/io/fs.ts';
import { writeNewProject } from '../src/io/new-project.ts';
import { asCopy, buildProjectZip, missingAssetsText, readProjectZip, renameCopy } from '../src/io/project-zip.ts';
import { installStaleGuard, STALE_TEXT, workerStoppedText } from '../src/io/stale.ts';
import { newProjectFiles } from '../src/io/templates.ts';

async function zipOf(extra?: (p: Record<string, unknown>) => void) {
  const fs = createMemoryFs();
  await writeNewProject(
    fs,
    newProjectFiles('novela-visual', {
      id: 'minha-historia',
      title: 'Minha história',
      newUlid: () => '01J' + '0'.repeat(23),
    }),
  );
  await fs.write(
    'editor.json',
    textBytes(JSON.stringify({ editedBy: 'novelo-editor', version: 1, uid: 'U1', state: 'owned' })),
  );
  if (extra) {
    const p = JSON.parse(new TextDecoder().decode(fs.files.get('project.json'))) as Record<string, unknown>;
    extra(p);
    await fs.write('project.json', textBytes(JSON.stringify(p)));
  }
  return readProjectZip(buildProjectZip('minha-historia', fs.files));
}

describe('R1-01 cota no Salvar', () => {
  it('QuotaExceededError vira a frase clara em friendlyIoError e em quotaFriendly', () => {
    const e = new DOMException('The quota has been exceeded.', 'QuotaExceededError');
    expect(friendlyIoError(e)).toBe(QUOTA_TEXT);
    expect(quotaFriendly(e).message).toBe(QUOTA_TEXT);
    expect(friendlyIoError(new Error('Outra coisa'))).toBe('Outra coisa');
  });
});

describe('R1-03 pedaço que não carregou', () => {
  it('Worker sem mensagem diz para recarregar; com mensagem mantém a dela', () => {
    expect(workerStoppedText('O verificador', '')).toContain(STALE_TEXT);
    expect(workerStoppedText('O verificador', 'falta de memória')).toBe('O verificador parou: falta de memória');
  });
  it('vite:preloadError avisa uma única vez', () => {
    const notify = vi.fn();
    const off = installStaleGuard(notify, window);
    window.dispatchEvent(new Event('vite:preloadError', { cancelable: true }));
    window.dispatchEvent(new Event('vite:preloadError', { cancelable: true }));
    expect(notify).toHaveBeenCalledTimes(1);
    expect(notify).toHaveBeenCalledWith(STALE_TEXT);
    off();
  });
});

describe('R1-02 lembrete de cópia', () => {
  const mem = () => {
    const m = new Map<string, string>();
    return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v) };
  };
  it('conta a partir do primeiro projeto; avisa depois de 7 dias; exportar zera', () => {
    const s = mem();
    const t0 = Date.UTC(2026, 10, 1);
    expect(daysSinceBackup(t0, s)).toBeNull();
    startBackupClock(t0, s);
    startBackupClock(t0 + 5 * 86_400_000, s); // não reinicia
    expect(backupReminderText(daysSinceBackup(t0 + 6 * 86_400_000, s))).toBeNull();
    expect(backupReminderText(daysSinceBackup(t0 + 8 * 86_400_000, s))).toContain('8 dias');
    markBackup(t0 + 8 * 86_400_000, s);
    expect(backupReminderText(daysSinceBackup(t0 + 9 * 86_400_000, s))).toBeNull();
  });
  it('sem armazenamento não quebra', () => {
    expect(daysSinceBackup(Date.now(), null)).toBeNull();
    expect(() => markBackup(Date.now(), null)).not.toThrow();
  });
});

describe('R1-04 cópia do zip', () => {
  it('renameCopy troca id e título no project.json', async () => {
    const z = await zipOf();
    const c = renameCopy(asCopy(z), 'minha-historia-2');
    const p = JSON.parse(new TextDecoder().decode(c.files.get('project.json'))) as { id: string; title: string };
    expect(p.id).toBe('minha-historia-2');
    expect(p.title).toBe('Minha história (cópia)');
    expect(c.project.id).toBe('minha-historia-2');
    expect(c.uid).not.toBe('U1');
  });
});

describe('R1-05 asset faltando', () => {
  it('lista o que o project.json cita e o zip não traz', async () => {
    const z = await zipOf((p) => {
      (p.assets as Record<string, unknown>)['71d63b9eeebc9e71'] = {
        kind: 'audio',
        mime: 'audio/wav',
        file: 'assets/71d63b9eeebc9e71.wav',
        bytes: 3,
        originalName: 'x.wav',
        origin: [],
      };
    });
    expect(z.missingAssets).toEqual(['assets/71d63b9eeebc9e71.wav']);
    expect(missingAssetsText(z)).toContain('71d63b9eeebc9e71.wav');
  });
  it('zip completo não avisa', async () => {
    const z = await zipOf();
    expect(z.missingAssets).toEqual([]);
    expect(missingAssetsText(z)).toBeNull();
  });
});

describe('R1-06 tela só no computador', () => {
  it('estreito mostra o aviso; largo (ou desligado) mostra o editor', () => {
    expect(isNarrowScreen(412)).toBe(true);
    expect(isNarrowScreen(1280)).toBe(false);
    const a = render(
      createElement(DesktopNotice, { enabled: true, width: 412, children: null }, createElement('p', null, 'editor')),
    );
    expect(a.queryByTestId('desktop-notice')).not.toBeNull();
    a.unmount();
    const b = render(
      createElement(DesktopNotice, { enabled: true, width: 1280, children: null }, createElement('p', null, 'editor')),
    );
    expect(b.queryByTestId('desktop-notice')).toBeNull();
    b.unmount();
    const c = render(
      createElement(DesktopNotice, { enabled: false, width: 412, children: null }, createElement('p', null, 'editor')),
    );
    expect(c.queryByTestId('desktop-notice')).toBeNull();
  });
});

describe('R1-07 cosméticos', () => {
  it('rótulo da origem sem repetir o título', () => {
    expect(shownLabel('Minha (neste navegador)', 'Minha')).toBe('neste navegador');
    expect(shownLabel('local/abc', 'Outro')).toBe('local/abc');
    expect(shownLabel(null, 'x')).toBe('');
  });
});

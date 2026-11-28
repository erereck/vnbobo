/**
 * Depois da F8 (PE43, fechamento do plantão): o `publish.json` aceita `packMedia` no alvo do itch.io (antes o validador
 * o descartava com aviso de campo desconhecido) e a serialização o mantém; o barril exporta o resumo do agrupamento.
 */
import { describe, expect, it } from 'vitest';
import { mediaPacksLine, planMediaPacksData, serializePublishFile, validatePublishFile } from '../src/index.ts';

const file = (packMedia: unknown) => ({
  version: 1,
  hideFromSearch: true,
  targets: [{ id: 'itch', kind: 'itch-zip', page: 'https://fulano.itch.io/jogo', packMedia }],
});

describe('publish.json: itch-zip com packMedia', () => {
  it('aceita auto/always/never sem aviso e a ida e volta mantém o campo', () => {
    for (const v of ['auto', 'always', 'never'] as const) {
      const r = validatePublishFile(file(v));
      expect(r.ok, JSON.stringify(r)).toBe(true);
      if (!r.ok) continue;
      expect(r.warnings).toEqual([]);
      expect(r.value.targets[0]).toMatchObject({ kind: 'itch-zip', packMedia: v });
      const again = validatePublishFile(JSON.parse(serializePublishFile(r.value)));
      expect(again.ok && again.value.targets[0]).toMatchObject({ packMedia: v });
    }
  });

  it('sem o campo: igual a antes; valor errado: erro claro', () => {
    const r = validatePublishFile(file(undefined));
    expect(r.ok && 'packMedia' in r.value.targets[0]!).toBe(false);
    const bad = validatePublishFile(file('sempre'));
    expect(bad.ok).toBe(false);
    if (!bad.ok) expect(bad.errors.map((e) => e.path)).toContain('$.targets[0].packMedia');
  });

  it('o barril exporta o resumo do agrupamento', () => {
    expect(typeof mediaPacksLine).toBe('function');
    expect(planMediaPacksData({ driverData: undefined } as never)).toBeNull();
  });
});

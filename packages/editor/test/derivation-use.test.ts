// @vitest-environment node
/**
 * F7 (W15, G13 no editor — pedidos 1 e 2 da T1 à T2): a regra de USO das imagens derivadas e a leitura do
 * `AssetEntry.derivedFrom` pelas ferramentas de imagem. Projeto SINTÉTICO (`doc-fixture.ts`).
 *
 * - "Limpar mídia não usada" (`unusedAssets`): a ORIGEM de uma derivada que está num slide conta como usada
 *   (transitiva) — antes saía, e o Restaurar respondia "A imagem original não está mais no projeto";
 * - `derivationOf`: sem a origem-contorno, o campo do formato (`removeBackground`/`transparentColor`); a TROCA de
 *   arte (`replace`) não é derivação para o Redefinir/Restaurar; a origem-contorno continua valendo (e vence).
 */
import type { AssetEntry, AssetId, Project } from '@vnbobo/format';
import { describe, expect, it } from 'vitest';
import { removeUnusedAssets, unusedAssets } from '../src/doc/commands/assets.ts';
import { derivationOf, derivationOrigin } from '../src/doc/commands/image-tools.ts';
import { runCommand } from '../src/doc/command.ts';
import { createDoc } from '../src/doc/model.ts';
import { EMPTY_SELECTION } from '../src/doc/selection.ts';
import { expectDocValid, IMG, IMG2, syntheticProject } from './doc-fixture.ts';
import { seqUlid } from './support.ts';

const UNUSED = 'd4d4d4d4d4d4d4d4'; // a imagem que a fixture não usa em lugar nenhum
const OLDER = 'e5e5e5e5e5e5e5e5';

function docWith(edit: (assets: Project['assets']) => void) {
  const { project, sections } = syntheticProject();
  edit(project.assets);
  const doc = createDoc(project, sections);
  expectDocValid(doc);
  return doc;
}

describe('regra de USO das derivadas no "Limpar mídia não usada" (pedido 1 da T1)', () => {
  it('a origem de uma derivada USADA não é "sem uso" — nem a origem da origem; a derivada sem uso continua saindo', () => {
    const base = docWith(() => undefined);
    expect(unusedAssets(base)).toEqual([UNUSED]);
    // IMG (num slide) saiu de UNUSED (Remover Plano de Fundo), que saiu de OLDER (troca de arte mantendo a antiga)
    const doc = docWith((assets) => {
      assets[OLDER] = { ...(assets[UNUSED] as AssetEntry), file: `assets/${OLDER}.png` };
      assets[IMG] = { ...(assets[IMG] as AssetEntry), derivedFrom: { asset: UNUSED, op: 'removeBackground' } };
      assets[UNUSED] = { ...(assets[UNUSED] as AssetEntry), derivedFrom: { asset: OLDER, op: 'replace' } };
    });
    expect(unusedAssets(doc)).toEqual([]);
    // o comando não tira nada (antes: a original saía e o Restaurar não tinha para onde voltar)
    const r = runCommand(doc, removeUnusedAssets, {}, { selection: EMPTY_SELECTION, newUlid: seqUlid(), now: 0 });
    expect(r.patches).toEqual([]);
    expect(Object.keys(r.doc.project.assets)).toEqual(expect.arrayContaining([IMG, UNUSED, OLDER] as AssetId[]));
    // uma derivada SEM uso (nenhum slide a cita) sai — e leva junto o "uso" da origem dela
    const loose = docWith((assets) => {
      assets[OLDER] = { ...(assets[UNUSED] as AssetEntry), file: `assets/${OLDER}.png` };
      assets[UNUSED] = { ...(assets[UNUSED] as AssetEntry), derivedFrom: { asset: OLDER, op: 'transparentColor' } };
    });
    expect(unusedAssets(loose)?.sort()).toEqual([UNUSED, OLDER].sort());
  });
});

describe('derivationOf com o `derivedFrom` do formato (pedido 2 da T1)', () => {
  it('sem a origem-contorno: o campo (Remover Plano de Fundo / Cor Transparente) é a derivação', () => {
    expect(derivationOf({ derivedFrom: { asset: IMG, op: 'removeBackground' } })).toEqual({
      op: 'removeBackground',
      source: IMG,
    });
    expect(derivationOf({ derivedFrom: { asset: IMG, op: 'transparentColor', at: '2026-10-21T00:00:00Z' } })).toEqual({
      op: 'transparentColor',
      source: IMG,
    });
  });

  it('a TROCA de arte (`replace`) não é derivação para o Redefinir/Restaurar; a origem-contorno vence o campo', () => {
    expect(derivationOf({ derivedFrom: { asset: IMG, op: 'replace' } })).toBeNull();
    const origin = derivationOrigin({ op: 'removeBackground', source: IMG2, svg: OLDER }, 'foto.png');
    expect(derivationOf({ origin: [origin], derivedFrom: { asset: IMG2, op: 'removeBackground' } })).toEqual({
      op: 'removeBackground',
      source: IMG2,
      svg: OLDER,
    });
    expect(derivationOf({})).toBeNull();
    expect(derivationOf(null)).toBeNull();
  });
});

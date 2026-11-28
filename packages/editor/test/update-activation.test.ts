// @vitest-environment node
/**
 * A ligação da interface da atualização (pedido da U1: `src/update/update.{status,overlay,options}.tsx` e
 * `commands-ui/update.commands.ts`) — enquanto os arquivos de ligação não existem, os roteiros montam o editor
 * com o plugin `launcher/testing/activate-ui.ts`. Este teste confere, no código ATUAL do editor, que os 4 pontos de
 * extensão estão na forma que o plugin espera (se um mudar, o roteiro falharia em vez de testar sem a interface)
 * e a ORDEM dos ganchos: a ligação só pode existir com a rota montada no servidor (senão todo editor aberto pede
 * `/__vnbobo/update/status` e recebe 404).
 */
import { existsSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { describe, expect, it } from 'vitest';
import { injectUpdateUi, UPDATE_UI_INJECTIONS } from '../launcher/testing/activate-ui.ts';

const EDITOR = resolve(import.meta.dirname, '..');

describe('ligação da interface da atualização', () => {
  it('os 4 pontos de extensão estão como o plugin espera (código atual do editor)', () => {
    for (const file of ['src/app/extensions.tsx', 'src/commands-ui/builtin.ts']) {
      const id = join(EDITOR, file);
      const out = injectUpdateUi(readFileSync(id, 'utf8'), id);
      expect(out, file).not.toBeNull();
      for (const i of UPDATE_UI_INJECTIONS.filter((x) => `/${file}`.endsWith(x.file))) {
        expect(out).toContain(`import * as ${i.alias} from "${i.importPath}";`);
        expect(out).toContain(`"${i.key}": { ${i.exportName}: ${i.alias}.${i.from} }`);
      }
    }
    expect(injectUpdateUi('export const x = 1;', join(EDITOR, 'src', 'outro.ts'))).toBeNull();
    expect(() => injectUpdateUi('export const x = 1;', join(EDITOR, 'src', 'app', 'extensions.tsx'))).toThrow(/mudou/);
  });

  // importa os módulos da interface (Fluent): no portão com a máquina disputada levou 87 s (medido, 18/10)
  it('os módulos que a ligação usa exportam o que ela pede', { timeout: 180_000 }, async () => {
    for (const i of UPDATE_UI_INJECTIONS) {
      const file = join(EDITOR, 'src', 'update', i.importPath.replace('../update/', ''));
      const mod = (await import(/* @vite-ignore */ pathToFileURL(file).href)) as Record<string, unknown>;
      expect(Array.isArray(mod[i.from]), `${i.importPath} → ${i.from}`).toBe(true);
    }
  });

  it('ordem dos ganchos: a ligação da interface só existe com a rota montada no servidor e no pacote', () => {
    const wired = [
      'src/update/update.status.tsx',
      'src/update/update.overlay.tsx',
      'src/update/update.options.tsx',
    ].some((f) => existsSync(join(EDITOR, f)));
    if (!wired) return; // hoje: só os módulos; a ligação é pedido (CONTRACT, seção U1)
    const server = readFileSync(join(EDITOR, 'dev', 'project-server.ts'), 'utf8');
    const pack = readFileSync(join(EDITOR, 'launcher', 'package.ts'), 'utf8');
    expect(hookProblems(server, pack)).toEqual([]);
  });

  it('a conferência da ordem aceita os ganchos 1 e 2 EXATAMENTE como pedidos (e recusa sem eles)', () => {
    // os trechos dos pedidos 1 e 2 (CONTRACT do editor, seção U1), como o arquiteto vai aplicar
    const server1 = "  for (const name of ['publish-route.ts', 'preview-route.ts', 'update-route.ts']) {";
    const pack2 = [
      "import { updatableEntrySource } from './release.ts';",
      'function entrySource(): string {',
      '  return updatableEntrySource(EDITOR_DIR); // runUpdatable + dev/{publish,preview,update}-route.ts',
      '}',
    ].join('\n');
    expect(hookProblems(server1, pack2)).toEqual([]);
    // sem o comentário do trecho (o import basta)
    expect(hookProblems(server1, pack2.replace(/ \/\/.*$/m, ''))).toEqual([]);
    // o despachante do S0 que recolhe dev/*-route.ts
    expect(hookProblems('const ROUTE_FILE = /-route\\.ts$/; // recolhe dev/*-route.ts', pack2)).toEqual([]);
    // sem os ganchos (o código de hoje): os dois problemas
    expect(hookProblems("for (const name of ['publish-route.ts', 'preview-route.ts']) {", 'runPortable(')).toEqual([
      'servidor',
      'pacote',
    ]);
  });
});

/**
 * O que falta para a ligação da interface poder existir: o servidor do repositório recolhe a rota de atualização
 * (pedido 1, ou o despachante do S0 que recolhe `dev/*-route.ts`) e o pacote embute a entrada com versões, que
 * leva a rota (pedido 2: `updatableEntrySource` do `release.ts` = `runUpdatable` + `dev/*-route.ts`).
 */
function hookProblems(serverSource: string, packageSource: string): ('servidor' | 'pacote')[] {
  const out: ('servidor' | 'pacote')[] = [];
  // `update-route.ts` pelo nome, ou o recolhimento de `dev/*-route.ts` (glob, regex ou `endsWith('-route.ts')`)
  if (!/update-route\.ts|\*-route\.ts|-route\\?\.ts\$?\/|endsWith\(['"]-route\.ts['"]\)/.test(serverSource))
    out.push('servidor');
  if (!/updatableEntrySource|updatable\.ts/.test(packageSource)) out.push('pacote');
  return out;
}

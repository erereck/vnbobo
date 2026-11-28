/**
 * Migração do CONTORNO das imagens derivadas para o FORMATO (F7, W15 — G13; FORMATO §6.3).
 *
 * Antes da W15 o formato não tinha `AssetEntry.derivedFrom`: as ferramentas de imagem (M1) marcavam a imagem DERIVADA
 * (Remover Plano de Fundo, Cor Transparente com tolerância) com uma ORIGEM-contorno —
 * `{ file, part: "novelo-derived:<op>:<asset de origem>[:svg:<id>][:clr:…]" }` (`derivationOf`, em
 * `doc/commands/image-tools.ts`). Ao ABRIR um projeto, cada asset com essa origem e sem `derivedFrom` ganha
 * `derivedFrom: { asset: <origem>, op }` — o projeto passa a dizer de onde a imagem saiu no campo do formato (a
 * integridade avisa de origem que sumiu; o build ignora o campo).
 *
 * **Nada se perde**: a origem-contorno FICA (ela guarda o que o campo do formato não tem — a versão vetorial e as cores
 * assadas — e é o que os comandos leem hoje). Só migra quando a imagem de origem ainda está no projeto: com a origem
 * apagada (o "Limpar mídia não usada" de antes da W15 podia tirá-la) o campo seria um `derivedFrom` órfão — um aviso a
 * cada abertura por algo que a pessoa não tem como consertar; a origem-contorno continua dizendo o que dizia. Sem `at`
 * (a data da derivação não é conhecida). Idempotente: abrir de novo não muda nada; gravado no próximo Salvar.
 *
 * PURO.
 */
import type { AssetId, Project } from '@vnbobo/format';
import { derivationOf } from '../doc/commands/image-tools.ts';

/** Quantos assets ganharam `derivedFrom` (e quais). */
export interface DerivationMigration {
  readonly migrated: readonly AssetId[];
}

/**
 * Acrescenta `derivedFrom` (NO LUGAR, em `project.assets`) a todo asset com a origem-contorno das ferramentas de imagem
 * e sem o campo, quando a origem existe no projeto. Devolve os IDs migrados.
 */
export function migrateDerivedOrigins(project: Project): DerivationMigration {
  const migrated: AssetId[] = [];
  for (const [id, entry] of Object.entries(project.assets)) {
    if (entry.derivedFrom) continue;
    const d = derivationOf(entry);
    if (!d || d.source === id || !Object.hasOwn(project.assets, d.source)) continue;
    entry.derivedFrom = { asset: d.source, op: d.op };
    migrated.push(id);
  }
  return { migrated };
}

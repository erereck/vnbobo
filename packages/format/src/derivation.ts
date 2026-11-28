/**
 * Imagens DERIVADAS (F7, W15 — G13; FORMATO §6.3): `AssetEntry.derivedFrom` diz de que asset do projeto uma imagem
 * saiu (Remover Plano de Fundo, Definir Cor Transparente com tolerância, Trocar por versões melhores…). As regras que
 * mais de um pacote aplica moram aqui (puro):
 *
 * - **Regra de USO** (`withDerivationSources`): enquanto a derivada é usada, a ORIGEM também conta como usada — o
 *   "Limpar mídia não usada" do editor e qualquer outra poda não apagam a imagem para a qual o "Redefinir Imagem"
 *   volta. Transitiva (a origem de uma origem também), sem laço infinito num ciclo.
 * - **Integridade** (`derivationIssues`, chamada por `checkProjectIntegrity`): AVISO quando a origem não existe no
 *   projeto (`derivedFrom` órfão — o Redefinir não tem para onde voltar), quando aponta para si mesma ou quando as
 *   derivações formam um ciclo. Nunca erro: a imagem derivada continua valendo sozinha.
 * - O build IGNORA o campo (o `project.json` publicado sai sem ele, como sem `origin`).
 */
import type { AssetId } from './types/common.ts';
import type { AssetEntry } from './types/project.ts';

/** O asset de onde `entry` saiu (`null` = não é derivada). */
export function derivationSource(entry: Pick<AssetEntry, 'derivedFrom'> | null | undefined): AssetId | null {
  return entry?.derivedFrom?.asset ?? null;
}

/**
 * Regra de USO: acrescenta a `used` (e devolve o MESMO conjunto) a origem de toda imagem derivada que está em `used`,
 * transitivamente. Origem que não existe em `assets` entra também (quem chama filtra pelas chaves do manifesto); a
 * origem de uma origem só é seguida quando ela existe.
 */
export function withDerivationSources(
  used: Set<AssetId>,
  assets: Readonly<Record<AssetId, Pick<AssetEntry, 'derivedFrom'>>>,
): Set<AssetId> {
  const queue = [...used];
  for (let id = queue.pop(); id !== undefined; id = queue.pop()) {
    const src = Object.hasOwn(assets, id) ? derivationSource(assets[id]) : null;
    if (src === null || used.has(src)) continue;
    used.add(src);
    queue.push(src);
  }
  return used;
}

/** Problema de derivação de um asset (aviso da integridade). */
export interface DerivationIssue {
  readonly asset: AssetId;
  readonly message: string;
}

/** Avisos sobre `derivedFrom` (órfão, a si mesmo, ciclo) — um por asset com problema. */
export function derivationIssues(
  assets: Readonly<Record<AssetId, Pick<AssetEntry, 'derivedFrom'>>>,
): DerivationIssue[] {
  const out: DerivationIssue[] = [];
  for (const [id, entry] of Object.entries(assets)) {
    const src = derivationSource(entry);
    if (src === null) continue;
    if (src === id) {
      out.push({ asset: id, message: 'imagem derivada de si mesma (derivedFrom aponta para o próprio asset)' });
      continue;
    }
    if (!Object.hasOwn(assets, src)) {
      out.push({
        asset: id,
        message: `imagem derivada de um asset que não está no projeto: ${src} (o "Redefinir Imagem" não tem para onde voltar)`,
      });
      continue;
    }
    // ciclo: seguir a cadeia até sair do projeto, parar numa original ou voltar a `id`
    const seen = new Set<AssetId>([id]);
    for (let cur: AssetId | null = src; cur !== null;) {
      if (seen.has(cur)) {
        if (cur === id) out.push({ asset: id, message: `derivações em ciclo: ${[...seen].join(' → ')} → ${id}` });
        break;
      }
      seen.add(cur);
      cur = Object.hasOwn(assets, cur) ? derivationSource(assets[cur]) : null;
    }
  }
  return out;
}

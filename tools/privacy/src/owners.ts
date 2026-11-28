/**
 * DONO de cada caminho para os pedidos da varredura (PLANO_F7 §3 e §7: o L1 não edita arquivo dos outros — o achado
 * fica LISTADO com o dono e o pedido). Primeira regra que casar vence.
 */
import { globToRegExp } from './allowlist.ts';

export interface OwnerRule {
  glob: string;
  owner: string;
  /** Como resolver, em uma frase (o pedido). */
  howTo: string;
}

export const OWNER_RULES: readonly OwnerRule[] = [
  {
    glob: 'docs/DECISOES.md',
    owner: 'autor do projeto',
    howTo: 'trocar pelo genérico ou aceitar na lista de permissões (só ele altera)',
  },
  { glob: 'docs/FORMATO.md', owner: 'arquiteto do formato (F6)', howTo: 'trocar os exemplos por nomes genéricos' },
  { glob: 'docs/PUBLICAR_ENGINE.md', owner: 'L1', howTo: 'corrigir neste arquivo' },
  {
    glob: 'docs/**',
    owner: 'arquiteto de plantão (docs)',
    howTo: 'trocar por genérico ou aceitar na lista (pergunta 7)',
  },
  { glob: 'packages/format/**', owner: 'arquiteto do formato (F6)', howTo: 'trocar o exemplo por um genérico' },
  { glob: 'packages/importer/src/profiles/**', owner: 'L1', howTo: 'mover para local/profiles (pedido do L1)' },
  { glob: 'packages/importer/test/fixtures/profiles/**', owner: 'L1', howTo: 'perfis sintéticos: corrigir aqui' },
  {
    glob: 'packages/importer/test/{core-import,core-shapes,infra,logic-actions,logic-modules,logic-rules,roles}.test.ts',
    owner: 'L1',
    howTo: 'casos com os perfis dos jogos → perfis sintéticos (pedido do L1)',
  },
  { glob: 'packages/importer/test/support/**', owner: 'arquiteto (importador)', howTo: 'pedido do L1' },
  { glob: 'packages/importer/**', owner: 'I1 (importador)', howTo: 'trocar por genérico' },
  { glob: 'packages/editor/test/io-reimport.test.ts', owner: 'L1 (caso) + arquiteto do editor', howTo: 'pedido do L1' },
  // as tarefas da F7 donas de pastas NOVAS do editor (PLANO_F7 §3) respondem pelos próprios arquivos
  {
    glob: 'packages/editor/{src/import/**,dev/import-route.ts,test/import*,e2e/F7-I2-*}',
    owner: 'I2 (importar no editor)',
    howTo: 'trocar por genérico',
  },
  {
    glob: 'packages/editor/{src/art-swap/**,src/doc/commands/art-swap.ts,test/art-swap*,e2e/F7-A1-*}',
    owner: 'A1 (artes melhores)',
    howTo: 'trocar por genérico',
  },
  {
    glob: 'packages/editor/{src/image-tools/**,src/doc/commands/image-tools.ts,test/image-tools*,e2e/F7-M1-*}',
    owner: 'M1 (ferramentas de imagem)',
    howTo: 'trocar por genérico',
  },
  {
    glob: 'packages/editor/{launcher/**,dev/update-route.ts,src/update/**,test/update*,test/launcher*,e2e/F7-U1-*}',
    owner: 'U1 (portátil que se atualiza)',
    howTo: 'trocar por genérico',
  },
  {
    glob: 'packages/editor/{src/deploy/**,src/publish/**,dev/deploy-route.ts,dev/publish-route.ts,e2e/F7-D2-*}',
    owner: 'D2 (publicar no editor)',
    howTo: 'trocar por genérico',
  },
  { glob: 'packages/editor/**', owner: 'arquiteto do editor (L01 da F6)', howTo: 'trocar por genérico' },
  {
    glob: 'packages/modules/**',
    owner: 'arquiteto dos minigames (@vnbobo/modules)',
    howTo: 'trocar por genérico (os nomes estruturais, classe B, seguem a pergunta 13)',
  },
  { glob: 'packages/runtime/**', owner: 'arquiteto do runtime (L02 da F6)', howTo: 'trocar por genérico' },
  { glob: 'packages/player/**', owner: 'arquiteto do player (L04 da F6)', howTo: 'trocar por genérico' },
  { glob: 'packages/cli/**', owner: 'arquiteto da CLI (B1)', howTo: 'trocar por genérico' },
  { glob: 'packages/deploy/**', owner: 'D1 (publicação)', howTo: 'trocar por genérico' },
  { glob: 'packages/assets/**', owner: 'arquiteto (@vnbobo/assets)', howTo: 'trocar por genérico' },
  { glob: 'packages/verify/**', owner: 'arquiteto (@vnbobo/verify)', howTo: 'trocar por genérico' },
  { glob: 'packages/render/**', owner: 'arquiteto do render', howTo: 'trocar por genérico' },
  { glob: 'tools/privacy/**', owner: 'L1', howTo: 'corrigir' },
  { glob: 'tools/fidelity/**', owner: 'arquiteto (fidelidade)', howTo: 'trocar por genérico' },
  { glob: '**', owner: 'arquiteto de plantão', howTo: 'trocar por genérico' },
];

/** Expande `{a,b}` (um nível) para globs simples. */
function expandBraces(glob: string): string[] {
  const m = /\{([^}]*)\}/.exec(glob);
  if (!m) return [glob];
  return (m[1] as string).split(',').flatMap((alt) => expandBraces(glob.replace(m[0], alt)));
}

const COMPILED = OWNER_RULES.map((r) => ({ rule: r, res: expandBraces(r.glob).map(globToRegExp) }));

export function ownerOf(path: string): OwnerRule {
  for (const c of COMPILED) if (c.res.some((re) => re.test(path))) return c.rule;
  return OWNER_RULES[OWNER_RULES.length - 1] as OwnerRule;
}

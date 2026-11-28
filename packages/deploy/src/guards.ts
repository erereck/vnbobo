/**
 * Guardas automáticas da regra 2 do PLANO_F7 (F7_DESENHO §19): nenhum teste nem roteiro usa o cofre real ou a rede de
 * verdade. Com `VITEST` ou `VNBOBO_TEST` DEFINIDOS (qualquer valor, até vazio — na dúvida, é teste), o
 * `CredentialStore` recusa a pasta real (exige uma temporária) e o transporte real recusa ser criado (só
 * `127.0.0.1`, por injeção).
 *
 * S0 (arquiteto da F7, 17/10/2026). Depois do S0, dono: D1.
 */

/**
 * Variáveis que marcam um processo de teste. W19 (rename): `NOVELO_TEST` — o nome de antes — continua valendo (roteiros
 * e janelas pretas antigas ainda a definem; na dúvida, é teste).
 */
export const TEST_ENV_VARS = ['VITEST', 'VNBOBO_TEST', 'NOVELO_TEST'] as const;

/**
 * Variável de ambiente do VNbobo: `VNBOBO_<nome>`; sem ela, a antiga `NOVELO_<nome>` (W19 — o projeto se chamava
 * Novelo até 24/10/2026: scripts, atalhos e CI de antes continuam funcionando).
 */
export function brandEnv(
  name: string,
  env: Readonly<Record<string, string | undefined>> = process.env,
): string | undefined {
  return env[`VNBOBO_${name}`] ?? env[`NOVELO_${name}`];
}

/**
 * O NOME da variável que `brandEnv` leu — para as mensagens de erro citarem a que a pessoa definiu (com só
 * `NOVELO_BUILD_ALLOW=x`, o erro fala de `NOVELO_BUILD_ALLOW`, não de uma `VNBOBO_…` que ela nunca viu). Nenhuma das duas
 * = a nova.
 */
export function brandEnvName(name: string, env: Readonly<Record<string, string | undefined>> = process.env): string {
  return env[`VNBOBO_${name}`] === undefined && env[`NOVELO_${name}`] !== undefined
    ? `NOVELO_${name}`
    : `VNBOBO_${name}`;
}

/** O processo é de teste? (Padrão: o ambiente deste processo.) */
export function isTestEnvironment(env: Readonly<Record<string, string | undefined>> = process.env): boolean {
  return TEST_ENV_VARS.some((name) => env[name] !== undefined);
}

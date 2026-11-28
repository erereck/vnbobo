/**
 * Hospedagens FALSAS (F7_DESENHO §17) — tudo em `127.0.0.1`, porta livre; NENHUM teste nem roteiro da F7 usa rede de
 * verdade nem token de verdade (PLANO_F7 regra 2). O servidor de atualização falso é da U1 (`editor/launcher/testing`).
 *
 * Regras de todas:
 * - só `127.0.0.1` (nunca `0.0.0.0` nem a rede local); porta 0 (o sistema escolhe);
 * - aceitam SÓ o token sintético que o teste passar (padrão: `CANARY_TOKEN`); qualquer outro = 401/403;
 * - contam as chamadas (`calls`) para os critérios "≤ N chamadas REST" e "0 chamadas à API de blobs";
 * - `close()` derruba o servidor e apaga as pastas temporárias (o repositório nu).
 *
 * S0: tipos e stubs. D1 (17/10/2026): marco 1 `fakeGitHub`, `fakeGitRemote` (git `http-backend` real ou receptor em
 * JS), `fakeLiveSite`; marco 2 `fakeCloudflare`, `fakeVercel`.
 */
export type { FakeCall, FakeFailures, FakeHost } from './http.ts';
export { fakeGitHub, type FakeGitHub, type FakeGitHubOptions } from './fake-github.ts';
export {
  fakeGitRemote,
  hasGit,
  type FakeGitRemote,
  type FakeGitRemoteOptions,
  type PushRecord,
  type RemoteEntry,
} from './fake-git.ts';
export { fakeCloudflare, fakeAssetHash, type FakeCloudflare, type FakeCloudflareOptions } from './fake-cloudflare.ts';
export { fakeVercel, type FakeVercel, type FakeVercelOptions } from './fake-vercel.ts';
export { fakeLiveSite, type FakeLiveSiteOptions } from './fake-live.ts';

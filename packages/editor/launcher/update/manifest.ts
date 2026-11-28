/**
 * Manifesto de atualização (`novelo-update.json` + `.sig` — docs/F7_DESENHO.md §12), configuração embutida em cada
 * versão (`app/update.json`: endereços e chaves PÚBLICAS) e o registro da versão instalada (`instalada.json`).
 *
 * Confiança: o pacote embute DUAS chaves (`active` e `reserve`, a reserva guardada offline por quem publica). Vale
 * manifesto assinado por qualquer chave embutida e não revogada; só um manifesto da RESERVA pode trazer `revoke`
 * (e nunca revogando a si mesma) — com a ativa vazada, quem a tem não consegue derrubar a reserva. A revogação
 * fica guardada no estado do pacote (`atualizacao.json`), fora das versões. Recusas: assinatura que não confere,
 * chave desconhecida ou revogada, formato errado, versão ≤ a atual, `minFrom` maior que a atual.
 *
 * Tudo aqui é dado NÃO confiável até a assinatura conferir: a validação não ecoa valores do arquivo nas mensagens.
 */
import {
  APP_CONFIG_FORMAT,
  INSTALLED_FORMAT,
  KEY_ID_RE,
  PART_FILE_RE,
  PART_NAMES,
  SHA256_RE,
  UPDATE_FORMAT,
  UPDATE_LIMITS,
  type PartName,
} from './config.ts';
import { NOTHING_CHANGED, UpdateError } from './errors.ts';
import { PUBLIC_X_RE, verifyBytes } from './sign.ts';
import { compareVersions, isVersion } from './version.ts';

export interface UpdatePart {
  /** Nome do arquivo nos espelhos (`app-0.9.0.zip`). */
  readonly file: string;
  readonly bytes: number;
  readonly sha256: string;
}

export interface UpdateManifest {
  readonly format: typeof UPDATE_FORMAT;
  /** Chave que assinou. */
  readonly keyId: string;
  readonly version: string;
  /** Versão mínima de onde dá para chegar aqui só com as partes (menor = baixar o zip novo). */
  readonly minFrom?: string;
  /** `AAAA-MM-DD`. */
  readonly date?: string;
  /** "O que mudou", em pt-BR. */
  readonly notes: readonly string[];
  /** Bases (terminadas em `/`) de onde baixar as partes, na ordem. */
  readonly mirrors: readonly string[];
  readonly parts: Readonly<Record<PartName, UpdatePart>>;
  /** Chaves revogadas (só num manifesto da reserva). */
  readonly revoke: readonly string[];
}

export type KeyRole = 'active' | 'reserve';

export interface TrustedKey {
  readonly id: string;
  readonly role: KeyRole;
  /** Chave pública Ed25519 (`x` do JWK). */
  readonly x: string;
}

/** `app/update.json` de uma versão. */
export interface AppUpdateConfig {
  readonly format: typeof APP_CONFIG_FORMAT;
  readonly version: string;
  /** Endereços do manifesto, na ordem (principal + reservas). Vazio = sem atualização automática. */
  readonly manifestUrls: readonly string[];
  readonly keys: readonly TrustedKey[];
}

/** `versoes/<v>/instalada.json`. */
export interface InstalledRecord {
  readonly format: typeof INSTALLED_FORMAT;
  readonly version: string;
  /** Bytes EXATOS do manifesto com que a versão entrou (base64) e a assinatura deles. */
  readonly manifest: string;
  readonly signature: string;
  readonly installedAt: string;
  /** sha256 de cada arquivo da pasta da versão, tirado do conteúdo conferido das partes. */
  readonly files: Readonly<Record<string, string>>;
}

export interface UrlPolicy {
  /** Aceitar `http://127.0.0.1:<porta>/` (só em teste — `isTestEnvironment`). */
  readonly allowLoopback: boolean;
}

/** Endereço aceito? Produção: só `https:` sem usuário/senha nem `#`; teste: também `http://127.0.0.1:<porta>`. */
export function isAllowedUrl(text: string, policy: UrlPolicy): boolean {
  if (typeof text !== 'string' || text.length > 500 || /\s/.test(text)) return false;
  let u: URL;
  try {
    u = new URL(text);
  } catch {
    return false;
  }
  if (u.username || u.password || u.hash) return false;
  if (policy.allowLoopback) return u.protocol === 'http:' && u.hostname === '127.0.0.1' && u.port !== '';
  return u.protocol === 'https:' && u.hostname.length > 0 && !/^\[|^\d+\.\d+\.\d+\.\d+$/.test(u.hostname);
}

type Json = Record<string, unknown>;
const isObj = (v: unknown): v is Json => typeof v === 'object' && v !== null && !Array.isArray(v);
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

function fail(what: string): never {
  throw new UpdateError(
    'bad-manifest',
    `O arquivo de atualização não está no formato esperado (${what}). ${NOTHING_CHANGED}`,
  );
}

function stringList(v: unknown, what: string, max: number, maxChars: number): string[] {
  if (!Array.isArray(v) || v.length > max) fail(what);
  return v.map((s) => {
    if (typeof s !== 'string' || s.length === 0 || s.length > maxChars) fail(what);
    return s;
  });
}

/** Confere o formato do manifesto (depois de a assinatura conferir; ou antes, para recusar cedo). */
export function validateManifest(json: unknown, policy: UrlPolicy): UpdateManifest {
  if (!isObj(json)) fail('não é um objeto');
  if (json['format'] !== UPDATE_FORMAT) fail('format');
  const keyId = json['keyId'];
  if (typeof keyId !== 'string' || !KEY_ID_RE.test(keyId)) fail('keyId');
  const version = json['version'];
  if (!isVersion(version)) fail('version');
  const minFrom = json['minFrom'];
  if (minFrom !== undefined && !isVersion(minFrom)) fail('minFrom');
  const date = json['date'];
  if (date !== undefined && (typeof date !== 'string' || !DATE_RE.test(date))) fail('date');
  const notes = stringList(json['notes'] ?? [], 'notes', UPDATE_LIMITS.notes, UPDATE_LIMITS.noteChars);
  const mirrors = stringList(json['mirrors'], 'mirrors', UPDATE_LIMITS.mirrors, 500);
  if (mirrors.length === 0 || mirrors.some((m) => !m.endsWith('/') || !isAllowedUrl(m, policy))) fail('mirrors');
  const partsIn = json['parts'];
  if (!isObj(partsIn)) fail('parts');
  if (Object.keys(partsIn).some((k) => !(PART_NAMES as readonly string[]).includes(k))) fail('parts');
  const parts = {} as Record<PartName, UpdatePart>;
  const files = new Set<string>();
  for (const name of PART_NAMES) {
    const p = partsIn[name];
    if (!isObj(p)) fail(`parts.${name}`);
    const file = p['file'];
    const bytes = p['bytes'];
    const sha256 = p['sha256'];
    if (typeof file !== 'string' || !PART_FILE_RE.test(file) || files.has(file)) fail(`parts.${name}.file`);
    if (typeof bytes !== 'number' || !Number.isSafeInteger(bytes) || bytes <= 0 || bytes > UPDATE_LIMITS.partBytes)
      fail(`parts.${name}.bytes`);
    if (typeof sha256 !== 'string' || !SHA256_RE.test(sha256)) fail(`parts.${name}.sha256`);
    files.add(file);
    parts[name] = { file, bytes, sha256 };
  }
  const revoke = stringList(json['revoke'] ?? [], 'revoke', UPDATE_LIMITS.keys, 32);
  if (revoke.some((k) => !KEY_ID_RE.test(k))) fail('revoke');
  return {
    format: UPDATE_FORMAT,
    keyId,
    version,
    ...(minFrom !== undefined ? { minFrom } : {}),
    ...(date !== undefined ? { date } : {}),
    notes,
    mirrors,
    parts,
    revoke,
  };
}

/** Confere o `app/update.json` (chaves e endereços). */
export function validateAppConfig(json: unknown, policy: UrlPolicy): AppUpdateConfig {
  const bad = (what: string): never => {
    throw new UpdateError('bad-layout', `A configuração de atualização desta versão está estragada (${what}).`);
  };
  if (!isObj(json) || json['format'] !== APP_CONFIG_FORMAT) bad('format');
  const cfg = json as Json;
  const version = cfg['version'];
  if (!isVersion(version)) bad('version');
  const urls = cfg['manifestUrls'];
  if (!Array.isArray(urls) || urls.length > UPDATE_LIMITS.manifestUrls) bad('manifestUrls');
  const manifestUrls = (urls as unknown[]).map((u) => {
    if (typeof u !== 'string' || !isAllowedUrl(u, policy)) bad('manifestUrls');
    return u as string;
  });
  const keysIn = cfg['keys'];
  if (!Array.isArray(keysIn) || keysIn.length > UPDATE_LIMITS.keys) bad('keys');
  const ids = new Set<string>();
  const keys = (keysIn as unknown[]).map((k): TrustedKey => {
    if (!isObj(k)) bad('keys');
    const kk = k as Json;
    const id = kk['id'];
    const role = kk['role'];
    const x = kk['x'];
    if (typeof id !== 'string' || !KEY_ID_RE.test(id) || ids.has(id)) bad('keys.id');
    if (role !== 'active' && role !== 'reserve') bad('keys.role');
    if (typeof x !== 'string' || !PUBLIC_X_RE.test(x)) bad('keys.x');
    ids.add(id as string);
    return { id: id as string, role: role as KeyRole, x: x as string };
  });
  if (manifestUrls.length > 0 && !keys.some((k) => k.role === 'active')) bad('sem chave ativa');
  return { format: APP_CONFIG_FORMAT, version: version as string, manifestUrls, keys };
}

export interface VerifiedManifest {
  readonly manifest: UpdateManifest;
  readonly signer: TrustedKey;
  /** Bytes exatos (para guardar no `instalada.json`). */
  readonly bytes: Uint8Array;
  readonly signature: string;
}

const STRICT_UTF8 = new TextDecoder('utf-8', { fatal: true });

/**
 * Confere a assinatura ANTES de confiar em qualquer campo (o `keyId` é lido só para escolher a chave) e depois o
 * formato. `revoked` = chaves revogadas guardadas no pacote.
 */
export function verifyManifest(
  bytes: Uint8Array,
  signatureText: string,
  keys: readonly TrustedKey[],
  revoked: ReadonlySet<string>,
  policy: UrlPolicy,
): VerifiedManifest {
  let json: unknown;
  try {
    json = JSON.parse(STRICT_UTF8.decode(bytes));
  } catch {
    throw new UpdateError('bad-manifest', `O arquivo de atualização está estragado. ${NOTHING_CHANGED}`);
  }
  const keyId = isObj(json) && typeof json['keyId'] === 'string' ? json['keyId'] : '';
  const key = keys.find((k) => k.id === keyId);
  if (!key)
    throw new UpdateError(
      'unknown-key',
      `A versão nova foi assinada por uma chave que este VNbobo não conhece — pode não ser do autor. ${NOTHING_CHANGED}`,
    );
  if (revoked.has(key.id))
    throw new UpdateError(
      'revoked-key',
      `A versão nova foi assinada por uma chave que o autor desativou (revogada). ${NOTHING_CHANGED}`,
    );
  if (!verifyBytes(bytes, signatureText, key.x))
    throw new UpdateError(
      'bad-signature',
      `A assinatura da versão nova não confere: o arquivo foi alterado no caminho ou não é do autor. ${NOTHING_CHANGED}`,
    );
  const manifest = validateManifest(json, policy);
  if (manifest.revoke.length > 0 && (key.role !== 'reserve' || manifest.revoke.includes(key.id)))
    throw new UpdateError(
      'bad-revoke',
      `O arquivo de atualização tenta desativar uma chave sem ser da chave reserva. ${NOTHING_CHANGED}`,
    );
  return { manifest, signer: key, bytes, signature: signatureText.trim() };
}

export type ManifestVerdict =
  | { readonly kind: 'newer' }
  | { readonly kind: 'not-newer' }
  | { readonly kind: 'needs-full-package'; readonly minFrom: string };

/** A versão do manifesto vale para quem está em `current`? */
export function assessManifest(manifest: UpdateManifest, current: string): ManifestVerdict {
  if (compareVersions(manifest.version, current) <= 0) return { kind: 'not-newer' };
  if (manifest.minFrom && compareVersions(current, manifest.minFrom) < 0)
    return { kind: 'needs-full-package', minFrom: manifest.minFrom };
  return { kind: 'newer' };
}

/** Confere o formato do `instalada.json` (sem conferir a assinatura — isso é da "Voltar"). */
export function validateInstalled(json: unknown): InstalledRecord | null {
  if (!isObj(json) || json['format'] !== INSTALLED_FORMAT) return null;
  const { version, manifest, signature, installedAt, files } = json;
  if (!isVersion(version) || typeof manifest !== 'string' || typeof signature !== 'string') return null;
  if (typeof installedAt !== 'string' || !isObj(files)) return null;
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(files)) {
    if (typeof v !== 'string' || !SHA256_RE.test(v)) return null;
    out[k] = v;
  }
  return { format: INSTALLED_FORMAT, version, manifest, signature, installedAt, files: out };
}

/** Serialização estável (2 espaços, `\n` no fim) — é o que se assina. */
export function serializeManifest(m: UpdateManifest): Uint8Array {
  const ordered = {
    format: m.format,
    keyId: m.keyId,
    version: m.version,
    ...(m.minFrom ? { minFrom: m.minFrom } : {}),
    ...(m.date ? { date: m.date } : {}),
    notes: m.notes,
    mirrors: m.mirrors,
    parts: Object.fromEntries(PART_NAMES.map((n) => [n, m.parts[n]])),
    revoke: m.revoke,
  };
  return new TextEncoder().encode(`${JSON.stringify(ordered, null, 2)}\n`);
}

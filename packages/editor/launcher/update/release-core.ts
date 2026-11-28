/**
 * Monta uma VERSÃO do pacote com versões a partir da pasta montada pelo gerador do pacote portátil
 * (`launcher/package.ts`, `VNbobo/{node,app,COMO_USAR.txt}`): as três PARTES em zips determinísticos, o
 * `app/update.json` (endereços + chaves PÚBLICAS), o manifesto assinado, o pacote inteiro (o zip para quem ainda
 * não tem o VNbobo, ou tem o antigo sem atualização) e, opcional, a mesma árvore já descompactada (testes).
 *
 * Ordem que importa: a varredura de privacidade roda ANTES de pedir a chave — achou algo, nada é assinado.
 * Quem chama decide de onde vem a chave (`launcher/release.ts`: a de quem publica, com senha pelo terminal; os testes:
 * um par efêmero). Puro de rede.
 */
import { mkdirSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join, relative, sep } from 'node:path';
import { createHash, type KeyObject } from 'node:crypto';
import {
  APP_CONFIG_FORMAT,
  APP_CONFIG_REL,
  CURRENT_FILE,
  INSTALLED_FILE,
  INSTALLED_FORMAT,
  MANIFEST_FILE,
  PART_NAMES,
  PART_PREFIX,
  SIGNATURE_FILE,
  UPDATE_FORMAT,
  VERSIONS_DIR,
  type PartName,
} from './config.ts';
import { UpdateError } from './errors.ts';
import { sha256Hex } from './layout.ts';
import {
  serializeManifest,
  verifyManifest,
  type AppUpdateConfig,
  type InstalledRecord,
  type TrustedKey,
  type UpdateManifest,
  type UpdatePart,
  type UrlPolicy,
} from './manifest.ts';
import { APP_README_REL, GUIDE_FILE, README_FILE, readmeText, vnboboCmd } from './package-files.ts';
import { scanFiles, type PrivacyFinding, type PrivacyNeedle } from './privacy.ts';
import type { ExtraScan } from './privacy-l1.ts';
import { signBytes } from './sign.ts';
import { isVersion } from './version.ts';
import { deterministicZip } from './zip.ts';

/** Marca UTF-8 (o Bloco de Notas antigo troca os acentos sem ela). */
const BOM = '﻿';

export interface ReleaseSigner {
  readonly keyId: string;
  readonly key: KeyObject;
}

export interface ReleaseInput {
  /** Pasta `VNbobo/` no formato do gerador do pacote (`node/`, `app/`, `COMO_USAR.txt`). */
  readonly stage: string;
  readonly version: string;
  /** Endereços do manifesto que ESTA versão vai consultar (principal + reserva). */
  readonly manifestUrls: readonly string[];
  /** Bases das partes desta versão (principal + reserva), terminadas em `/`. */
  readonly mirrors: readonly string[];
  /** Chaves PÚBLICAS embutidas (a ativa e a reserva). */
  readonly keys: readonly TrustedKey[];
  readonly notes: readonly string[];
  readonly minFrom?: string;
  readonly date?: string;
  readonly revoke?: readonly string[];
  /** Agulhas da varredura de privacidade (`privacy.ts`). */
  readonly needles: readonly PrivacyNeedle[];
  /** Varredura a mais, somada à mínima (a do L1 — `privacy-l1.ts`); também ANTES de pedir a chave. */
  readonly extraScan?: ExtraScan;
  /** A chave que assina — pedida SÓ depois da varredura passar. */
  readonly signer: () => Promise<ReleaseSigner> | ReleaseSigner;
  /** Pasta da versão publicada: `<out>/<versão>/{partes, manifesto}` + `<out>/novelo-update.json(.sig)` (o canal). */
  readonly out: string;
  /** Zip do pacote inteiro (o 1º com o atualizador). */
  readonly packageZip?: string;
  /** Também a árvore do pacote já descompactada (testes, roteiros). */
  readonly packageDir?: string;
  /** Política de endereços (padrão: só https). */
  readonly policy?: UrlPolicy;
  /** Arquivos a mais numa parte (roteiros: simular um Node novo). */
  readonly extraFiles?: Partial<Record<PartName, Readonly<Record<string, Uint8Array>>>>;
  /**
   * Conferir o manifesto assinado com as chaves EMBUTIDAS nesta versão (padrão: sim — pega chave trocada). Os
   * testes desligam para fabricar versões que o pacote deve RECUSAR (outra chave, revogação errada).
   */
  readonly selfCheck?: boolean;
}

export interface ReleasePart extends UpdatePart {
  readonly entries: number;
  readonly unpackedBytes: number;
}

export interface ReleaseResult {
  readonly manifest: UpdateManifest;
  readonly manifestBytes: Uint8Array;
  readonly signature: string;
  readonly parts: Readonly<Record<PartName, ReleasePart>>;
  readonly config: AppUpdateConfig;
  readonly zip: { readonly path: string; readonly bytes: number; readonly files: number } | null;
  readonly findings: readonly PrivacyFinding[];
  readonly ms: number;
}

function readTree(dir: string, prefix: string, skipDirs: ReadonlySet<string> = new Set()): Map<string, Uint8Array> {
  const out = new Map<string, Uint8Array>();
  const walk = (d: string): void => {
    for (const e of readdirSync(d, { withFileTypes: true })) {
      const p = join(d, e.name);
      const rel = relative(dir, p).split(sep).join('/');
      if (e.isDirectory()) {
        if (!skipDirs.has(rel)) walk(p);
      } else if (e.isFile()) out.set(`${prefix}${rel}`, new Uint8Array(readFileSync(p)));
    }
  };
  walk(dir);
  return out;
}

/** As três partes (caminhos relativos à pasta da versão) a partir da pasta montada. */
export function partsFromStage(stage: string): Record<PartName, Map<string, Uint8Array>> {
  const app = join(stage, 'app');
  if (!statSync(join(app, 'server.mjs')).isFile() || !statSync(join(stage, 'node')).isDirectory())
    throw new UpdateError('bad-layout', 'A pasta montada não tem app/server.mjs e node/.');
  return {
    node: readTree(join(stage, 'node'), PART_PREFIX.node),
    fonts: readTree(join(app, 'node_modules'), PART_PREFIX.fonts),
    app: readTree(app, PART_PREFIX.app, new Set(['node_modules'])),
  };
}

/** O `LEIA-ME.txt` desta versão: vai na raiz do zip inteiro e, igual, na parte app (W19, `refreshRootDocs`). */
function readmeBytes(input: Pick<ReleaseInput, 'version' | 'date'>): Uint8Array {
  const date = (input.date ?? new Date().toISOString()).slice(0, 10);
  return new TextEncoder().encode(`${BOM}${readmeText(input.version, date)}`);
}

export function appConfigBytes(cfg: AppUpdateConfig): Uint8Array {
  return new TextEncoder().encode(`${JSON.stringify(cfg, null, 2)}\n`);
}

const writeAt = (path: string, data: string | Uint8Array): void => {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, data);
};

/**
 * Zips de partes já montados NESTA execução, pelo conteúdo (nomes + bytes): a mesma entrada dá os mesmos bytes
 * (zip determinístico), então não precisa comprimir de novo — o `fflate` leva ~45 s no Node de 103 MB, e o
 * roteiro e os testes geram várias versões seguidas com o mesmo Node e as mesmas fontes.
 */
const zipMemo = new Map<string, Uint8Array>();
const ZIP_MEMO_MAX = 4;

function partZip(files: ReadonlyMap<string, Uint8Array>): Uint8Array {
  const h = createHash('sha256');
  for (const [name, data] of [...files].sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))) {
    h.update(`${name}\0${data.byteLength}\0`);
    h.update(data);
  }
  const key = h.digest('hex');
  const hit = zipMemo.get(key);
  if (hit) return hit;
  const zip = deterministicZip(files);
  zipMemo.set(key, zip);
  while (zipMemo.size > ZIP_MEMO_MAX) zipMemo.delete(zipMemo.keys().next().value as string);
  return zip;
}

/** Nome do arquivo de uma parte: o `app` pela versão; as outras pelo conteúdo (igual entre versões = mesmo arquivo). */
function partFileName(name: PartName, version: string, sha256: string): string {
  if (name === 'app') return `app-${version}.zip`;
  return `${name === 'fonts' ? 'fonts-sharp' : 'node'}-${sha256.slice(0, 12)}.zip`;
}

export async function createRelease(input: ReleaseInput): Promise<ReleaseResult> {
  const t0 = performance.now();
  const policy = input.policy ?? { allowLoopback: false };
  if (!isVersion(input.version)) throw new UpdateError('bad-layout', 'Versão inválida (use 0.9.0).');
  const config: AppUpdateConfig = {
    format: APP_CONFIG_FORMAT,
    version: input.version,
    manifestUrls: [...input.manifestUrls],
    keys: [...input.keys],
  };
  const parts = partsFromStage(input.stage);
  parts.app.set(APP_CONFIG_REL, appConfigBytes(config));
  // W19: o LEIA-ME também DENTRO da parte app (os mesmos bytes da raiz do zip inteiro; ~1,6 KB no zip da parte) — a 1ª
  // abertura de cada versão o põe na raiz (`refreshRootDocs`): quem se atualiza não fica com o do 1º zip (o do Novelo,
  // antes). O guia NÃO vai (~21 KB comprimido: a parte app passaria da meta de 2,5 MB — DECISOES, "Decisões menores")
  const readme = readmeBytes(input);
  parts.app.set(APP_README_REL, readme);
  for (const name of PART_NAMES)
    for (const [rel, data] of Object.entries(input.extraFiles?.[name] ?? {})) parts[name].set(rel, data);

  // 1. privacidade ANTES de qualquer chave
  const all = new Map<string, Uint8Array>();
  for (const name of PART_NAMES) for (const [k, v] of parts[name]) all.set(k, v);
  const findings = [...scanFiles(all, input.needles), ...((await input.extraScan?.(all)) ?? [])];
  if (findings.length) {
    const list = findings
      .slice(0, 20)
      .map((f) => `  - ${f.file}: ${f.kind}`)
      .join('\n');
    throw new UpdateError(
      'privacy',
      `A varredura de privacidade achou ${findings.length} problema(s) nas partes — nada foi assinado:\n${list}`,
    );
  }

  // 2. partes (zips determinísticos)
  const zips = {} as Record<PartName, Uint8Array>;
  const described = {} as Record<PartName, ReleasePart>;
  for (const name of PART_NAMES) {
    const zip = partZip(parts[name]);
    const sha256 = sha256Hex(zip);
    zips[name] = zip;
    let unpacked = 0;
    for (const v of parts[name].values()) unpacked += v.byteLength;
    described[name] = {
      file: partFileName(name, input.version, sha256),
      bytes: zip.byteLength,
      sha256,
      entries: parts[name].size,
      unpackedBytes: unpacked,
    };
  }

  // 3. manifesto e assinatura
  const signer = await input.signer();
  const manifest: UpdateManifest = {
    format: UPDATE_FORMAT,
    keyId: signer.keyId,
    version: input.version,
    ...(input.minFrom ? { minFrom: input.minFrom } : {}),
    ...(input.date ? { date: input.date } : {}),
    notes: [...input.notes],
    mirrors: [...input.mirrors],
    parts: Object.fromEntries(
      PART_NAMES.map((n) => [n, { file: described[n].file, bytes: described[n].bytes, sha256: described[n].sha256 }]),
    ) as Record<PartName, UpdatePart>,
    revoke: [...(input.revoke ?? [])],
  };
  const manifestBytes = serializeManifest(manifest);
  const signature = signBytes(manifestBytes, signer.key);
  // confere com as chaves EMBUTIDAS nesta versão (pega chave trocada, formato, endereços fora da política)
  if (input.selfCheck !== false) verifyManifest(manifestBytes, signature, config.keys, new Set(), policy);

  // 4. a versão publicada + o canal (o "último" que os pacotes consultam)
  const dir = join(input.out, input.version);
  for (const name of PART_NAMES) writeAt(join(dir, described[name].file), zips[name]);
  for (const base of [dir, input.out]) {
    writeAt(join(base, MANIFEST_FILE), manifestBytes);
    writeAt(join(base, SIGNATURE_FILE), `${signature}\n`);
  }

  // 5. o pacote inteiro
  const files: Record<string, string> = {};
  for (const name of PART_NAMES) for (const [rel, data] of parts[name]) files[rel] = sha256Hex(data);
  const installed: InstalledRecord = {
    format: INSTALLED_FORMAT,
    version: input.version,
    manifest: Buffer.from(manifestBytes).toString('base64'),
    signature,
    installedAt: new Date().toISOString(),
    files: Object.fromEntries(Object.entries(files).sort(([a], [b]) => (a < b ? -1 : 1))),
  };
  const tree = new Map<string, Uint8Array>();
  const enc = new TextEncoder();
  const vroot = `${VERSIONS_DIR}/${input.version}/`;
  tree.set('VNbobo.cmd', enc.encode(vnboboCmd()));
  tree.set(README_FILE, readme);
  try {
    tree.set(GUIDE_FILE, new Uint8Array(readFileSync(join(input.stage, GUIDE_FILE))));
  } catch {
    // sem o guia (o gerador avisa)
  }
  tree.set(CURRENT_FILE, enc.encode(`${input.version}\r\n`));
  for (const name of PART_NAMES) for (const [rel, data] of parts[name]) tree.set(`${vroot}${rel}`, data);
  tree.set(`${vroot}${INSTALLED_FILE}`, enc.encode(`${JSON.stringify(installed)}\n`));
  if (input.packageDir) for (const [rel, data] of tree) writeAt(join(input.packageDir, ...rel.split('/')), data);
  let zip: ReleaseResult['zip'] = null;
  if (input.packageZip) {
    const prefixed = new Map<string, Uint8Array>();
    for (const [rel, data] of tree) prefixed.set(`VNbobo/${rel}`, data);
    const bytes = deterministicZip(prefixed);
    writeAt(input.packageZip, bytes);
    zip = { path: input.packageZip, bytes: bytes.byteLength, files: prefixed.size };
  }
  return {
    manifest,
    manifestBytes,
    signature,
    parts: described,
    config,
    zip,
    findings,
    ms: performance.now() - t0,
  };
}

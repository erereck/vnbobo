/**
 * Configuração tipada de um módulo (regra: constantes em config — DECISOES #10, FORMATO §5.5).
 *
 * Ordem (a última vence): `defaults` do módulo (`src/<módulo>/config.ts`) ← `ctx.config` (o runtime já
 * misturou `ModuleDecl.config` com `PlayerProfile.prefs.modules[id]`) ← `ctx.config.original` quando
 * `variant === 'original'` (o interruptor "original" da DECISOES #10: SÓ balanceamento — os bugs de
 * travar/estado continuam corrigidos). Chave desconhecida é ignorada; tipo errado mantém o padrão e
 * vira aviso (o módulo não quebra por um perfil malfeito). Puro.
 */
import type { JsonObject, JsonValue } from '@vnbobo/format';
import type { ModuleContext } from '@vnbobo/runtime/core';

/** `fixed` = com as correções (padrão); `original` = balanceamento do PowerPoint. */
export type Variant = 'fixed' | 'original';

export interface ConfigRead<T> {
  config: T;
  variant: Variant;
  warnings: string[];
}

/** Cópia de um valor JSON (puro: sem `structuredClone`, que não existe no ES2023). */
const cloneJson = <T extends JsonValue>(v: T): T => JSON.parse(JSON.stringify(v)) as T;

const kind = (v: JsonValue | undefined): string =>
  v === undefined ? 'undefined' : v === null ? 'null' : Array.isArray(v) ? 'array' : typeof v;

function mergeInto(target: JsonObject, src: JsonObject, defaults: JsonObject, path: string, warnings: string[]): void {
  for (const key of Object.keys(defaults)) {
    if (!Object.hasOwn(src, key)) continue;
    const d = defaults[key];
    const v = src[key];
    const kd = kind(d);
    const kv = kind(v);
    if (kd !== kv) {
      warnings.push(`config ${path}${key}: esperado ${kd}, veio ${kv} (mantido o padrão)`);
      continue;
    }
    if (kd === 'object')
      mergeInto(target[key] as JsonObject, v as JsonObject, d as JsonObject, `${path}${key}.`, warnings);
    else target[key] = cloneJson(v as JsonValue);
  }
}

/** Lê a configuração sobre os padrões (cópia; os padrões não mudam). */
export function readConfig<T extends JsonObject>(raw: JsonObject, defaults: T): ConfigRead<T> {
  const warnings: string[] = [];
  const config = cloneJson(defaults) as JsonObject;
  mergeInto(config, raw, defaults, '', warnings);
  const variant: Variant = raw['variant'] === 'original' ? 'original' : 'fixed';
  if (variant === 'original') {
    // `original` já misturado (padrões do módulo ← config) quando o módulo o declara; senão o da config
    const original = kind(config['original']) === 'object' ? config['original'] : raw['original'];
    if (kind(original) === 'object') mergeInto(config, original as JsonObject, defaults, 'original.', warnings);
    else warnings.push('variante original pedida, mas não há `original` (padrões nem config)');
  }
  return { config: config as T, variant, warnings };
}

/** `readConfig(ctx.config, defaults)` registrando os avisos no log do módulo. */
export function configFor<T extends JsonObject>(ctx: ModuleContext, defaults: T): ConfigRead<T> {
  const r = readConfig(ctx.config, defaults);
  for (const w of r.warnings) ctx.log(w);
  return r;
}

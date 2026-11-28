/**
 * "Jogar no Celular" (E12): o que o WINDOWS deixa o celular alcançar. PURO (o servidor lê o sistema e
 * o editor mostra o aviso; as contas e os textos ficam aqui, testados sem Windows).
 *
 * Por que existe: o teste "pela rede" deste PC (o próprio PC chegando pelo IP da Wi-Fi) NÃO passa pelo
 * firewall — e o PC do Erick tinha a Wi-Fi como rede PÚBLICA e o `node.exe` com regras "Bloquear" de
 * entrada no perfil Público (achado da verificação): o celular nunca chegaria, e o passo a passo só
 * aparecia depois de 20 s sem conexão. Com a consulta, a janela avisa JÁ.
 *
 * Fonte (lida pelo servidor, `dev/preview-route.ts`, só no Windows, somente leitura):
 * - `Get-NetConnectionProfile` → categoria (`Public`/`Private`/`DomainAuthenticated`) de cada adaptador;
 * - as regras do Firewall do Windows no registro (`…\FirewallPolicy\FirewallRules`, formato
 *   `v2.x|Action=Block|Active=TRUE|Dir=In|Protocol=6|Profile=Public|App=C:\…\node.exe|…`) que citam o
 *   executável do Node que serve a prévia.
 */

export type NetworkCategory = 'public' | 'private' | 'domain';

/** Situação do firewall para ESTE `node.exe` num perfil de rede. */
export type FirewallVerdict =
  /** Alguma regra de entrada "Bloquear" (no Windows, Bloquear vence Permitir). */
  | 'blocked'
  /** Só regras "Permitir". */
  | 'allowed'
  /** Nenhuma regra: o Windows pergunta quando a prévia abre (ou bloqueia calado). */
  | 'none';

export interface PhoneNetwork {
  /** Nome da rede no Windows ("Minha Casa 5G"); `null` = desconhecido. */
  name: string | null;
  /** Categoria da rede do adaptador do QR; `null` = desconhecida. */
  category: NetworkCategory | null;
  /** Regras do firewall para o Node em cada perfil; `null` = não deu para ler. */
  firewall: Readonly<Record<NetworkCategory, FirewallVerdict>> | null;
  /** Nome das regras "Bloquear" (como o Windows mostra), por perfil. */
  blockedBy?: Readonly<Record<NetworkCategory, readonly string[]>>;
}

/** Saída crua da consulta (JSON do PowerShell). */
export interface RawNetworkReport {
  profiles: readonly { alias: string; name: string; category: string }[];
  /** Regras do registro que citam o executável (já com as variáveis de ambiente expandidas). */
  rules: readonly string[] | null;
}

export interface FirewallRule {
  action: 'allow' | 'block';
  active: boolean;
  inbound: boolean;
  /** Perfis da regra (`all` = sem `Profile=`). */
  profiles: readonly NetworkCategory[] | 'all';
  /** Protocolo IP (6 = TCP, 17 = UDP); `null` = qualquer. */
  protocol: number | null;
  /** Programa (caminho, como está na regra); `null` = qualquer programa. */
  app: string | null;
  /** Nome da regra (o que o Windows mostra); `null` = sem nome legível. */
  name: string | null;
}

const PROFILE: Readonly<Record<string, NetworkCategory>> = {
  public: 'public',
  private: 'private',
  domain: 'domain',
  domainauthenticated: 'domain',
};

/** Categoria do `Get-NetConnectionProfile` (nome do enum, não traduzido). */
export function categoryOf(raw: string | null | undefined): NetworkCategory | null {
  return PROFILE[String(raw ?? '').toLowerCase()] ?? null;
}

/** Uma regra do registro (`v2.x|Chave=Valor|…`); `null` = não é uma regra legível. */
export function parseFirewallRule(raw: string): FirewallRule | null {
  const parts = raw.split('|');
  if (!/^v\d/i.test(parts[0] ?? '')) return null;
  let action: FirewallRule['action'] | null = null;
  let active = false;
  let inbound = false;
  const profiles: NetworkCategory[] = [];
  let protocol: number | null = null;
  let app: string | null = null;
  let name: string | null = null;
  for (const p of parts.slice(1)) {
    const eq = p.indexOf('=');
    if (eq <= 0) continue;
    const key = p.slice(0, eq).toLowerCase();
    const value = p.slice(eq + 1);
    if (key === 'action') action = /^allow/i.test(value) ? 'allow' : /^block/i.test(value) ? 'block' : null;
    else if (key === 'active') active = value.toUpperCase() === 'TRUE';
    else if (key === 'dir') inbound = value.toLowerCase() === 'in';
    else if (key === 'profile') {
      const c = categoryOf(value);
      if (c && !profiles.includes(c)) profiles.push(c);
    } else if (key === 'protocol') protocol = Number.isFinite(Number(value)) ? Number(value) : null;
    else if (key === 'app') app = value;
    else if (key === 'name') name = value && !value.startsWith('@') ? value : null;
  }
  if (!action) return null;
  return { action, active, inbound, profiles: profiles.length ? profiles : 'all', protocol, app, name };
}

/** Caminho comparável (Windows: sem diferença de maiúsculas nem de barra). */
function samePath(a: string, b: string): boolean {
  const n = (s: string): string => s.replace(/\//g, '\\').replace(/^"|"$/g, '').toLowerCase();
  return n(a) === n(b);
}

/** O firewall para o programa `exe` (conexões TCP de ENTRADA) em cada perfil. */
export function firewallFor(
  rules: readonly string[],
  exe: string,
): { verdict: Record<NetworkCategory, FirewallVerdict>; blockedBy: Record<NetworkCategory, string[]> } {
  const verdict: Record<NetworkCategory, FirewallVerdict> = { public: 'none', private: 'none', domain: 'none' };
  const blockedBy: Record<NetworkCategory, string[]> = { public: [], private: [], domain: [] };
  for (const raw of rules) {
    const r = parseFirewallRule(raw);
    if (!r || !r.active || !r.inbound || !r.app || !samePath(r.app, exe)) continue;
    if (r.protocol !== null && r.protocol !== 6) continue;
    for (const c of r.profiles === 'all' ? (['public', 'private', 'domain'] as const) : r.profiles) {
      if (r.action === 'block') {
        verdict[c] = 'blocked';
        const n = r.name ?? 'Node.js';
        if (!blockedBy[c].includes(n)) blockedBy[c].push(n);
      } else if (verdict[c] !== 'blocked') verdict[c] = 'allowed';
    }
  }
  return { verdict, blockedBy };
}

/**
 * O que vale para o adaptador do QR (`adapter` = nome do adaptador, ex. "Wi-Fi"; com um adaptador
 * só, é ele).
 */
export function assessNetwork(raw: RawNetworkReport, adapter: string | null, exe: string): PhoneNetwork {
  const want = adapter?.toLowerCase() ?? null;
  const profile =
    raw.profiles.find((p) => want !== null && p.alias.toLowerCase() === want) ??
    (raw.profiles.length === 1 ? raw.profiles[0] : undefined);
  const fw = raw.rules ? firewallFor(raw.rules, exe) : null;
  return {
    name: profile?.name || null,
    category: categoryOf(profile?.category),
    firewall: fw?.verdict ?? null,
    ...(fw ? { blockedBy: fw.blockedBy } : {}),
  };
}

/** Um aviso da janela "Jogar no Celular" (o que impede o celular agora, com o caminho no Windows). */
export interface PhoneNetworkIssue {
  code: 'public-network' | 'firewall-blocked' | 'firewall-ask';
  text: string;
}

const LABEL: Readonly<Record<NetworkCategory, string>> = {
  public: 'públicas',
  private: 'privadas',
  domain: 'de domínio',
};

/**
 * Avisos para a janela (vazio = nada no Windows impede o celular): rede PÚBLICA (o Windows bloqueia
 * conexões que chegam) e regras "Bloquear" do firewall para o Node no perfil em que a rede está (ou
 * vai estar, depois de trocar para Privada).
 */
export function phoneNetworkIssues(net: PhoneNetwork | null | undefined): PhoneNetworkIssue[] {
  if (!net || !net.category) return [];
  const out: PhoneNetworkIssue[] = [];
  const name = net.name ? `"${net.name}"` : 'deste computador';
  if (net.category === 'public') {
    out.push({
      code: 'public-network',
      text: `O Windows está tratando a rede ${name} como PÚBLICA e, assim, o celular não consegue entrar. Mude para Privada: Configurações › Rede e Internet › Wi-Fi › propriedades da rede › Tipo de perfil de rede › Rede privada.`,
    });
  }
  // o perfil que vai valer: o atual, ou o Privado depois da troca pedida acima
  const target: NetworkCategory = net.category === 'public' ? 'private' : net.category;
  const fw = net.firewall?.[target];
  if (fw === 'blocked') {
    const rule = net.blockedBy?.[target][0] ?? 'Node.js JavaScript Runtime';
    out.push({
      code: 'firewall-blocked',
      text: `O Firewall do Windows está BLOQUEANDO o Node.js em redes ${LABEL[target]}. Libere em Segurança do Windows › Firewall e proteção de rede › Configurações avançadas › Regras de Entrada: desabilite as regras "${rule}" marcadas com Bloquear; ao abrir esta janela de novo, o Windows pergunta — permita em redes privadas.`,
    });
  } else if (fw === 'none' && net.category === 'public') {
    out.push({
      code: 'firewall-ask',
      text: 'Depois de trocar a rede para Privada, feche e abra esta janela: o Windows pergunta sobre o Node.js — permita em redes privadas.',
    });
  }
  return out;
}

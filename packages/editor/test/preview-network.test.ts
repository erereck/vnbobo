// @vitest-environment node
/**
 * "Jogar no Celular" (E12): o que o WINDOWS deixa o celular alcançar (`src/preview/network.ts`, puro).
 * Regras do firewall no formato do registro (sintéticas, como as que o Windows cria para o Node na 1ª
 * vez que ele escuta) e a categoria da rede → avisos que a janela mostra JÁ (sem esperar os 20 s).
 */
import { describe, expect, it } from 'vitest';
import {
  assessNetwork,
  categoryOf,
  firewallFor,
  parseFirewallRule,
  phoneNetworkIssues,
  type PhoneNetwork,
} from '../src/preview/network.ts';

const NODE = 'C:\\Program Files\\nodejs\\node.exe';
const rule = (action: 'Allow' | 'Block', profile: string, protocol = 6, app = 'C:\\program files\\nodejs\\node.exe') =>
  `v2.10|Action=${action}|Active=TRUE|Dir=In|Protocol=${protocol}|${profile ? `Profile=${profile}|` : ''}App=${app}|Name=Node.js JavaScript Runtime|Desc=Node.js JavaScript Runtime|`;

describe('rede e firewall do Windows (Jogar no Celular)', () => {
  it('lê uma regra do registro', () => {
    expect(parseFirewallRule(rule('Block', 'Public'))).toEqual({
      action: 'block',
      active: true,
      inbound: true,
      profiles: ['public'],
      protocol: 6,
      app: 'C:\\program files\\nodejs\\node.exe',
      name: 'Node.js JavaScript Runtime',
    });
    expect(parseFirewallRule('v2.10|Action=Allow|Active=FALSE|Dir=Out|Name=@{x}')).toMatchObject({
      action: 'allow',
      active: false,
      inbound: false,
      profiles: 'all',
      name: null,
    });
    expect(parseFirewallRule('lixo')).toBeNull();
    expect(parseFirewallRule('v2.10|Dir=In')).toBeNull();
    expect(categoryOf('DomainAuthenticated')).toBe('domain');
    expect(categoryOf('Public')).toBe('public');
    expect(categoryOf(undefined)).toBeNull();
  });

  it('Bloquear vence Permitir; só TCP de entrada deste node.exe (maiúsculas e barras não importam)', () => {
    const { verdict, blockedBy } = firewallFor(
      [
        rule('Block', 'Public'),
        rule('Block', 'Public', 17),
        rule('Allow', 'Private'),
        rule('Block', 'Private', 17), // UDP: não conta
        rule('Block', 'Domain', 6, 'C:/Outro/node.exe'), // outro executável
        rule('Allow', ''), // sem perfil = todos
      ],
      NODE,
    );
    expect(verdict).toEqual({ public: 'blocked', private: 'allowed', domain: 'allowed' });
    expect(blockedBy.public).toEqual(['Node.js JavaScript Runtime']);
    expect(blockedBy.private).toEqual([]);
  });

  it('o adaptador do QR decide a categoria; registro ilegível = firewall desconhecido', () => {
    const net = assessNetwork(
      {
        profiles: [
          { alias: 'Ethernet', name: 'Escritório', category: 'DomainAuthenticated' },
          { alias: 'Wi-Fi', name: 'Casa', category: 'Public' },
        ],
        rules: [rule('Block', 'Public')],
      },
      'Wi-Fi',
      NODE,
    );
    expect(net).toMatchObject({ name: 'Casa', category: 'public', firewall: { public: 'blocked', private: 'none' } });
    expect(assessNetwork({ profiles: [], rules: null }, 'Wi-Fi', NODE)).toEqual({
      name: null,
      category: null,
      firewall: null,
    });
    // um adaptador só: é ele
    expect(
      assessNetwork({ profiles: [{ alias: 'Wi-Fi 2', name: 'X', category: 'Private' }], rules: [] }, null, NODE)
        .category,
    ).toBe('private');
  });

  it('avisos: rede PÚBLICA (o caso do PC do Erick), firewall bloqueando, e nada quando está tudo certo', () => {
    // o achado da verificação: Wi-Fi Pública + "Bloquear" para o Node no perfil Público
    const erick: PhoneNetwork = {
      name: 'Casa-Teste-2.4G',
      category: 'public',
      firewall: { public: 'blocked', private: 'none', domain: 'none' },
      blockedBy: { public: ['Node.js JavaScript Runtime'], private: [], domain: [] },
    };
    const issues = phoneNetworkIssues(erick);
    expect(issues.map((i) => i.code)).toEqual(['public-network', 'firewall-ask']);
    expect(issues[0]?.text).toContain('"Casa-Teste-2.4G"');
    expect(issues[0]?.text).toContain('Privada');
    // Privada, mas com "Bloquear" no perfil Privado
    const blocked = phoneNetworkIssues({
      name: 'Casa',
      category: 'private',
      firewall: { public: 'none', private: 'blocked', domain: 'none' },
      blockedBy: { public: [], private: ['node'], domain: [] },
    });
    expect(blocked.map((i) => i.code)).toEqual(['firewall-blocked']);
    expect(blocked[0]?.text).toContain('"node"');
    // tudo certo / desconhecido: sem aviso
    expect(
      phoneNetworkIssues({
        name: 'Casa',
        category: 'private',
        firewall: { public: 'blocked', private: 'allowed', domain: 'none' },
      }),
    ).toEqual([]);
    expect(phoneNetworkIssues({ name: null, category: null, firewall: null })).toEqual([]);
    expect(phoneNetworkIssues(undefined)).toEqual([]);
  });
});

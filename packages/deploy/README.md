# @vnbobo/deploy

Publicação com 1 clique (F7): `publish.json`, plano → confirmação → envio para GitHub Pages (git HTTP inteligente),
Cloudflare (Workers com estáticos), Vercel, pacote do itch.io e `.zip`; cofre de credenciais (DPAPI do Windows),
transporte com hosts fixos e redator. Node; `./limits` é puro (o editor importa no navegador); `./testing` traz as
hospedagens FALSAS em `127.0.0.1` e o canário do token.

Nenhum teste nem roteiro usa rede de verdade nem token de verdade (PLANO_F7, regra 2).

- Contrato (API, regras de segurança, donos, seção D1, pedidos e pendências): [`CONTRACT.md`](./CONTRACT.md)
- Desenho normativo: [`docs/F7_DESENHO.md`](../../docs/F7_DESENHO.md)
- Plano das tarefas da F7: [`docs/PLANO_F7.md`](../../docs/PLANO_F7.md)
- Visão geral: [`docs/ARQUITETURA.md`](../../docs/ARQUITETURA.md)

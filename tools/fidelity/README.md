# @vnbobo/fidelity

Checagem de sanidade dos jogos recriados (DECISOES #19): acha, sozinha, slides com objeto faltando ou
sobrando, posição/tamanho grosseiramente errados, animação ou transição trocada, texto cortado ou
transbordando e erro de console/asset faltando — comparando o XML original, o projeto importado e o que o
player EXECUTA no Edge. Pixels contra o render do PowerPoint só ordenam os suspeitos.

```bash
npm run vnbobo -- fidelity <projeto> [--chapter ep3] [--slides 1-40] [--build]
# relatório offline: local/fidelity/<projeto>/index.html (piores primeiro, filtros, lado a lado)
```

- Contrato, regras e números: [`CONTRACT.md`](./CONTRACT.md)
- Como verificar: [`docs/VERIFICACAO.md`](../../docs/VERIFICACAO.md)

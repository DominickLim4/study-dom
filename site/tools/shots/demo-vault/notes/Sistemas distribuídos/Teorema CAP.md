---
id: {{id:note:cap}}
created: {{d:-9}}
tags: [distribuídos]
marker: media
---
Num sistema distribuído, quando a rede **parte** (P), é preciso escolher entre responder com o que se tem (disponibilidade, A) e recusar até ter certeza (consistência, C). Sem partição, dá para ter as duas.

- **CP:** prefere recusar a responder errado. Ex.: um registro de configuração com consenso.
- **AP:** responde sempre e reconcilia depois. Ex.: carrinho de compras que aceita itens offline.

O PACELC completa: mesmo **sem** partição, há a troca entre latência e consistência.

```card
id: c-cap-particao
front: "Pelo teorema CAP, quando a escolha entre C e A é obrigatória?"
back: "Durante uma partição de rede. Sem partição, um sistema pode ser consistente e disponível ao mesmo tempo."
```

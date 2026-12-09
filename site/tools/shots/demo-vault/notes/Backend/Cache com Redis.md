---
id: {{id:note:redis}}
created: {{d:-28}}
tags: [redis, cache]
marker: media
---
Cache guarda o resultado de algo caro (uma consulta, uma chamada externa) perto de quem lê. A pergunta difícil nunca é “como guardar”, é **quando o valor deixa de valer**.

## Cache-aside

O padrão que mais uso: a aplicação tenta o cache; se não acha, busca na fonte e guarda com prazo de validade.

```python
import json

def perfil(usuario_id: int) -> dict:
    chave = f"perfil:{usuario_id}"
    guardado = redis.get(chave)
    if guardado is not None:
        return json.loads(guardado)
    dados = banco.buscar_perfil(usuario_id)
    redis.set(chave, json.dumps(dados), ex=300)  # vale 5 minutos
    return dados
```

Ao atualizar o perfil, apagar a chave (`redis.delete(chave)`) em vez de regravar: a próxima leitura busca o valor novo.

## Cuidados

- **TTL sempre.** Chave sem prazo vira dado velho para sempre.
- **Estouro de cache:** quando uma chave muito lida expira, mil requisições vão ao banco ao mesmo tempo. Uma trava curta (`SET chave:trava 1 NX EX 5`) deixa só uma reconstruir.
- Medir a taxa de acerto antes de comemorar: cache com 20% de acerto só adiciona latência.

Relacionado: [[Filas e mensageria]], [[HTTP e REST]].

```card
id: c-redis-cache-aside
front: "No padrão cache-aside, o que fazer com a chave quando o dado muda?"
back: "Apagar a chave. A próxima leitura não acha no cache, busca na fonte e guarda o valor novo."
```

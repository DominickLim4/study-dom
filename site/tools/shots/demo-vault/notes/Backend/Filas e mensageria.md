---
id: {{id:note:filas}}
created: {{d:-19}}
tags: [mensageria]
---
Uma fila separa quem produz trabalho de quem o executa. A API responde rápido (“recebido”) e um consumidor faz o trabalho pesado depois: enviar e-mail, gerar relatório, redimensionar imagem.

## Entrega

- **No máximo uma vez:** pode perder mensagem, nunca repete.
- **Pelo menos uma vez:** nunca perde, pode repetir. É o padrão da maioria das filas.
- **Exatamente uma vez:** na prática, “pelo menos uma vez” com um consumidor **idempotente**.

O consumidor guarda o id de cada mensagem já processada; se a mesma chegar de novo, confirma e ignora.

## Fila de mensagens mortas

Mensagem que falha N vezes vai para uma fila à parte (DLQ) para alguém olhar, em vez de travar a fila principal.

- [ ] Montar um exemplo com um produtor e dois consumidores @due({{d:4}})

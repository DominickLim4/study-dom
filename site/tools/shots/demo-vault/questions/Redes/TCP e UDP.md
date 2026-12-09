# TCP e UDP

```quiz
id: q-tcp-1
question: "Quantos segmentos tem o aperto de mão que abre uma conexão TCP?"
options: ["2", "3", "4"]
answer: 1
explanation: "SYN, SYN-ACK e ACK: o aperto de mão em três vias."
```

```quiz
id: q-tcp-2
question: "O UDP garante que os datagramas cheguem na ordem em que foram enviados."
options: [Certo, Errado]
answer: 1
explanation: "O UDP não ordena nem reenvia. Quem precisa disso faz na própria aplicação, ou usa TCP."
```

```quiz
id: q-tcp-3
question: "Quais destes protocolos usam UDP por padrão?"
options: [DNS, SSH, "HTTP/3 (QUIC)", SMTP]
answer: [0, 2]
explanation: "O DNS consulta por UDP (e passa para TCP em respostas grandes), e o QUIC roda sobre UDP. SSH e SMTP usam TCP."
```

```quiz
id: q-tcp-4
question: "Para que serve a janela de recepção do TCP?"
options: ["Dizer quanto o receptor ainda consegue receber, para o emissor não mandar demais", "Escolher a rota dos pacotes", "Cifrar os dados da conexão"]
answer: 0
explanation: "É o controle de fluxo: o emissor não passa do tamanho que a janela anuncia."
```

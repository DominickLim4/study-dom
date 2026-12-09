# HTTP

```quiz
id: q-http-1
question: "Qual código de status diz que o recurso foi criado?"
options: ["200 OK", "201 Created", "204 No Content", "301 Moved Permanently"]
answer: 1
explanation: "201 é a resposta de um POST que criou algo; o cabeçalho `Location` costuma dizer onde ele está."
```

```quiz
id: q-http-2
question: "Quais destes métodos são idempotentes?"
options: [GET, PUT, DELETE, POST]
answer: [0, 1, 2]
explanation: "Repetir um GET, um PUT ou um DELETE deixa o servidor no mesmo estado. Um POST pode criar um recurso novo a cada vez."
```

```quiz
id: q-http-3
question: "O cabeçalho `Cache-Control: no-store` deixa o navegador guardar a resposta, desde que ele a revalide antes de usar."
options: [Certo, Errado]
answer: 1
explanation: "Quem pede revalidação é o `no-cache`. O `no-store` proíbe guardar a resposta."
```

```quiz
id: q-http-4
question: "Um servidor responde `429`. O que isso quer dizer?"
options: ["O recurso não existe", "O cliente fez requisições demais em pouco tempo", "O servidor está fora do ar", "Falta autenticação"]
answer: 1
explanation: "429 Too Many Requests. O cabeçalho `Retry-After` pode dizer quanto esperar antes de tentar de novo."
```

```quiz
id: q-http-5
question: "No HTTP/1.1, toda requisição precisa do cabeçalho `Host`."
options: [Certo, Errado]
answer: 0
explanation: "É ele que permite vários sites no mesmo endereço IP."
```

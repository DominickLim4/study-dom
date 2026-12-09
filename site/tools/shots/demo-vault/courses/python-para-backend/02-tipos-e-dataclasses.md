---
type: lesson
id: {{id:lesson:python-para-backend/02-tipos-e-dataclasses}}
course: {{id:course:python-para-backend}}
title: "Tipos e dataclasses"
---
As anotações de tipo não mudam como o Python roda o código, mas dizem ao editor e ao verificador de tipos o que cada função espera e devolve.

## Uma classe só de dados

```python
from dataclasses import dataclass

@dataclass
class Pedido:
    id: int
    cliente: str
    total: float = 0.0
```

O `@dataclass` escreve o `__init__`, o `__repr__` e a comparação por valor a partir dos campos anotados.

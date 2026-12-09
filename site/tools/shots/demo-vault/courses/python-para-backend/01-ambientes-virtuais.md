---
type: lesson
id: {{id:lesson:python-para-backend/01-ambientes-virtuais}}
course: {{id:course:python-para-backend}}
title: "Ambientes virtuais e dependências"
---
Cada projeto precisa das suas versões de bibliotecas. Um **ambiente virtual** é uma pasta com um Python e os pacotes só daquele projeto, sem misturar com os de outros.

## Criar e usar

`python -m venv .venv` cria o ambiente. Depois de ativá-lo, o `pip install` instala ali dentro, e o `python` do terminal passa a ser o do projeto.

## Anotar o que o projeto usa

`pip freeze > requirements.txt` grava as versões instaladas. Em outra máquina, `pip install -r requirements.txt` refaz o mesmo ambiente.

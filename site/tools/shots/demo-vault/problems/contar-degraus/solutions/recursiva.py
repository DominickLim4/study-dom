def contarDegraus(n):
    # cada degrau vem do anterior (1 passo) ou do retrasado (2 passos)
    if n <= 2:
        return n
    return contarDegraus(n - 1) + contarDegraus(n - 2)

def somaDeDois(nums, alvo):
    vistos = {}  # valor -> primeiro índice em que apareceu
    for j, valor in enumerate(nums):
        falta = alvo - valor
        if falta in vistos:
            return [vistos[falta], j]
        if valor not in vistos:
            vistos[valor] = j
    return []

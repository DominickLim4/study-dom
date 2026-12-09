def buscaBinaria(nums, alvo):
    inicio, fim = 0, len(nums) - 1
    while inicio <= fim:
        meio = (inicio + fim) // 2
        if nums[meio] == alvo:
            return meio
        if nums[meio] < alvo:
            inicio = meio + 1
        else:
            fim = meio - 1
    return -1

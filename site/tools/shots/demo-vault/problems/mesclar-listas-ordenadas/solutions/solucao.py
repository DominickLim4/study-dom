def mesclar(a, b):
    i = j = 0
    saida = []
    while i < len(a) and j < len(b):
        if a[i] <= b[j]:
            saida.append(a[i])
            i += 1
        else:
            saida.append(b[j])
            j += 1
    saida.extend(a[i:])
    saida.extend(b[j:])
    return saida

from collections import Counter


def saoAnagramas(a, b):
    return len(a) == len(b) and Counter(a) == Counter(b)

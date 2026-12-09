def parentesesValidos(s):
    par = {')': '(', ']': '[', '}': '{'}
    pilha = []
    for c in s:
        if c in par:
            if not pilha or pilha.pop() != par[c]:
                return False
        else:
            pilha.append(c)
    return not pilha

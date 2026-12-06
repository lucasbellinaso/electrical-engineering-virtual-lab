% Erro proposital com error() no script, com mensagem formatada
a = 1;
b = a + 1;
c = [b a];
d = c(1) * 2;
e = 'texto';
f = e;
error('Parei em %s com valor %d', e, d);
g = 3;

% Mascaras logicas: leitura, atribuicao condicional e contagem
v = [3 -1 4 -1 5 9 -2 6];
pos = v > 0;
neg = ~pos;
p = v(pos);
q = v(v < 0);
v(v < 0) = 0;
cnt = nnz(pos);
M = [1 2; 3 4];
m = M >= 2;
r = M(m);
t = any(v == 4) && all(v >= 0);

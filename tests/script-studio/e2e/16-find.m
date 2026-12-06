% Funcao find com um e dois argumentos de saida
x = [0 3 0 7 -2 0 5];
idx = find(x);
idx2 = find(x > 2);
first = find(x, 1);
[r, c] = find([0 1; 1 0]);
n = numel(idx);

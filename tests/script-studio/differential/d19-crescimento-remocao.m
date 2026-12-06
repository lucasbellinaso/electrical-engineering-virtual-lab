% Remocao de linhas e colunas, remocao por indice e crescimento por atribuicao
A = [1 2 3; 4 5 6];
A(:, 2) = [];
B = A;
B(1, :) = [];
v = 1:6;
v([2 4]) = [];
w = [1 2 3];
w(5) = 9;
M = eye(2);
M(3, 3) = 7;

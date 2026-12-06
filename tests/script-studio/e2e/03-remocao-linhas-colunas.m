% Remocao de linhas e colunas com []
A = reshape(1:12, 3, 4);
A(2, :) = [];
A(:, [1 3]) = [];
x = A(:)';
w = 1:6;
w([2 4]) = [];

% Semantica de valor: alterar uma copia nunca altera o original
A = [1 2; 3 4];
B = A;
B(1) = 0;
D = mudaCopia(A);
E = A(:)';

function X = mudaCopia(X)
  X(2, 2) = -1;
end

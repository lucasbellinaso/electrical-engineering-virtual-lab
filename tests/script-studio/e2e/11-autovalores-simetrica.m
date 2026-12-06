% Autovalores de matrizes simetricas
A = [2 1 0; 1 2 1; 0 1 2];
lam = eig(A);
B = [4 1; 1 3];
lamB = eig(B);
dB = det(B);

% Inversa, determinante e traco de uma matriz simetrica
A = [2 -1 0; -1 2 -1; 0 -1 2];
Ai = inv(A);
d = det(A);
Bd = round(Ai * 4);
tr = trace(A);

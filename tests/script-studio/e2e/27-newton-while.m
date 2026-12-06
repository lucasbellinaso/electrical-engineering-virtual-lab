% Metodo de Newton para raiz quadrada de 2 com while
x = 2;
k = 0;
while abs(x * x - 2) > 1e-14
  x = x - (x * x - 2) / (2 * x);
  k = k + 1;
end

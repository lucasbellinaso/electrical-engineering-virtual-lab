% Laco for percorrendo as colunas de uma matriz
M = [1 2 3; 4 5 6];
S = zeros(1, 3);
j = 0;
for col = M
  j = j + 1;
  S(j) = sum(col);
end

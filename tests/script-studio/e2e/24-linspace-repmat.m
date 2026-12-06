% Vetores de espacamento linear, repeticao e tamanhos
x = linspace(0, 1, 5);
M = repmat([1 2], 2, 2);
C = [x; x .^ 2];
s = size(C);
n = numel(M);
e = isempty([]);
L = length(C);

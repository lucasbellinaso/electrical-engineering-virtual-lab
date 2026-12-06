% Indexacao, crescimento automatico e end
A = zeros(2, 2);
A(3, 4) = 7;
v = [];
for k = 1:5
  v(end + 1) = k * k;
end
B = reshape(1:6, 2, 3);
C = B(:, end);
D = B(2, :);
E = B(end, end - 1);
F = B(logical([1 0]), [1 3]);

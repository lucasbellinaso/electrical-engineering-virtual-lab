% Sistema linear com A\b e b/A
A = [4 1 0; 1 3 1; 0 1 2];
b = [1; 2; 3];
x = A \ b;
y = b' / A;
ok = all(abs(A * x - b) < 1e-10);

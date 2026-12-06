% Mascaras logicas, indexacao e atribuicao por mascara
x = -3:3;
y = x .^ 2;
mask = (y > 2) & (x ~= 0);
z = y;
z(~mask) = 0;
w = x(mask);
cnt = sum(mask);
any_big = any(y > 8);
all_pos = all(x > -10);

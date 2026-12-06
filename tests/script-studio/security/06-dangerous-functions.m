% expect: ok
x = eval_(3);
h = @eval_;
y = h(4);
function r = eval_(a)
  constructor = a * 2;
  r = constructor + 1;
end

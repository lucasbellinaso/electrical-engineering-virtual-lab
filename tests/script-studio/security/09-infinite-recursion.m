% expect: error:recursionTooDeep
x = f(1);
function y = f(a)
  y = f(a + 1);
end

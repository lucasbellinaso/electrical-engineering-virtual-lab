% expect: error:recursionTooDeep
x = ping(1);
function y = ping(a)
  y = pong(a);
end
function y = pong(a)
  y = ping(a);
end

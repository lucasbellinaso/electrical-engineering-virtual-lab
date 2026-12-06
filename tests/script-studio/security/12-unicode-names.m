% expect: ok
α = 1;
Δt = 2;
ω0 = α + Δt;
z = φ(ω0);
function y = φ(x)
  y = x;
end

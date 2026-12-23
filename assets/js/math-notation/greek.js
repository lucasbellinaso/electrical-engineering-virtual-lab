// Letras gregas: dados puros, usados pela paleta e pela sugestão do EEVL Scripts e pelos caracteres especiais do Lecture.
// Sem as maiúsculas iguais às latinas nem o ómicron.
// [nome LaTeX, apelido em português (ASCII), minúscula, maiúscula]
export const GREEK = [
  ['alpha', 'alfa', 'α'], ['beta', 'beta', 'β'], ['gamma', 'gama', 'γ', 'Γ'], ['delta', 'delta', 'δ', 'Δ'],
  ['epsilon', 'epsilon', 'ε'], ['zeta', 'zeta', 'ζ'], ['eta', 'eta', 'η'], ['theta', 'teta', 'θ', 'Θ'],
  ['iota', 'iota', 'ι'], ['kappa', 'capa', 'κ'], ['lambda', 'lambda', 'λ', 'Λ'], ['mu', 'mi', 'μ'],
  ['nu', 'ni', 'ν'], ['xi', 'csi', 'ξ', 'Ξ'], ['pi', 'pi', 'π', 'Π'], ['rho', 'ro', 'ρ'],
  ['sigma', 'sigma', 'σ', 'Σ'], ['tau', 'tau', 'τ'], ['upsilon', 'ipsilon', 'υ'], ['phi', 'fi', 'φ', 'Φ'],
  ['chi', 'qui', 'χ'], ['psi', 'psi', 'ψ', 'Ψ'], ['omega', 'omega', 'ω', 'Ω'],
];
export const cap = (s) => s[0].toUpperCase() + s.slice(1);
export const GREEK_ENTRIES = [];
for (const [latex, pt, lower, upper] of GREEK) {
  GREEK_ENTRIES.push({ ch: lower, key: latex, names: [latex, pt], upper: false });
}
for (const [latex, pt, , upper] of GREEK) {
  if (upper) GREEK_ENTRIES.push({ ch: upper, key: latex, names: [cap(latex), cap(pt)], upper: true });
}

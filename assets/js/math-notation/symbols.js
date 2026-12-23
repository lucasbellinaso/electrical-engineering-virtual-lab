// Caracteres especiais para texto: letras gregas, operadores e símbolos de engenharia. Só dados: cada item é
// { ch, names: [pt-BR, en, es] }. As letras vêm do mesmo catálogo do EEVL Scripts.
import { cap, GREEK } from './greek.js';

const GREEK_NAMES = {
  alpha: ['alfa', 'alpha', 'alfa'], beta: ['beta', 'beta', 'beta'], gamma: ['gama', 'gamma', 'gamma'], delta: ['delta', 'delta', 'delta'],
  epsilon: ['épsilon', 'epsilon', 'épsilon'], zeta: ['zeta', 'zeta', 'zeta'], eta: ['eta', 'eta', 'eta'], theta: ['teta', 'theta', 'theta'],
  iota: ['iota', 'iota', 'iota'], kappa: ['capa', 'kappa', 'kappa'], lambda: ['lambda', 'lambda', 'lambda'], mu: ['mi', 'mu', 'my'],
  nu: ['ni', 'nu', 'ny'], xi: ['csi', 'xi', 'xi'], pi: ['pi', 'pi', 'pi'], rho: ['rô', 'rho', 'rho'], sigma: ['sigma', 'sigma', 'sigma'],
  tau: ['tau', 'tau', 'tau'], upsilon: ['ípsilon', 'upsilon', 'ípsilon'], phi: ['fi', 'phi', 'phi'], chi: ['qui', 'chi', 'chi'],
  psi: ['psi', 'psi', 'psi'], omega: ['ômega', 'omega', 'omega'],
};
const group = (id, items) => Object.freeze({ id, items: Object.freeze(items.map(([ch, ...names]) => Object.freeze({ ch, names: Object.freeze(names) }))) });

export const SYMBOL_LANGUAGES = Object.freeze(['pt-BR', 'en', 'es']);
export const SYMBOL_GROUPS = Object.freeze([
  group('lower', GREEK.map(([key, , lower]) => [lower, ...GREEK_NAMES[key]])),
  group('upper', GREEK.filter(([, , , upper]) => upper).map(([key, , , upper]) => [upper, ...GREEK_NAMES[key].map(cap)])),
  group('operators', [
    ['±', 'mais ou menos', 'plus or minus', 'más o menos'], ['∓', 'menos ou mais', 'minus or plus', 'menos o más'],
    ['×', 'vezes', 'times', 'por'], ['÷', 'dividido por', 'divided by', 'dividido por'], ['·', 'ponto de produto', 'dot product', 'punto de producto'],
    ['√', 'raiz quadrada', 'square root', 'raíz cuadrada'], ['∞', 'infinito', 'infinity', 'infinito'], ['∂', 'derivada parcial', 'partial derivative', 'derivada parcial'],
    ['∇', 'nabla', 'nabla', 'nabla'], ['∫', 'integral', 'integral', 'integral'], ['∮', 'integral de linha fechada', 'contour integral', 'integral de contorno'],
    ['∑', 'somatório', 'summation', 'sumatorio'], ['∏', 'produtório', 'product', 'productorio'], ['∗', 'convolução', 'convolution', 'convolución'],
    ['⊕', 'soma direta, ou exclusivo', 'direct sum, exclusive or', 'suma directa, o exclusivo'], ['⊗', 'produto tensorial', 'tensor product', 'producto tensorial'],
  ]),
  group('relations', [
    ['≈', 'aproximadamente igual', 'approximately equal', 'aproximadamente igual'], ['≠', 'diferente de', 'not equal', 'distinto de'],
    ['≤', 'menor ou igual', 'less than or equal', 'menor o igual'], ['≥', 'maior ou igual', 'greater than or equal', 'mayor o igual'],
    ['≪', 'muito menor', 'much less than', 'mucho menor'], ['≫', 'muito maior', 'much greater than', 'mucho mayor'],
    ['≡', 'idêntico a', 'identical to', 'idéntico a'], ['≜', 'definido como', 'defined as', 'definido como'], ['∝', 'proporcional a', 'proportional to', 'proporcional a'],
    ['∥', 'paralelo a', 'parallel to', 'paralelo a'], ['⊥', 'perpendicular a', 'perpendicular to', 'perpendicular a'],
  ]),
  group('arrows', [
    ['→', 'seta para a direita', 'right arrow', 'flecha a la derecha'], ['←', 'seta para a esquerda', 'left arrow', 'flecha a la izquierda'],
    ['↑', 'seta para cima', 'up arrow', 'flecha hacia arriba'], ['↓', 'seta para baixo', 'down arrow', 'flecha hacia abajo'],
    ['↔', 'seta dupla', 'left right arrow', 'flecha doble'], ['⇒', 'implica', 'implies', 'implica'], ['⇐', 'é implicado por', 'is implied by', 'es implicado por'],
    ['⇔', 'se e somente se', 'if and only if', 'si y solo si'], ['↦', 'é levado em', 'maps to', 'se aplica en'],
  ]),
  group('sets', [
    ['∈', 'pertence a', 'element of', 'pertenece a'], ['∉', 'não pertence a', 'not an element of', 'no pertenece a'], ['⊂', 'contido em', 'subset of', 'contenido en'],
    ['⊆', 'contido em ou igual', 'subset of or equal', 'contenido en o igual'], ['∪', 'união', 'union', 'unión'], ['∩', 'interseção', 'intersection', 'intersección'],
    ['∅', 'conjunto vazio', 'empty set', 'conjunto vacío'], ['∀', 'para todo', 'for all', 'para todo'], ['∃', 'existe', 'there exists', 'existe'],
    ['∧', 'e lógico', 'logical and', 'y lógico'], ['∨', 'ou lógico', 'logical or', 'o lógico'], ['¬', 'negação', 'negation', 'negación'], ['∴', 'portanto', 'therefore', 'por lo tanto'],
    ['ℕ', 'números naturais', 'natural numbers', 'números naturales'], ['ℤ', 'números inteiros', 'integers', 'números enteros'],
    ['ℝ', 'números reais', 'real numbers', 'números reales'], ['ℂ', 'números complexos', 'complex numbers', 'números complejos'],
  ]),
  group('engineering', [
    ['µ', 'micro', 'micro', 'micro'], ['Ω', 'ohm', 'ohm', 'ohmio'], ['℧', 'mho, siemens', 'mho, siemens', 'mho, siemens'], ['°', 'grau', 'degree', 'grado'],
    ['′', 'minuto, linha', 'prime, minute', 'minuto, prima'], ['″', 'segundo, duas linhas', 'double prime, second', 'segundo, doble prima'], ['‰', 'por mil', 'per mille', 'por mil'],
    ['∠', 'ângulo, fase', 'angle, phase', 'ángulo, fase'], ['∡', 'ângulo medido', 'measured angle', 'ángulo medido'], ['∿', 'onda senoidal', 'sine wave', 'onda sinusoidal'], ['⏚', 'terra', 'earth ground', 'tierra'],
    ['ℒ', 'transformada de Laplace', 'Laplace transform', 'transformada de Laplace'], ['ℱ', 'transformada de Fourier', 'Fourier transform', 'transformada de Fourier'],
    ['𝒵', 'transformada Z', 'Z transform', 'transformada Z'], ['ℜ', 'parte real', 'real part', 'parte real'], ['ℑ', 'parte imaginária', 'imaginary part', 'parte imaginaria'],
    ['ℓ', 'comprimento', 'length', 'longitud'], ['ℏ', 'constante de Planck reduzida', 'reduced Planck constant', 'constante de Planck reducida'],
  ]),
]);

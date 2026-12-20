// Tradução automática (inglês), NÃO revisada por pessoa, das descrições do Function Registry (`doc`) e dos textos das
// formas de uso de help-forms.js. Mapas por nome de função: o registro e o código das formas não são duplicados.
// `FORMS[nome]` é a lista de textos na mesma ordem de `HELP_FORMS[nome].forms`; o teste tests/script-help-i18n.test.mjs
// confere nomes, quantidades e que nomes de função e código citados no texto não mudam.

export const DOCS = {
 "simulate": "Simulates a .evlm model from the open folder: r = simulate('modelo.evlm', 'Kp', 10) gives r.t, r.signals, r.time, r.checks, r.passed, r.params and r.info, with every recorded sample.",
 "validate": "Checks a .evlm model from the open folder with the given values, without simulating: [ok, problemas] = validate('modelo.evlm', 'Kp', 2000).",
 "component": "Descriptor of a model for a model parameter of the .evlm: Q = component('mosfet', 'Ron', 0.05) (catalog), component('#carga_rl') (submodel of the file itself) or component('cargas/rl.evlm', 'R', 2) (file in the folder), with 'pins', structure to connect ports with different names; goes in simulate('m.evlm', 'SwitchModel', Q).",
 "ismodel": "True if the value is a model descriptor, as component(...) builds it.",
 "struct": "1×1 structure with named fields: struct('a', 1, 'b', 'texto'); struct() has no fields.",
 "cell": "Cell with [] in each position: cell(n) is n×n, cell(m, n) is m×n. Store a value with c{k} = value.",
 "iscell": "True if the value is a cell.",
 "iscellstr": "True if the value is a cell in which every position is text.",
 "num2cell": "Each element of a matrix in one position of a cell of the same shape.",
 "cell2mat": "Joins the contents of a cell into a matrix: each row side by side, then one above the other.",
 "readtable": "Reads a table from a delimited text file in the open folder: the first line gives the names, and each variable's type comes from its fields (numbers, true/false or text). Options: 'Delimiter', 'DecimalSeparator', 'ReadVariableNames', 'VariableNamingRule', 'TreatAsMissing'.",
 "writetable": "Writes a table to a delimited text file in the open folder, with the names on the first line and numbers that read back unchanged. Options: 'Delimiter', 'DecimalSeparator', 'WriteVariableNames'. Structs, complex values and cells that are not text are rejected.",
 "table2struct": "One record per row, in a 1×N struct array: table2struct(T). With 'ToScalar', true, a 1×1 struct with each whole variable in a field.",
 "struct2table": "One row per record of a struct array, with the field names. In a 1×1 struct each field is already a variable; use 'AsArray', true to treat it as one record.",
 "combinations": "All combinations of the factors, one per row, with the last factor varying fastest. Each factor is a vector, a cell, a struct array or a table; the names come from the variables. An empty factor gives zero rows.",
 "sortrows": "Sorts the rows of a table or matrix, stably. sortrows(T, 'Perda_W'), sortrows(T, {'a','b'}, {'ascend','descend'}), sortrows(A, -2) (column 2 descending). [B, i] = sortrows(...) also returns the order. NaN goes last with 'ascend'.",
 "head": "The first k rows (8 if omitted) of a table, matrix or cell.",
 "tail": "The last k rows (8 if omitted) of a table, matrix or cell.",
 "summary": "Summary of each variable of a table: size, type, minimum, median, maximum and missing values (NaN) of numbers, true/false counts of logicals and empty texts. With no output it prints; with an output it returns a struct with one field per variable.",
 "groupsummary": "Summary by group: groupsummary(T, 'Carga', 'mean', 'Perda_W') gives one row per value of Carga, in ascending order, with GroupCount and mean_Perda_W. Methods: mean, sum, min, max, range, median, std, var, nnz, nummissing (NaN values are ignored). A missing key value forms a group at the end ('IncludeMissingGroups', false removes it).",
 "join": "Adds to table A the variables of B by key: join(A, B) uses the variables with the same name; 'Keys', 'LeftKeys' and 'RightKeys' choose. Keeps the order of A; each key of A must exist in B, and the keys of B do not repeat.",
 "rmmissing": "Removes the rows with any missing value (NaN, or '' in a cell of texts); in a vector, the elements. 'MinNumMissing', n removes only those with at least n; 'DataVariables' chooses the variables of a table. [Y, tf] = rmmissing(X) gives the removed rows.",
 "fillmissing": "Fills the missing values column by column: 'constant' v, 'previous', 'next', 'nearest' or 'linear' (by position or by 'SamplePoints'). 'EndValues' decides the ends: 'extrap' (default), 'none', 'previous', 'next' or a number. [Y, tf] = fillmissing(...) gives where it filled.",
 "timetable": "Table with time (in seconds) as the first variable, Time: timetable(t, x, y), timetable(x, 'SampleRate', fs), timetable(x, 'TimeStep', dt, 'StartTime', t0) or timetable(x, 'RowTimes', t). Use it with retime and synchronize.",
 "table2timetable": "Timetable from a table: the first variable becomes the time, or the variable (or vector) given by 'RowTimes'.",
 "timetable2table": "Ordinary table from a timetable, with the time as the first variable.",
 "istimetable": "True if the value is a timetable.",
 "retime": "Takes a timetable to another time basis: retime(TT, t, 'linear') or retime(TT, 'regular', 'previous', 'TimeStep', dt). Methods: fillwithmissing (default), fillwithconstant, previous (zero-order hold), next, nearest, linear, and mean, sum, min, max, count per interval. Outside the data it gives NaN ('EndValues', 'extrap' or a number change that); repeated times are an error ('RepeatedTimes': first, last, mean or step, which treats the instant as a step).",
 "synchronize": "Joins timetables on a common time basis: synchronize(TT1, TT2) on the union of the times, without interpolating (NaN where there is no sample); synchronize(TT1, TT2, 'union', 'linear'), 'intersection', 'first', 'last', a vector or 'regular' with 'TimeStep'. Same policies as retime. Repeated names get _1, _2.",
 "table": "Groups variables of equal height. Use table(L,C) or table(L,C,'VariableNames',{'x','y'}). Inspect T.Properties.VariableNames and filter with T(T.x>0,:).",
 "height": "Number of rows.",
 "width": "Number of table variables or matrix columns.",
 "istable": "True for tables.",
 "isstruct": "True if the value is a structure (or a structure array).",
 "isfield": "True if the structure has the field with that name; false if the value is not a structure.",
 "pow2db": "Power in decibels: 10·log10(y), element by element (for magnitudes use mag2db). 0 gives -Inf; a negative value is an error.",
 "db2pow": "Power from decibels: 10^(ydb/10), element by element.",
 "sinc": "Normalized sinc sin(πx)/(πx), with sinc(0) = 1, element by element.",
 "rectpuls": "Rectangular pulse of width w (default 1) centred at 0: 1 for -w/2 ≤ t < w/2 and 0 outside.",
 "tripuls": "Triangular pulse of width w (default 1) and skew s in [-1, 1] (default 0): peak 1 at t = s·w/2 and zero outside (-w/2, w/2).",
 "square": "Square wave of period 2π and amplitude 1: +1 during duty % of the period (default 50) and -1 for the rest.",
 "sawtooth": "Sawtooth of period 2π: rises from -1 to 1 over the fraction width of the period (default 1) and returns to -1 over the rest; width = 0.5 gives the triangle wave.",
 "chirp": "Swept-frequency cosine going from f0 at t = 0 to f1 at t = t1: chirp(t, f0, t1, f1, method, phi), with method 'linear' (default), 'quadratic' or 'logarithmic' and initial phase phi in degrees. Defaults f0 = 0, t1 = 1, f1 = 100.",
 "upsample": "Increases the rate by an integer factor n by inserting n-1 zeros between samples; upsample(x, n, phase) shifts the samples. Matrix: per column.",
 "downsample": "Reduces the rate by an integer factor n keeping one sample in n: x(phase+1:n:end). Matrix: per column. Does not filter first (use filter to avoid aliasing).",
 "hilbert": "Analytic signal x + j·H{x} by the FFT (per column): the imaginary part is the Hilbert transform; abs gives the envelope and angle the instantaneous phase. hilbert(x, n) uses n points.",
 "periodogram": "One-sided power spectral density: [pxx, f] = periodogram(x, window, nfft, fs). Rectangular window by default (or a vector the size of x), nfft defaults to max(256, 2^nextpow2(N)); without fs, f is in rad/sample. Use [] to keep a default.",
 "pwelch": "Power spectral density by Welch's method (average of windowed, overlapping periodograms): [pxx, f] = pwelch(x, window, noverlap, nfft, fs). Default: 8 segments with a Hamming window and 50 % overlap.",
 "bandpower": "Average power mean(|x|²) of a signal (per column for matrices).",
 "qfunc": "Q-function of the standard normal: Q(x) = ½·erfc(x/√2), probability that a standard normal exceeds x.",
 "qfuncinv": "Inverse of the Q-function: x such that Q(x) = y, for y in [0, 1] (NaN outside).",
 "d2d": "d2d(sys, Ts[, method[, Wc]]): changes the sample time through d2c and c2d with the same method. Methods 'zoh' (default), 'tustin', 'bilinear' (Tustin alias), 'prewarp' (Wc below Nyquist at both sample times), 'matched' (SISO) and 'euler' (for teaching).",
 "c2dm": "[numd, dend] = c2dm(num, den, Ts[, method[, Wc]]) or [Ad, Bd, Cd, Dd] = c2dm(A, B, C, D, Ts[, method[, Wc]]): same calculation as c2d, returning coefficients (rows) or matrices. Methods 'zoh' (default), 'tustin', 'bilinear' (Tustin alias), 'prewarp' (requires Wc in rad/s), 'matched' (SISO), 'euler' (forward, for teaching) and 'impulse' (strictly proper systems). Finite positive Ts; no improper systems.",
 "zeros": "Matrix of zeros: zeros(n), zeros(m,n) or zeros([m n]).",
 "ones": "Matrix of ones: ones(n), ones(m,n) or ones([m n]).",
 "eye": "Identity matrix: eye(n), eye(m,n) or eye([m n]).",
 "size": "Size: size(A) gives [rows columns]; size(A,k) gives one dimension; [r,c] = size(A).",
 "numel": "Number of elements.",
 "length": "Largest dimension (0 if empty).",
 "isempty": "True if the value has no elements.",
 "linspace": "n evenly spaced points from a to b (n = 100 by default).",
 "repmat": "Repeats the matrix: repmat(A, m, n) or repmat(A, [m n]).",
 "abs": "Absolute value (magnitude, if complex). Always real.",
 "sqrt": "Square root. A negative real is an error (use complexsqrt); a complex input gives a complex result.",
 "complexsqrt": "Square root with an always-complex result.",
 "exp": "Element-wise exponential; exp(-T*s), with s = tf('s'), is the pure delay of T seconds.",
 "log": "Natural logarithm. A negative real is an error (use complexlog); log(0) = -Inf.",
 "complexlog": "Natural logarithm with an always-complex result.",
 "power": "Element-wise power (a.^b). A negative base with a non-integer exponent is an error (use complexpower).",
 "complexpower": "Element-wise power with an always-complex result.",
 "sin": "Sine (radians).",
 "cos": "Cosine (radians).",
 "real": "Real part.",
 "imag": "Imaginary part.",
 "conj": "Complex conjugate.",
 "angle": "Argument in radians, in (-π, π].",
 "round": "Rounds to the nearest integer; halves move away from zero.",
 "mod": "Remainder after division with the sign of the divisor; mod(x, 0) = x.",
 "sum": "Sum along columns (or along dim).",
 "prod": "Product along columns (or along dim).",
 "mean": "Mean along columns (or along dim); mean([]) = NaN.",
 "max": "Maximum: max(A), [m,i] = max(A), max(A,[],dim) and max(A,B) with broadcasting. NaN is ignored.",
 "min": "Minimum: min(A), [m,i] = min(A), min(A,[],dim) and min(A,B) with broadcasting. NaN is ignored.",
 "tan": "Tangent (radians).",
 "asin": "Inverse sine. A real with |x| > 1 is an error (use complexasin); a complex input gives a complex result.",
 "acos": "Inverse cosine. A real with |x| > 1 is an error (use complexacos); a complex input gives a complex result.",
 "atan": "Inverse tangent, in (-π/2, π/2).",
 "atan2": "Four-quadrant inverse tangent atan2(Y, X), in [-π, π], with broadcasting. Real only.",
 "sinh": "Hyperbolic sine.",
 "cosh": "Hyperbolic cosine.",
 "tanh": "Hyperbolic tangent.",
 "asinh": "Inverse hyperbolic sine.",
 "acosh": "Inverse hyperbolic cosine. A real less than 1 is an error (use complexacosh).",
 "atanh": "Inverse hyperbolic tangent. A real with |x| > 1 is an error (use complexatanh); atanh(1) = Inf.",
 "log10": "Common (base 10) logarithm. A negative real is an error (use complexlog10); log10(0) = -Inf.",
 "log2": "Base-2 logarithm. A negative real is an error (use complexlog2). [f,e] = log2(x) gives x = f·2^e with |f| in [0.5, 1).",
 "complexasin": "Inverse sine with an always-complex result (asin of 2 gives 1.5708 - 1.3170i).",
 "complexacos": "Inverse cosine with an always-complex result.",
 "complexacosh": "Inverse hyperbolic cosine with an always-complex result.",
 "complexatanh": "Inverse hyperbolic tangent with an always-complex result.",
 "complexlog10": "Common (base 10) logarithm with an always-complex result.",
 "complexlog2": "Base-2 logarithm with an always-complex result.",
 "floor": "Rounds toward -Inf (complex: real and imaginary parts separately).",
 "ceil": "Rounds toward +Inf (complex: real and imaginary parts separately).",
 "fix": "Rounds toward zero (complex: real and imaginary parts separately).",
 "sign": "Sign: -1, 0 or 1; for complex, z./abs(z) (0 at 0).",
 "idivide": "Integer division of integers: idivide(a, b, opt), opt = 'fix' (default, toward zero), 'floor', 'ceil' or 'round' (halves move away from zero), with broadcasting. a and b must be integers; b = 0 is an error.",
 "rem": "Remainder after division with the sign of the dividend; rem(x, 0) = NaN. Compare mod (sign of the divisor).",
 "hypot": "Hypotenuse sqrt(a^2 + b^2) without intermediate overflow; complex inputs enter through their magnitude. Always real.",
 "nthroot": "Real n-th root. A negative x requires an odd integer n (nthroot(-8, 3) = -2); otherwise it is an error.",
 "horzcat": "Horizontal concatenation, equivalent to [A, B, ...].",
 "vertcat": "Vertical concatenation, equivalent to [A; B; ...].",
 "cat": "cat(dim, A, B, ...): dim = 1 is vertical, dim = 2 is horizontal. dim > 2 is not supported (2-D only).",
 "fliplr": "Reverses the order of the columns (left-right mirror).",
 "flipud": "Reverses the order of the rows (up-down mirror).",
 "circshift": "Circular shift: circshift(A, k) (first non-singleton dimension), circshift(A, k, dim) or circshift(A, [kr kc]).",
 "tril": "Lower triangular part: tril(A) or tril(A, k) (k > 0 includes diagonals above the main one).",
 "triu": "Upper triangular part: triu(A) or triu(A, k) (k < 0 includes diagonals below the main one).",
 "find": "Indices of nonzero elements: find(X), find(X, n), find(X, n, 'last'), [r, c] = find(X), [r, c, v] = find(X).",
 "any": "True if any element is nonzero (per column or along dim); any([]) is false.",
 "all": "True if all elements are nonzero (per column or along dim); all([]) is true.",
 "nnz": "Number of nonzero elements.",
 "sort": "Sorts (stable): sort(A), sort(A, dim), sort(A, 'descend'), [B, I] = sort(A). NaN goes last (first in descend).",
 "unique": "Values without repetition, sorted: C = unique(A), [C, ia, ic] = unique(A) with C = A(ia) and A(:) = C(ic); options 'first' (default), 'last', 'stable'. Each NaN is distinct. No 'rows'.",
 "cumsum": "Cumulative sum along columns (or along dim).",
 "cumprod": "Cumulative product along columns (or along dim).",
 "dot": "Dot product (conjugates the first argument): dot(A, B) or dot(A, B, dim).",
 "cross": "Cross product of 3-element vectors (or 3×N / N×3 along the dimension of size 3).",
 "isscalar": "True if the value has exactly one element (1×1).",
 "isvector": "True for 1×N row vectors or N×1 column vectors (N ≥ 0).",
 "isrow": "True for a row vector (1×N).",
 "iscolumn": "True for a column vector (N×1).",
 "ismatrix": "True for any 2-D value (all values in this version).",
 "islogical": "True if the value is logical.",
 "ischar": "True if the value is text (char).",
 "isnumeric": "True if the value is numeric (double, real or complex); logical and text are not.",
 "isfloat": "True if the value is floating point (double).",
 "isreal": "True if the value is not stored as complex (a complex with zero imaginary part stays complex).",
 "logical": "Converts numbers to logical: nonzero becomes true. NaN is an error.",
 "complex": "Builds a complex value from the real and imaginary parts; the result is always complex.",
 "isnan": "Element-wise: true where there is NaN (in any part, if complex).",
 "isinf": "Element-wise: true where there is Inf or -Inf (in any part, if complex).",
 "isfinite": "Element-wise: true where the value is finite (NaN and Inf give false).",
 "isequal": "True if all arguments have the same size and equal values (any numeric class, text or logical; structures with the same fields, in any order); NaN ≠ NaN.",
 "ismember": "flag = ismember(A, S): true where the element of A is in S. [flag, loc] also gives the lowest index in S (0 if absent).",
 "xor": "Element-wise exclusive OR, with broadcasting.",
 "pi": "π = 3.14159...; pi(m,n) gives an m×n matrix of π.",
 "Inf": "Infinity; Inf(m,n) gives an m×n matrix of Inf.",
 "NaN": "Not-a-Number; NaN(m,n) gives an m×n matrix of NaN.",
 "true": "Logical true; true(m,n) gives an m×n logical matrix of true values.",
 "false": "Logical false; false(m,n) gives an m×n logical matrix of false values.",
 "i": "Imaginary unit 0+1i.",
 "j": "Imaginary unit 0+1i.",
 "eps": "eps = 2^-52; eps(x) is the spacing between x and the next double (eps(0) = 2^-1074, eps(Inf) = NaN).",
 "intmax": "Largest integer of the class (default int32), returned as double.",
 "realmax": "Largest finite double (1.7977e+308).",
 "realmin": "Smallest positive normalized double (2.2251e-308).",
 "flintmax": "Largest consecutive exact integer in double (2^53).",
 "rand": "Uniform pseudorandom numbers in (0,1); rand(m,n) gives an m×n matrix. Own generator (does not match MATLAB's).",
 "randn": "Normal pseudorandom numbers (mean 0, standard deviation 1); randn(m,n) gives an m×n matrix. Own generator.",
 "randi": "Uniform random integers: randi(imax, m, n) in 1..imax, randi([imin imax], m, n) in imin..imax.",
 "randperm": "Random row permutation of 1..n: randperm(n), or k values without repetition: randperm(n, k). Same generator as rand (rng reproduces it).",
 "rng": "rng(seed), rng('default') or rng('shuffle') restarts the generator; s = rng returns the current seed (rng(x) returns the previous one).",
 "tic": "Starts the stopwatch; t = tic returns an id (microseconds) to use in toc(t).",
 "toc": "Seconds elapsed since the last tic (or since toc(id) with the id from t = tic).",
 "sprintf": "Formats data as text: sprintf(fmt, A, ...). Accepts %d %i %u %f %e %g %x %o %c %s %%, flags, width and precision; the format is recycled over all elements.",
 "fprintf": "Writes formatted text to the output: fprintf(fmt, ...) or fprintf(1, fmt, ...). Returns the number of bytes written.",
 "num2str": "Converts a number to text: num2str(x), num2str(x, precision) or num2str(x, format). Text is returned unchanged; row vectors use MATLAB's spacing.",
 "mat2str": "Text that reproduces the matrix in MATLAB syntax: mat2str(A) or mat2str(A, n) with n digits (default 15).",
 "strcmp": "True if both arguments are text with the same content (case sensitive). Non-text gives false.",
 "strcmpi": "Like strcmp, but ignores upper and lower case.",
 "strncmp": "Compares the first n characters of two texts; false if either has fewer than n characters.",
 "strncmpi": "Like strncmp, but ignores upper and lower case.",
 "strcat": "Concatenates texts, removing the trailing whitespace of each argument.",
 "upper": "Converts text to uppercase; values that are not text are returned unchanged.",
 "lower": "Converts text to lowercase; values that are not text are returned unchanged.",
 "strtrim": "Removes whitespace (and nulls) from the start and end of a text.",
 "strrep": "Replaces the occurrences of one fragment with another: strrep(text, old, new).",
 "str2double": "Converts text to a real number; NaN if the text is not a valid number. Accepts Inf, NaN and scientific notation; complex text such as 3+4i is an error (use complex).",
 "error": "Stops the script with a message: error(msg), error(fmt, args...) or error(id, fmt, args...) with id in the format package:id.",
 "warning": "Issues a warning without stopping: warning(msg), warning(fmt, args...) or warning(id, fmt, args...). warning('off', id) silences a warning.",
 "assert": "Raises an error if the condition is not true: assert(cond), assert(cond, msg) or assert(cond, fmt, args...).",
 "det": "Determinant of a square matrix (Gaussian elimination with partial pivoting). det([]) = 1.",
 "inv": "Inverse of a square matrix. A singular matrix returns Inf and warns; a nearly singular one warns with RCOND.",
 "pinv": "Moore–Penrose pseudoinverse via SVD; pinv(A, tol) discards singular values ≤ tol.",
 "rank": "Numerical rank (singular values > tol; default max(size(A))*eps(norm(A))).",
 "trace": "Trace (sum of the diagonal) of a square matrix.",
 "norm": "Norm: vectors with p = 1, 2 (default), Inf, -Inf, 'fro' or p > 0; matrices with 1, 2 (default), Inf or 'fro'.",
 "cond": "Condition number: cond(A) by the 2-norm (SVD); cond(A, p) with p = 1, Inf or 'fro' for a square matrix.",
 "lu": "[L,U,P] = lu(A): P*A = L*U; [L,U] = lu(A) returns a permuted L; Y = lu(A) returns U+L-I.",
 "qr": "[Q,R] = qr(A) with Q*R = A; qr(A,0) or qr(A,'econ') is economy-size; [Q,R,P] = qr(A) with column pivoting (A*P = Q*R); R = qr(A).",
 "chol": "R = chol(A): upper R with R'*R = A (A symmetric positive definite). [R,p] = chol(A) does not raise an error (p > 0 on failure). 'lower' returns L with L*L' = A.",
 "svd": "s = svd(A) (column of singular values); [U,S,V] = svd(A) with U*S*V' = A; svd(A,'econ') or svd(A,0) economy-size.",
 "eig": "e = eig(A) (complex column of eigenvalues); [V,D] = eig(A) with A*V = V*D. The result is always complex (use real(...)).",
 "expm": "Matrix exponential of a square matrix (scaling and squaring with Padé).",
 "logm": "Principal matrix logarithm; error if the real result does not exist (real eigenvalue ≤ 0).",
 "sqrtm": "Principal matrix square root; error if the real root does not exist (negative real eigenvalue).",
 "null": "Orthonormal basis of the null space of A (via SVD); A*null(A) ≈ 0.",
 "orth": "Orthonormal basis of the range of A (via SVD).",
 "kron": "Kronecker product of two or more matrices.",
 "diag": "diag(v) builds a diagonal matrix; diag(v, k) uses the k-th diagonal; diag(M) extracts the diagonal as a column.",
 "reshape": "Rearranges the elements (column-major order): reshape(A, m, n), reshape(A, [m n]) or with one [] in place of a dimension.",
 "roots": "Roots of the polynomial p (coefficients from the highest to the lowest power): complex column. Leading zeros are ignored and trailing zeros become zero roots.",
 "poly": "Polynomial (row) with the roots given in a vector, or the characteristic polynomial of a real square matrix.",
 "polyval": "Value of the polynomial p at x, element by element (real or complex x). polyval(p, x, [], mu) uses (x - mu(1))/mu(2).",
 "polyfit": "Least-squares polynomial fit of degree n: row of coefficients. Returns only p (no S or mu).",
 "polyder": "Derivative of the polynomial p; polyder(a, b) is the derivative of the product; [q, d] = polyder(b, a) gives the derivative of b/a.",
 "polyint": "Integral of the polynomial p with integration constant k (default 0).",
 "conv": "Convolution of vectors (polynomial product); 'full' (default), 'same' or 'valid' shape.",
 "deconv": "Polynomial division: [q, r] = deconv(b, a), with b = conv(a, q) + r (r the size of b).",
 "residue": "Partial fractions of b(s)/a(s): [r, p, k] with residues r, poles p (complex columns) and direct term k.",
 "fft": "Discrete Fourier transform along columns (or along dim); fft(x, N) zero-pads or truncates. The result is always complex.",
 "ifft": "Inverse Fourier transform along columns (or along dim). The result is always complex, even if the imaginary part is zero.",
 "fftshift": "Moves the zero-frequency component to the center (vector: the axis itself; matrix: both dimensions, or only dim).",
 "ifftshift": "Inverse of fftshift.",
 "filter": "Digital filter y = filter(b, a, x) (transposed direct form II) along the first non-singleton dimension; [y, zf] = filter(b, a, x, zi) uses and returns the state.",
 "butter": "Butterworth filter: [b, a] = butter(n, Wn) digital low-pass of order n, with Wn in (0, 1) normalized by the Nyquist frequency; butter(n, Wn, 'high'), butter(n, [W1 W2]) (band-pass, order 2n), butter(n, [W1 W2], 'stop'); butter(n, Wn, 's') is the analog filter (Wn in rad/s). Analog prototype, band transformation and bilinear transform with prewarping.",
 "filtfilt": "Zero-phase filtering: y = filtfilt(b, a, x) filters forward and backward (response |H|²), with odd reflection of 3·(max(length(a), length(b)) - 1) samples at the edges and steady-state initial conditions. x needs more samples than that; matrix: by column.",
 "unwrap": "Removes phase jumps larger than cutoff (default π) by adding multiples of 2π, per column.",
 "hamming": "N-point Hamming window (column); optional 'periodic' (default 'symmetric').",
 "hann": "N-point Hann window (column, zero endpoints in the symmetric form); optional 'periodic'.",
 "blackman": "N-point Blackman window (column); optional 'periodic' (default 'symmetric').",
 "std": "Standard deviation per column: std(x), std(x, w) with w = 0 (N-1) or 1 (N), std(x, w, dim). Second output: the mean.",
 "var": "Variance per column: var(x), var(x, w) with w = 0 (N-1) or 1 (N), var(x, w, dim). Second output: the mean.",
 "median": "Median per column (or along dim). NaN propagates.",
 "mode": "Most frequent value per column (the smallest in case of a tie); [m, f] also gives the frequency.",
 "trapz": "Integral by the trapezoidal rule: trapz(y), trapz(x, y), trapz(x, y, dim); per column for matrices.",
 "cumtrapz": "Cumulative integral by the trapezoidal rule (same size as y, starts at 0): cumtrapz(y), cumtrapz(x, y), cumtrapz(x, y, dim).",
 "diff": "Differences between adjacent elements: diff(x), diff(x, n) (order n), diff(x, n, dim).",
 "interp1": "1-D interpolation: interp1(x, y, xi, method), with 'linear' (default), 'nearest', 'previous', 'next' or 'spline'; outside the range gives NaN, or use 'extrap' or a value.",
 "logspace": "n points (default 50) logarithmically spaced from 10^a to 10^b.",
 "xcorr": "Cross-correlation r(m) = Σ x(n+m)·conj(y(n)): [r, lags] = xcorr(x), xcorr(x, y), xcorr(x, maxlag), xcorr(x, y, maxlag) and, at the end, 'none' (default), 'biased', 'unbiased' or 'coeff'. Vectors only.",
 "freqz": "Frequency response of a digital filter H = B(e^{jw})/A(e^{jw}): [h, w] = freqz(b, a, n) with n points in [0, π) (default 512), or freqz(b, a, w) on a vector w (rad/sample). h and w are columns (with a row vector w, h and w come out as rows).",
 "meshgrid": "2-D grids: [X, Y] = meshgrid(x, y) (or meshgrid(x)); X repeats x along the rows and Y repeats y along the columns.",
 "quantile": "Quantiles per column (or along dim), p in [0,1], MATLAB/Octave method (linear interpolation between the midpoints of the positions); NaN is ignored.",
 "prctile": "Percentiles per column (or along dim), p in [0,100]; same method and NaN handling as quantile.",
 "iqr": "Interquartile range (0.75 quantile minus 0.25 quantile) per column or along dim; NaN is ignored.",
 "range": "Range (maximum minus minimum) per column or along dim; NaN is ignored.",
 "bounds": "[S, L] = bounds(x): minimum and maximum per column (or along dim); NaN is ignored.",
 "skewness": "Skewness per column: skewness(x, flag, dim); flag 1 (default) without bias correction, 0 with correction. NaN propagates; constant data gives NaN.",
 "kurtosis": "Kurtosis per column (normal = 3): kurtosis(x, flag, dim); flag 1 (default) without bias correction, 0 with correction. NaN propagates; constant data gives NaN.",
 "mad": "Absolute deviation per column: mad(x, opt, dim); opt 0 (default) is the mean absolute deviation, 1 the median one. NaN propagates.",
 "zscore": "[Z, mu, sigma] = zscore(x, flag, dim): (x - mean)/deviation per column; flag 0 (default) uses N-1, 1 uses N; zero deviation divides by 1.",
 "cummax": "Cumulative maximum per column (or along dim); [M, I] also gives the indices. NaN is ignored.",
 "cummin": "Cumulative minimum per column (or along dim); [M, I] also gives the indices. NaN is ignored.",
 "movmean": "Centered moving average with window k (or [before after]); at the ends the window is truncated. NaN in the window gives NaN.",
 "cov": "Covariance: cov(x) (variance for a vector, p×p matrix for an N×p matrix), cov(x, y) (2×2), cov(x, opt) and cov(x, y, opt); opt 0 uses N-1, 1 uses N.",
 "corrcoef": "Pearson correlation coefficients: corrcoef(x) (p×p matrix of the columns) or corrcoef(x, y) (2×2).",
 "histcounts": "[N, edges] = histcounts(x, nbins) or histcounts(x, edges): counts per bin [e_k, e_k+1), the last one closed; NaN is ignored. No automatic number of bins.",
 "hist": "[counts, centers] = hist(x, nbins) (10 by default) or hist(x, centers): counts per bin center, without plotting.",
 "erf": "Error function, element by element (reals): erf(Inf) = 1.",
 "erfc": "Complementary error function 1 - erf(x), element by element (reals).",
 "erfinv": "Inverse of erf, for y in [-1, 1] (±1 gives ±Inf; outside the interval gives NaN).",
 "erfcinv": "Inverse of erfc, for y in [0, 2] (0 gives Inf, 2 gives -Inf; outside the interval gives NaN).",
 "normpdf": "Normal density: normpdf(x), normpdf(x, mu, sigma) with broadcasting; sigma <= 0 gives NaN.",
 "normcdf": "Normal cumulative distribution: normcdf(x), normcdf(x, mu, sigma) with broadcasting; sigma <= 0 gives NaN.",
 "norminv": "Inverse of the normal distribution: norminv(p), norminv(p, mu, sigma) with broadcasting; p outside [0, 1] or sigma <= 0 gives NaN.",
 "gamma": "Gamma function, element by element (reals); gamma(n + 1) = n!; poles give Inf.",
 "gammaln": "Logarithm of the gamma function, for x >= 0 (negative is an error, as in MATLAB); no overflow for large x.",
 "beta": "Beta function B(z, w) = gamma(z) gamma(w) / gamma(z + w), z and w >= 0, with broadcasting.",
 "betaln": "Logarithm of the beta function, z and w >= 0, with broadcasting.",
 "factorial": "Factorial of non-negative integers, element by element; n > 170 gives Inf.",
 "nchoosek": "nchoosek(n, k) is the binomial coefficient; nchoosek(v, k) with a vector v lists the combinations of k elements, one per row.",
 "tf": "Transfer function: tf(num, den[, Ts]), tf('s'), tf('z', Ts) or tf(sys), with optional 'InputDelay', T (s; discrete: samples). Improper ones are accepted; SISO only.",
 "zpk": "Zeros, poles and gain: zpk(z, p, k[, Ts]), zpk('s'), zpk('z', Ts) or zpk(sys). Complex roots in conjugate pairs.",
 "ss": "State space: ss(A, B, C, D[, Ts]), ss(D) (static gain) or ss(sys). Accepts MIMO.",
 "tfdata": "[num, den, Ts] = tfdata(sys, 'v'): coefficients (rows, descending order) and sample time.",
 "zpkdata": "[z, p, k, Ts] = zpkdata(sys, 'v'): zeros and poles (complex columns), gain and sample time.",
 "ssdata": "[A, B, C, D, Ts] = ssdata(sys): state-space matrices (converts proper tf and zpk).",
 "series": "Series connection: series(sys1, sys2) is sys2*sys1 (the output of sys1 feeds sys2).",
 "parallel": "Parallel connection: parallel(sys1, sys2) is sys1+sys2.",
 "feedback": "Feedback: feedback(G, H[, sign]); sign = -1 (default, negative) or +1. H can be a gain.",
 "minreal": "Cancels coincident poles and zeros (relative tolerance √ε by default). SISO.",
 "pole": "System poles (complex column): roots of den (tf), p (zpk) or eigenvalues of A (ss).",
 "zero": "Zeros of the SISO system (complex column; empty with no zeros).",
 "damp": "[wn, zeta, p] = damp(sys): natural frequency (rad/s), damping ratio and poles, in increasing order of wn.",
 "dcgain": "Steady-state gain: G(0) (continuous) or G(1) (discrete); Inf with an integrator. MIMO ss gives the gain matrix.",
 "isstable": "True if all poles are in the left half-plane (continuous) or inside the unit circle (discrete).",
 "order": "System order: degree of the denominator (tf), number of poles (zpk) or of states (ss).",
 "isct": "True if the system is continuous-time.",
 "isdt": "True if the system is discrete-time.",
 "evalfr": "Value of G at the point s (or z, if discrete): evalfr(G, 1j). Real for real, complex for complex.",
 "freqresp": "Frequency response H(jω) (or H(e^{jωTs})) on a vector of frequencies in rad/s; complex column.",
 "bode": "[mag, phase, w] = bode(sys[, w]): absolute magnitude, phase in degrees (unwrapped) and frequencies in rad/s. No plot.",
 "nyquist": "[re, im, w] = nyquist(sys[, w]): real and imaginary parts of G(jω) (or G(e^{jωTs})) for ω > 0, as columns, and the frequencies in rad/s. No plot (without outputs it is an error until phase 7).",
 "nichols": "[mag, phase, w] = nichols(sys[, w]): absolute magnitude, phase in degrees (unwrapped) and frequencies in rad/s, as bode. No plot (without outputs it is an error until phase 7).",
 "pzmap": "[p, z] = pzmap(sys): poles and zeros of a SISO system (complex columns, as pole and zero). No plot (without outputs it is an error until phase 7).",
 "rlocus": "[r, k] = rlocus(sys[, k]): root locus of 1 + K·G = 0; r(:, j) are the closed-loop poles with gain k(j) (complex r, one branch per row) and k is a row. No plot (without outputs it is an error until phase 7).",
 "margin": "[Gm, Pm, Wcg, Wcp] = margin(L): gain margin (absolute), phase margin (degrees) and the crossover frequencies (rad/s).",
 "step": "[y, t, x] = step(sys[, t | Tfinal]): unit step response (columns), no plot. One input.",
 "impulse": "[y, t, x] = impulse(sys[, t | Tfinal]): unit impulse response (columns), no plot. One input.",
 "lsim": "[y, t, x] = lsim(sys, u, t[, x0]): simulation with an arbitrary input (uniform t; input held between samples).",
 "initial": "[y, t, x] = initial(sys, x0[, t]): free response to the initial condition x0 (ss system).",
 "stepinfo": "Step metrics, row [RiseTime SettlingTime SettlingMin SettlingMax Overshoot Undershoot Peak PeakTime]; stepinfo(sys) or stepinfo(y, t).",
 "pade": "[num, den] = pade(T, N): Padé approximation of order N of e^(-sT); pade(sys, N) replaces the continuous delay of sys by the approximation.",
 "c2d": "c2d(sys, Ts[, method[, Wc]]): discretizes preserving TF/SS/ZPK. Methods 'zoh' (default), 'tustin', 'bilinear' (Tustin alias), 'prewarp' (requires Wc in rad/s), 'matched' (SISO), 'euler' (forward, for teaching) and 'impulse' (strictly proper systems).",
 "d2c": "d2c(sys[, method[, Wc]]): converts discrete to continuous. Methods 'zoh' (default), 'tustin', 'bilinear' (Tustin alias), 'prewarp' (requires Wc in rad/s), 'matched' (SISO, principal logarithm) and 'euler' (inverse of forward Euler).",
 "ctrb": "Controllability matrix [B AB ... A^(n-1)B]: ctrb(A, B) or ctrb(sys).",
 "obsv": "Observability matrix [C; CA; ...; CA^(n-1)]: obsv(A, C) or obsv(sys).",
 "place": "Pole placement (SISO): K = place(A, B, p), with A - B*K having poles p (conjugates in pairs).",
 "acker": "Pole placement by Ackermann's formula (SISO): K = acker(A, B, p).",
 "lyap": "Continuous Lyapunov equation: X = lyap(A, Q) solves A*X + X*A' + Q = 0 (n ≤ 12).",
 "dlyap": "Discrete Lyapunov equation: X = dlyap(A, Q) solves A*X*A' - X + Q = 0 (n ≤ 12).",
 "care": "[X, L, G] = care(A, B, Q[, R]): continuous Riccati; L = eigenvalues of A - B*G (complex), G = R⁻¹B'X.",
 "dare": "[X, L, G] = dare(A, B, Q[, R]): discrete Riccati; L = eigenvalues of A - B*G (complex).",
 "lqr": "[K, S, e] = lqr(A, B, Q, R[, N]) or lqr(sys, Q, R[, N]): continuous LQ regulator, u = -K*x; e = eigenvalues of A - B*K.",
 "dlqr": "[K, S, e] = dlqr(A, B, Q, R[, N]) or dlqr(sys, Q, R[, N]): discrete LQ regulator.",
 "lqe": "[L, P, E] = lqe(A, G, C, QN, RN): continuous Kalman estimator.",
 "dlqe": "[L, P, E] = dlqe(A, G, C, QN, RN): discrete Kalman estimator (predictor).",
 "disp": "Displays values in the console without the name. Several arguments (extension): scalars and texts on the same line separated by spaces; matrices on new lines.",
 "print": "Like disp: print(\"Result:\", a). Scalars on the same line, matrices on a new line. (In MATLAB and Octave, print exports figures.)",
 "clc": "Clears the console.",
 "clear": "Deletes workspace variables: clear() deletes all; clear(\"x\", \"y\") only the named ones.",
 "format": "Display format: format(\"short\"), \"long\", \"shortEng\", \"longEng\"; format() returns to short.",
 "who": "Lists the names of the workspace variables.",
 "exist": "Checks whether a variable exists in the workspace: exist('x', 'var') returns 1 if it exists and 0 if not (including variables created with ;).",
 "class": "Class of the value, as text: \"double\", \"logical\", \"char\", \"function_handle\" or \"tf\"/\"zpk\"/\"ss\".",
 "π": "Constant π = 3.14159... (same as pi); π(m,n) gives an m×n matrix of π. It cannot be assigned.",
 "ode45": "[t, y] = ode45(f, tspan, y0): solves y' = f(t, y) with adaptive-step Dormand–Prince 5(4). f(t, y) receives a scalar t and a column y; y returns one row per instant. Option pairs: \"RelTol\", \"AbsTol\", \"InitialStep\", \"MaxStep\", \"Refine\".",
 "ode23": "[t, y] = ode23(f, tspan, y0): solves y' = f(t, y) with adaptive-step Bogacki–Shampine 3(2). f(t, y) receives a scalar t and a column y; y returns one row per instant. Option pairs: \"RelTol\", \"AbsTol\", \"InitialStep\", \"MaxStep\", \"Refine\".",
 "fzero": "[x, fval, exitflag] = fzero(f, x0): root of f(x) = 0 (Brent–Dekker) from a point x0 or from an interval [a b] with a sign change. Option pairs: \"TolX\", \"MaxIter\", \"MaxFunEvals\".",
 "fsolve": "[x, fval, exitflag] = fsolve(f, x0): solves the nonlinear system F(x) = 0 by Newton–Raphson. x keeps the shape of x0 and fval keeps the shape returned by f. Option pairs: \"TolFun\", \"TolX\", \"MaxIter\", \"DiffType\", \"LineSearch\", \"Jacobian\".",
 "integral": "[q, errbnd] = integral(f, a, b): definite integral (adaptive Simpson). f is called with scalars; a and b can be ±Inf if f decays. Option pairs: \"AbsTol\", \"RelTol\".",
 "fminsearch": "[x, fval, exitflag] = fminsearch(f, x0): derivative-free local minimum (Nelder–Mead simplex). f receives x with the shape of x0. Option pairs: \"TolX\", \"TolFun\", \"MaxIter\", \"MaxFunEvals\".",
 "fminbnd": "[x, fval, exitflag] = fminbnd(f, x1, x2): local minimum of f(x) on the interval [x1, x2] (Brent: golden section and parabola). f is never evaluated at the endpoints. Option pairs: \"TolX\" (1e-4), \"MaxIter\", \"MaxFunEvals\".",
 "figure": "Creates a figure (figure) or makes figure n the current one (figure(n)); returns the number.",
 "gcf": "Number of the current figure (creates one if there is none).",
 "groot": "Graphic root reference (0).",
 "latexname": "Defines the LaTeX notation of a variable.",
 "set": "Sets a figure PlotStyle or the graphic root DefaultFigurePlotStyle.",
 "get": "Reads a figure PlotStyle or the graphic root DefaultFigurePlotStyle.",
 "exportgraphics": "Exports the figure to SVG or PNG in the working folder or by download.",
 "clf": "Clears the current figure (all axes).",
 "cla": "Clears the current axes.",
 "close": "Closes the current figure, figure n or all: close(), close(n), close(\"all\").",
 "hold": "Keeps (hold(\"on\")) or not (hold(\"off\")) the axes content in the next plots; with no argument it toggles. Command syntax also works: hold on, hold off.",
 "subplot": "Divides the figure into m×n axes and makes the p-th (counted by rows) the current one: subplot(m, n, p); p can be a vector.",
 "plot": "Line plot: plot(y), plot(x, y), plot(x, y, \"-r\"), several pairs, and LineWidth, DisplayName, Color, LineStyle, Marker, MarkerSize pairs.",
 "semilogx": "Like plot with a logarithmic x axis.",
 "semilogy": "Like plot with a logarithmic y axis.",
 "loglog": "Like plot with both axes logarithmic.",
 "stem": "Stem and marker per sample (discrete signals): stem(y), stem(x, y), \"filled\".",
 "stairs": "Stairs plot (the value is held until the next sample).",
 "bar": "Bar chart: bar(y), bar(x, y), bar(x, y, width), \"stacked\"; a matrix becomes one series per column.",
 "scatter": "Scatter plot: scatter(x, y), with size s (area), color c (text, [r g b], a vector of values per point or an n-by-3 RGB matrix) and \"filled\".",
 "area": "Curve with the area down to the x axis filled: area(y), area(x, y).",
 "histogram": "Histogram: histogram(x), histogram(x, nbins), histogram(x, edges), with \"Normalization\" (count, probability, pdf...) and \"BinWidth\".",
 "errorbar": "Line with error bars: errorbar(y, err), errorbar(x, y, err), errorbar(x, y, neg, pos), with a line specification.",
 "polarplot": "Plot in polar coordinates: polarplot(theta, rho[, \"-r\"]) with theta in radians; polarplot(rho) uses angles from 0 to 2π.",
 "polar": "Legacy name of polarplot (MATLAB has not recommended it since R2016a): polar(theta, rho[, \"-r\"]).",
 "yyaxis": "Dual y axes: yyaxis(\"right\") or yyaxis(\"left\") chooses the side where the next plot, ylabel and ylim act. Command syntax also works: yyaxis right.",
 "fill": "Filled polygon: fill(x, y, color), with \"FaceAlpha\" and \"EdgeColor\"; matrices: one polygon per column.",
 "contour": "Contour lines: contour(Z), contour(X, Y, Z), with a number n or a vector of levels (contour(X, Y, Z, n)).",
 "contourf": "Filled contours: contourf(Z), contourf(X, Y, Z[, n]); equally spaced levels.",
 "title": "Title of the current axes.",
 "xlabel": "Label of the x axis.",
 "ylabel": "Label of the y axis.",
 "sgtitle": "Overall figure title (above the subplots).",
 "legend": "Legend: legend(\"a\", \"b\"), legend(\"show\"), legend(\"off\"), with \"Location\", \"northwest\".",
 "grid": "Axes grid: grid(\"on\"), grid(\"off\"), grid(\"minor\"); with no argument it toggles.",
 "axis": "Limits and scale: axis([xmin xmax ymin ymax]), axis(\"equal\"), axis(\"tight\"), axis(\"auto\").",
 "xlim": "Limits of the x axis: xlim([min max]) or xlim(\"auto\").",
 "ylim": "Limits of the y axis: ylim([min max]) or ylim(\"auto\").",
 "text": "Text at data coordinates: text(x, y, \"text\").",
 "drawnow": "No effect (plots are sent to the page in batches); it exists for compatibility.",
 "readmatrix": "Reads numeric data from a delimited text file in the open folder (csv, txt, dat...). Header and delimiter are detected automatically; an empty or text field becomes NaN. Options: 'Delimiter', 'DecimalSeparator', 'NumHeaderLines', 'Range', 'EmptyValue'.",
 "csvread": "Reads numbers from a CSV file (comma delimiter) in the open folder; csvread(file, R, C) starts at row R and column C (0-based). An empty or text field becomes 0 and there is no automatic header (as in Octave).",
 "dlmread": "Reads numbers from a delimited file in the open folder: dlmread(file, delim, R, C), with R and C 0-based. The delimiter is detected if omitted; an empty or text field becomes 0 (or the value of 'emptyvalue'); no automatic header (as in Octave).",
 "writematrix": "Writes a real or logical matrix to a delimited text file in the open folder, with up to 15 significant digits. Options: 'Delimiter' (',' by default, ';', tab, space, '|' or 'comma', 'semi', 'tab', 'space', 'bar'), 'DecimalSeparator', 'WriteMode'.",
 "csvwrite": "Writes a real matrix as CSV in the open folder with 5 significant digits (as MATLAB does; Octave writes full precision; for more precision use writematrix or the 'precision' option). csvwrite(file, A, R, C) leaves R empty rows and C empty columns at the start.",
 "dlmwrite": "Writes a real matrix to a delimited file in the open folder: dlmwrite(file, A, delim, R, C). Default precision of 5 significant digits (as MATLAB does; Octave uses full precision); options 'precision', 'newline', 'roffset', 'coffset', '-append'.",
 "plot3": "3-D line: plot3(x, y, z[, \"-r\"]), several triples, matrices (one curve per column) and LineWidth, DisplayName, Color, Marker... pairs.",
 "scatter3": "3-D scatter plot: scatter3(x, y, z[, S[, C]]), with size S (area), color C (a color, values through the colormap or RGB per point) and \"filled\".",
 "surf": "3-D surface: surf(Z), surf(X, Y, Z[, C]) colored by Z (colormap), with FaceAlpha, EdgeColor, FaceColor, DisplayName pairs.",
 "mesh": "3-D mesh: mesh(Z), mesh(X, Y, Z[, C]): edges colored by Z, faces in the background color (hidden lines).",
 "shading": "Surface edges: shading(\"flat\") (no edges), shading(\"interp\") (same as flat) or shading(\"faceted\") (black edges).",
 "zlabel": "Label of the z axis (3-D axes).",
 "zlim": "Limits of the z axis: zlim([min max]) or zlim(\"auto\").",
 "view": "3-D viewpoint: view(az, el) in degrees (default -37.5, 30), view([az el]), view(2) (from above) and view(3).",
 "colorbar": "Color bar of 3-D axes: colorbar() turns it on, colorbar(\"off\") turns it off.",
 "colormap": "Color map of 3-D axes: colormap(\"parula\") (default, approximate), \"jet\", \"gray\" or \"viridis\".",
 "fftplot": "One-sided amplitude spectrum of a simulated signal: fftplot(t, x) or fftplot(x, fs). Draws when called as a statement; [f, A, dc] = fftplot(...) only computes (f in Hz, A in the signal amplitude, dc = mean). The amplitude is always linear; to see the spectrum in dB use mag2db(A). Non-uniform time is resampled, with a warning. Options: 'window' ('rect', 'hann', 'hamming', 'blackman'), 'tstart', 'tend', 'fmax', 'scale' (frequency axis: 'linear' or 'log'), 'detrend' (removes the mean, default 1), 'nfft'.",
 "thd": "Harmonics and total harmonic distortion: [p, A, dc] = thd(t, x, f1, N) adds harmonics 1 to N of f1 over whole periods (no leakage). p is the THD in % of the fundamental (differs from MATLAB's thd, which gives dB), A(k) the amplitude of the k-th harmonic, dc the mean. Options 'tstart', 'tend', 'periods' (last periods). As a statement, it draws the bars and writes the table.",
 "mag2db": "Linear magnitude to decibels: mag2db(m) = 20*log10(m), element by element. m must be real and >= 0; mag2db(0) = -Inf. To see the fftplot spectrum in dB: [f, A] = fftplot(t, u); plot(f, mag2db(A)).",
 "db2mag": "Decibels to linear magnitude: db2mag(d) = 10^(d/20), element by element. Inverse of mag2db.",
 "rms": "Root mean square sqrt(mean(abs(x).^2)) per column of a matrix; a scalar for a vector. For samples with variable step use winstats(t, x).",
 "winstats": "Measures of a signal in a window, integrating over time (valid for variable step): [rms, media, pp, xmax, xmin, xfinal] = winstats(t, x). Window by 'tstart'/'tend' or by whole periods: 'f' (frequency) and 'periods' (default: all whole periods that fit, ending at tend).",
 "sigfreq": "Signal frequency: [f, T] = sigfreq(t, x). By default counts rising crossings of the mean (25% peak-to-peak hysteresis, linear interpolation); 'method', 'fft' uses the spectrum peak. Options 'tstart', 'tend'. Gives NaN, with a warning, if there are fewer than 2 crossings.",
 "pq": "Powers of simulated voltage and current in the last 200 ms window (10 cycles at 50 Hz, 12 at 60 Hz): [P, Q, S, FP, cosphi, P1, Q1, S1, N, PH, DI, DV, DH] = pq(t, v, i, f1). FP = P/S uses the total values; cosphi = P1/S1 is the displacement factor of the fundamental (they are distinct outputs). Q is Q1 (IEEE 1459, default), the Budeanu one or Fryze's N, according to 'method'. N = sqrt(S^2 - P^2); PH, DI, DV and DH are from IEEE 1459. f1 = 0 asks for direct current (Q = 0). Options: 'method' ('ieee1459', 'fryze', 'budeanu'), 'hmax' (default 50), 'cycles' or 'window' (s), 'tend'. Didactic reference, with no claim of conformity with IEEE 1459 or IEC 61000-4-7."
};

export const FORMS = {
 "simulate": ["simulates the .evlm model from the open folder with the values in the text; r has t, signals, time, checks, passed, params and info", "parameters as name, value pairs: the compiler checks kind, limits and requirements before simulating", "the parameters in a structure, one field per parameter", "true if every check passed ([] if the model has no checks)"],
 "validate": ["checks the model with these values without simulating: true if there is no error and the Fast Sim simulates it", "problemas: structure array with where, severity, code, line, col and message"],
 "component": ["descriptor of a catalog model, with internal parameters as name, value pairs", "a submodel of the .evlm file itself (# at the start)", "the main model of a .evlm file in the open folder (rl.evlm#sub: one of its submodels)", "connects the interface ports to model ports with different names", "in simulate(file, name, Q) the descriptor goes as the value of the model parameter; it comes back in r.params"],
 "ismodel": ["true if the value is a model descriptor, as component builds it"],
 "struct": ["1×1 structure with the fields in the given order", "1×1 structure with no fields", "assigning with a dot creates the structure and the fields, nested ones too", "1×N structure array: the new elements get empty fields ([])"],
 "cell": ["2×3 cell with [] in each position; store a value with c{k} = value"],
 "iscell": ["true if the value is a cell"],
 "iscellstr": ["true if every position of the cell is text"],
 "num2cell": ["each element in one position of a cell of the same shape"],
 "cell2mat": ["joins the contents of the cell into a matrix"],
 "readtable": ["reads a table from delimited text; names from the first line, types from the fields"],
 "writetable": ["writes the table as delimited text, with the names on the first line"],
 "table2struct": ["one record per row, in a 1×N struct array"],
 "struct2table": ["one row per record, with the field names"],
 "combinations": ["all combinations, one per row; the last factor varies fastest"],
 "sortrows": ["sorts the rows by the variable, stably"],
 "head": ["the first k rows (8 if omitted)"],
 "tail": ["the last k rows (8 if omitted)"],
 "summary": ["prints size, type, minimum, median, maximum and missing values of each variable"],
 "groupsummary": ["one row per group, with GroupCount and mean_x; NaN ignored"],
 "join": ["the right variables by key, in the left order"],
 "rmmissing": ["removes the rows (or elements) with missing values"],
 "fillmissing": ["fills the missing values by the method; EndValues decides the ends"],
 "timetable": ["the time in seconds as the first variable, Time"],
 "table2timetable": ["the first variable becomes the time"],
 "timetable2table": ["ordinary table, with the time as the first variable"],
 "istimetable": ["true for a timetable"],
 "retime": ["another time basis by the method; NaN outside the data"],
 "synchronize": ["common basis (union of the times), no interpolation by default"],
 "table": ["Groups variables of equal height. Use table(L,C) or table(L,C,'VariableNames',{'x','y'}). Inspect T.Properties.VariableNames and filter with T(T.x>0,:)."],
 "height": ["Number of rows."],
 "width": ["Number of table variables or matrix columns."],
 "istable": ["True for tables."],
 "isstruct": ["true if the value is a structure (or a structure array)"],
 "isfield": ["true if the structure has the field; false if the value is not a structure"],
 "pow2db": ["power in dB: 10·log10(y); 0 gives -Inf (a negative value is an error)"],
 "db2pow": ["power from dB: 10^(ydb/10)"],
 "sinc": ["normalized sinc sin(πx)/(πx), with sinc(0) = 1"],
 "rectpuls": ["rectangular pulse of width 0.4 centred at t = 0.5 (1 for -w/2 ≤ t < w/2)", "default width 1"],
 "tripuls": ["symmetric triangular pulse of width 0.6 centred at t = 0.5", "skew s in [-1, 1]: the peak is at t = s·w/2 (here at the left edge)"],
 "square": ["square wave of period 2π (here 3 Hz), amplitude ±1", "25 % duty cycle"],
 "sawtooth": ["sawtooth of period 2π, from -1 to 1", "triangle wave (width = 0.5)"],
 "chirp": ["linear sweep from 0 Hz at t = 0 to 10 Hz at t = 1", "frequency f0·β^t ('logarithmic', needs f0 and f1 > 0); also 'quadratic'", "initial phase in degrees (90° gives a sine)"],
 "upsample": ["inserts n-1 zeros between samples", "with phase: the samples start at position phase+1"],
 "downsample": ["keeps one sample in n (does not filter first)", "with phase: x(phase+1:n:end)"],
 "hilbert": ["analytic signal; imag(z) is the Hilbert transform of u", "envelope of the signal (and angle(z) gives the instantaneous phase)", "with 16 FFT points"],
 "periodogram": ["one-sided PSD; without fs, f in rad/sample; nfft defaults to max(256, 2^nextpow2(N))", "with a window, nfft = 64 and fs = 10 Hz (f in Hz)", "[] keeps the default of the argument"],
 "pwelch": ["Welch: 8 segments, Hamming window and 50 % overlap", "64-point Hamming window, overlap of 32, nfft = 128 and fs = 1000 Hz"],
 "bandpower": ["average power mean(|x|²); per column for matrices"],
 "qfunc": ["Q-function: probability that a standard normal exceeds x"],
 "qfuncinv": ["inverse of the Q-function (NaN outside [0, 1])"],
 "d2d": [
  "changes the sample time with zoh",
  "resamples through an intermediate continuous model with Tustin",
  "alias of tustin",
  "Wc in rad/s must be below Nyquist at both sample times",
  "SISO pole-zero resampling, subject to inverse conversion limits",
  "teaching resampling through inverse and forward Euler"
 ],
 "zeros": [
  "n×n matrix of zeros",
  "m×n matrix of zeros",
  "the dimensions come from a vector [m n]",
  "same size as another matrix"
 ],
 "ones": [
  "n×n matrix of ones",
  "m×n matrix of ones",
  "the dimensions come from a vector [m n]"
 ],
 "eye": [
  "n×n identity matrix",
  "m×n identity (ones on the main diagonal)",
  "the dimensions come from a vector [m n]"
 ],
 "size": [
  "row vector [rows columns]",
  "size along dimension k (1 = rows, 2 = columns)",
  "rows and columns in separate variables"
 ],
 "numel": [
  "number of elements (rows × columns)"
 ],
 "length": [
  "largest dimension (0 if the value is empty)"
 ],
 "isempty": [
  "true if the value has no elements"
 ],
 "linspace": [
  "100 evenly spaced points from a to b",
  "n evenly spaced points from a to b"
 ],
 "repmat": [
  "repeats A in m rows and n columns of blocks",
  "the repetitions come from a vector [m n]",
  "repeats A n times in both directions"
 ],
 "abs": [
  "element-wise absolute value (magnitude, if complex); always real"
 ],
 "sqrt": [
  "element-wise square root; a negative real is an error",
  "with a complex input, returns a complex result",
  "alternative name (alias) of sqrt"
 ],
 "complexsqrt": [
  "square root with an always-complex result; accepts a negative real"
 ],
 "exp": [
  "element-wise exponential",
  "with s = tf('s'), exp(-T*s) is the pure delay of T seconds"
 ],
 "log": [
  "natural logarithm; a negative real is an error, log(0) = -Inf",
  "alternative name (alias) of log"
 ],
 "complexlog": [
  "natural logarithm with an always-complex result; accepts a negative real"
 ],
 "power": [
  "element-wise power, like x.^y; a negative base with a non-integer exponent is an error",
  "alternative name (alias) of power"
 ],
 "complexpower": [
  "element-wise power with an always-complex result",
  "alternative name (alias) of complexpower"
 ],
 "sin": [
  "element-wise sine, x in radians"
 ],
 "cos": [
  "element-wise cosine, x in radians"
 ],
 "real": [
  "real part"
 ],
 "imag": [
  "imaginary part"
 ],
 "conj": [
  "complex conjugate"
 ],
 "angle": [
  "argument in radians, in (-π, π]"
 ],
 "round": [
  "rounds to the nearest integer; halves move away from zero"
 ],
 "idivide": [
  "integer quotient of a by b, truncated toward zero (default option 'fix'); a and b are integers",
  "opt (here 'floor'): 'fix' (toward zero), 'floor' (-Inf), 'ceil' (+Inf) or 'round' (nearest, halves move away from zero); b = 0 is an error"
 ],
 "mod": [
  "remainder after division with the sign of the divisor; mod(x, 0) = x"
 ],
 "sum": [
  "sum along columns (for a vector, the total sum)",
  "sum along dimension dim (2 = along rows)"
 ],
 "prod": [
  "product along columns (for a vector, the total product)",
  "product along dimension dim"
 ],
 "mean": [
  "mean along columns (for a vector, the overall mean)",
  "mean along dimension dim"
 ],
 "max": [
  "maximum per column (NaN is ignored)",
  "maximum and the index where it occurs",
  "maximum along dimension dim",
  "maximum and index along dimension dim",
  "element-wise maximum of two matrices (with broadcasting)"
 ],
 "min": [
  "minimum per column (NaN is ignored)",
  "minimum and the index where it occurs",
  "minimum along dimension dim",
  "minimum and index along dimension dim",
  "element-wise minimum of two matrices (with broadcasting)"
 ],
 "tan": [
  "element-wise tangent, x in radians"
 ],
 "asin": [
  "inverse sine; a real with |x| > 1 is an error (use complexasin)"
 ],
 "acos": [
  "inverse cosine; a real with |x| > 1 is an error (use complexacos)"
 ],
 "atan": [
  "inverse tangent, in (-π/2, π/2)"
 ],
 "atan2": [
  "four-quadrant inverse tangent, in [-π, π]; reals only, with broadcasting"
 ],
 "sinh": [
  "hyperbolic sine"
 ],
 "cosh": [
  "hyperbolic cosine"
 ],
 "tanh": [
  "hyperbolic tangent"
 ],
 "asinh": [
  "inverse hyperbolic sine"
 ],
 "acosh": [
  "inverse hyperbolic cosine; a real less than 1 is an error (use complexacosh)"
 ],
 "atanh": [
  "inverse hyperbolic tangent; a real with |x| > 1 is an error (use complexatanh)"
 ],
 "log10": [
  "common (base 10) logarithm; a negative real is an error (use complexlog10)"
 ],
 "log2": [
  "base-2 logarithm; a negative real is an error (use complexlog2)",
  "decomposes x = f·2^e, with |f| in [0.5, 1)"
 ],
 "complexasin": [
  "inverse sine with an always-complex result"
 ],
 "complexacos": [
  "inverse cosine with an always-complex result"
 ],
 "complexacosh": [
  "inverse hyperbolic cosine with an always-complex result"
 ],
 "complexatanh": [
  "inverse hyperbolic tangent with an always-complex result"
 ],
 "complexlog10": [
  "common (base 10) logarithm with an always-complex result"
 ],
 "complexlog2": [
  "base-2 logarithm with an always-complex result"
 ],
 "floor": [
  "rounds toward -Inf"
 ],
 "ceil": [
  "rounds toward +Inf"
 ],
 "fix": [
  "rounds toward zero"
 ],
 "sign": [
  "sign: -1, 0 or 1; for complex, z./abs(z)"
 ],
 "rem": [
  "remainder after division with the sign of the dividend; rem(x, 0) = NaN"
 ],
 "hypot": [
  "hypotenuse sqrt(x^2 + y^2) without intermediate overflow; always real"
 ],
 "nthroot": [
  "real n-th root; a negative x requires an odd integer n"
 ],
 "horzcat": [
  "concatenates side by side; same as [A, B]",
  "accepts any number of arguments"
 ],
 "vertcat": [
  "stacks in rows; same as [A; A]",
  "accepts any number of arguments"
 ],
 "cat": [
  "dim = 1: stacks vertically",
  "dim = 2: concatenates side by side"
 ],
 "fliplr": [
  "reverses the order of the columns (left-right mirror)"
 ],
 "flipud": [
  "reverses the order of the rows (up-down mirror)"
 ],
 "circshift": [
  "shifts circularly k positions (first non-singleton dimension)",
  "shifts k positions along dimension dim",
  "shifts [rows columns] at the same time"
 ],
 "tril": [
  "lower triangular part (zeros above the diagonal)",
  "zeros above the k-th diagonal (k > 0 includes diagonals above the main one)"
 ],
 "triu": [
  "upper triangular part (zeros below the diagonal)",
  "zeros below the k-th diagonal (k < 0 includes diagonals below the main one)"
 ],
 "find": [
  "linear indices of the nonzero elements",
  "the first n indices",
  "the last n indices",
  "row and column of the nonzero elements",
  "row, column and value of the nonzero elements"
 ],
 "any": [
  "true if any element is nonzero (per column)",
  "along dimension dim"
 ],
 "all": [
  "true if all elements are nonzero (per column)",
  "along dimension dim"
 ],
 "nnz": [
  "number of nonzero elements"
 ],
 "sort": [
  "ascending order (stable; NaN last)",
  "sorts along dimension dim",
  "descending order",
  "descending order along dimension dim",
  "sorted values and the original indices"
 ],
 "unique": [
  "values without repetition, in ascending order (each NaN counts as distinct)",
  "also the indices: c = x(ia) and x(:) = c(ic); ia and ic are columns",
  "ia points to the last occurrence ('first', the first one, is the default)",
  "in the order the values appear, without sorting (does not combine with \"last\")"
 ],
 "cumsum": [
  "cumulative sum along columns",
  "cumulative sum along dimension dim"
 ],
 "cumprod": [
  "cumulative product along columns",
  "cumulative product along dimension dim"
 ],
 "dot": [
  "dot product (conjugates the first argument)",
  "dot product along dimension dim"
 ],
 "cross": [
  "cross product of 3-element vectors",
  "along the dimension of size 3 (here, the columns of a 3×N matrix)"
 ],
 "isscalar": [
  "true if the value has exactly one element (1×1)"
 ],
 "isvector": [
  "true for 1×N row vectors or N×1 column vectors"
 ],
 "isrow": [
  "true for a row vector (1×N)"
 ],
 "iscolumn": [
  "true for a column vector (N×1)"
 ],
 "ismatrix": [
  "true for any 2-D value (all of them, in this version)"
 ],
 "islogical": [
  "true if the value is logical"
 ],
 "ischar": [
  "true if the value is text (char)"
 ],
 "isnumeric": [
  "true if the value is numeric (double); logical and text are not"
 ],
 "isfloat": [
  "true if the value is floating point (double)"
 ],
 "isreal": [
  "true if the value is not stored as complex"
 ],
 "logical": [
  "converts numbers to logical: nonzero becomes true; NaN is an error"
 ],
 "complex": [
  "builds a + bi from the real and imaginary parts",
  "makes a real value complex (zero imaginary part)"
 ],
 "isnan": [
  "true where there is NaN, element by element"
 ],
 "isinf": [
  "true where there is Inf or -Inf, element by element"
 ],
 "isfinite": [
  "true where the value is finite (NaN and Inf give false)"
 ],
 "isequal": [
  "true if both have the same size and equal values",
  "accepts three or more arguments"
 ],
 "ismember": [
  "true where the element of x is in S",
  "also gives the lowest index in S (0 if absent)"
 ],
 "xor": [
  "element-wise exclusive OR, with broadcasting"
 ],
 "pi": [
  "the constant π = 3.14159...",
  "m×n matrix of π"
 ],
 "Inf": [
  "infinity",
  "m×n matrix of Inf",
  "alternative name, in lowercase"
 ],
 "NaN": [
  "Not-a-Number",
  "m×n matrix of NaN",
  "alternative name, in lowercase"
 ],
 "true": [
  "logical true",
  "m×n logical matrix of true values"
 ],
 "false": [
  "logical false",
  "m×n logical matrix of false values"
 ],
 "i": [
  "imaginary unit 0+1i"
 ],
 "j": [
  "imaginary unit 0+1i (electrical engineering convention)"
 ],
 "eps": [
  "relative precision of double: 2^-52",
  "spacing between x and the next double"
 ],
 "intmax": [
  "largest 32-bit signed integer, as double",
  "largest integer of the class: int8, int16, int32, uint8, uint16 or uint32"
 ],
 "realmax": [
  "largest finite double (1.7977e+308)"
 ],
 "realmin": [
  "smallest positive normalized double (2.2251e-308)"
 ],
 "flintmax": [
  "largest consecutive exact integer in double (2^53)"
 ],
 "rand": [
  "a uniform pseudorandom number in (0,1)",
  "n×n matrix",
  "m×n matrix",
  "the dimensions come from a vector [m n]"
 ],
 "randn": [
  "a normal pseudorandom number (mean 0, standard deviation 1)",
  "n×n matrix",
  "m×n matrix",
  "the dimensions come from a vector [m n]"
 ],
 "randi": [
  "random integer from 1 to 10",
  "m×n matrix of integers from 1 to 10",
  "m×n matrix of integers from 5 to 10",
  "the dimensions come from a vector [m n]"
 ],
 "randperm": [
  "random permutation of 1..n, as a row (same generator as rand; rng reproduces it)",
  "k distinct values drawn from 1..n, without repetition"
 ],
 "rng": [
  "restarts the generator with seed 42 (reproducible sequence)",
  "returns to the default seed (0)",
  "variable seed, from the clock",
  "returns the current seed"
 ],
 "tic": [
  "starts the stopwatch",
  "returns an id to use in toc(id)"
 ],
 "toc": [
  "seconds since the last tic (without outputs, writes the message to the console)",
  "returns the seconds in a variable",
  "seconds since the tic that produced the id"
 ],
 "sprintf": [
  "formats data as text (%d %i %u %f %e %g %x %o %c %s %%)",
  "the format is recycled over all elements"
 ],
 "fprintf": [
  "writes formatted text to the console",
  "with identifier 1 (standard output)",
  "returns the number of bytes written"
 ],
 "num2str": [
  "converts a number to text",
  "with 8 significant digits",
  "with an sprintf format"
 ],
 "mat2str": [
  "text that reproduces the matrix in MATLAB syntax",
  "with 4 digits (default 15)"
 ],
 "strcmp": [
  "true if the two texts are equal (case sensitive)"
 ],
 "strcmpi": [
  "like strcmp, ignoring upper and lower case"
 ],
 "strncmp": [
  "compares only the first n characters"
 ],
 "strncmpi": [
  "like strncmp, ignoring upper and lower case"
 ],
 "strcat": [
  "concatenates texts (removes the trailing whitespace of each argument)"
 ],
 "upper": [
  "converts text to uppercase"
 ],
 "lower": [
  "converts text to lowercase"
 ],
 "strtrim": [
  "removes spaces from the start and the end"
 ],
 "strrep": [
  "replaces the occurrences of one fragment with another"
 ],
 "str2double": [
  "converts text to a real number; NaN if it is not a valid number"
 ],
 "error": [
  "stops the script with a message",
  "the message accepts a format (like sprintf)",
  "with identifier package:id"
 ],
 "warning": [
  "issues a warning without stopping the script",
  "the message accepts a format (like sprintf)",
  "with identifier package:id",
  "silences the warning with that identifier"
 ],
 "assert": [
  "error if the condition is not true",
  "with its own message",
  "the message accepts a format (like sprintf)"
 ],
 "det": [
  "determinant of a square matrix"
 ],
 "inv": [
  "inverse of a square matrix; a singular one returns Inf and warns"
 ],
 "pinv": [
  "Moore–Penrose pseudoinverse, via SVD",
  "discards singular values less than or equal to tol"
 ],
 "rank": [
  "numerical rank (singular values above the default tolerance)",
  "rank with tolerance tol"
 ],
 "trace": [
  "trace (sum of the diagonal) of a square matrix"
 ],
 "norm": [
  "2-norm (Euclidean for a vector, spectral for a matrix)",
  "1-norm",
  "infinity norm",
  "Frobenius norm",
  "p-norm of a vector, with p > 0"
 ],
 "cond": [
  "condition number by the 2-norm (SVD)",
  "1-norm (square matrix)",
  "infinity norm (square matrix)",
  "Frobenius norm (square matrix)"
 ],
 "lu": [
  "decomposition P*A = L*U",
  "L already includes the permutation (A = L*U)",
  "returns U + L - I in a single matrix"
 ],
 "qr": [
  "decomposition A = Q*R",
  "economy-size form",
  "economy-size form",
  "with column pivoting (A*P = Q*R)",
  "only the R factor"
 ],
 "chol": [
  "upper R with R'*R = A (A symmetric positive definite)",
  "does not raise an error: p > 0 means A is not positive definite",
  "lower triangular factor L with L*L' = A"
 ],
 "svd": [
  "singular values, as a column",
  "decomposition U*S*V' = A",
  "economy-size form",
  "economy-size form"
 ],
 "eig": [
  "eigenvalues, as a (complex) column",
  "eigenvectors V and eigenvalues D, with A*V = V*D"
 ],
 "expm": [
  "exponential of a square matrix"
 ],
 "logm": [
  "principal matrix logarithm; error if the real result does not exist"
 ],
 "sqrtm": [
  "principal matrix square root; error if the real root does not exist"
 ],
 "null": [
  "orthonormal basis of the null space of A (via SVD)"
 ],
 "orth": [
  "orthonormal basis of the range of A (via SVD)"
 ],
 "kron": [
  "Kronecker product of two matrices",
  "Kronecker product of three or more matrices"
 ],
 "diag": [
  "diagonal matrix with the vector x on the main diagonal",
  "vector on the k-th diagonal (k > 0 above, k < 0 below)",
  "extracts the main diagonal of a matrix, as a column"
 ],
 "reshape": [
  "rearranges the elements (column-wise) into m×n",
  "the dimensions come from a vector [m n]",
  "a [] in place of one dimension lets it be computed"
 ],
 "roots": [
  "roots of the polynomial p, as a complex column"
 ],
 "poly": [
  "polynomial from the roots in a vector, or characteristic polynomial of a real square matrix"
 ],
 "polyval": [
  "value of the polynomial p at x, element by element",
  "uses the centered and scaled variable (x - mu(1))/mu(2)"
 ],
 "polyfit": [
  "least-squares polynomial fit of degree n; returns only the coefficients"
 ],
 "polyder": [
  "derivative of the polynomial p",
  "derivative of the product p*q",
  "derivative of the quotient p/q, as numerator and denominator"
 ],
 "polyint": [
  "integral of the polynomial p (integration constant 0)",
  "integral with integration constant c"
 ],
 "conv": [
  "convolution of vectors (polynomial product)",
  "central part, the size of the first argument ('full' is the default)",
  "only the samples computed without zero padding"
 ],
 "deconv": [
  "polynomial division: p = conv(q, quo) + rem"
 ],
 "residue": [
  "partial fractions of num(s)/den(s): residues, poles and direct term"
 ],
 "fft": [
  "discrete Fourier transform (per column); complex result",
  "zero-pads or truncates to N points",
  "along dimension dim"
 ],
 "ifft": [
  "inverse Fourier transform (per column); complex result",
  "with N points",
  "along dimension dim"
 ],
 "fftshift": [
  "moves the zero-frequency component to the center",
  "only along dimension dim"
 ],
 "ifftshift": [
  "inverse of fftshift",
  "only along dimension dim"
 ],
 "filter": [
  "digital filter (transposed direct form II) with zero initial state",
  "uses the initial state zi and returns the final state",
  "along dimension dim"
 ],
 "butter": [
  "digital Butterworth low-pass of order 2; Wn in (0, 1), normalized by the Nyquist frequency",
  "high-pass",
  "band-pass (order 2·n = 4)",
  "band-stop",
  "analog filter: Wn in rad/s, b and a in powers of s"
 ],
 "filtfilt": [
  "zero-phase filtering (forward and backward), with odd reflection at the edges; matrix: by column"
 ],
 "unwrap": [
  "removes phase jumps larger than π (adds multiples of 2π)",
  "with another jump threshold",
  "along dimension dim"
 ],
 "hamming": [
  "N-point Hamming window (column, symmetric form)",
  "periodic form"
 ],
 "hann": [
  "N-point Hann window (column, symmetric form)",
  "periodic form"
 ],
 "blackman": [
  "N-point Blackman window (column, symmetric form)",
  "periodic form"
 ],
 "std": [
  "standard deviation per column (normalization N-1)",
  "normalization N (0 = N-1, 1 = N)",
  "standard deviation along dimension dim",
  "standard deviation and mean"
 ],
 "var": [
  "variance per column (normalization N-1)",
  "normalization N (0 = N-1, 1 = N)",
  "variance along dimension dim",
  "variance and mean"
 ],
 "median": [
  "median per column (NaN propagates)",
  "median along dimension dim"
 ],
 "mode": [
  "most frequent value (the smallest in case of a tie)",
  "most frequent value and its frequency",
  "most frequent value along dimension dim"
 ],
 "trapz": [
  "integral by the trapezoidal rule (spacing 1)",
  "integral of u as a function of t",
  "along dimension dim"
 ],
 "cumtrapz": [
  "cumulative integral by the trapezoidal rule (starts at 0)",
  "cumulative integral of u as a function of t",
  "along dimension dim"
 ],
 "diff": [
  "differences between adjacent elements",
  "difference of order n",
  "along dimension dim"
 ],
 "interp1": [
  "linear interpolation (default); outside the range gives NaN",
  "other methods: 'nearest', 'previous', 'next' or 'spline'",
  "extrapolates outside the range",
  "a fixed value outside the range"
 ],
 "logspace": [
  "50 points logarithmically spaced from 10^a to 10^b",
  "n points from 10^a to 10^b"
 ],
 "xcorr": [
  "autocorrelation of a vector, with lags from -(N-1) to N-1",
  "cross-correlation r(m) = sum of x(n+m)·conj(y(n)) and the lags (row)",
  "only the lags from -2 to 2 (a scalar second argument is maxlag)",
  "cross-correlation with maxlag = 2",
  "scaling at the end: 'none' (default), 'biased', 'unbiased' or 'coeff' (r(0) = 1)"
 ],
 "freqz": [
  "response H(e^{jw}) = B/A of a digital filter at 8 points of [0, π); columns, complex h",
  "512 points by default",
  "FIR filter: denominator 1",
  "at given frequencies (rad/sample, at least 2)",
  "without outputs, draws magnitude (dB) and phase (degrees) in the Figures panel"
 ],
 "meshgrid": [
  "X repeats x along the rows and Y repeats y along the columns",
  "square grid, with y = x"
 ],
 "quantile": [
  "quantile per column (MATLAB/Octave method: linear interpolation between the midpoints of the positions); NaN is ignored",
  "several quantiles at once: the result has one position per probability",
  "quantiles along dimension dim"
 ],
 "prctile": [
  "percentile (p from 0 to 100) per column; NaN is ignored",
  "several percentiles at once",
  "percentiles along dimension dim"
 ],
 "iqr": [
  "interquartile range (0.75 quantile minus 0.25 quantile) per column",
  "along dimension dim"
 ],
 "range": [
  "maximum minus minimum per column (NaN is ignored)",
  "along dimension dim"
 ],
 "bounds": [
  "smallest and largest value per column (NaN is ignored)",
  "smallest and largest value along dimension dim"
 ],
 "skewness": [
  "skewness per column (sample moments without bias correction); NaN propagates; constant data gives NaN",
  "with bias correction (requires more than 2 samples)",
  "skewness along dimension dim"
 ],
 "kurtosis": [
  "kurtosis per column (the normal has 3), without bias correction; NaN propagates; constant data gives NaN",
  "with bias correction (requires more than 3 samples)",
  "kurtosis along dimension dim"
 ],
 "mad": [
  "mean absolute deviation, mean(abs(x - mean(x))), per column",
  "median absolute deviation, median(abs(x - median(x)))",
  "along dimension dim"
 ],
 "zscore": [
  "(x - mean)/deviation per column (deviation with N-1); zero deviation divides by 1",
  "also the mean and deviation used",
  "normalizes with N (flag 1) along dimension dim"
 ],
 "cummax": [
  "cumulative maximum per column (NaN is ignored)",
  "cumulative maximum along dimension dim, with the index where the maximum was reached"
 ],
 "cummin": [
  "cumulative minimum per column (NaN is ignored)",
  "cumulative minimum along dimension dim, with the index where the minimum was reached"
 ],
 "movmean": [
  "centered moving average with window 3 (even windows: one more sample before); at the ends the window is truncated",
  "window with 2 samples before and 0 after (past only)",
  "along dimension dim"
 ],
 "cov": [
  "variance of a vector (N-1); for a matrix, the covariance matrix of the columns",
  "2×2 covariance matrix of x(:) and y(:)",
  "normalization N (0 = N-1, 1 = N)",
  "x and y with normalization N"
 ],
 "corrcoef": [
  "2×2 Pearson correlation matrix between x(:) and y(:)",
  "correlation matrix of the columns"
 ],
 "histcounts": [
  "counts in 4 equal bins between the minimum and the maximum; e are the edges; NaN is ignored",
  "counts in the bins given by increasing edges ([e_k, e_k+1), the last one closed)"
 ],
 "hist": [
  "counts and centers of 4 equally spaced bins (with outputs it does not plot)",
  "without outputs, draws the bar histogram",
  "10 bins by default",
  "counts for given centers (bins are split at the midpoints)"
 ],
 "erf": [
  "element-wise error function (reals)"
 ],
 "erfc": [
  "complementary error function, 1 - erf(x), without loss of digits for large x"
 ],
 "erfinv": [
  "inverse of erf, for y in [-1, 1] (±1 gives ±Inf; outside the interval, NaN)"
 ],
 "erfcinv": [
  "inverse of erfc, for y in [0, 2] (0 gives Inf; 2 gives -Inf; outside the interval, NaN)"
 ],
 "normpdf": [
  "standard normal density (mean 0, deviation 1)",
  "density with mean mu and deviation sigma (sigma <= 0 gives NaN); x, mu and sigma with broadcasting"
 ],
 "normcdf": [
  "standard normal cumulative distribution",
  "with mean mu and deviation sigma (sigma <= 0 gives NaN)"
 ],
 "norminv": [
  "inverse of the standard normal (quantile of probability 0.975)",
  "inverse with mean mu and deviation sigma; p outside [0, 1] gives NaN"
 ],
 "gamma": [
  "gamma function; gamma(n + 1) = n! (exact up to 170!); poles 0, -1, -2... give Inf; x > 171.6 gives Inf"
 ],
 "gammaln": [
  "logarithm of gamma(x) for x >= 0, without overflow for large x"
 ],
 "beta": [
  "beta function gamma(z)gamma(w)/gamma(z + w), z and w >= 0, with broadcasting"
 ],
 "betaln": [
  "logarithm of the beta function, z and w >= 0"
 ],
 "factorial": [
  "factorial of non-negative integers, element by element; above 170 gives Inf"
 ],
 "nchoosek": [
  "binomial coefficient C(n, k), exact (rounded only once)",
  "all 2-element combinations of the vector, one per row, in lexicographic order"
 ],
 "tf": [
  "continuous transfer function; coefficients in descending order",
  "discrete transfer function with sample time Ts",
  "variable s to build G with operators",
  "variable z (discrete system with sample time Ts)",
  "converts a zpk or ss system to tf",
  "with an input delay of 0.5 s (in discrete time, the delay is an integer number of samples)",
  "the same delay written as exp(-T*s)"
 ],
 "zpk": [
  "zeros, poles and gain (continuous)",
  "zeros, poles and gain, discrete with sample time Ts",
  "variable s to build systems with operators",
  "variable z (discrete system with sample time Ts)",
  "converts a tf or ss system to zpk"
 ],
 "ss": [
  "continuous state space (accepts MIMO)",
  "discrete state space with sample time Ts",
  "static gain",
  "converts a proper tf or zpk system to ss",
  "with input delay (SISO only)"
 ],
 "tfdata": [
  "numerator and denominator",
  "coefficients as row vectors",
  "also the sample time"
 ],
 "zpkdata": [
  "zeros, poles and gain",
  "zeros and poles as columns",
  "also the sample time"
 ],
 "ssdata": [
  "state-space matrices (converts proper tf and zpk)",
  "also the sample time"
 ],
 "series": [
  "series connection: the output of G feeds Gc (same as Gc*G)"
 ],
 "parallel": [
  "parallel connection (same as G + Gc)"
 ],
 "feedback": [
  "unity negative feedback",
  "negative feedback with Gc in the return path",
  "positive feedback (the default sign is -1)"
 ],
 "minreal": [
  "cancels coincident poles and zeros (SISO)",
  "with tolerance tol"
 ],
 "pole": [
  "system poles, as a complex column"
 ],
 "zero": [
  "zeros of the SISO system, as a complex column (empty with no zeros)"
 ],
 "damp": [
  "natural frequency (rad/s), damping ratio and poles"
 ],
 "dcgain": [
  "steady-state gain: G(0) (continuous) or G(1) (discrete)"
 ],
 "isstable": [
  "true if all poles are in the left half-plane (continuous) or in the unit circle (discrete)"
 ],
 "order": [
  "system order (degree of the denominator, poles or states)"
 ],
 "isct": [
  "true if the system is continuous-time"
 ],
 "isdt": [
  "true if the system is discrete-time"
 ],
 "evalfr": [
  "value of G at the point s (or z, if discrete)"
 ],
 "freqresp": [
  "frequency response at the frequencies w (rad/s); complex column"
 ],
 "bode": [
  "absolute magnitude, phase in degrees and frequencies (with outputs, it does not plot)",
  "without outputs, draws magnitude (dB) and phase in two subplots, with a logarithmic frequency axis",
  "at the frequencies w (rad/s)",
  "several systems in the same plot (one color per system; the legend uses the variable names, or G1, G2... when the argument is not a variable)",
  "with a line specification (color, style) per system and the frequencies w (rad/s) of all"
 ],
 "nyquist": [
  "real and imaginary parts of G(jw) for w > 0 (columns)",
  "without outputs, draws the curve (with the w < 0 branch mirrored) and the point -1",
  "at the frequencies w (rad/s)",
  "several systems in the same plot (one curve and one legend entry per system)"
 ],
 "nichols": [
  "absolute magnitude and phase in degrees (the bode data)",
  "without outputs, draws the Nichols chart (gain in dB × phase)",
  "at the frequencies w (rad/s)",
  "several systems in the same plot"
 ],
 "pzmap": [
  "poles and zeros of a SISO system (complex columns)",
  "without outputs, draws the pole (x) and zero (o) map",
  "only the poles",
  "several systems in the same map (one color per system)"
 ],
 "rlocus": [
  "closed-loop poles of 1 + K·G = 0: rr(:, j) for the gain kk(j), one branch per row; automatic gain grid",
  "without outputs, draws the root locus branches, with poles and zeros",
  "at the given gains (any finite real vector)"
 ],
 "margin": [
  "gain margin (absolute), phase margin (degrees) and crossover frequencies (rad/s)",
  "without outputs, draws the Bode diagram with the margins in the title"
 ],
 "step": [
  "unit step response (with outputs, it does not plot)",
  "without outputs, draws the step response",
  "up to the final time 5 s",
  "at the instants of a vector t",
  "also the state trajectory",
  "several systems in the same plot (automatic legend with the names); discrete system: stairs, horizon from the dynamics (5τ)",
  "final time 5 s (or a vector t) for all"
 ],
 "impulse": [
  "unit impulse response (with outputs, it does not plot)",
  "without outputs, draws the impulse response",
  "up to the final time 5 s",
  "at the instants of a vector t",
  "several systems in the same plot (automatic legend with the names)"
 ],
 "lsim": [
  "simulation with an arbitrary input u at the instants t (uniform)",
  "with initial state x0 (ss system)",
  "without outputs, draws the response"
 ],
 "initial": [
  "free response to the initial condition x0 (ss system)",
  "at the instants of t",
  "without outputs, draws the response"
 ],
 "stepinfo": [
  "row [RiseTime SettlingTime SettlingMin SettlingMax Overshoot Undershoot Peak PeakTime]",
  "each metric in one output (here: rise time, settling time and overshoot)",
  "from an already computed step response"
 ],
 "c2dm": [
  "same calculation as c2d, returning numerator and denominator as rows",
  "zero-order hold (zoh) by default",
  "state-space matrices, with four outputs",
  "Tustin with frequency prewarping at Wc in rad/s",
  "frequency prewarping in state space; Wc below Nyquist",
  "impulse invariance; requires a strictly proper system",
  "SISO pole-zero matching, with DC gain matching",
  "forward Euler: replace s with (z-1)/Ts, for teaching",
  "bilinear is an alias of tustin; one output returns only the numerator"
 ],
 "pade": [
  "numerator and denominator of the order-3 Padé approximation of exp(-0.5 s)",
  "replaces the system's delay by the order-4 approximation (needed in feedback)"
 ],
 "c2d": [
  "discretizes with a zero-order hold (zoh)",
  "discretizes with the Tustin method",
  "alias of tustin, preserving the system representation",
  "frequency prewarping at Wc in rad/s, below Nyquist",
  "impulse invariance; requires a strictly proper system",
  "pole-zero matching, SISO only",
  "forward Euler: s = (z-1)/Ts; large Ts can lose stability"
 ],
 "d2c": [
  "converts to continuous with zoh",
  "converts with the Tustin method",
  "alias of tustin",
  "inverse Tustin with the additional frequency Wc in rad/s",
  "SISO inverse using the principal logarithm; removes zeros at -1",
  "algebraic inverse of forward Euler"
 ],
 "ctrb": [
  "controllability matrix [B AB ... A^(n-1)B]",
  "from an ss system"
 ],
 "obsv": [
  "observability matrix [C; CA; ...; CA^(n-1)]",
  "from an ss system"
 ],
 "place": [
  "pole placement (SISO): A - B*K with the given poles"
 ],
 "acker": [
  "pole placement by Ackermann's formula (SISO)"
 ],
 "lyap": [
  "continuous Lyapunov equation: A*X + X*A' + Q = 0 (n ≤ 12)"
 ],
 "dlyap": [
  "discrete Lyapunov equation: A*X*A' - X + Q = 0 (n ≤ 12)"
 ],
 "care": [
  "continuous Riccati equation (R = I)",
  "with weight matrix R"
 ],
 "dare": [
  "discrete Riccati equation (R = I)",
  "with weight matrix R"
 ],
 "lqr": [
  "continuous linear quadratic regulator, u = -K*x",
  "with cross term N (here, Nc)",
  "from an ss system"
 ],
 "dlqr": [
  "discrete linear quadratic regulator",
  "with cross term N (here, Nc)",
  "from an ss system"
 ],
 "lqe": [
  "continuous Kalman estimator"
 ],
 "dlqe": [
  "discrete Kalman estimator (predictor)"
 ],
 "disp": [
  "displays the value without the variable name",
  "several arguments: scalars and texts on the same line"
 ],
 "print": [
  "like disp (in MATLAB, print exports figures)",
  "scalars and texts on the same line"
 ],
 "clc": [
  "clears the console"
 ],
 "clear": [
  "deletes all workspace variables",
  "deletes only the named variables"
 ],
 "format": [
  "display with more digits; also \"short\", \"shortEng\" and \"longEng\"",
  "returns to the short format"
 ],
 "who": [
  "lists the names of the workspace variables"
 ],
 "exist": [
  "1 if the variable exists in the workspace (including those created with ;), 0 if not"
 ],
 "class": [
  "class of the value, as text: \"double\", \"logical\", \"char\", \"function_handle\" or \"tf\"/\"zpk\"/\"ss\""
 ],
 "π": [
  "same as pi; cannot be reassigned",
  "m×n matrix of π"
 ],
 "ode45": [
  "solves y' = f(t, y) (Dormand–Prince 5(4), adaptive step)",
  "system of equations: state as a column",
  "option pairs: \"RelTol\", \"AbsTol\", \"InitialStep\", \"MaxStep\", \"Refine\""
 ],
 "ode23": [
  "solves y' = f(t, y) (Bogacki–Shampine 3(2), adaptive step)",
  "system of equations: state as a column",
  "option pairs: \"RelTol\", \"AbsTol\", \"InitialStep\", \"MaxStep\", \"Refine\""
 ],
 "fzero": [
  "root of f(x) = 0 from a starting point",
  "root in an interval [a b] with a sign change",
  "also returns f(x) and the exit flag",
  "option pairs: \"TolX\", \"MaxIter\", \"MaxFunEvals\""
 ],
 "fsolve": [
  "solves f(x) = 0 for one unknown from x0",
  "solves a square nonlinear system F(x) = 0; x keeps the shape of x0",
  "also returns the final F(x) and the exit flag",
  "option pairs: \"TolFun\", \"TolX\", \"MaxIter\", \"DiffType\", \"LineSearch\", \"Jacobian\""
 ],
 "integral": [
  "definite integral (adaptive Simpson)",
  "also returns an error estimate",
  "infinite limits, if the function decays",
  "option pairs: \"AbsTol\", \"RelTol\""
 ],
 "fminsearch": [
  "derivative-free local minimum (Nelder–Mead), from x0",
  "also returns the minimum value and the exit flag",
  "option pairs: \"TolX\", \"TolFun\", \"MaxIter\", \"MaxFunEvals\""
 ],
 "fminbnd": [
  "local minimum in an interval [x1, x2] (Brent: golden section and parabola); never evaluates at the endpoints",
  "also returns the minimum value and the exit flag (1 converged, 0 limit)",
  "option pairs: \"TolX\" (default 1e-4), \"MaxIter\", \"MaxFunEvals\""
 ],
 "figure": [
  "creates a new figure (next free number) and makes it current",
  "makes figure 2 current (creates it if it does not exist)",
  "returns the figure number",
  "Available styles: default, science, ieee (ieee-single), ieee-double, nature, notebook, thesis, presentation, bright, high-contrast, muted, vibrant, grid and monochrome. IEEE: 83.82 mm (single column) or 183 mm (double column), 8 pt Times/serif; Height in mm (10–1000).",
  "double column; disable automatic notation for this figure",
  "complete RC response example with two scientific formats and LaTeX labels"
 ],
 "gcf": [
  "number of the current figure (creates one if there is none)"
 ],
 "groot": ["graphic root reference"],
 "latexname": ["automatic variable notation"],
 "set": ["default style for new figures","style of an existing figure"],
 "get": ["reads the default style","reads the current figure style"],
 "exportgraphics": ["exports the current figure as SVG","exports PNG at 300 DPI"],
 "clf": [
  "clears the current figure"
 ],
 "cla": [
  "clears the current axes"
 ],
 "close": [
  "closes the current figure",
  "closes figure 2",
  "closes all figures"
 ],
 "hold": [
  "the next plots add to the current axes (equivalent to the command syntax \"hold on\")",
  "the next plot replaces the axes content",
  "toggles",
  "the automatic plots (bode, step, nyquist...) also add up, like plot"
 ],
 "subplot": [
  "2×1 grid: makes the first axes current (positions counted by rows)",
  "three-digit form mnp",
  "axes that occupies positions 3 and 4"
 ],
 "plot": [
  "y against the index 1, 2, 3...; matrix: one line per column; complex: real × imaginary part",
  "u against t",
  "with a line specification: color (r g b c m y k w), line (- -- : -.) and marker (o + * . x s d ^ v > < p h)",
  "several pairs (and specifications) in the same call",
  "name-value pairs: LineWidth, DisplayName, Color, LineStyle, Marker, MarkerSize, MarkerFaceColor, MarkerEdgeColor"
 ],
 "semilogx": [
  "like plot, with a logarithmic x axis"
 ],
 "semilogy": [
  "like plot, with a logarithmic y axis"
 ],
 "loglog": [
  "like plot, with both axes logarithmic"
 ],
 "stem": [
  "stem and marker per sample, against the index",
  "samples u at the instants t",
  "filled markers"
 ],
 "stairs": [
  "stairs: the value is held until the next sample"
 ],
 "bar": [
  "bars at 1, 2, 3...; matrix: groups per row, one series per column",
  "bars at the positions x",
  "with relative width",
  "stacked bars"
 ],
 "scatter": [
  "scatter points",
  "with area 50, red color and filled markers",
  "with color by value: the fourth argument (one value per point) picks the color from a colormap (approximates parula), from its minimum to its maximum",
  "with one RGB color per point: n-by-3 matrix (or [r g b] for all), values from 0 to 1"
 ],
 "area": [
  "curve with the area down to the x axis filled"
 ],
 "histogram": [
  "histogram of the data (number of bins by Scott's rule, not MATLAB's \"auto\")",
  "with 5 bins",
  "with the given bin edges",
  "normalization: 'count' (default), 'probability', 'pdf', 'countdensity', 'cumcount' or 'cdf'",
  "bins of width 2, starting at the data minimum"
 ],
 "errorbar": [
  "y against the index, with symmetric error bars",
  "symmetric bars of the same size (scalar) at every point",
  "symmetric bars per point",
  "different bars downward and upward",
  "with a line specification and name-value pairs (as in plot)"
 ],
 "polarplot": [
  "curve in polar coordinates (theta in radians, rho)",
  "with a line specification",
  "rho only: evenly spaced angles from 0 to 2π"
 ],
 "polar": [
  "legacy name of polarplot (accepted for compatibility)"
 ],
 "yyaxis": [
  "right y axis for the second curve",
  "each side has its own label (ylabel, ylim and scale act on the active side)",
  "back to the left side"
 ],
 "fill": [
  "polygon filled with the given color",
  "band around a curve, translucent and without outline"
 ],
 "contour": [
  "contour lines of Z over the X, Y grid",
  "Z only: x and y are the column and row indices",
  "with 8 equally spaced levels",
  "with the given levels"
 ],
 "contourf": [
  "regions between levels filled",
  "with 6 bands (equally spaced levels)"
 ],
 "title": [
  "title of the current axes"
 ],
 "xlabel": [
  "label of the x axis (if omitted, uses the name of the x variable given to plot)"
 ],
 "ylabel": [
  "label of the y axis (if omitted and there is a single series, uses the name of the y variable)"
 ],
 "sgtitle": [
  "overall figure title, above the subplots"
 ],
 "legend": [
  "series names, in the order they were drawn",
  "shows the legend (uses DisplayName or data1, data2...)",
  "hides the legend (without legend, more than one series named by a variable or DisplayName gets an automatic legend)",
  "position: best, north, south, east, west, northeast, northwest, southeast, southwest"
 ],
 "grid": [
  "turns the grid on (already on in new axes; in MATLAB it starts off)",
  "turns the grid off",
  "turns the grid on, with the minor grid",
  "toggles"
 ],
 "axis": [
  "limits [xmin xmax ymin ymax]",
  "same scale in x and y",
  "fits to the data",
  "returns to the automatic limits"
 ],
 "xlim": [
  "limits of the x axis",
  "automatic limits"
 ],
 "ylim": [
  "limits of the y axis",
  "automatic limits"
 ],
 "text": [
  "text at data coordinates"
 ],
 "drawnow": [
  "no effect; it exists for MATLAB compatibility"
 ],
 "readmatrix": [
  "reads the numbers of a text file in the open folder; delimiter and header are detected; an empty or text field becomes NaN",
  "explicit delimiter: ',' ';' '|' or 'comma' 'semi' 'tab' 'space' 'bar'",
  "Brazilian Excel file: semicolon and decimal comma (detected on their own if you omit the option)",
  "skips the first lines (by default, only the leading lines without numbers)",
  "starts at a cell ('A2') or a block ('A2:B3', [r1 c1 r2 c2]); rows and columns counted in the file",
  "value for empty fields (text fields stay NaN)"
 ],
 "csvread": [
  "reads a CSV file; an empty or text field becomes 0 (as in Octave)",
  "starts at row 1 and column 0 (0-based offsets); use it to skip the header"
 ],
 "dlmread": [
  "reads with a detected delimiter; an empty or text field becomes 0",
  "with an explicit delimiter",
  "starts at row 1 and column 0 (0-based)",
  "value of the empty fields (default 0)"
 ],
 "writematrix": [
  "writes the matrix to a text file (comma, up to 15 significant digits); the file goes to the open folder or is downloaded",
  "delimiter ',' ';' '|' tab or space (names 'comma' 'semi' 'bar' 'tab' 'space')",
  "extension: decimal comma, to open directly in Brazilian Excel",
  "appends to the end of the file instead of replacing it"
 ],
 "csvwrite": [
  "writes CSV with only 5 significant digits (as Octave does; for more precision use writematrix)",
  "leaves 1 empty row and 2 empty columns at the start"
 ],
 "dlmwrite": [
  "writes with the given delimiter, with 5 significant digits",
  "options 'delimiter', 'precision' (integer or '%.10g'), 'newline', 'roffset', 'coffset'",
  "'-append' appends to the end of the file"
 ],
 "plot3": ["3-D line: x, y and z of the same length (helix)", "with a line specification and name-value pairs (like plot)", "markers only"],
 "scatter3": ["3-D scatter points", "area 40 pt², color by value (colormap) and filled markers"],
 "surf": ["surface over the X, Y grid, colored by Z (approximate parula colormap)", "Z only: x and y are the column and row indices", "translucent and without edges (FaceAlpha, EdgeColor, FaceColor, DisplayName, LineWidth pairs)", "with C: the color comes from another matrix"],
 "mesh": ["mesh: only edges colored by Z (faces in the background color, hidden lines)", "Z only: x and y are the column and row indices"],
 "shading": ["no edges on the faces ('interp' is treated as 'flat')", "black edges (the default of surf)"],
 "zlabel": ["label of the z axis (if omitted and all series have the same simple name, uses the name of the z variable)"],
 "zlim": ["limits of the z axis", "back to automatic"],
 "view": ["azimuth 45° and elevation 30° (MATLAB default: -37.5 and 30)", "view from above (az 0, el 90)", "default 3-D view"],
 "colorbar": ["color bar with the Z scale", "removes the bar"],
 "colormap": ["color map: 'parula' (default, approximate), 'jet', 'gray' or 'viridis'"],
 "fftplot": ["draws the one-sided amplitude spectrum of u(t); non-uniform step is resampled, with a warning", "already uniform signal, with sampling rate fs = 10 Hz", "Hann window and range up to 5 Hz (also 'rect', 'hamming', 'blackman')", "frequency axis in logarithmic scale (default 'linear'); the amplitude is always linear", "spectrum in dB: the fftplot amplitude is always linear, so convert it with mag2db", "only the chosen time window (for example, the steady state)", "only computes: frequencies (Hz), amplitudes and DC component (mean)"],
 "thd": ["draws the amplitudes of harmonics 1 to 5 of f1 = 1 Hz and writes the table with the THD", "p = THD in % (differs from MATLAB's thd, which gives dB); A = amplitudes; dc = mean", "only the last whole period"],
 "mag2db": ["20*log10(m), element by element; m >= 0 (mag2db(0) = -Inf)", "spectrum in dB"],
 "db2mag": ["10^(d/20), element by element; inverse of mag2db"],
 "rms": ["root mean square sqrt(mean(abs(x).^2)) of a vector, or per column of a matrix"],
 "winstats": ["RMS, mean, peak-to-peak, maximum, minimum and final value, integrating over time", "from an instant on (steady state)", "whole periods of a 1 Hz signal, ending at tend", "only the last period"],
 "sigfreq": ["frequency from the rising crossings of the mean", "frequency and period", "from the spectrum peak (Hann window)"],
 "pq": ["active power in the last 200 ms window (12 cycles at 60 Hz; 10 cycles at 50 Hz)", "FP = P/S (totals) and cosphi = P1/S1 (fundamental) are distinct outputs; Q = Q1 (IEEE 1459)", "IEEE 1459 decomposition (N = sqrt(S^2 - P^2))", "Budeanu's Q (also 'fryze', which gives N, or 'ieee1459', the default)", "6 cycles ending at 0.3 s, with at most hmax harmonics (default 50)", "direct current: P = mean of v.*i, Q = 0"]
};

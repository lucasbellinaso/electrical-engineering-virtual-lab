// Language-independent LaTeX, rendered locally with KaTeX. Headings and
// explanations live in locales.json (keys eqInfo, eqCodes, eqBlocks, eqArith).
export const equations = [
  {
    heading: 'eqInfo', text: 'eqInfoText', latex: [
      String.raw`I(x_i) = -\log_2 p_i,\qquad H(X) = -\sum_{i=1}^{K} p_i \log_2 p_i,\qquad 0 \le H(X) \le \log_2 K`
    ]
  },
  {
    heading: 'eqCodes', text: 'eqCodesText', latex: [
      String.raw`\bar{L} = \sum_{i=1}^{K} p_i\, l_i,\qquad \sum_{i=1}^{K} 2^{-l_i} \le 1`,
      String.raw`H(X) \le \bar{L}_{\text{Huffman}} < H(X) + 1,\qquad \eta = \frac{H(X)}{\bar{L}}`
    ]
  },
  {
    heading: 'eqBlocks', text: 'eqBlocksText', latex: [
      String.raw`H(X^n) = n\,H(X),\qquad H(X) \le \frac{\bar{L}_n}{n} < H(X) + \frac{1}{n}`
    ]
  },
  {
    heading: 'eqArith', text: 'eqArithText', latex: [
      String.raw`[\ell_k, h_k) = \big[\ell_{k-1} + w_{k-1} F(x_k - 1),\; \ell_{k-1} + w_{k-1} F(x_k)\big),\qquad w_k = h_k - \ell_k = \prod_{j=1}^{k} p_{x_j}`,
      String.raw`B_{\text{arit}} \le -\log_2 \prod_{j=1}^{N} p_{x_j} + 2 \;\approx\; N\,H(X) + 2`
    ]
  }
];

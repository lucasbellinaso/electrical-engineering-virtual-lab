# Help dos componentes (rascunho para revisão)

Conteúdo-fonte das páginas de help por componente do Fast Sim, conforme o plano de help
(`planos/plano-help.md` do projeto). **Ainda não está ligado à interface**: não há botão Help,
página de ajuda nem teste de cobertura; este PR traz só o texto, para revisão.

- Um arquivo por componente: `fastsim/<tipo>.pt-BR.json`. en/es virão depois, marcados como não revisados.
- `variations.<id>`: uma seção por variação (nível do modelo, item da família ou valor de parâmetro).
  `selector` diz como o inspetor identifica a variação, para o botão Help abrir direto nela.
- `common`: parâmetros e notas que valem para todas as variações.
- Os textos explicam; nome, unidade, padrão e faixa dos parâmetros devem ser lidos do descritor
  (`assets/js/editor/domains/fastsim.js`) na hora de montar a página, para não divergirem.
- `todo`: pontos que o autor do rascunho não conseguiu confirmar no código; revisar antes de publicar.
- Fontes dos fatos: `docs/FAST-SIM.md` (seção 8) e o descritor. Equações em LaTeX ficam para a etapa de montagem da página.

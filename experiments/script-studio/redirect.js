// Endereço antigo do EEVL Scripts (experiments/script-studio/): encaminha para experiments/scripts/,
// mantendo a página, a consulta e o fragmento. Sem script inline (CSP). Dados salvos não dependem da pasta.
const page = location.pathname.split('/').pop() || 'index.html';
const target = new URL(`../scripts/${page}`, location.href);
target.search = location.search;
target.hash = location.hash;
location.replace(target.href);

const reasons = {
  'preallocated real output slices required': ['pré-aloque saídas reais com dimensões válidas','preallocate real outputs with valid dimensions','preasigna salidas reales con dimensiones válidas'],
  'real output slice shape mismatch': ['a saída não corresponde à dimensão da fatia real','real output does not match the slice dimensions','la salida no coincide con las dimensiones de la sección real'],
  'invalid result layout': ['layout de resultado inválido','invalid result layout','disposición de resultado inválida'],
  'workers must be an integer from 1 to 32': ['workers deve ser um inteiro de 1 a 32', 'workers must be an integer from 1 to 32', 'workers debe ser un entero de 1 a 32'],
  'positive consecutive integer range required': ['use um intervalo crescente de inteiros positivos com passo 1', 'use ascending positive integers with step 1', 'use enteros positivos ascendentes con paso 1'],
  'preallocated real output vectors required': ['pré-aloque vetores de saída reais', 'preallocate real output vectors', 'preasigne vectores de salida reales'],
  'output index exceeds preallocation': ['o índice ultrapassa a saída pré-alocada', 'index exceeds the preallocated output', 'el índice supera la salida preasignada'],
  'real numerical data required': ['use somente entradas numéricas reais', 'use real numerical inputs only', 'use solo entradas numéricas reales'],
  'iteration or data limit': ['limite de iterações ou dados excedido', 'iteration or data limit exceeded', 'límite de iteraciones o datos excedido'],
  'data exceeds 16 MiB': ['os dados ultrapassam 16 MiB', 'data exceeds 16 MiB', 'los datos superan 16 MiB'],
  'real scalar output required': ['cada saída deve ser um escalar real', 'each output must be a real scalar', 'cada salida debe ser un escalar real'],
  'warnings unsupported in parallel iteration': ['a iteração emitiu um aviso; execute com for para inspecioná-lo', 'iteration emitted a warning; use for to inspect it', 'la iteración emitió un aviso; use for para inspeccionarlo'],
  'parfor execution is unavailable': ['parfor exige o executor de navegador do EEVL Scripts', 'parfor requires the EEVL Scripts browser executor', 'parfor requiere el ejecutor de navegador de EEVL Scripts'],
  'structured inputs must be component(...) models': ['das estruturas, só descritores de component(...) entram como entrada', 'only component(...) model descriptors can be structured inputs', 'de las estructuras, solo los descriptores de component(...) entran como entrada'],
  'invalid model input': ['descritor de component(...) inválido na entrada', 'invalid component(...) descriptor in the input', 'descriptor de component(...) inválido en la entrada'],
  'table variables must be real numbers, logical values, texts or component(...) models': ['uma tabela entra no parfor só com variáveis de números reais, lógicos, textos ou descritores de component(...)', 'a table enters parfor only with variables of real numbers, logical values, texts or component(...) descriptors', 'una tabla entra en el parfor solo con variables de números reales, lógicos, textos o descriptores de component(...)'],
  'invalid table input': ['tabela inválida na entrada', 'invalid table in the input', 'tabla inválida en la entrada'],
  'invalid .evlm files': ['arquivos .evlm inválidos no pedido', 'invalid .evlm files in the request', 'archivos .evlm inválidos en la solicitud'],
  'Worker task timed out after 10 minutes': ['a tarefa ultrapassou o prazo de 10 minutos', 'task exceeded the 10-minute deadline', 'la tarea superó el plazo de 10 minutos'],
  'Worker task timed out': ['a tarefa ultrapassou o prazo de 30 segundos', 'task exceeded the 30-second deadline', 'la tarea superó el plazo de 30 segundos'],
};
export function parforMessage(params, language) {
  const column = language === 'pt-BR' ? 0 : language === 'es' ? 2 : 1;
  const iteration = /^iteration ([0-9]+): ([\s\S]*)$/.exec(params.detail || '');
  const reason = iteration ? `${['iteração','iteration','iteración'][column]} ${iteration[1]}: ${iteration[2]}` : reasons[params.detail]?.[column] || params.detail;
  return `${['Falha no parfor','parfor failed','Error en parfor'][column]}: ${reason}`;
}

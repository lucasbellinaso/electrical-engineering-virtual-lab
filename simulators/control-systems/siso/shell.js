// Barra do EEVL no próprio SISO (sem iframe desde 19/12/2026): tema, idioma, preparo offline e atualização do
// service worker vêm de assets/js/common.js, como nas demais páginas. A tradução dos textos do app continua na
// camada assets/js/legacy-i18n.js (modo data-legacy-self: traduz este documento).
import { initialize } from '../../../assets/js/common.js';
initialize().catch((error) => console.error(error));

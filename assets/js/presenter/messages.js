// Shared presenter controls; application content labels stay in adapters.
export const PRESENTER_HOST_MESSAGES = {
  "pt-BR": {
    "open": "Modo do apresentador",
    "preview": "Tela de anotações",
    "openWindow": "Abrir projeção",
    "closeWindow": "Fechar projeção",
    "close": "Fechar tela de anotações",
    "notice": "Mova a janela de projeção para o segundo monitor. As anotações ficam na memória desta aba; fechar ou recarregar o professor encerra a sessão.",
    "blocked": "O navegador bloqueou a projeção. Permita a janela e tente novamente.",
    "unsupported": "Este navegador não oferece a comunicação local necessária.",
    "invalid": "Não foi possível sincronizar este conteúdo; a última vista foi preservada.",
    "connected": "Projeção conectada",
    "waiting": "Aguardando a projeção",
    "disconnected": "Projeção desconectada"
  },
  "en": {
    "open": "Presenter mode",
    "preview": "Annotation screen",
    "openWindow": "Open projection",
    "closeWindow": "Close projection",
    "close": "Close annotation screen",
    "notice": "Move the projection window to the second display. Annotations stay in this tab’s memory; closing or reloading the teacher ends the session.",
    "blocked": "The browser blocked the projection. Allow the window and try again.",
    "unsupported": "This browser does not provide the required local communication.",
    "invalid": "Could not synchronize this content; the last view was preserved.",
    "connected": "Projection connected",
    "waiting": "Waiting for projection",
    "disconnected": "Projection disconnected"
  },
  "es": {
    "open": "Modo del presentador",
    "preview": "Pantalla de anotaciones",
    "openWindow": "Abrir proyección",
    "closeWindow": "Cerrar proyección",
    "close": "Cerrar pantalla de anotaciones",
    "notice": "Mueva la proyección al segundo monitor. Las anotaciones quedan en la memoria de esta pestaña; cerrarla o recargarla termina la sesión.",
    "blocked": "El navegador bloqueó la proyección. Permita la ventana e inténtelo de nuevo.",
    "unsupported": "Este navegador no ofrece la comunicación local necesaria.",
    "invalid": "No se pudo sincronizar este contenido; se conservó la última vista.",
    "connected": "Proyección conectada",
    "waiting": "Esperando la proyección",
    "disconnected": "Proyección desconectada"
  }
};

export const PRESENTER_MESSAGES = {
  "pt-BR": {
    "title": "Apresentação",
    "fullscreen": "Tela cheia",
    "exitFullscreen": "Sair da tela cheia",
    "notice": "Anotações presas à tela: editar, executar ou rolar não as apaga. Use Limpar para remover. Duram enquanto a aba do professor estiver aberta.",
    "waiting": "Aguardando o professor…",
    "connected": "Conectado",
    "disconnected": "Desconectado; mostrando a última vista.",
    "unsupported": "Comunicação local indisponível.",
    "fullscreenFailed": "Tela cheia indisponível; a janela continua aberta.",
    "preview": "Tela de anotações",
    "openPresentation": "Abrir apresentação",
    "closePresentation": "Fechar apresentação",
    "closeAnnotations": "Fechar tela de anotações",
    "mirror": "Aplicativo completo"
  },
  "en": {
    "title": "Presentation",
    "fullscreen": "Full screen",
    "exitFullscreen": "Exit full screen",
    "notice": "Annotations stay on the screen when editing, running or scrolling. Use Clear to remove them. They last while the teacher’s tab stays open.",
    "waiting": "Waiting for the teacher…",
    "connected": "Connected",
    "disconnected": "Disconnected; showing the last view.",
    "unsupported": "Local communication is unavailable.",
    "fullscreenFailed": "Full screen is unavailable; the window remains open.",
    "preview": "Annotation screen",
    "openPresentation": "Open presentation",
    "closePresentation": "Close presentation",
    "closeAnnotations": "Close annotation screen",
    "mirror": "Full application"
  },
  "es": {
    "title": "Presentación",
    "fullscreen": "Pantalla completa",
    "exitFullscreen": "Salir de pantalla completa",
    "notice": "Las anotaciones permanecen en la pantalla al editar, ejecutar o desplazar. Use Borrar para eliminarlas. Duran mientras la pestaña del profesor siga abierta.",
    "waiting": "Esperando al profesor…",
    "connected": "Conectado",
    "disconnected": "Desconectado; se muestra la última vista.",
    "unsupported": "La comunicación local no está disponible.",
    "fullscreenFailed": "Pantalla completa no disponible; la ventana sigue abierta.",
    "preview": "Pantalla de anotaciones",
    "openPresentation": "Abrir presentación",
    "closePresentation": "Cerrar presentación",
    "closeAnnotations": "Cerrar pantalla de anotaciones",
    "mirror": "Aplicación completa"
  }
};

export function presenterText(lang, key) { return (PRESENTER_MESSAGES[lang] || PRESENTER_MESSAGES.en)[key] || PRESENTER_MESSAGES.en[key] || key; }

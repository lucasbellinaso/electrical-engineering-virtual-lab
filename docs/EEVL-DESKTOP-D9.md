# EEVL Desktop — D9: ARM64 (Windows e Linux); macOS adiado

**Estado:** etapa D9 do plano do EEVL Desktop (`docs/EEVL-DESKTOP-PLAN.md`, seção 9; na [PR #1050](https://github.com/lucasbellinaso/electrical-engineering-virtual-lab/pull/1050)): "macOS e ARM64 por demanda e recursos; instaladores somente para alvos efetivamente verificados". Esta etapa traz o ARM64, verificado em máquinas ARM64 de verdade no CI. O macOS fica para depois, por decisão do Lucas em 1º/01/2027 (abaixo).

## O que entrega

- **Runtimes ARM64** do mesmo Electron fixado (45.8.3), baixados por `fetch-runtime.mjs win32-arm64` e `linux-arm64` e conferidos com o SHA-256 que o pacote `electron` traz. A release oficial passa a ter quatro runtimes num índice assinado: Linux x64, Linux ARM64, Windows x64 e Windows ARM64.
- **Instalador `.exe` para Windows em ARM64** (`eevl-desktop-setup-win32-arm64.exe`). O `build-installer.mjs` pega a arquitetura do runtime que a pasta tem (uma só) e recusa uma pasta com dois. O `.exe` de ARM64 só instala num Windows ARM64; o de x64 também roda lá, pela emulação do Windows 11, e exige um Windows de 64 bits.
- **Uma arquitetura por computador:** a entrada de desinstalação guarda a arquitetura (`Architecture`). Um instalador de outra arquitetura se recusa a instalar por cima, inclusive de uma instalação anterior a isso (reconhecida pelo pacote do runtime no armazenamento). Para trocar de x64 para ARM64 no mesmo computador, desinstale e instale o outro.
- **Um `install.cmd` para as duas arquiteturas:** num Windows ARM64 usa o runtime ARM64 se a pasta o tiver (também de um prompt de 32 bits, por `PROCESSOR_ARCHITEW6432`), senão o x64. Cada pasta por plataforma tem um runtime só, e o mesmo script acha o dela. O `install.sh` já escolhia pelo `uname` (`Linux-aarch64`).
- **Release e página:** o workflow de release gera os dois `.exe`, os zips das duas pastas do Windows e os tar.gz das duas do Linux, todos no `SHA256SUMS` assinado. A página `desktop.html` lista os arquivos ARM64 em "Outros arquivos", com a mesma conferência obrigatória (linha exata de cada arquivo) nos três idiomas. Os requisitos passam a citar o Windows 11 em ARM64 e o Linux ARM64.

## Verificação em ARM64 de verdade

- **Linux ARM64** (`desktop.yml`, runner `ubuntu-24.04-arm`): o mesmo job do Linux x64 (D1 a D8 no Electron, com a rede removida), agora numa matriz, com o Electron ARM64 que o `npm ci` baixa na própria máquina. O `.exe` continua sendo montado só no job x64.
- **Windows ARM64** (`desktop-windows.yml`, runner `windows-11-arm`): os mesmos passos do Windows x64 com o instalador ARM64. Sem chave, recusa. Depois instalação silenciosa (confere que o runtime instalado é `arm64`), associações, atualização, desinstalação recusada com o EEVL aberto, desinstalação pela metade e desinstalação completa. Também tenta o instalador da outra arquitetura: no Windows x64, o `.exe` ARM64 sai com erro e não instala nada; no Windows ARM64, o `.exe` x64 instala (pela emulação) e o ARM64 se recusa a instalar por cima dele, e instala depois que o x64 é desinstalado.
- **Portão da release:** o workflow de release chama, no mesmo commit, os testes do Windows (x64 e ARM64) e os do Linux no Electron (x64 e ARM64, `desktop.yml` como workflow reutilizável). A chave só assina depois que todos passam.

Na nuvem (Linux x64), o `.exe` ARM64 foi montado a partir de uma release com os runtimes oficiais (155,6 MiB). O teste de Node (`tests/desktop-release-platforms.test.mjs`) cobre o `install.cmd` com as duas arquiteturas, a pasta ARM64 só com o seu runtime e a recusa do `.exe` a partir de uma pasta com dois runtimes. Os jobs ARM64 rodam no CI desta PR.

## macOS: adiado

**Decisão (Lucas, 1º/01/2027): sem macOS por agora.** As releases do EEVL Desktop saem só para Windows e Linux (x64 e ARM64), e nenhum alvo do macOS entra no workflow de release nem na página `desktop.html`. No Mac, por agora, o EEVL funciona só pelo site instalado como app (PWA), com o botão "Disponibilizar offline" de cada aplicativo para usar sem internet; a página `desktop.html` diz isso nos três idiomas.

Por que foi adiado: um app de macOS que não seja assinado e notarizado pela Apple é bloqueado pelo Gatekeeper no primeiro uso, e cada pessoa teria de liberar à mão nas configurações de segurança. Assinar e notarizar exige uma conta no Apple Developer Program (US$ 99 por ano), em nome do Lucas ou da instituição, com o certificado guardado como segredo do ambiente de release.

O que falta quando houver a conta: o app do macOS é um pacote com links simbólicos (os frameworks do Electron), que o formato dos pacotes do EEVL ainda não guarda, e o layout do runtime é outro (`Contents/MacOS`, `Contents/Resources/app`). A retomada seria: pacote com links simbólicos, runtime do macOS (x64 e arm64), assinatura e notarização no job de assinatura, e teste no runner `macos-latest`.

## ARM64 nas releases

Os dois ARM64 entram nas releases, porque são verificados em máquinas ARM64 de verdade a cada release, como o plano pede.

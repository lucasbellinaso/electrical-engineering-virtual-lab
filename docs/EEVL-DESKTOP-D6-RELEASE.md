# EEVL Desktop — D6, parte 2: instalador `.exe` e release assinada

**Estado:** segunda parte da etapa D6 do plano do EEVL Desktop (`docs/EEVL-DESKTOP-PLAN.md`, seção 9; na [PR #1050](https://github.com/lucasbellinaso/electrical-engineering-virtual-lab/pull/1050)), sobre a [primeira parte](EEVL-DESKTOP-D6.md) (atualização online). Falta o piloto no laboratório, que só você consegue fazer.

## O que entrega

- **Uma release com os runtimes do Linux x64 e do Windows x64** (`build-release.mjs --runtime --runtime-dist win32-x64=<pasta>`). O runtime do Windows é o zip oficial do Electron da versão fixada, baixado por `desktop/scripts/fetch-runtime.mjs` e conferido com o SHA-256 que o próprio pacote `electron` fixado no `package-lock.json` traz (nunca um hash baixado junto). Um só índice assinado lista os dois runtimes: todas as instalações leem o mesmo índice online e sabem quando o seu runtime mudou.
- **Uma pasta de instalador por plataforma** (`desktop/scripts/split-release.mjs`): o mesmo índice assinado e os mesmos pacotes, só o runtime daquela plataforma e o seu script (`install.cmd` ou `install.sh`), com um `SHA256SUMS` próprio assinado com a mesma chave. A pasta só é feita a partir de uma release que aquela chave assinou (conferida inteira antes). O `install.sh` escolhe o runtime pela máquina em que roda.
- **Instalador `.exe` do Windows** (`desktop/scripts/build-installer.mjs`, script em `desktop/installer/eevl-desktop.nsi`), feito com NSIS diretamente, sem dependências novas de npm (o electron-builder usa o mesmo NSIS por baixo; escrever o script deixou o instalador fino e auditável). O `.exe`:
  - só é gerado a partir de uma pasta assinada por uma chave confiável e que tenha o runtime do Windows;
  - instala por máquina (`C:\Program Files\EEVL` por padrão), pede administrador e aceita instalação silenciosa: `eevl-desktop-setup-win32-x64.exe /S [/D=C:\EEVL]`;
  - não traz chave nenhuma: se `%ProgramData%\EEVL\trust` não tiver a chave pública, para com uma mensagem e não instala nada;
  - desempacota a pasta numa pasta temporária e roda o instalador da própria release (`eevl-install.mjs install`, no Node do runtime), que confere cada arquivo com as chaves do computador e instala em uma transação (D3). Se falhar, nada muda;
  - cria o atalho no menu Iniciar, associa `.evlm` e `.evlib` ao EEVL (abrem no FastSim, D4) e registra a desinstalação em "Aplicativos instalados". Desinstalar remove o programa e os pacotes, nunca os projetos e dados dos usuários (ficam no perfil de cada um), nem as chaves e a política da TI. Reinstalar um `.exe` mais novo por cima atualiza.
- **Workflow de release** (`.github/workflows/desktop-release.yml`): roda só quando você pede (Actions → EEVL Desktop release → Run workflow) ou numa tag `desktop-v*`, nunca em PR, no ambiente protegido `desktop-release`. Antes de usar a chave, confere que o segredo é a metade privada de `desktop/keys/<id>.pem`, a chave pública guardada no repositório. Gera a release, as duas pastas, o `.exe`, o zip do Windows, o tar.gz do Linux e um `SHA256SUMS` de tudo com assinatura, apaga a chave e cria uma **release em rascunho** no GitHub. Você instala num Windows e publica à mão; só depois de publicada a atualização online dos computadores a vê (`releases/latest/download`).

## O que você precisa fazer uma vez (só você)

1. **Gerar a chave institucional** num computador seu, fora da nuvem:
   ```sh
   openssl genpkey -algorithm ed25519 -out eevl-lab-2027.key      # a privada: guarde fora do repositório, com cópia segura
   openssl pkey -in eevl-lab-2027.key -pubout -out eevl-lab-2027.pem
   ```
   O nome do arquivo público (sem `.pem`) é o nome da chave: só letras minúsculas, números e hífens.
2. **Pôr a chave pública no repositório** em `desktop/keys/eevl-lab-2027.pem` (posso abrir a PR quando você me mandar o arquivo `.pem` público).
3. **Criar o ambiente** em Settings → Environments → `desktop-release`: revisor obrigatório (você), o segredo `EEVL_RELEASE_KEY` com o conteúdo da chave privada e a variável `EEVL_RELEASE_KEY_ID` com o nome (`eevl-lab-2027`). Opcional: limitar o ambiente às tags `desktop-v*` e à `main`.
4. **Rodar o workflow**, aprovar a execução, baixar o `.exe` do rascunho e instalar num Windows (depois de copiar a chave pública para `%ProgramData%\EEVL\trust`). Se tudo estiver bem, publicar a release.

## Guia para a TI (Windows)

```bat
mkdir "%ProgramData%\EEVL\trust"
copy eevl-lab-2027.pem "%ProgramData%\EEVL\trust\"
eevl-desktop-setup-win32-x64.exe /S
```

Para conferir o `.exe` antes, com OpenSSL (o mesmo comando no Linux):

```sh
openssl pkeyutl -verify -pubin -inkey eevl-lab-2027.pem -rawin -in SHA256SUMS -sigfile SHA256SUMS.sig
sha256sum -c --ignore-missing SHA256SUMS
```

O zip `eevl-desktop-win32-x64.zip` é a mesma pasta com `install.cmd`, para quem prefere instalar sem `.exe` (como na D3). O restante do guia (política, atualização, janela de manutenção) está na [primeira parte](EEVL-DESKTOP-D6.md).

## O que foi testado (01/01/2027)

Na nuvem (Linux x64), com os runtimes reais, por `desktop/scripts/check-d6-installer.mjs` (no CI do desktop também):

| Verificação | Resultado |
|---|---|
| Runtime do Windows | zip oficial do Electron 45.8.3 baixado e conferido com o SHA-256 fixado no pacote `electron` |
| Release | uma release assinada com `runtime-linux-x64` e `runtime-win32-x64`, pasta online incluída |
| Pastas por plataforma | a do Windows sem o runtime do Linux (e vice-versa), assinatura do `SHA256SUMS` conferida com OpenSSL |
| `.exe` | gerado com NSIS 3.09 (avisos tratados como erro); desempacotado com 7-Zip, tem exatamente a pasta assinada do Windows, byte a byte, mais o desinstalador; o instalador da release aceita a pasta carregada; release em LZMA sólido: 116 MiB |
| Pasta do Linux | instalada pelo seu `install.sh`; o runtime instalado lista o FastSim |
| Testes de Node (`tests/desktop-release-platforms.test.mjs`) | índice com os dois runtimes e os dois scripts; runtime falso ou de macOS recusado; pasta de uma plataforma com o mesmo índice e o próprio `SHA256SUMS`; arquivo plantado no lugar do outro runtime recusado; pasta de outra plataforma instala os pacotes sem runtime; dividir só com a chave que assinou; `.exe` só de pasta assinada por chave confiável e com runtime do Windows |

O Wine não roda neste contêiner, então **o `.exe` não foi executado**: instalar, abrir pelo menu Iniciar, abrir um `.evlm` com dois cliques, desinstalar e a instalação silenciosa ficam para você num Windows.

## Limites

- **Sem assinatura Authenticode:** o Windows mostra "editor desconhecido" (SmartScreen) na primeira execução. A conferência é pela assinatura Ed25519 do `SHA256SUMS` (OpenSSL) e, depois de instalado, pelo próprio EEVL.
- **Runtime online:** continua pelo instalador completo (o `.exe` novo por cima), como na primeira parte.
- **macOS e ARM:** etapa D9.

## Decisões para o Lucas (com a recomendação seguida até a resposta)

1. **Certificado Authenticode** para o `.exe`. Recomendo ficar sem por enquanto: custa dinheiro e exige conta com uma autoridade certificadora; para o laboratório, a TI instala em modo silencioso e confere com OpenSSL. Vale rever se o `.exe` for distribuído para alunos instalarem em casa.
2. **Release em rascunho**, publicada à mão depois de testar no Windows. Recomendo assim, para nenhuma versão chegar aos computadores sem alguém instalar antes.
3. **Aplicativos da release:** os cinco conferidos na D5 (FastSim, Scripts, SisoApp, MRAC Design e Lecture), mais o AI Connection (as ferramentas do servidor MCP da [D7](EEVL-DESKTOP-D7.md)). Os outros entram quando forem conferidos no desktop; a lista é um campo do workflow.
4. **Instalação por máquina** em `Program Files` (laboratório gerenciado pela TI, alunos sem permissão de gravar). Uma opção por usuário, para casa, pode vir depois.

# EEVL Desktop — D6, parte 2: instalador `.exe` e release assinada

**Estado:** segunda parte da etapa D6 do plano do EEVL Desktop (`docs/EEVL-DESKTOP-PLAN.md`, seção 9; na [PR #1050](https://github.com/lucasbellinaso/electrical-engineering-virtual-lab/pull/1050)), sobre a [primeira parte](EEVL-DESKTOP-D6.md) (atualização online). Falta o piloto no laboratório, que só você consegue fazer.

## O que entrega

- **Uma release com os runtimes do Linux x64 e do Windows x64** (`build-release.mjs --runtime --runtime-dist win32-x64=<pasta>`). O runtime do Windows é o zip oficial do Electron da versão fixada, baixado por `desktop/scripts/fetch-runtime.mjs` e conferido com o SHA-256 que o próprio pacote `electron` fixado no `package-lock.json` traz (nunca um hash baixado junto). Um só índice assinado lista os dois runtimes: todas as instalações leem o mesmo índice online e sabem quando o seu runtime mudou.
- **Uma pasta de instalador por plataforma** (`desktop/scripts/split-release.mjs`): o mesmo índice assinado e os mesmos pacotes, só o runtime daquela plataforma e o seu script (`install.cmd` ou `install.sh`), com um `SHA256SUMS` próprio assinado com a mesma chave. A pasta só é feita a partir de uma release que aquela chave assinou (conferida inteira antes). O `install.sh` escolhe o runtime pela máquina em que roda.
- **Instalador `.exe` do Windows** (`desktop/scripts/build-installer.mjs`, script em `desktop/installer/eevl-desktop.nsi`), feito com NSIS diretamente, sem dependências novas de npm (o electron-builder usa o mesmo NSIS por baixo; escrever o script deixou o instalador fino e auditável). O `.exe`:
  - só é gerado a partir de uma pasta assinada por uma chave confiável e que tenha o runtime do Windows;
  - instala por máquina (`C:\Program Files\EEVL` por padrão), pede administrador e aceita instalação silenciosa: `eevl-desktop-setup-win32-x64.exe /S [/NOASSOC] [/D=C:\EEVL]`;
  - não traz chave nenhuma: se `%ProgramData%\EEVL\trust` não tiver a chave pública, para com uma mensagem e não instala nada;
  - desempacota a pasta numa pasta temporária e roda o instalador da própria release (`eevl-install.mjs install`, no Node do runtime), que confere cada arquivo com as chaves do computador e instala em uma transação (D3). Se falhar, nada muda. Essa conferência acontece depois que o `.exe` já roda como administrador, então **não substitui conferir o próprio `.exe` antes** (guia abaixo);
  - cria o atalho no menu Iniciar e registra a desinstalação em "Aplicativos instalados". Associa `.evlm` e `.evlib` ao EEVL (abrem no FastSim, D4) só quando nenhum outro programa é o padrão da extensão; se outro for, o EEVL só entra em "Abrir com". `/NOASSOC` deixa as associações de fora;
  - desinstalar é coordenado com o instalador da release (`eevl-install remove`): sob a trava da instalação, primeiro marca a instalação como em remoção (`removing.json`). Depois recusa enquanto o EEVL estiver aberto (registro de uso de um runtime deste computador ou de outro, numa instalação compartilhada), tira a marca e não remove nada. Senão remove o armazenamento e o programa. A marca fica até o último arquivo sair: enquanto isso nenhum EEVL abre a instalação e nada instala, atualiza ou limpa nela (um runtime que registrou uso depois da marca a vê e desiste). Só depois de todos os arquivos saírem o desinstalador apaga a marca, o atalho, as associações que ele mesmo criou (a de outro programa fica) e a entrada de desinstalação. Se algum arquivo não sair, a entrada e a marca ficam, e desinstalar de novo retoma, inclusive quando o runtime já foi apagado. Aí o próprio desinstalador segue o mesmo protocolo: grava a marca de remoção se ela não existir (instalação danificada), só depois olha a trava (se uma instalação estiver com ela, devolve a marca que gravou e não remove nada), recusa se uma versão anterior do EEVL (`runtime.prev`) ainda estiver aberta (o Windows não deixa renomear a pasta), e remove o resto, inclusive o que uma remoção interrompida deixou separado (`.removing-*`). A entrada de desinstalação só sai quando programa, armazenamento, versão anterior e esses restos não existem mais. Nunca remove os projetos e dados dos usuários (ficam no perfil de cada um), nem as chaves e a política da TI. Reinstalar um `.exe` mais novo por cima atualiza.
- **Workflow de release** (`.github/workflows/desktop-release.yml`): roda só quando você pede, na `main` (Actions → EEVL Desktop release → Run workflow), ou numa tag `desktop-v*` cujo commit está na `main`; nunca em PR nem em outro ramo. Tem três jobs:
  1. `build` monta a release **sem chave** (é ele que instala as dependências de npm e roda o build);
  2. `windows` instala, atualiza e desinstala instaladores de teste num Windows de verdade (abaixo);
  3. só então `sign`, no ambiente protegido `desktop-release`, recebe a chave. Ele não instala nada do npm nem roda arquivo nenhum do build: só scripts deste commit que usam os módulos do próprio Node (`sign-release.mjs`, `split-release.mjs`, `build-installer.mjs`), o makensis, o 7-Zip e o OpenSSL. Antes de usar a chave, confere que o segredo é a metade privada de `desktop/keys/<id>.pem`, a chave pública guardada no repositório. Assina a release, gera as duas pastas, o `.exe`, o zip do Windows, o tar.gz do Linux e um `SHA256SUMS` de tudo com assinatura, apaga a chave e cria uma **release em rascunho**, nunca marcada como a mais recente do repositório (essa é a do site).

  Isso não torna o build confiável por si: o que o `sign` assina é o que o `build` fez. Tira a chave do job que roda código de terceiros.
- **Canal de atualização** (`.github/workflows/desktop-channel.yml`, decisões em `desktop/scripts/channel-check.mjs`): quando você publica uma release `desktop-v*` do canal `stable`, copia os arquivos online dela para a release fixa `desktop-stable`, onde os computadores procuram atualização. Antes confere o `SHA256SUMS` assinado com a chave do repositório, a linha exata de cada arquivo copiado, a assinatura do índice e o canal; recusa um serial mais antigo e outro índice com o mesmo serial. Se o índice atual do canal não puder ser lido (erro de rede, 403, arquivo que falta), o job falha e nada é publicado: uma leitura que falhou nunca vale como canal vazio. A **primeira** publicação do canal, quando `desktop-stable` ainda não tem índice, é feita à mão (Actions → EEVL Desktop update channel → Run workflow, com a tag e `bootstrap` marcado); uma release publicada nunca começa o canal sozinha, e `bootstrap` é recusado se o canal já tem índice. A mesma release de novo retoma uma publicação que parou no meio. Os pacotes vão primeiro, o índice e a assinatura por último: um computador que olhar no meio encontra algo que não confere, recusa e tenta depois, nunca instala nada sem conferir. No fim baixa tudo de volta e confere; se algo falhar, o job falha e rodar de novo com a mesma tag termina.
- **Teste no Windows** (`.github/workflows/desktop-windows.yml` e `desktop/scripts/check-d6-windows.ps1`): em toda PR que mexe no instalador e antes de toda release. Um job Linux monta duas releases pequenas (serial 1 e 2), assina com uma chave feita só para aquela execução e gera os dois `.exe`. Um job `windows-latest` confere, como administrador: sem chave confiável o `.exe` sai com erro e não instala nada; instalação silenciosa; associação do `.evlm` e, com outro programa dono do `.evlib`, a dele mantida; atualização para o serial 2; desinstalação recusada com o EEVL aberto; desinstalação removendo só o que o instalador criou.

## O que você precisa fazer uma vez (só você)

1. **Gerar a chave institucional** num computador seu, fora da nuvem:
   ```sh
   openssl genpkey -algorithm ed25519 -out eevl-lab-2027.key      # a privada: guarde fora do repositório, com cópia segura
   openssl pkey -in eevl-lab-2027.key -pubout -out eevl-lab-2027.pem
   ```
   O nome do arquivo público (sem `.pem`) é o nome da chave: só letras minúsculas, números e hífens.
2. **Pôr a chave pública no repositório** em `desktop/keys/eevl-lab-2027.pem` (posso abrir a PR quando você me mandar o arquivo `.pem` público).
3. **Criar o ambiente** em Settings → Environments → `desktop-release`: revisor obrigatório (você), o segredo `EEVL_RELEASE_KEY` com o conteúdo da chave privada, a variável `EEVL_RELEASE_KEY_ID` com o nome (`eevl-lab-2027`) e, em "Deployment branches and tags", só a `main` e as tags `desktop-v*` (o workflow já recusa outras referências; a regra do ambiente é a segunda barreira).
4. **Rodar o workflow**, aprovar a execução, baixar o `.exe` do rascunho, conferir como no guia abaixo e instalar num Windows. Se tudo estiver bem, publicar a release **sem** marcar "Set as the latest release". Ao publicar, o canal `desktop-stable` é atualizado.
5. **Pôr a tag da release no site:** em `data/desktop.json`, `"tag": "desktop-v…"` (a tag da release publicada). A página `desktop.html` passa a mostrar os downloads daquela release (`/releases/download/<tag>/<arquivo>`), sempre os três arquivos da mesma versão. Posso abrir a PR quando você publicar.

## Guia para a TI (Windows)

**Primeiro conferir, depois executar.** O `.exe` roda como administrador antes de qualquer conferência do EEVL, e não tem assinatura Authenticode. Por isso a conferência dele é obrigatória e vem antes de tudo:

1. Baixe da **mesma** release `desktop-v…` os três arquivos: `eevl-desktop-setup-win32-x64.exe`, `SHA256SUMS` e `SHA256SUMS.sig`. Nunca misture arquivos de releases diferentes; baixe os três de novo se tiver dúvida.
2. Confira a assinatura da lista com a chave pública da instituição, que você recebeu por um canal seu (não da página da release):
   ```sh
   openssl pkeyutl -verify -pubin -inkey eevl-lab-2027.pem -rawin -in SHA256SUMS -sigfile SHA256SUMS.sig
   ```
   Tem que sair `Signature Verified Successfully`.
3. Confira o hash **exatamente desse arquivo** na lista (uma linha tem que existir e bater):
   ```sh
   grep -x '[0-9a-f]\{64\}  eevl-desktop-setup-win32-x64.exe' SHA256SUMS | sha256sum -c --strict -
   ```
   No PowerShell: `(Get-FileHash eevl-desktop-setup-win32-x64.exe -Algorithm SHA256).Hash.ToLower()` tem que ser igual ao hash da linha `eevl-desktop-setup-win32-x64.exe` de `SHA256SUMS`. Não use `--ignore-missing` sozinho: ele aceita uma lista que nem cita o arquivo.
4. Se qualquer passo falhar, **não execute** o `.exe`. Só então:

```bat
mkdir "%ProgramData%\EEVL\trust"
copy eevl-lab-2027.pem "%ProgramData%\EEVL\trust\"
eevl-desktop-setup-win32-x64.exe /S
```

`/NOASSOC` instala sem associar `.evlm` e `.evlib`. Para desinstalar em modo silencioso: `"C:\Program Files\EEVL\uninstall.exe" /S` (falha sem remover nada se o EEVL estiver aberto em algum lugar).

O zip `eevl-desktop-win32-x64.zip` é a mesma pasta com `install.cmd`, para quem prefere instalar sem `.exe` (como na D3); confira o zip do mesmo jeito antes de desempacotar. O restante do guia (política, atualização, janela de manutenção) está na [primeira parte](EEVL-DESKTOP-D6.md).

## O que foi testado (01/01/2027)

Na nuvem (Linux x64), com os runtimes reais, por `desktop/scripts/check-d6-installer.mjs` (no CI do desktop também):

| Verificação | Resultado |
|---|---|
| Runtime do Windows | zip oficial do Electron 45.8.3 baixado e conferido com o SHA-256 fixado no pacote `electron` |
| Release | uma release assinada com `runtime-linux-x64` e `runtime-win32-x64`, pasta online incluída |
| Pastas por plataforma | a do Windows sem o runtime do Linux (e vice-versa), assinatura do `SHA256SUMS` conferida com OpenSSL |
| `.exe` | gerado com NSIS 3.09 (avisos tratados como erro); desempacotado com 7-Zip, tem exatamente a pasta assinada do Windows, byte a byte, mais o desinstalador; o instalador da release aceita a pasta carregada; release em LZMA sólido: 116 MiB |
| Pasta do Linux | instalada pelo seu `install.sh`; o runtime instalado lista o FastSim |
| Antes de desinstalar (`eevl-install remove`, com o runtime instalado) | recusado enquanto um runtime tem registro de uso; depois remove o armazenamento sob a trava |
| Assinatura em job separado (`sign-release.mjs`) | assina uma release feita sem chave; recusa pasta já assinada e chave que não é a metade privada da pública; a pasta assinada passa no `verify` |
| Canal `desktop-stable` (`tests/desktop-channel.test.mjs`) | canal sem índice só com `bootstrap`; índice do canal que não pôde ser baixado: recusa, mesmo para uma release mais antiga; `bootstrap` com índice presente: recusa; canal mais antigo: publica; serial mais antigo ou outro índice com o mesmo serial: recusa; parado depois do índice novo: retoma e, na leitura de volta, o canal pela metade aparece como quebrado até terminar; arquivo alterado, lista alterada depois de assinada, chave de outra pessoa, canal beta e arquivo faltando: recusados; leitura de volta com outro índice ou pacote diferente ou faltando: falha |
| Desinstalação pela metade (Node e Windows) | com a marca de remoção, um runtime que abre depois não abre; instalar por cima é recusado até desinstalar de novo, que retoma; sem runtime e sem marca, com uma instalação segurando a trava: recusa, a marca gravada pelo desinstalador volta a sair e nada é removido (Windows) |
| Testes de Node (`tests/desktop-release-platforms.test.mjs`) | índice com os dois runtimes e os dois scripts; runtime falso ou de macOS recusado; pasta de uma plataforma com o mesmo índice e o próprio `SHA256SUMS`; arquivo plantado no lugar do outro runtime recusado; pasta de outra plataforma instala os pacotes sem runtime; dividir só com a chave que assinou; `.exe` só de pasta assinada por chave confiável e com runtime do Windows |

O Wine não roda neste contêiner, então aqui o `.exe` não foi executado. Quem executa é o job `windows-latest` do CI (acima), em toda PR que mexe no instalador. Na PR #1083 ele passou em todos os passos: sem chave confiável o instalador sai com código 2 e não instala nada; instalação silenciosa com release assinada e FastSim, atalho, entrada de desinstalação, `.evlm` associado e o `.evlib` de outro programa mantido (EEVL em "Abrir com"); atualização para o serial 2; desinstalação recusada (código 2) com um registro de uso de outro processo, sem remover nada; desinstalação removendo programa, armazenamento, atalho, entrada e associações do EEVL, mantendo a do outro programa e as chaves da TI. A primeira execução achou um erro que o Linux não mostrava: a entrada de desinstalação ia para a parte de 32 bits do registro (`WOW6432Node`); corrigido com `SetRegView 64`. Abrir pelo menu Iniciar e abrir um `.evlm` com dois cliques, com uma pessoa na frente, ficam para você num Windows.

## Limites

- **Sem assinatura Authenticode:** o Windows mostra "editor desconhecido" (SmartScreen). Isso não é motivo para ignorar o aviso: a conferência obrigatória é a do guia acima (assinatura Ed25519 do `SHA256SUMS` e o hash do `.exe`), antes de executar.
- **Runtime online:** continua pelo instalador completo (o `.exe` novo por cima), como na primeira parte.
- **ARM64:** etapa D9. **macOS:** fora do escopo (no Mac, a PWA).

## Decisões para o Lucas (com a recomendação seguida até a resposta)

1. **Certificado Authenticode** para o `.exe`. Recomendo ficar sem por enquanto: custa dinheiro e exige conta com uma autoridade certificadora; para o laboratório, a TI instala em modo silencioso e confere com OpenSSL. Vale rever se o `.exe` for distribuído para alunos instalarem em casa.
2. **Release em rascunho**, publicada à mão depois de testar no Windows. Recomendo assim, para nenhuma versão chegar aos computadores sem alguém instalar antes.
3. **Aplicativos da release:** os cinco conferidos na D5 (FastSim, Scripts, SisoApp, MRAC Design e Lecture), mais o AI Connection (as ferramentas do servidor MCP da [D7](EEVL-DESKTOP-D7.md)). Os outros entram quando forem conferidos no desktop; a lista é um campo do workflow.
4. **Instalação por máquina** em `Program Files` (laboratório gerenciado pela TI, alunos sem permissão de gravar). Uma opção por usuário, para casa, pode vir depois.

# Build, empacotamento e distribuição — Banana Ani 1.5.3

Este guia cobre como gerar, testar e publicar o Banana Ani no Windows. Todos os artefatos de build (`out/`, `release/`, `dist/`, `node_modules/`) ficam fora do repositório público pelo `.gitignore`.

## 1. Requisitos

| Ferramenta | Versão / observação |
| --- | --- |
| Windows | 10 ou 11 x64 |
| Node.js | 26.13.1 (versão validada e usada no CI; `node:sqlite` é usado no app e nos testes) e npm |
| Inno Setup | 6 (`ISCC.exe`) para compilar o instalador |
| Git / GitHub CLI | Git para versionar; `gh` autenticado (`gh auth login`) apenas para publicar no GitHub |

O projeto não usa módulos nativos compilados. O banco local usa `node:sqlite` embutido no Electron/Node; o `electron-builder` apenas empacota o runtime Electron 45.8.2; o servidor/publisher em `server/` usa Node puro (Node ≥ 20, sem dependências externas).

O `scripts/build-installer.mjs` procura o `ISCC.exe` em `C:\Program Files (x86)\Inno Setup 6\`, `C:\Program Files\Inno Setup 6\` e na variável `INNO_SETUP_ISCC`.

## 2. Dependências e desenvolvimento

```powershell
npm ci
npm run dev        # electron-vite dev com hot reload
npm run typecheck  # TypeScript (tsconfig.node.json + tsconfig.web.json)
npm run build      # compila main, preload e renderer em out/
```

`npm run build` gera `out/main/index.js`, `out/preload/index.js` e `out/renderer/` (HTML, JS, CSS e fontes). Não há etapa nativa.

## 3. Ícones

A fonte do logo é `resources/icon.svg` (banana com selo de play). Para regenerar os ícones derivados:

```powershell
npm run icons
```

`scripts/generate-icons.mjs` usa `sharp` e `png-to-ico` para gerar:

- `build/icon.ico` — multi-resolução (16, 24, 32, 48, 64, 128 e 256 px), usado no executável e no instalador;
- `build/icon.png` (512 px) e `build/icon-512.png` (512 px);
- `resources/icon.png` (256 px, embutido como `resources/icon.png` no pacote) e `resources/icon-64.png` (64 px).

Os ícones já estão versionados; rode o comando apenas se alterar o SVG. Em desenvolvimento no Windows, a janela, a bandeja e o mini player usam `build/icon.ico` (`windowIconPath`) e o AUMID `com.bananaani.pc.dev` para não herdarem o ícone do Electron; no pacote valem `resources/icon.ico` (copiado de `build/icon.ico` por `extraResources`), o ícone embutido no `BananaAni.exe` e o AUMID `com.bananaani.pc.app`. O AppId do instalador e o marcador `bananaani-install.json` continuam `com.bananaani.pc`; os atalhos do Menu Iniciar e da Área de Trabalho recebem `AppUserModelID: com.bananaani.pc.app`. As notificações usam `resources/icon.png`.

## 4. Configuração de build

### `electron-builder.yml`

| Campo | Valor |
| --- | --- |
| `appId` | `com.bananaani.pc` |
| `productName` | `Banana Ani` (define `%APPDATA%\Banana Ani` como `userData`) |
| `copyright` | `Copyright © 2026 Banana Ani` |
| `directories.output` | `release` (padrão; veja a seção 5 para gerar em pasta temporária) |
| `directories.buildResources` | `build` |
| `files` | `out/**/*` e `package.json` |
| `extraResources` | `resources/icon.png` → `resources/icon.png` e `build/icon.ico` → `resources/icon.ico` |
| `asar` / `compression` | `true` / `normal` |
| `electronLanguages` | `pt-BR`, `en-US` |
| `win.icon` | `build/icon.ico` |
| `win.executableName` | `BananaAni` (gera `BananaAni.exe`) |
| `win.requestedExecutionLevel` | `asInvoker` (sem elevação) |
| `win.legalTrademarks` | `Banana Ani` |

### `electron.vite.config.ts`

No momento do build, duas variáveis são embutidas no processo principal via `define`:

| Variável de build | Constante embutida | Padrão |
| --- | --- | --- |
| `BANANAANI_UPDATE_URL` | `__BANANAANI_BUILD_UPDATE_URL__` | vazio |
| `BANANAANI_INSTALLER_APP_ID` | `__BANANAANI_BUILD_INSTALLER_APP_ID__` | `com.bananaani.pc` |

- `BANANAANI_UPDATE_URL` define a URL do manifesto de atualizações embutida no build. O `AppService` só usa esse valor quando `app.isPackaged` é verdadeiro; em desenvolvimento e nos testes E2E/QA valem `BANANAANI_UPDATE_URL` do ambiente ou `settings.updateServerUrl`. O build 1.5.3 foi gerado com `https://tgcgore-cyber.github.io/banana-ani-updates/latest.json`.
- `BANANAANI_INSTALLER_APP_ID` permite gerar builds de QA com outro AppId de marcador (por exemplo, para testar autoatualização em sandbox sem tocar na instalação real). O valor padrão é `com.bananaani.pc`.

Variáveis de ambiente lidas em tempo de execução (úteis em QA/testes; não são gravadas no build):

| Variável | Efeito |
| --- | --- |
| `BANANAANI_USER_DATA` | Isola a pasta `userData` do app |
| `BANANAANI_API_BASE` / `BANANAANI_MANGADEX_API_BASE` | Apontam as APIs para o mock local |
| `BANANAANI_UPDATE_URL` | Sobrescreve o servidor de atualizações (prioridade máxima) |
| `BANANAANI_TEST_SESSION` | Semeia sessão de teste; só funciona com `!app.isPackaged` e `BANANAANI_USER_DATA` |
| `BANANAANI_DISABLE_AUTO_UPDATE=1` | Desliga o download/instalação automática (a checagem/banner continua) |

## 5. Empacotamento (electron-builder)

`npm run package` executa `electron-vite build` e depois `electron-builder --win --dir --config electron-builder.yml`. O comando padrão gravaria em `release/win-unpacked/`.

> **Cuidado com artefatos legados:** em workspaces que preservam builds antigos, `release/win-unpacked/` pode conter outro aplicativo. Nunca sobrescreva pastas ou executáveis existentes. Gere sempre em uma saída temporária e copie para uma pasta com o nome/versão novos.

Fluxo seguro usado na 1.5.3:

```powershell
$env:BANANAANI_UPDATE_URL = 'https://tgcgore-cyber.github.io/banana-ani-updates/latest.json'
$env:CSC_IDENTITY_AUTO_DISCOVERY = 'false'
$dist = Join-Path $env:TEMP 'opencode\banana-ani-dist-1.5.3'
if (Test-Path -LiteralPath $dist) { Remove-Item -LiteralPath $dist -Recurse -Force }

npm run package -- "--config.directories.output=$dist"
# Resultado: $dist\win-unpacked\BananaAni.exe + runtime + resources\ (inclui resources\icon.ico)

$target = 'release\win-unpacked-BananaAni-1.5.3'
if (Test-Path -LiteralPath $target) { throw "Destino ja existe: $target" }
Copy-Item -LiteralPath (Join-Path $dist 'win-unpacked') -Destination $target -Recurse
Remove-Item Env:BANANAANI_UPDATE_URL, Env:CSC_IDENTITY_AUTO_DISCOVERY
```

Observações:

- `CSC_IDENTITY_AUTO_DISCOVERY=false` evita que o electron-builder use algum certificado instalado na máquina. O build 1.5.3 é **sem assinatura** (veja a seção 10).
- `--config.directories.output=...` é repassado ao electron-builder pelo `npm run package --`; o `electron-vite build` continua usando `out/`.
- A pasta final contém 21 arquivos (329.712.876 bytes), incluindo `BananaAni.exe`, `resources/app.asar`, `resources/icon.ico`, `resources/icon.png`, locales `pt-BR`/`en-US` e o runtime Electron/Chromium.
- `npm run package` sem override só deve ser usado em um clone limpo, onde `release/win-unpacked/` ainda não existe ou pertence ao próprio Banana Ani.

Metadados do executável 1.5.3 (`(Get-Item release\win-unpacked-BananaAni-1.5.3\BananaAni.exe).VersionInfo`):

- `FileDescription`: `Banana Ani`
- `ProductName`: `Banana Ani`
- `FileVersion`: `1.5.3`
- `ProductVersion`: `1.5.3.0`
- `CompanyName`: `Banana Ani`

## 6. Instalador (Inno Setup 6)

`npm run installer` executa `scripts/build-installer.mjs`, que compila `build/installer.iss` com o `ISCC.exe` encontrado. Por padrão ele exige `release/win-unpacked/BananaAni.exe` e grava `release/BananaAni-Setup-<versão>.exe`.

Para usar outra pasta descompactada e/ou outra pasta de saída, defina `BANANAANI_UNPACKED_DIR` e `BANANAANI_OUTPUT_DIR`. Quando os caminhos diferem do padrão, o script gera um `build/installer.build-<pid>.iss` temporário com `Source` e `OutputDir` substituídos, compila e apaga o temporário.

Compilação da 1.5.3 (a partir de `release/win-unpacked-BananaAni-1.5.3`):

```powershell
$env:BANANAANI_UNPACKED_DIR = 'release\win-unpacked-BananaAni-1.5.3'
$env:BANANAANI_OUTPUT_DIR = 'release'
npm run installer
# Resultado: release\BananaAni-Setup-1.5.3.exe (109.818.505 bytes)
Remove-Item Env:BANANAANI_UNPACKED_DIR, Env:BANANAANI_OUTPUT_DIR
```

### O que o instalador faz (`build/installer.iss`)

| Item | Comportamento |
| --- | --- |
| Nome / AppId | `Banana Ani`, AppId `com.bananaani.pc`, `AppUserModelID` `com.bananaani.pc.app`, versão `1.5.3` (constantes no topo do `.iss`; atualize junto com `package.json` a cada versão) |
| Idioma | Português do Brasil (`BrazilianPortuguese.isl`), assistente moderno |
| Instalação | `PrivilegesRequired=lowest` (por usuário, sem administrador); `DefaultDirName={autopf}\Banana Ani` → `%LOCALAPPDATA%\Programs\Banana Ani` |
| Atalhos | Menu Iniciar (`Banana Ani.lnk`) e Área de Trabalho (tarefa `desktopicon`, marcável), ambos com `AppUserModelID: com.bananaani.pc.app` |
| Atualização sobre versão anterior | `UsePreviousAppDir=yes`, `UsePreviousTasks=yes`, `CloseApplications=yes`, `RestartApplications=no` |
| Arquitetura / SO | x64 compatível, Windows 10+ |
| Marcador | `{app}\bananaani-install.json` com `{"appId":"com.bananaani.pc","version":"1.5.3"}` no pós-instalação; é o que habilita a autoatualização real |
| Relançar após atualização silenciosa | `[Run]` com `Check: ShouldRelaunchAfterUpdate` executa `{app}\BananaAni.exe` somente quando o instalador recebe `/RELAUNCH=1` |
| Desinstalação | `unins000.exe`; remove programa, atalhos, marcador e registro de desinstalação; **preserva** `%APPDATA%\Banana Ani` |
| Metadados | ProductName `Banana Ani`, FileVersion `1.5.3.0`, ProductVersion `1.5.3`, CompanyName `Banana Ani` |

Execução silenciosa manual (por exemplo, em instalação automatizada):

```powershell
.\BananaAni-Setup-1.5.3.exe /VERYSILENT /SUPPRESSMSGBOXES /NORESTART
```

Autoatualização (comando gerado pelo `UpdateManager`):

```text
BananaAni-Setup-<versão>.exe /VERYSILENT /SUPPRESSMSGBOXES /NORESTART /NOCLOSEAPPLICATIONS /RELAUNCH=1 /LOG=<caminho>\install-<versão>.log
```

`/NOCLOSEAPPLICATIONS` evita que o Restart Manager do Windows tente fechar o Electron multiprocesso durante a instalação silenciosa; o próprio app encerra depois que o instalador confirma o início. A desinstalação está documentada na seção 8.

## 7. Artefatos gerados da 1.5.3

| Arquivo | Tamanho | SHA-256 |
| --- | --- | --- |
| `release/BananaAni-Setup-1.5.3.exe` | `109.818.505` bytes (104,7 MiB) | `BE187466C615ECD20E1074FBB1FC98304844AE83B39D9F6491824A9AF76AC92C` |
| `release/win-unpacked-BananaAni-1.5.3/BananaAni.exe` | `251.258.368` bytes | `7E949C2C8EDC80F112F893D946925442EAD0A877A0EEC7F3F2072D4FF1605B45` |
| `release/win-unpacked-BananaAni-1.5.3/resources/app.asar` | `3.877.627` bytes | `451121446101FDCC44F351C4B9E4D0DC84C1DB21E2AF59B8FCB7552D4C787DF8` |
| `release/win-unpacked-BananaAni-1.5.3/resources/icon.ico` | `372.526` bytes | `B5D2DF25C4D5B22013FA5223D69BB5F7CAC0B2377AC3456D98B6F71FB63A4D4F` |
| `release/win-unpacked-BananaAni-1.5.3/resources/icon.png` | `38.089` bytes | `00DFA6F81949FAAE5FA091A24C9FB98D1B95332E212CC99D641EE498FAF52E7C` |
| `release/win-unpacked-BananaAni-1.5.3/` (pacote) | 21 arquivos, `329.712.876` bytes | — (confira os arquivos individuais acima) |

O instalador 1.5.3 foi verificado com `Get-AuthenticodeSignature` como `NotSigned` (sem assinatura Authenticode), assim como o `BananaAni.exe` do pacote.

Os artefatos das versões anteriores (`release/BananaAni-Setup-1.5.2.exe`, `release/win-unpacked-BananaAni-1.5.2/`, `release/BananaAni-Setup-1.5.1.exe`, `release/win-unpacked-BananaAni-1.5.1/`, `release/BananaAni-Setup-1.5.0.exe`, `release/win-unpacked-BananaAni-1.5.0/`, `release/BananaAni-Setup-1.4.5.exe`, `release/win-unpacked-BananaAni-1.4.5/` e as releases `v1.5.2`/`v1.5.1`/`v1.5.0`/`v1.4.5`) foram preservados sem alteração (tamanhos e SHA-256 conferidos antes/depois do build).

O `app.asar` contém o build de `out/` (main com `banana-ani.db`, URL do manifesto público, `appId`, contrato auth v3, endpoints v3 de episódios/stream e de capítulos de mangás embutidos; preload com `window.bananaAni`; renderer React), e o pacote inclui `resources/icon.ico` para o ícone da janela/barra de tarefas no Windows. O pacote novo não contém referências aos identificadores legados de banco ou bridge.

### Conferir hashes

```powershell
Get-FileHash release\BananaAni-Setup-1.5.3.exe -Algorithm SHA256
Get-FileHash release\win-unpacked-BananaAni-1.5.3\BananaAni.exe -Algorithm SHA256
Get-FileHash release\win-unpacked-BananaAni-1.5.3\resources\app.asar -Algorithm SHA256
Get-FileHash release\win-unpacked-BananaAni-1.5.3\resources\icon.ico -Algorithm SHA256
(Get-Item release\win-unpacked-BananaAni-1.5.3\BananaAni.exe).VersionInfo | Format-List
Get-AuthenticodeSignature release\BananaAni-Setup-1.5.3.exe | Format-List Status, StatusMessage
```

O pacote/instalador gerado serve de referência local e para o smoke test (`npm run test:installed`). A distribuição pública é feita preferencialmente pelo GitHub Releases (`release/` não é versionado).

## 8. Instalação, migração e desinstalação

### Instalação limpa

1. Execute `BananaAni-Setup-1.5.3.exe` (usuário comum; UAC não é necessário).
2. O app fica em `%LOCALAPPDATA%\Programs\Banana Ani\BananaAni.exe`; os dados ficam em `%APPDATA%\Banana Ani`.
3. Para validar sem tocar nos dados reais, use `BANANAANI_USER_DATA` apontando para uma pasta temporária; o `scripts/smoke-installed.mjs` faz isso automaticamente.

### Migração de dados do TomaPC 1.3.0

O Banana Ani não lê automaticamente a pasta antiga. O roteiro completo (fechar o app antigo, backup, copiar banco/preferências, ajustar servidor antigo, entrar novamente e só então desinstalar o antigo) está no [README](../README.md#migração-do-tomapc-130). Pontos técnicos:

- `%APPDATA%\Tomato PC\tomato.db` → `%APPDATA%\Banana Ani\banana-ani.db` (e `-wal`/`-shm` → `banana-ani.db-wal`/`banana-ani.db-shm`, se existirem). Em instalações novas da 1.3.0, a origem pode ser `%APPDATA%\TomaPC`.
- Copiar também `Preferences`; `manga-pages` é opcional. O `session.json` antigo não restaura o login no app novo (o token criptografado não pôde ser descriptografado após a troca de identidade; o arquivo original fica preservado na pasta antiga), e as chaves antigas de `Local Storage` normalmente não são reaproveitadas porque a interface usa origem local com porta aleatória — refaça o login e reajuste preferências do leitor se necessário.
- O banco tem 16 tabelas (as novas, incluindo `downloads`, são criadas automaticamente; `history.completed` e `anime_intro` em formato de intervalo `{ start, end }` são migrados na abertura); `settings` é um JSON com 25 chaves (o legado `introDuration` é descartado). A normalização troca `accent: "tomato"` por `banana`; o `localStorage` só migra as chaves antigas se elas estiverem presentes na mesma origem.
- Se `updateServerUrl` estiver preenchido com um manifesto antigo, limpe-o ou troque por `https://tgcgore-cyber.github.io/banana-ani-updates/latest.json`; o campo tem prioridade sobre a URL embutida no build. Na migração real, `updateServerUrl` foi limpo e `accent` ajustado para `banana` antes de abrir o app.

### Desinstalação

```powershell
# Configurações do Windows > Aplicativos > Banana Ani > Desinstalar
# ou execute o unins000.exe na pasta de instalação
```

O desinstalador remove `BananaAni.exe`, runtime, atalhos, marcador e registro de desinstalação, mas preserva `%APPDATA%\Banana Ani`. Para apagar também os dados, remova essa pasta manualmente depois.

## 9. Atualizações e publicação

### Manifesto e resolução do servidor

O manifesto `latest.json` tem os campos `version` (obrigatório), `url` (opcional para aviso, obrigatório para autoatualização), `sha256` (64 hex), `size`, `notes` (até 2000 caracteres) e `publishedAt` (adicionado pelos publicadores). Exemplo de manifesto publicado pela 1.5.3:

```json
{
  "version": "1.5.3",
  "url": "https://github.com/tgcgore-cyber/banana-ani-updates/releases/download/v1.5.3/BananaAni-Setup-1.5.3.exe",
  "sha256": "be187466c615ecd20e1074fbb1fc98304844ae83b39d9f6491824a9af76ac92c",
  "size": 109818505,
  "notes": "Banana Ani 1.5.3 — correção da lista de capítulos de mangás e do ícone na barra de tarefas.\n\n• Capítulos de mangás agora usam o endpoint v3 oficial do Tomato Animes (GET /v3/mangas/{id}/chapters?order=&limit=100&offset=), com paginação por offset/has_more e complemento em ordem decrescente até o limite de offset 1000 — o mesmo contrato do aplicativo Android.\n• Sessões antigas (só token) continuam usando o endpoint legado como compatibilidade quando a API v3 recusa o token; sessões v3 nunca caem no legado e exibem mensagens claras para 401/403/404.\n• Ícone da barra de tarefas corrigido no pacote: novo AppUserModelID com.bananaani.pc.app, atalhos do Menu Iniciar/Área de Trabalho com AppUserModelID e resources/icon.ico incluído no pacote. Se um botão antigo estiver fixado na barra de tarefas, desfixe e fixe novamente.\n• Nenhuma alteração nas demais funções; o timer de sono continua fora do escopo.\n• Instalador sem assinatura Authenticode: confira o SHA-256 publicado antes de executar.",
  "publishedAt": "2026-12-28T21:56:18.423Z"
}
```

Prioridade de resolução (`resolveUpdateServer` em `src/shared/version.ts`):

1. `BANANAANI_UPDATE_URL` no ambiente de execução (`source: "env"`);
2. `settings.updateServerUrl` salvo em **Configurações → Atualizações do aplicativo** (`source: "settings"`; validado como HTTPS ou HTTP apenas em loopback, sem credenciais, até 2048 caracteres);
3. URL embutida no build (`source: "build"`), usada apenas com `app.isPackaged`.

Sem nenhuma delas, o status é `not-configured` e nenhum banner aparece.

### Checagem e autoatualização

- O renderer agenda a checagem cerca de 4 s após abrir, a cada 6 h enquanto aberto e ao voltar o foco/visibilidade após ≥30 min (`src/shared/updateSchedule.ts`). Chamadas simultâneas são deduplicadas no `AppService`.
- Cópias instaladas pelo Inno Setup no Windows com marcador `bananaani-install.json` contendo `{"appId":"com.bananaani.pc"}` são elegíveis quando o manifesto traz `url` segura e `sha256` (e tamanho válido). O download acontece em `%TEMP%\BananaAni-Update` (`<userData>\updates` quando `BANANAANI_USER_DATA` está definido): grava `.part`, confere tamanho e SHA-256 em tempo constante, renomeia para `BananaAni-Setup-<versão>.exe` e só então executa o instalador em silêncio com `/RELAUNCH=1`.
- Falhas descartam o `.part` e não executam nada; tentativas por versão têm cooldown de 2 h (`attempt.json`) para evitar laço.
- Se o switch “Baixar e instalar atualizações automaticamente” estiver desligado, se a cópia não for instalada (portátil/desenvolvimento) ou se faltar `url`/`sha256`, o app apenas mostra o banner e o botão para abrir a página de download.

### Publicar no GitHub Pages + Releases (padrão)

URLs públicas da 1.5.3 no repositório `tgcgore-cyber/banana-ani-updates`:

| Item | URL |
| --- | --- |
| Manifesto | `https://tgcgore-cyber.github.io/banana-ani-updates/latest.json` |
| Página | `https://tgcgore-cyber.github.io/banana-ani-updates/` |
| Release | `https://github.com/tgcgore-cyber/banana-ani-updates/releases/tag/v1.5.3` |
| Instalador | `https://github.com/tgcgore-cyber/banana-ani-updates/releases/download/v1.5.3/BananaAni-Setup-1.5.3.exe` |
| Checksums | `https://github.com/tgcgore-cyber/banana-ani-updates/releases/download/v1.5.3/SHA256SUMS.txt` |

As releases `v1.5.2`, `v1.5.1`, `v1.5.0` e `v1.4.5` e seus assets permanecem publicados sem alteração.

Pré-requisito: `gh auth status` autenticado com escrita no repositório (token fica no keyring do `gh`, nunca no projeto). O repositório precisa ser público para Pages e download anônimo. O destino padrão é `tgcgore-cyber/banana-ani-updates` e pode ser trocado por `--repo owner/repo` ou `BANANAANI_GITHUB_REPO`.

```powershell
npm run update-publish-github -- "release\BananaAni-Setup-1.5.3.exe" --version 1.5.3 --notes-file notas.txt
# ou: npm run update-publish-github -- "release\BananaAni-Setup-<versão>.exe" --version <versão> --notes-file notas.txt
```

O `server/publish-github.mjs`:

1. valida a versão e exige que o instalador se chame `BananaAni-Setup-<versão>.exe`, exista, não esteja vazio e tenha até 512 MiB;
2. calcula tamanho e SHA-256 em streaming (o arquivo de origem não é alterado);
3. confere o login do `gh` e o GitHub Pages (ativa a fonte na branch `gh-pages` se ainda não existir);
4. cria/atualiza a release `v<versão>` com `BananaAni-Setup-<versão>.exe`, `latest.json` e `SHA256SUMS.txt`, marcada como latest;
5. confere a URL pública do asset via `HEAD`/`Range` HTTPS até o host final e o `Content-Length`;
6. grava `latest.json`, `index.html` e `README.md` no branch `gh-pages` pela Contents API;
7. aguarda o Pages servir o manifesto novo com os mesmos `version`, `url`, `sha256`, `size`, `publishedAt` e `notes` (polling de 4 s, limite de 180 s) antes de retornar sucesso.

Reexecutar a mesma versão é idempotente: os assets são reenviados com `--clobber`, a release é editada e o Pages é regravado. A página pública gerada exibe o SHA-256, o link para `SHA256SUMS.txt`, o passo a passo do SmartScreen e o aviso de que o instalador não é assinado. Opções completas em [`server/README.md`](../server/README.md).

### Servidor local opcional

O servidor em Node puro (`server/update-server.mjs`) continua disponível para loopback ou hospedagem própria atrás de proxy HTTPS:

```powershell
powershell -NoProfile -ExecutionPolicy Bypass -File server\install-server.ps1
node server\publish.mjs "release\BananaAni-Setup-1.5.3.exe" --version 1.5.3 --notes "..."
# remover do logon (preserva server\data): ...\uninstall-server.ps1
```

Endpoints, flags e variáveis `BANANAANI_UPDATE_*`/`BANANAANI_PUBLIC_BASE_URL` estão em [`server/README.md`](../server/README.md). O GitHub Pages não depende desse servidor.

## 10. Assinatura de código

O build 1.5.3 **não tem assinatura Authenticode**. O Windows SmartScreen pode avisar na primeira execução; o usuário deve conferir o SHA-256 publicado no README, na página de atualizações, no `latest.json` e no `SHA256SUMS.txt` da release (“Mais informações” → “Executar assim mesmo” apenas após conferir). A página pública e o README trazem o passo a passo desse aviso.

Sem assinatura, a verificação de integridade e origem é reforçada por: hashes SHA-256 publicados em múltiplos lugares; arquivo `SHA256SUMS.txt` na release; build em CI a partir do código público; e atestação de proveniência do GitHub (`gh attestation verify`) para o instalador gerado pelo workflow de CI. A atestação comprova que o arquivo foi produzido por aquele workflow/commit no GitHub, mas **não substitui a assinatura Authenticode** e não é emitida para o instalador 1.5.3 publicado (gerado localmente).

A candidatura no **SignPath Foundation** foi analisada e **não aprovada** em dezembro de 2026 (o programa exige mais visibilidade/adoção pública). O projeto **não tem certificado de assinatura de código**. O workflow [`.github/workflows/build.yml`](../.github/workflows/build.yml) continua gerando o instalador em CI **sem assinatura** como artifact; não anuncie builds como assinados enquanto um certificado não for obtido. Requisitos, motivo da recusa e opções estão em [`SIGNPATH.md`](SIGNPATH.md). Não anuncie builds como assinados antes de `Get-AuthenticodeSignature` retornar `Valid` com o certificado do provedor.

## 11. Build em CI (GitHub Actions)

O workflow [`.github/workflows/build.yml`](../.github/workflows/build.yml) roda em `windows-latest` com Node.js 26.13.1, em `push` para `main`/tags `v*` e `workflow_dispatch`, com as actions fixadas por SHA. Etapas:

1. `npm ci`, `npm run typecheck` e `npm run test:unit`;
2. `npm run package` com `BANANAANI_UPDATE_URL=https://tgcgore-cyber.github.io/banana-ani-updates/latest.json` e `CSC_IDENTITY_AUTO_DISCOVERY=false`;
3. localiza o Inno Setup 6 do runner (ou instala via Chocolatey) e executa `npm run installer`;
4. confere `ProductName`, `CompanyName` e versão do instalador e do `BananaAni.exe`; grava `release/ci-build.json` (commit, run, tamanho, SHA-256 e status Authenticode) e `release/SHA256SUMS.txt`;
5. gera a atestação de proveniência do GitHub (`actions/attest-build-provenance`) para `release/BananaAni-Setup-*.exe`;
6. anexa o artifact `banana-ani-windows-installer` (retenção de 14 dias) com o instalador, `SHA256SUMS.txt` e `ci-build.json`.

O build de CI é **sem assinatura Authenticode**; o SHA-256 gerado em CI identifica aquele artifact e não altera os hashes publicados da 1.5.3 (build local de referência). A atestação de proveniência vale para o artefato gerado pelo workflow (não para o instalador 1.5.3 local) e pode ser conferida com `gh`:

```powershell
gh workflow run build.yml
gh run list --workflow build.yml --limit 1
gh run watch <run-id>
gh run download <run-id> -n banana-ani-windows-installer -D ci-artifact
gh attestation verify "ci-artifact\BananaAni-Setup-1.5.3.exe" --repo tgcgore-cyber/banana-ani
```

## 12. Checklist de reconstrução a partir do zero

```powershell
npm ci
npm run typecheck
npm run test:unit

$env:BANANAANI_UPDATE_URL = 'https://tgcgore-cyber.github.io/banana-ani-updates/latest.json'
npm run build
Remove-Item Env:BANANAANI_UPDATE_URL

npm run test:e2e
# QA visual: se não quiser cópias locais em docs/evidencias (ignorado pelo git), defina VISUAL_QA_PUBLISH=0
npm run test:visual
```

Depois, seguindo as seções 5–7:

1. gerar o pacote em pasta temporária com `npm run package -- "--config.directories.output=$dist"` e copiar para `release/win-unpacked-BananaAni-<versão>` (sem sobrescrever legados);
2. rodar `npm run installer` com `BANANAANI_UNPACKED_DIR`/`BANANAANI_OUTPUT_DIR`;
3. rodar `npm run test:installed` (usa por padrão `release/win-unpacked-BananaAni-1.5.3/BananaAni.exe` ou o caminho passado como argumento);
4. conferir os hashes e metadados da seção 7;
5. publicar com `npm run update-publish-github -- "release\BananaAni-Setup-<versão>.exe" --version <versão> --notes "..."`;
6. validar as URLs públicas (`latest.json`, página, release e asset), conferir `HEAD`/tamanho e SHA-256 do asset;
7. se aplicável, validar a instalação real com backup prévio e confirmar `bananaani-install.json`, login e dados preservados. Evidências locais (capturas, relatórios, logs) devem ficar em `docs/evidencias/`, ignorada pelo Git, e nunca conter tokens/senhas.

## 13. Solução de problemas

| Sintoma | Causa provável | Ação |
| --- | --- | --- |
| `Inno Setup 6 (ISCC.exe) não encontrado` | Inno Setup não instalado ou fora dos caminhos padrão | Instale o Inno Setup 6 ou defina `INNO_SETUP_ISCC` com o caminho do `ISCC.exe` |
| `Pacote não encontrado em ... (BananaAni.exe ausente)` | `npm run package` não foi executado ou a pasta não corresponde | Gere o pacote e ajuste `BANANAANI_UNPACKED_DIR` |
| `npm run package` sem override quer gravar em `release/win-unpacked` | Saída padrão do electron-builder | Use `--config.directories.output=<pasta temporária>` e copie para uma pasta nova |
| SmartScreen exibe aviso azul | Executável/instalador sem assinatura Authenticode | Confira o SHA-256; “Mais informações” → “Executar assim mesmo”. A candidatura à SignPath Foundation não foi aprovada; não há certificado de assinatura |
| `package.json` e `installer.iss` divergem na versão | Versão não atualizada nos dois lugares | Atualize `package.json`, `package-lock.json`, `build/installer.iss` e constantes do app antes do build |
| `gh` não autenticado ou falha na release | Falta login ou permissão de escrita | `gh auth login`; confirme `gh auth status` e o repositório público de atualizações |
| `O instalador deve se chamar BananaAni-Setup-<versão>.exe` | Nome do arquivo diferente da versão informada | Renomeie/copie o instalador ou corrija `--version`; o script nunca envia arquivo fora do padrão |
| `GitHub Pages ainda não serviu o manifesto novo após 180 s` | Pages demorando ou build do Pages falhou | A release/commit já foram feitos; verifique o build do Pages e rode o comando novamente se necessário |
| `HTTP 409`/`422` ao gravar arquivo no `gh-pages` | Outra publicação alterou o branch ao mesmo tempo | Rode novamente; o script relê o SHA antes de gravar |
| “Verificar atualizações” mostra `not-configured` | Nenhum servidor configurado (build sem URL embutida e sem ambiente/Configurações) | Salve a URL do manifesto em Configurações, defina `BANANAANI_UPDATE_URL` ou gere o build com a URL embutida |
| Banner não aparece mesmo com manifesto novo | Versão do manifesto não é maior, URL responde erro ou a versão foi dispensada com “Agora não” | Confira `latest.json`, o status em Configurações e limpe a dispensa no `localStorage`/tente com outra versão |
| Autoatualização não baixa/instala | Cópia portátil/sem marcador `bananaani-install.json` com `appId` correto, manifesto sem `url`/`sha256`, switch desligado ou `BANANAANI_DISABLE_AUTO_UPDATE=1` | Use uma cópia instalada pelo Inno Setup, confira o marcador, o manifesto e as configurações; cópias portáteis apenas avisam |
| Erro de SHA-256/tamanho no download | Manifesto desatualizado ou download corrompido/adulterado | O `.part` é descartado sem execução; corrija o manifesto/release e tente de novo |
| App continua na versão antiga após tentar atualizar | Instalador falhou antes de substituir arquivos (permissão, antivírus etc.) | Veja `install-<versão>.log` em `%TEMP%\BananaAni-Update` (ou `<userData>\updates` em QA); há cooldown de 2 h por versão |
| `npm run test:installed` reclama de dados do E2E ausentes | O smoke reutiliza a sessão/dados gerados pelo E2E | Execute `npm run test:e2e` antes |
| QA visual usa dados errados ou falha em tela | `scripts/visual-qa.mjs` lê `out/` e dados isolados em `%TEMP%\opencode\visual-qa` | Rode `npm run build` antes; use `VISUAL_QA_PUBLISH=0` para não copiar capturas para `docs/evidencias` |
| Dados antigos “sumiram” | O Banana Ani usa `%APPDATA%\Banana Ani`; não lê a pasta antiga automaticamente | Siga a migração do README; confira “Perfil → Abrir pasta de dados” |

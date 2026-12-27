# Arquitetura — Banana Ani 1.4.5

O Banana Ani é um aplicativo **Electron** para Windows 10/11 com três processos (principal, preload e renderer) e um publicador de atualizações opcional em Node.js puro (`server/`). A interface é React servida localmente por HTTP em `127.0.0.1`; o catálogo, o login e as mídias vêm da API oficial do Tomato Animes e, para mangás, também da API pública do MangaDex.

> Cliente desktop independente e **não oficial**. “Tomato”, “Tomato Animes” e marcas relacionadas pertencem aos seus respectivos donos.

## 1. Identificadores do produto

| Item | Valor |
| --- | --- |
| Nome do produto | `Banana Ani` |
| Versão | `1.4.5` (`package.json`, `APP_VERSION`, `build/installer.iss`) |
| Tagline | `animes e mangás no PC` |
| AppId / AppUserModelId | `com.bananaani.pc` |
| Executável | `BananaAni.exe` (`electron-builder.yml` → `win.executableName`) |
| Instalador | `BananaAni-Setup-1.4.5.exe` (Inno Setup 6, `build/installer.iss`) |
| Pasta de dados padrão | `%APPDATA%\Banana Ani` (`app.getPath('userData')`) |
| Banco SQLite | `banana-ani.db` (WAL) |
| Sessão criptografada | `session.json` (Electron `safeStorage`) |
| Marcador de cópia instalada | `bananaani-install.json` (`{ "appId": "com.bananaani.pc", "version": "..." }`) |
| Ponte do preload | `window.bananaAni` |
| Protocolo local de páginas de mangá | `banana-media://page/?u=<url>` |
| Temporários de atualização | `%TEMP%\BananaAni-Update` (ou `<userData>\updates` quando `BANANAANI_USER_DATA` está definido) |
| Serviço HTTP local de atualizações | `banana-ani-update-server` (opcional; GitHub Pages é o caminho padrão) |
| Registro de logon do servidor local | `HKCU\Software\Microsoft\Windows\CurrentVersion\Run` → `BananaAniUpdateServer` |
| Env de dados isolados (QA/E2E) | `BANANAANI_USER_DATA` |
| Env de API (QA/E2E) | `BANANAANI_API_BASE`, `BANANAANI_MANGADEX_API_BASE` |
| Env de sessão de teste | `BANANAANI_TEST_SESSION` (só com `!app.isPackaged` e `BANANAANI_USER_DATA`) |
| Env do manifesto | `BANANAANI_UPDATE_URL` (runtime; prioridade máxima) |
| Env que desliga autoatualização | `BANANAANI_DISABLE_AUTO_UPDATE=1` |
| Build: URL do manifesto | `BANANAANI_UPDATE_URL` no build → `__BANANAANI_BUILD_UPDATE_URL__` (usada só no app empacotado) |
| Build: AppId do marcador | `BANANAANI_INSTALLER_APP_ID` → `__BANANAANI_BUILD_INSTALLER_APP_ID__` |
| Repositório de código | `tgcgore-cyber/banana-ani` |
| Repositório de atualizações | `tgcgore-cyber/banana-ani-updates` |
| Manifesto público | `https://tgcgore-cyber.github.io/banana-ani-updates/latest.json` |

### Compatibilidade com o TomaPC 1.3.0 (legado)

- **Backup:** o export usa `app: "Banana Ani"`, `kind: "bananaani-backup"`, `version: 1`. A importação aceita também o cabeçalho legado `app: "TomaPC"`, `kind: "tomapc-backup"`, `version: 1` e devolve dados normalizados no formato novo; cabeçalhos mistos ou desconhecidos são rejeitados com “Este arquivo não é um backup do Banana Ani.”.
- **`localStorage`:** lê e migra `tomapc.dismissedUpdateVersion` → `bananaani.dismissedUpdateVersion` e `tomapc:mangaReaderPrefs:v1` → `bananaani:mangaReaderPrefs:v1` quando as chaves novas ainda não existem. A interface roda em `http://127.0.0.1:<porta aleatória>`; essas chaves ficam na origem local atual, então a migração só atua quando as chaves estão presentes nessa origem (preferências duráveis ficam no SQLite).
- **Acento:** instalações antigas com `accent: "tomato"` caem no padrão `banana` por validação em `normalizeSettings`.
- **Dados/instalação antigos:** o app **não** lê automaticamente `%APPDATA%\Tomato PC` nem `%LOCALAPPDATA%\Programs\TomaPC`. A migração é uma cópia explícita e documentada no README (banco, `Preferences`, `manga-pages` e preferências do SQLite), preservando a instalação antiga intacta. O login é refeito no app novo, pois o token criptografado em `session.json` não é portável entre identidades (no teste real, a descriptografia falhou no app novo).

## 2. Estrutura do projeto

```
src/
  shared/      tipos, padrões (nome, versão, acentos, atalhos), backup, versão/atualização, agendamento, merge de histórico
  main/        processo principal: index, ipc, service, liveProvider, authStore, db, mediaCache, rendererServer, updater, installInfo, paths
  preload/     ponte contextBridge (window.bananaAni)
  renderer/    React + Vite: páginas, componentes, estado, estilos (tema escuro + banana)
server/        servidor de atualizações local (Node puro) e publicador GitHub Releases/Pages
scripts/       ícones, build do instalador, smoke do pacote, QA visual
tests/         E2E com API oficial simulada, mocks/fixtures e testes unitários
build/         installer.iss e ícones gerados (icon.ico, icon.png, icon-512.png)
resources/     icon.svg (fonte do logo banana + play) e ícones PNG gerados
docs/          arquitetura, build, paridade, testes, privacidade, SignPath
```

## 3. Processos e fluxo

1. **Main (`src/main/index.ts`)**: fixa `AppUserModelId`, adquire instância única, aplica `BANANAANI_USER_DATA` (QA), registra o protocolo privilegiado `banana-media`, inicia `AppService`, registra IPC, sobe o servidor estático local do renderer e cria a `BrowserWindow` (1024×700 mínimo, barra de título oculta escura `#0c0d0f`).
2. **Renderer (`src/renderer`)**: React 19 com `HashRouter`. Em produção é servido por `http://127.0.0.1:<porta aleatória>` (não `file://`) para que o hCaptcha do login oficial reconheça a origem e para dar origem HTTP padrão a `localStorage`. CSP própria em `src/renderer/index.html` restringe scripts, conexões e imagens (inclui `banana-media:`).
3. **Preload (`src/preload/index.ts`)**: expõe somente `window.bananaAni` com métodos tipados via `ipcRenderer.invoke` para canais registrados em `src/main/ipc.ts`. Não há `require` nem `ipcRenderer` no renderer.
4. **Serviço (`src/main/service.ts`)**: orquestra autenticação, SQLite, provedor live, checagem/instalação de atualizações, backup, preferências, cache e diálogos.
5. **Segurança de janela:** `contextIsolation: true`, `nodeIntegration: false`, `webSecurity: true`, `sandbox: false`; navegação para outra origem é bloqueada e links `http(s)` abrem no navegador padrão; permissões permitidas apenas `fullscreen` e `clipboard-sanitized-write`.

### API oficial e provedor live

- **Base:** `https://prod-api.tomatoanimes.com` (CDN `https://cdn.tomatoanimes.com`), sobrescrevível por `BANANAANI_API_BASE` apenas em testes; MangaDex em `https://api.mangadex.org`, sobrescrevível por `BANANAANI_MANGADEX_API_BASE`.
- **Cabeçalhos autenticados:** `Authorization: Bearer <token>`, `request-time`, `user-agent: tomato-android` e `x-app: 1.4.3` — o fingerprint do aplicativo oficial é mantido de propósito para compatibilidade com a API. A versão do produto Banana Ani é `1.4.5`; o User-Agent próprio (`BananaAni/1.4.5 (Windows)`) é usado nas páginas do leitor de mangá e no download de atualizações.
- **Login/cadastro:** e-mail e senha seguem para a API oficial com o desafio hCaptcha; a sessão resultante é gravada criptografada em `session.json` via `safeStorage`.
- **Catálogo e conteúdo:** o `LiveProvider` sincroniza catálogo de animes/mangás para índices SQLite locais (30 animes/3 mangás no mock de teste; catálogo real em produção), com TTL e manutenção em segundo plano (intervalo de 15 min no serviço; TTL de 30 min no provedor).

### Leitor de mangás e cache local

- **Capítulos:** `GET /manga/chapters/query/:mangaId` (fonte 4 = Tomato Animes) lista capítulos.
- **Páginas Tomato (`source=4`):** `GET /manga/pages/query/:chapterId` autenticado.
- **Páginas MangaDex (`source=2`):** UUID extraído de `source_url`; `GET https://api.mangadex.org/at-home/server/:uuid` e imagens públicas.
- **Fontes 1 (NineManga BR) e 3 (MangaLivre):** listadas, mas marcadas como não compatíveis no leitor integrado.
- **Protocolo local:** as páginas passam por `banana-media://page/?u=<url>` (`src/main/mediaCache.ts`), baixadas pelo processo principal, cacheadas por hash em `<userData>/manga-pages` (prefetch e leitura offline do já lido), sem expor `Referer`/hotlink.
- **Leitor:** modos rolagem, página única e página dupla; zoom 60–200%; avanço automático; preferências em `localStorage` (`bananaani:mangaReaderPrefs:v1`).

## 4. Dados locais

### SQLite (`banana-ani.db`, `node:sqlite` `DatabaseSync`, WAL)

15 tabelas: `settings`, `cache`, `history`, `favorites`, `likes`, `search_history`, `catalog_index`, `catalog_sync`, `manga_favorites`, `manga_progress`, `manga_history`, `manga_chapters_read`, `anime_intro`, `content_prefs`, `manga_updates_seen`.

- `settings` guarda um JSON único com as preferências (`accent`, `sidebarCollapsed`, `reduceMotion`, `defaultQuality`, `autoPlayNext`, `autoNextDelay`, `resumePlayback`, `skipIntroEnabled`, `introDuration`, `defaultVolume`, `defaultRate`, `subtitleSize`, `subtitleColor`, `subtitleBackground`, `subtitleOffset`, `shortcuts`, `showContinueOnHome`, `autoUpdate`, `updateServerUrl`). Valores inválidos são normalizados para o padrão.
- `history` usa chave composta `(mode, episode_id)`; `favorites` também por `mode`; `manga_*` guarda favoritos, progresso por capítulo/página, histórico e capítulos lidos; `content_prefs` guarda preferências por conteúdo (qualidade e legenda local); `manga_updates_seen` registra capítulos vistos das atualizações.
- Acesso somente no processo principal; o renderer usa IPC.

### Preferências do renderer (`localStorage`)

- `bananaani.dismissedUpdateVersion` (dispensa do banner global da versão).
- `bananaani:mangaReaderPrefs:v1` (modo, zoom, avanço automático do leitor).

### Backup

- `src/shared/backup.ts`: exporta `app: "Banana Ani"`, `kind: "bananaani-backup"`, `version: 1`, `exportedAt` e os dados locais (settings, histórico, favoritos de anime/mangá, progresso, histórico de mangás, capítulos lidos, aberturas personalizadas e preferências de conteúdo).
- Nunca inclui `token`, `session` nem campos desconhecidos; na importação, campos extras são descartados e listas são mescladas (histórico pela data mais recente por episódio).

## 5. Atualizações do aplicativo

- **Resolução do servidor** (`resolveUpdateServer` em `src/shared/version.ts`): `BANANAANI_UPDATE_URL` (ambiente, runtime) > `settings.updateServerUrl` (Configurações, validado: HTTPS ou HTTP só em loopback, sem credenciais) > URL embutida no build (`__BANANAANI_BUILD_UPDATE_URL__`).
- **URL embutida:** definida em `electron.vite.config.ts` a partir de `BANANAANI_UPDATE_URL` no momento do build; `AppService` só a utiliza quando `app.isPackaged` é verdadeiro. Em desenvolvimento/E2E vale o ambiente ou as Configurações. O build 1.4.5 embute `https://tgcgore-cyber.github.io/banana-ani-updates/latest.json`.
- **Manifesto (`latest.json`):** `{ version, url?, sha256?, size?, notes? }` (`version` obrigatória; `notes` até 2000 caracteres; `sha256` 64 hex quando presente). A interface mostra versão disponível, notas, tamanho/SHA-256 e botões para baixar/abrir a página de download.
- **Agendamento** (`src/shared/updateSchedule.ts`): checagem automática ~4 s após abrir, a cada 6 h enquanto aberto e ao recuperar foco após ≥30 min; conteúdo (novos capítulos) a cada 30 min e ao focar após ≥5 min. Requisições concorrentes são deduplicadas.
- **Autoatualização real:** habilitada somente quando `app.isPackaged`, `process.platform === 'win32'`, a cópia tem o marcador `bananaani-install.json` com `appId` `com.bananaani.pc`, o manifesto tem `url` HTTPS (ou loopback em teste) e `sha256`/`size` válidos, `settings.autoUpdate !== false` e `BANANAANI_DISABLE_AUTO_UPDATE !== '1'`. O `UpdateManager` baixa para `BananaAni-Update` (`.part`), confere tamanho e SHA-256 em tempo constante, executa o Inno Setup com `/VERYSILENT /SUPPRESSMSGBOXES /NORESTART /NOCLOSEAPPLICATIONS /RELAUNCH=1 /LOG=...`, encerra o app e o instalador relança `BananaAni.exe`. Há registro de tentativa (`attempt.json`) com cooldown de 2 h para evitar laço em falha.
- **Interface:** banner global dispensável, seção “Aplicativo” em Atualizações e seção em Configurações; diagnóstico no Perfil informa o servidor ativo (origem e URL) sem expor token.

## 6. Interface e tema

- Tema escuro editorial quase monocromático; tokens em `src/renderer/src/styles/global.css`: fundo `#0c0d0f`, superfícies `#141518`/`#191a1e`, texto `#f1f2f4`; acento padrão `banana` `#ffd43b`, forte `#f5c518`, profundo `#d9a900`, suave `#ffe27a`, rgb `255, 212, 59`; `--accent-ink: #171204` para texto/ícones sobre amarelo (contraste AA).
- Seis acentos selecionáveis em Configurações: `banana`, `amber`, `rose`, `violet`, `emerald`, `sky`, cada um com `main/strong/deep/soft/rgb/ink` em `ACCENTS` (`src/shared/defaults.ts`).
- Logo: banana com selo de play (`resources/icon.svg`; componente `LogoMark` no renderer), usado na barra lateral, login, splash e ícone do app/instalador.
- Acessibilidade: foco visível, rótulos ARIA, contraste WCAG AA verificado por QA visual (336 verificações), suporte a teclado no player e leitor.

## 7. Servidor de atualizações e publicação

- **GitHub (padrão):** `server/publish-github.mjs` cria/atualiza a release `v<versão>` com `BananaAni-Setup-<versão>.exe` + `latest.json`, grava `latest.json`, `index.html` e `README.md` no branch `gh-pages` e aguarda o Pages servir o manifesto. O repositório padrão é `tgcgore-cyber/banana-ani-updates`.
- **Servidor local (opcional):** `server/update-server.mjs` em Node puro, loopback `127.0.0.1:47820`, com `server/publish.mjs` para publicação atômica. Detalhes em [`server/README.md`](../server/README.md).
- **Integridade:** o instalador é publicado antes do manifesto; `latest.json` carrega tamanho e SHA-256 do instalador; a página pública exibe o hash e o aviso de que o instalador não é assinado (candidatura à SignPath Foundation não aprovada).

## 8. Segurança e privacidade

- Tokens nunca são gravados em texto puro nem incluídos em backup, diagnóstico ou logs de publicação; o token do GitHub CLI fica no keyring do sistema.
- Downloads de atualização exigem HTTPS (HTTP só em loopback de teste), validam redirecionamentos, limitam o instalador a 512 MiB e descartam o arquivo se tamanho/hash divergirem.
- O servidor local recusa nomes de arquivo fora do padrão `BananaAni-Setup-<versão>.exe`, com `..` ou separadores, e escuta fora de loopback somente com URL pública HTTPS.
- Sem telemetria ou servidores próprios de dados. Conexões de rede e dados locais estão detalhados em [`PRIVACY.md`](PRIVACY.md).
- **Assinatura de código:** instalador 1.4.5 sem assinatura Authenticode; candidatura à SignPath Foundation analisada e não aprovada (baixa visibilidade pública); o workflow de CI gera artefato sem assinatura. Detalhes em [`SIGNPATH.md`](SIGNPATH.md).

# Arquitetura — Banana Ani 1.5.3

O Banana Ani é um aplicativo **Electron** para Windows 10/11 com três processos (principal, preload e renderer) e um publicador de atualizações opcional em Node.js puro (`server/`). A interface é React servida localmente por HTTP em `127.0.0.1`; o catálogo, o login e as mídias vêm da API oficial do Tomato Animes e, para mangás, também da API pública do MangaDex.

> Cliente desktop independente e **não oficial**. “Tomato”, “Tomato Animes” e marcas relacionadas pertencem aos seus respectivos donos.

## 1. Identificadores do produto

| Item | Valor |
| --- | --- |
| Nome do produto | `Banana Ani` |
| Versão | `1.5.3` (`package.json`, `APP_VERSION`, `build/installer.iss`) |
| Tagline | `animes e mangás no PC` |
| AppId / AppUserModelId | `com.bananaani.pc` (AppId do instalador e marcador `bananaani-install.json`), `com.bananaani.pc.app` (AppUserModelId do pacote e atalhos do Menu Iniciar/Área de Trabalho) e `com.bananaani.pc.dev` (desenvolvimento no Windows) |
| Executável | `BananaAni.exe` (`electron-builder.yml` → `win.executableName`) |
| Instalador | `BananaAni-Setup-1.5.3.exe` (Inno Setup 6, `build/installer.iss`) |
| Pasta de dados padrão | `%APPDATA%\Banana Ani` (`app.getPath('userData')`) |
| Banco SQLite | `banana-ani.db` (WAL) |
| Sessão criptografada | `session.json` (Electron `safeStorage`; access token + refresh token e metadados v3) |
| Marcador de cópia instalada | `bananaani-install.json` (`{ "appId": "com.bananaani.pc", "version": "..." }`) |
| Ponte do preload | `window.bananaAni` |
| Protocolo local de páginas de mangá e mídia offline | `banana-media://page/?u=<url>`, `banana-media://offline/<episodeId>`, `banana-media://offline-hls/<episodeId>/<arquivo>` |
| Backups locais e downloads offline | `<userData>\backups` e `<userData>\downloads` |
| Chaves de `localStorage` do leitor/navegação | `bananaani:mangaReaderPrefs:v1`, `bananaani:mangaBookmarks:v1`, `bananaani:lastScreen:v1` |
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
  main/        processo principal: index, ipc, service, liveProvider, authStore, db, downloads, desktop, mediaCache, rendererServer, updater, installInfo, paths
  preload/     ponte contextBridge (window.bananaAni)
  renderer/    React + Vite: páginas (inclui DownloadsPage), componentes, estado, libs (mini, virtual), estilos (tema escuro + banana)
server/        servidor de atualizações local (Node puro) e publicador GitHub Releases/Pages
scripts/       ícones, build do instalador, smoke do pacote, QA visual
tests/         E2E com API oficial simulada, mocks/fixtures e testes unitários
build/         installer.iss e ícones gerados (icon.ico, icon.png, icon-512.png)
resources/     icon.svg (fonte do logo banana + play) e ícones PNG gerados
docs/          arquitetura, build, paridade, testes, privacidade, SignPath
```

## 3. Processos e fluxo

1. **Main (`src/main/index.ts`)**: fixa `AppUserModelId` (`com.bananaani.pc.app` no pacote e nos atalhos do instalador; `com.bananaani.pc.dev` em desenvolvimento no Windows, para não compartilhar o cache de ícone do Electron com a cópia instalada — o antigo `com.bananaani.pc` ficou contaminado no cache do Windows com o ícone do Electron em execuções antigas de desenvolvimento), adquire instância única, aplica `BANANAANI_USER_DATA` (QA), registra o protocolo privilegiado `banana-media`, inicia `AppService`, cria `DesktopIntegration` (`src/main/desktop.ts`) e o IPC, sobe o servidor estático local do renderer e cria a `BrowserWindow` (1024×700 mínimo, barra de título oculta escura `#0c0d0f`, ícone `windowIconPath()`: `resources/icon.ico` no pacote e `build/icon.ico` em desenvolvimento no Windows, com `resources/icon.png` como fallback e nas notificações; o pacote inclui `resources/icon.ico` via `extraResources`). Eventos `app-command` nativos (Voltar/Avançar do mouse) são encaminhados ao renderer como `app:navigate`; fechar/minimizar pode esconder a janela na bandeja conforme `minimizeToTray`.
2. **Renderer (`src/renderer`)**: React 19 com `HashRouter`. Em produção é servido por `http://127.0.0.1:<porta aleatória>` (não `file://`) para que o hCaptcha do login oficial reconheça a origem e para dar origem HTTP padrão a `localStorage`. CSP própria em `src/renderer/index.html` restringe scripts, conexões e imagens (inclui `banana-media:` em `connect-src`/`media-src` para páginas e mídia offline).
3. **Preload (`src/preload/index.ts`)**: expõe somente `window.bananaAni` com métodos tipados via `ipcRenderer.invoke` para canais registrados em `src/main/ipc.ts` e assinaturas de eventos (`onNavigate`, `onOpenRoute`, `onMediaCommand`, `onDownloadsChanged`, entre outros). `invoke` desembrulha `{ ok, data | error }` e lança `Error` com a mensagem do processo principal. Não há `require` nem `ipcRenderer` no renderer.
4. **Serviço (`src/main/service.ts`)**: orquestra autenticação, SQLite, provedor live, checagem/instalação de atualizações, backups locais/exportação/importação, fila de downloads offline, uso/limpeza de armazenamento, detecção/abertura de players externos, preferências, cache e diálogos.
5. **Desktop (`src/main/desktop.ts`)**: `DesktopIntegration` mantém a bandeja do sistema e a janela do mini player sempre no topo com o ícone da janela (`windowIconPath`), notificações nativas opcionais, botões da barra de tarefas (`setThumbarButtons`) e teclas de mídia globais, além de controlar se o fechamento/minimização esconde a janela na bandeja.
6. **Segurança de janela:** `contextIsolation: true`, `nodeIntegration: false`, `webSecurity: true`, `sandbox: false`; navegação para outra origem é bloqueada e links `http(s)` abrem no navegador padrão; permissões permitidas apenas `fullscreen` e `clipboard-sanitized-write`.

### API oficial e provedor live

- **Base:** `https://prod-api.tomatoanimes.com` (CDN `https://cdn.tomatoanimes.com`), sobrescrevível por `BANANAANI_API_BASE` apenas em testes; MangaDex em `https://api.mangadex.org`, sobrescrevível por `BANANAANI_MANGADEX_API_BASE`.
- **Cabeçalhos autenticados:** `Authorization: Bearer <access_token>`, `request-time`, `user-agent: tomato-android` e `x-app: 1.4.3` — o fingerprint do aplicativo oficial é mantido de propósito para compatibilidade com a API. A versão do produto Banana Ani é `1.5.3`; o User-Agent próprio (`BananaAni/1.5.3 (Windows)`) é usado nas páginas do leitor de mangá e no download de atualizações.
- **Login, cadastro e sessão (API v3 oficial):** `POST https://prod-api.tomatoanimes.com/v3/auth/<operação>` (`login`, `register`, `google`, `migrate`, `refresh`, `logout`) e `GET /v3/auth/session` com `Authorization: Bearer <access_token>`. O login/cadastro envia e-mail/usuário, senha, `verification` (hCaptcha), `fingerprint` (`Windows/<release>/BananaAni`), `refresh_token` local (32 bytes aleatórios em base64url canônico, 43 caracteres) e `device_model: "Windows"`; usa User-Agent Chrome mobile e `accept-language` do app oficial, sem `x-app`. A resposta `{ status: true, access_token, expires_in, session_id, account }` é validada e o perfil vem de `account` (`uuid`, `user_name`, `user_email`, `bio`, `user_profile_picture`). O `access_token` e o `refresh_token` são gravados criptografados em `session.json` via `safeStorage`; o access token é renovado proativamente antes de expirar e em 401 (`access_token_expired`/`invalid_access_token`) com `POST /v3/auth/refresh` (single-flight), repetindo a requisição original. `GET /v3/auth/session` valida a sessão ao abrir. Erros do envelope `{ status: false, error: { code, message, details } }` são traduzidos para pt-BR.
- **Sessões antigas:** `session.json` sem metadados v3 (salvo por 1.4.x/1.5.0) continua validado por `POST /tokenlogin/`; falhas de rede/servidor não desconectam. O logout avisa `POST /v3/auth/logout` (best-effort) com o `refresh_token`, sem `device_model`.
- **Catálogo e conteúdo:** o `LiveProvider` sincroniza catálogo de animes/mangás para índices SQLite locais (30 animes/3 mangás no mock de teste; catálogo real em produção), com TTL e manutenção em segundo plano (intervalo de 15 min no serviço; TTL de 30 min no provedor).
- **Episódios e streaming (API v3 oficial):** `getEpisodes` usa `GET /v3/seasons/:id/episodes?order=asc|desc&limit=25&offset=` e pagina por `offset` até `pagination.has_more` ser falso (com fallback por `total`/tamanho da página), mantendo a normalização e a ordenação existentes. `getStream` usa `GET /v3/episodes/:id/stream`, preservando `extractQualities`, próximo/anterior episódio, metadados e reprodução offline. Sessões v3 nunca caem nas rotas legadas: 401/403 viram erro de sessão (`AUTH`) e 404 de conteúdo não encontrado; o fallback para `POST /season/:id/episodes` e `GET /v2/anime/episode/:id/stream` existe apenas em sessões antigas (só token, validadas por `/tokenlogin/`) quando a API v3 recusa o token antigo. `AppError.status` registra o código HTTP (`405` é mapeado como `METHOD_NOT_ALLOWED`).

### Leitor de mangás e cache local

- **Capítulos (API v3 oficial):** `getMangaChapters` usa `GET /v3/mangas/:id/chapters?order=asc|desc&limit=100&offset=` com paginação por `offset` e `pagination.has_more`/`total` — o mesmo contrato do aplicativo Android. A coleta percorre a ordem crescente nos offsets 0..1000 (`MANGA_CHAPTERS_PAGE_SIZE=100`, `MANGA_CHAPTERS_MAX_OFFSET=1000`) e, se ainda houver capítulos (`has_more` verdadeiro ou `total` não alcançado), completa os mais recentes em ordem decrescente nos offsets 0..1000, sem duplicar IDs. Sessões v3 nunca caem no endpoint legado: `status:false` trata 401/403 como erro de sessão (`AUTH`), 404 como `NOT_FOUND` e as demais mensagens como `CHAPTERS`. O fallback legado `GET /manga/chapters/query/:id` (fonte 4 = Tomato Animes) existe apenas para sessões antigas (só token) quando a API v3 recusa o token. Resultados ficam em cache local `manga_chapters:v2:<id>`.
- **Páginas Tomato (`source=4`):** `GET /manga/pages/query/:chapterId` autenticado.
- **Páginas MangaDex (`source=2`):** UUID extraído de `source_url`; `GET https://api.mangadex.org/at-home/server/:uuid` e imagens públicas.
- **Fontes 1 (NineManga BR) e 3 (MangaLivre):** listadas, mas marcadas como não compatíveis no leitor integrado.
- **Protocolo local:** as páginas passam por `banana-media://page/?u=<url>` (`src/main/mediaCache.ts`), baixadas pelo processo principal, cacheadas por hash em `<userData>/manga-pages` (prefetch e leitura offline do já lido), sem expor `Referer`/hotlink. O mesmo protocolo serve mídia baixada (`offline`/`offline-hls`).
- **Leitor:** modos rolagem, página única e página dupla; zoom 60–200%; avanço automático; ajuste de página livre/largura/altura; sentido de leitura RTL; brilho 50–150%; filtros de cor (`none`, `sepia`, `grayscale`, `high-contrast`, `warm`); espaçamento webtoon de 0 a 48 px; marcador por capítulo; variáveis CSS (`--manga-brightness`, `--manga-extra-filter`, `--manga-gap`, `--manga-zoom`). Preferências em `localStorage` (`bananaani:mangaReaderPrefs:v1`, migrando `tomapc:mangaReaderPrefs:v1` quando presente) e marcadores em `bananaani:mangaBookmarks:v1` (`"<mangaId>:<chapterId>" → pageIndex` zero-based).

### Abertura por episódio e player

- **Intervalo por anime:** `src/shared/intro.ts` normaliza `{ start, end }` (início de 0 a 599 s, fim de 1 a 600 s, intervalo mínimo de 1 s); o formato legado numérico (5–300 s, duração a partir de 0) continua aceito na migração do banco e de backups e vira `{ start: 0, end }`. Não há duração global (`introDuration` foi removido das configurações e migrado para o intervalo por anime).
- **Pulo de abertura:** o painel do player (**Ajustes → Abertura deste anime**) salva/remove o intervalo (`user:setAnimeIntro`), e `getStream` devolve `intro` do banco. O botão **“Pular abertura”** aparece na barra inferior somente dentro do intervalo configurado (`canSkipIntro`, fim limitado à duração), quando há controles visíveis e sem painel/overlay/waiting; leva ao fim do intervalo (`min(duration - 0.5, range.end)`) com HUD `Abertura pulada (+m:ss)` e toast com ação **Desfazer** (`seekTo` de volta e HUD `Abertura restaurada`). Com `autoSkipIntro`, o pulo ocorre uma única vez por episódio/intervalo ao reproduzir dentro do intervalo, exibindo toast `Abertura pulada automaticamente.` com **Desfazer**; após desfazer, não repete no mesmo episódio.
- **Salvamento e retomada:** o progresso é salvo a cada 4 s e ao voltar/fechar; posições abaixo de 0,4 s são ignoradas e o bucket arredondado evita gravações repetidas. A retomada só ocorre com duração conhecida, posição > 2 s e abaixo de 95% da duração.
- **Mini player:** botão no player principal (`player-mini-btn`) salva, pausa, abre a janela compacta 440×280 (mínimo 320×190, `alwaysOnTop` em nível `floating`) na rota `/assistir/:episodeId?anime=<animeId>&mini=1&t=<segundos>`, limpa o player da janela principal e volta o foco para a página do anime. Em modo mini (`documentElement.dataset.miniPlayer='true'`) não há sidebar, toasts nem botão de mini; voltar salva, fecha a janela compacta e mostra a principal.
- **Player externo:** o botão do painel (desabilitado enquanto detecta) consulta `players:list` e chama `players:open` com `{ animeId, episodeId }`; o serviço escolhe `input.player` (quando ≠ `auto`) ou `settings.externalPlayer` (`auto`/`vlc`/`mpv`). Usa o arquivo baixado se houver download concluído ou a URL do stream na qualidade preferida. Sem player disponível, `NO_EXTERNAL_PLAYER` explica o que instalar/ajustar.
- **Estado de mídia:** o player envia `MediaState` (`media:updateState`) ao processo principal; `DesktopIntegration` atualiza os botões da barra de tarefas (anterior, reproduzir/pausar, próximo) e escuta teclas de mídia globais (`MediaPlayPause`, `MediaNextTrack`, `MediaPreviousTrack`, `MediaStop`), devolvendo `app:media-command` à janela dona do player.

### Downloads offline

- **Fila e armazenamento:** `src/main/downloads.ts` (`DownloadManager`) mantém fila sequencial persistida na tabela `downloads`; cada episódio fica em `<userData>/downloads/<sha256(episodeId).slice(0,24)>`. MP4 baixa para `video.mp4.part` e renomeia para `video.mp4`; HLS baixa a playlist (escolhendo a variante de maior banda quando é master), reescreve `index.m3u8` com segmentos/chaves/mapas locais e acompanha o progresso por segmento. Erros apagam a pasta e marcam `error`; downloads interrompidos ao fechar viram erro e podem ser repetidos; a remoção/cancelamento apaga arquivos e registro.
- **API e UI:** canais `downloads:get/start/cancel/retry/remove`; o início consulta `getStream` e guarda a qualidade escolhida; mudanças são transmitidas por `app:downloads-changed`. A página `#/downloads` (`DownloadsPage.tsx`, item na sidebar) mostra progresso, filtros (todos/em andamento/concluídos/erro), espaço livre, além de cancelar, retentar e remover.
- **Reprodução offline:** `getStream` verifica primeiro o download concluído e devolve `offline: true`, uma única qualidade local (`banana-media://offline/<episodeId>` para MP4 ou `banana-media://offline-hls/<episodeId>/index.m3u8` para HLS) e `subtitles: []`. O handler do protocolo serve arquivos com Range/HEAD (inclusive 206/416) e recusa caminhos fora da pasta do episódio; a CSP do renderer inclui `banana-media:` em `connect-src` e `media-src`.

### Backup local, armazenamento e players externos

- **Backups locais:** o serviço grava backups automáticos em `<userData>/backups/bananaani-auto-<timestamp>.json` (retenção dos 5 mais recentes) e manuais `bananaani-backup-<timestamp>.json` (sufixo `-2`, `-3`… em colisão). O automático roda ao iniciar, a cada hora (se o período diário/semanal venceu) e ao alterar `autoBackup`/`autoBackupFrequency`. `listBackups` ordena por `modifiedAt` decrescente; `createBackupNow` cria um backup manual; `importBackup` mescla dados; todos usam o payload de `src/shared/backup.ts`, sem tokens/sessão. A restauração pela interface recarrega bootstrap e biblioteca.
- **Armazenamento:** `storageSnapshot` (`service.ts`) calcula as categorias `catalog` (banco + WAL/SHM), `covers` (diretórios de cache do Chromium em `<userData>`), `mangaPages`, `downloads`, `updates` (pasta temporária de atualização) e `other` (resto da pasta de dados, incluindo backups e configurações), além do espaço livre/total via `statfs`. `clearStorage` limpa catálogo (com `VACUUM`), capas/cache (`remove` + `session.defaultSession.clearCache()`), páginas de mangá, downloads (registros + pasta) e atualizações (bloqueado por `UPDATE_RUNNING` durante a instalação); `other` é protegido (`NOT_ALLOWED` com mensagem explicando que backups/configurações não são apagados ali). `clearCache` legado limpa cache de respostas, páginas de mangá e cache do Chromium.
- **Players externos:** `getExternalPlayers` procura VLC e MPV em caminhos usuais do Windows (`ProgramFiles`, `ProgramFiles(x86)`, `LOCALAPPDATA`, `USERPROFILE`, `ProgramData`) e no `PATH`/`Path`; devolve id, nome, caminho e disponibilidade. O painel mostra o status (`VLC media player: disponível · MPV: não encontrado`, por exemplo) e o botão “Abrir em player externo”.

### Desktop, atalhos, última tela, estatísticas e virtualização

- **Desktop (`desktop.ts`):** bandeja com menu Abrir/Sair e clique para reabrir; `minimizeToTray` faz fechar/minimizar esconder a janela mantendo o app vivo na bandeja; `iconPath` (PNG) é usado nas notificações e `windowIconPath` (`resources/icon.ico` no pacote e `build/icon.ico` em desenvolvimento no Windows; fallback PNG) na janela, bandeja e mini player. As notificações nativas (`showNotification`) são **opt-in** (`desktopNotifications` começa `false`), silenciosas (`silent: true`), ignoradas quando a janela principal está visível e focada, e consolidadas pelo renderer: um único aviso por atualização de capítulos (1 mangá → “Novo capítulo: …”; vários → “Capítulos novos”, com contagem) e um por versão de app. A entrega é deduplicada no processo principal pela chave `dedupeKey` persistida na chave crua `notification_dedupe` da tabela `settings` (máximo de 200 chaves, expiração de 30 dias): capítulos usam `chapters:<mangaId:latestChapterId ordenados por |>`, atualização usa `update:<version>`; o clique abre a rota no app. `setMediaState` atualiza os botões da barra de tarefas e as teclas de mídia globais.
- **Atalhos e navegação:** a topbar captura `Ctrl+K` e `/` para focar/selecionar a busca global (o `/` é ignorado em `INPUT`/`TEXTAREA`/`SELECT`/conteúdo editável; ambos são ignorados durante gravação de atalho em `document.body.dataset.recordingShortcut`). `app-command` do Windows envia `app:navigate` com `back`/`forward`; `App.tsx` assina `onNavigate` e `onOpenRoute`. `LAST_SCREEN_KEY` (`bananaani:lastScreen:v1`) guarda a última rota (exceto `/login` e `/assistir/*`); a restauração só ocorre na rota `/`, após `ready`, com `mode !== 'none'`, `rememberLastScreen` ligado e fora do mini player.
- **Estatísticas (`ProfilePage.tsx`):** tempo assistido na semana (desde segunda-feira) e no mês (desde o dia 1), episódios concluídos (≥95% da duração), top 5 animes por tempo assistido, capítulos de mangá concluídos, mangás em leitura e lista de progresso por mangá; o tempo por episódio é limitado a `[0, duração]`.
- **Ferramentas de episódios (`AnimePage.tsx`):** busca por número ou título, filtro “Não assistidos”, botão “Próximo não assistido” com realce temporário, marcar/desmarcar temporada inteira como assistida e estado parcial de episódios.
- **Virtualização (`src/renderer/src/lib/virtual.ts`):** grade de episódios virtualizada acima de 40 itens (`useVirtualGrid`) e lista de capítulos acima de 60 itens (`useVirtualList`, overscan 4 e rolagem própria), com espaçadores e itens fora da janela não renderizados.

## 4. Dados locais

### SQLite (`banana-ani.db`, `node:sqlite` `DatabaseSync`, WAL)

16 tabelas: `settings`, `cache`, `history`, `favorites`, `likes`, `search_history`, `catalog_index`, `catalog_sync`, `manga_favorites`, `manga_progress`, `manga_history`, `manga_chapters_read`, `anime_intro`, `content_prefs`, `manga_updates_seen`, `downloads`.

- `settings` guarda um JSON único com as preferências (`accent`, `sidebarCollapsed`, `reduceMotion`, `defaultQuality`, `autoPlayNext`, `autoNextDelay`, `resumePlayback`, `skipIntroEnabled`, `autoSkipIntro`, `defaultVolume`, `defaultRate`, `subtitleSize`, `subtitleColor`, `subtitleBackground`, `subtitleOffset`, `shortcuts`, `showContinueOnHome`, `autoUpdate`, `updateServerUrl`, `minimizeToTray`, `desktopNotifications`, `rememberLastScreen`, `autoBackup`, `autoBackupFrequency`, `externalPlayer`). Valores inválidos são normalizados para o padrão (`desktopNotifications` inicia `false`); `introDuration` foi removido (abertura é por intervalo/anime). A tabela `settings` também guarda chaves cruas fora do JSON de preferências, como `window_bounds`, `catalog_synced_at` e `notification_dedupe`.
- `history` usa chave composta `(mode, episode_id)` e inclui a coluna `completed` (migrada com `ALTER TABLE` se faltar); `favorites` também por `mode`; `manga_*` guarda favoritos, progresso por capítulo/página, histórico e capítulos lidos; `content_prefs` guarda preferências por conteúdo (qualidade e legenda local); `manga_updates_seen` registra capítulos vistos das atualizações.
- `anime_intro` guarda o intervalo `{ start, end }` em JSON por `animeId`; intervalos legados numéricos são normalizados/migrados para `{ start: 0, end }` na abertura do banco.
- `downloads` guarda os itens da fila offline (dados do episódio, qualidade/tipo MP4 ou HLS, pasta relativa, status, progresso, bytes, erro e metadados do stream/qualidade).
- Acesso somente no processo principal; o renderer usa IPC.

### Preferências do renderer (`localStorage`)

- `bananaani.dismissedUpdateVersion` (dispensa do banner global da versão). A notificação de atualização não usa mais `localStorage`: a deduplicação por versão é feita no processo principal via `dedupeKey` (`update:<version>` em `notification_dedupe`).
- `bananaani:mangaReaderPrefs:v1` (modo, zoom, avanço automático, ajuste de página, RTL, brilho, filtro, espaçamento webtoon).
- `bananaani:mangaBookmarks:v1` (marcador por capítulo: `"<mangaId>:<chapterId>" → pageIndex` zero-based).
- `bananaani:lastScreen:v1` (última tela visitada, exceto login e player).

### Backup

- `src/shared/backup.ts`: exporta `app: "Banana Ani"`, `kind: "bananaani-backup"`, `version: 1`, `exportedAt` e os dados locais (settings, histórico, favoritos de anime/mangá, progresso, histórico de mangás, capítulos lidos, intervalos de abertura por anime e preferências de conteúdo).
- Nunca inclui `token`, `session` nem campos desconhecidos; na importação, campos extras são descartados e listas são mescladas (histórico pela data mais recente por episódio). O mesmo payload é usado pelos backups locais automáticos/manuais em `<userData>/backups`; a importação também aceita o formato legado do TomaPC 1.3.0 (aberturas numéricas viram intervalos a partir de 0).

## 5. Atualizações do aplicativo

- **Resolução do servidor** (`resolveUpdateServer` em `src/shared/version.ts`): `BANANAANI_UPDATE_URL` (ambiente, runtime) > `settings.updateServerUrl` (Configurações, validado: HTTPS ou HTTP só em loopback, sem credenciais) > URL embutida no build (`__BANANAANI_BUILD_UPDATE_URL__`).
- **URL embutida:** definida em `electron.vite.config.ts` a partir de `BANANAANI_UPDATE_URL` no momento do build; `AppService` só a utiliza quando `app.isPackaged` é verdadeiro. Em desenvolvimento/E2E vale o ambiente ou as Configurações. O build 1.5.3 embute `https://tgcgore-cyber.github.io/banana-ani-updates/latest.json`.
- **Manifesto (`latest.json`):** `{ version, url?, sha256?, size?, notes? }` (`version` obrigatória; `notes` até 2000 caracteres; `sha256` 64 hex quando presente). A interface mostra versão disponível, notas, tamanho/SHA-256 e botões para baixar/abrir a página de download.
- **Agendamento** (`src/shared/updateSchedule.ts`): checagem automática ~4 s após abrir, a cada 6 h enquanto aberto e ao recuperar foco após ≥30 min; conteúdo (novos capítulos) a cada 30 min e ao focar após ≥5 min. Requisições concorrentes são deduplicadas.
- **Autoatualização real:** habilitada somente quando `app.isPackaged`, `process.platform === 'win32'`, a cópia tem o marcador `bananaani-install.json` com `appId` `com.bananaani.pc`, o manifesto tem `url` HTTPS (ou loopback em teste) e `sha256`/`size` válidos, `settings.autoUpdate !== false` e `BANANAANI_DISABLE_AUTO_UPDATE !== '1'`. O `UpdateManager` baixa para `BananaAni-Update` (`.part`), confere tamanho e SHA-256 em tempo constante, executa o Inno Setup com `/VERYSILENT /SUPPRESSMSGBOXES /NORESTART /NOCLOSEAPPLICATIONS /RELAUNCH=1 /LOG=...`, encerra o app e o instalador relança `BananaAni.exe`. Há registro de tentativa (`attempt.json`) com cooldown de 2 h para evitar laço em falha.
- **Interface:** banner global dispensável, seção “Aplicativo” em Atualizações e seção em Configurações; diagnóstico no Perfil informa o servidor ativo (origem e URL) sem expor token.

## 6. Interface e tema

- Tema escuro editorial quase monocromático; tokens em `src/renderer/src/styles/global.css`: fundo `#0c0d0f`, superfícies `#141518`/`#191a1e`, texto `#f1f2f4`; acento padrão `banana` `#ffd43b`, forte `#f5c518`, profundo `#d9a900`, suave `#ffe27a`, rgb `255, 212, 59`; `--accent-ink: #171204` para texto/ícones sobre amarelo (contraste AA).
- Seis acentos selecionáveis em Configurações: `banana`, `amber`, `rose`, `violet`, `emerald`, `sky`, cada um com `main/strong/deep/soft/rgb/ink` em `ACCENTS` (`src/shared/defaults.ts`).
- Logo: banana com selo de play (`resources/icon.svg`; componente `LogoMark` no renderer), usado na barra lateral, login, splash e ícone do app/instalador.
- Acessibilidade: foco visível, rótulos ARIA, contraste WCAG AA verificado por QA visual (336 verificações no build 1.5.3), suporte a teclado no player e leitor, `Switch` com `role="switch"`/`aria-checked`, diálogos modais com `role="dialog"` e toasts com ação/close.
- Páginas e componentes do lote: `DownloadsPage` (`#/downloads`), `ProfilePage` com estatísticas de período/top animes/mangás, `SettingsPage` com backup local, armazenamento por categoria, player externo e toggles de sistema, `ConfirmDialog`/`Toasts` em `components/ui.tsx`, player com mini player/auto-skip/Desfazer/player externo, leitor com painel de opções e marcadores, e listas virtualizadas em episódios/capítulos.

## 7. Servidor de atualizações e publicação

- **GitHub (padrão):** `server/publish-github.mjs` cria/atualiza a release `v<versão>` com `BananaAni-Setup-<versão>.exe` + `latest.json`, grava `latest.json`, `index.html` e `README.md` no branch `gh-pages` e aguarda o Pages servir o manifesto. O repositório padrão é `tgcgore-cyber/banana-ani-updates`.
- **Servidor local (opcional):** `server/update-server.mjs` em Node puro, loopback `127.0.0.1:47820`, com `server/publish.mjs` para publicação atômica. Detalhes em [`server/README.md`](../server/README.md).
- **Integridade:** o instalador é publicado antes do manifesto; `latest.json` carrega tamanho e SHA-256 do instalador; a página pública exibe o hash e o aviso de que o instalador não é assinado (candidatura à SignPath Foundation não aprovada).

## 8. Segurança e privacidade

- Tokens nunca são gravados em texto puro nem incluídos em backup, diagnóstico ou logs de publicação; o token do GitHub CLI fica no keyring do sistema.
- Downloads de atualização exigem HTTPS (HTTP só em loopback de teste), validam redirecionamentos, limitam o instalador a 512 MiB e descartam o arquivo se tamanho/hash divergirem.
- O servidor local recusa nomes de arquivo fora do padrão `BananaAni-Setup-<versão>.exe`, com `..` ou separadores, e escuta fora de loopback somente com URL pública HTTPS.
- O protocolo `banana-media://` só serve páginas em cache e arquivos dentro de `<userData>/downloads` do episódio correspondente, com validação de caminho relativo para HLS; downloads offline e backups ficam restritos à pasta de dados.
- Sem telemetria ou servidores próprios de dados. Conexões de rede e dados locais estão detalhados em [`PRIVACY.md`](PRIVACY.md).
- **Assinatura de código:** instalador 1.5.3 sem assinatura Authenticode; candidatura à SignPath Foundation analisada e não aprovada (baixa visibilidade pública); o workflow de CI gera artefato sem assinatura. Detalhes em [`SIGNPATH.md`](SIGNPATH.md).

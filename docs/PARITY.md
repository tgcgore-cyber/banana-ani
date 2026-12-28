# Paridade com o Tomato Anime V1.4.3 (Android) — Banana Ani 1.5.2

Este documento compara o escopo do aplicativo Android de referência (**Tomato Anime V1.4.3**) com o **Banana Ani 1.5.2**, cliente desktop independente e não oficial para Windows. Ele registra o que foi portado, o que foi adaptado para desktop e o que ficou fora do escopo.

## 1. Resumo executivo

| Área | Android V1.4.3 | Banana Ani 1.5.2 | Situação |
| --- | --- | --- | --- |
| Catálogo real (animes) | Consome a API oficial do Tomato Animes | Sincroniza o catálogo real pela API oficial e indexa em SQLite local | **Paridade** |
| Catálogo real (mangás) | Consome a API oficial | Feed, busca e detalhes reais; favoritos, progresso, histórico e capítulos lidos; leitura integrada (Tomato Animes e MangaDex) com modos de página, zoom e cache local | **Paridade com adaptação** |
| Atualizações e novidades | Lista de recentes e novos episódios | Fileiras “Recém adicionados” e “Novos episódios”; página **Atualizações** com capítulos novos dos mangás acompanhados, badge na navegação e fileira “Novos capítulos” na home | **Paridade com adaptação** |
| Login e conta | Login oficial na API v3 com hCaptcha e refresh token | Login/cadastro na API v3 oficial (`/v3/auth/login`, `/v3/auth/register`) com hCaptcha na janela do app; access token renovado por `/v3/auth/refresh` e sessão validada por `/v3/auth/session`; tokens cifrados pelo Windows (`safeStorage`/DPAPI); sessões antigas seguem em `/tokenlogin/` | **Paridade** |
| Episódios e streaming | API v3 oficial (`/v3/seasons/:id/episodes` paginado e `/v3/episodes/:id/stream`) | `GET /v3/seasons/:id/episodes?order=&limit=25&offset=` com paginação por `pagination.has_more` e `GET /v3/episodes/:id/stream` (qualidades, próximo/anterior e retomada); fallback legado só para sessões antigas (só token) | **Paridade** |
| Início | Destaques, categorias, fileiras | Destaque rotativo, continuar assistindo, continuar lendo, seus gêneros, novos capítulos, categorias, recém-adicionados, populares, recomendados e gêneros | **Paridade com adaptação** |
| Busca | Busca por animes/mangás | Busca instantânea em índice local, escopos anime/mangá, filtros de gênero e ordenação combinados, destaque do termo, sugestões e histórico | **Paridade com adaptação** |
| Categorias/gêneros | Filtros por categoria | Filtros combinados com ordenação por populares, recentes, ano, A–Z, nota e ordem do catálogo; paginação de 24 itens | **Paridade com adaptação** |
| Detalhes do anime | Sinopse, informações, temporadas, episódios | Sinopse, gêneros, informações, progresso no cabeçalho, seletor de temporadas (inclui dubladas, índice e selo DUB), ordem crescente/decrescente, busca de episódios por número/título, filtro “Não assistidos”, “Próximo não assistido”, marcar/desmarcar temporada inteira, marcação manual de assistido/não assistido, selo Offline, download por episódio, relacionados, favoritar e grade virtualizada | **Paridade com adaptação** |
| Player | Player nativo/WebView | Player HTML5 + `hls.js` com controles completos, “Pular abertura” e “Próximo episódio” na barra inferior, abertura por intervalo configurável por anime, pulo automático opcional com Desfazer, preferências por conteúdo, mini player sempre no topo, player externo (VLC/MPV), reprodução offline, controles de mídia do Windows, reconexão automática e legendas por arrastar e soltar | **Paridade funcional com adaptação** |
| Pular abertura | A API não fornece metadados de abertura | Intervalo `{início, fim}` configurável por anime (sem duração global): “Pular abertura” aparece só dentro do intervalo e leva ao fim; pulo automático opcional com ação **Desfazer** | **Adaptação desktop** |
| Qualidades | Seleção de qualidade | 1080p/720p/480p conforme fontes, mantendo a posição; preferência global e por anime | **Paridade** |
| Legendas | Faixas do conteúdo | Faixas da API + legenda local `.srt`/`.vtt` pelo seletor ou arrastando ao player, com sincronia e aparência configuráveis; legenda escolhida lembrada por conteúdo | **Paridade com adaptação** |
| Histórico | Registro de episódios assistidos | Histórico local com posição, percentual, conclusão, filtros, busca e remoção; aba **Mangás** com capítulos lidos/em andamento | **Paridade com adaptação** |
| Favoritos | Lista sincronizada com a conta | Sincronização com a API + cópia local; adicionar/remover; favoritos de mangás no SQLite local | **Paridade com adaptação** |
| Continuar assistindo | Fileira de retomada | Um único cartão por anime (episódio mais avançado em andamento, ordenado pela atividade mais recente) + histórico + retomada automática no player | **Paridade** |
| Continuar lendo | Retomada de mangás | Fileira na home, progresso no detalhe, CTA único “Ler/Continuar lendo” e retomada na página salva | **Paridade com adaptação** |
| Backup e restauração | Backup local do app móvel | Backups automáticos locais rotativos (diário/semanal, 5 mais recentes) e manuais na pasta de dados, com lista e restauração; exportação/importação de JSON local (histórico, favoritos, mangás, configurações e preferências) sem tokens/sessão, com validação e mesclagem; aceita backup legado do TomaPC 1.3.0 | **Adaptação desktop** |
| Atualização do app | Atualização do APK | Manifesto JSON no **GitHub Pages** (`https://tgcgore-cyber.github.io/banana-ani-updates/latest.json`) com instalador no **GitHub Releases**; servidor configurável em Configurações (prioridade ambiente > Configurações > URL embutida no build); banner dispensável, seção “Aplicativo” com notas e metadados, checagem manual e autoatualização real em cópias instaladas | **Paridade com adaptação** |
| Próximo episódio | Reprodução sequencial | Próximo manual, ação rápida “Próximo episódio” na barra inferior (salva o progresso e troca sem fechar o app), contagem regressiva configurável, cancelar, reassistir e próximo automático | **Paridade** |
| Perfil | Dados da conta e estatísticas | Perfil, estatísticas de tempo na semana/mês, episódios concluídos, top animes, progresso de mangás, diagnóstico sem token (modo, histórico, favoritos, atualização automática e servidor de atualizações/origem), pasta de dados, site oficial e sair | **Paridade com adaptação** |
| Configurações | Preferências do app | Aparência (6 acentos, tema escuro), reprodução (inclui player externo e pulo automático), legendas, atalhos, sistema (bandeja, notificações nativas desligadas por padrão, lembrar última tela), backup/restauração local e automático, armazenamento por categoria com limpeza seletiva, verificar atualizações, limpar cache e restaurar padrões | **Paridade com adaptação** |
| Leitor de mangás | Leitor nativo (Tachiyomi/Mihon) | Leitor integrado em tela cheia para capítulos do Tomato Animes e do MangaDex: página única/dupla/rolagem, ajuste livre/largura/altura, zoom, RTL, brilho, filtros de cor, espaçamento webtoon, marcador por capítulo, pré-carregamento, avanço automático, cache local, busca/ordenação de capítulos, navegação, retry e lista virtualizada; fontes não compatíveis exibem aviso | **Paridade com adaptação** |
| Download offline | Recurso do app móvel | Fila sequencial de downloads (MP4/HLS) por episódio com qualidade, progresso, espaço, cancelar/retentar/remover, página dedicada e reprodução sem rede via protocolo local | **Paridade com adaptação** |
| Integração com o Windows | Recursos da plataforma Android | Bandeja (minimizar/fechar), notificações nativas opcionais (desligadas por padrão, silenciosas, só com o app em segundo plano, consolidadas e sem repetição), controles de mídia na barra de tarefas e teclas de mídia, mini player sempre no topo, botões Voltar/Avançar do mouse, atalhos `Ctrl+K`/`/`, lembrar última tela, ícone banana na janela/bandeja/barra de tarefas (inclusive em desenvolvimento) e player externo VLC/MPV | **Paridade com adaptação** |
| Integrações móveis (share, cast etc.) | Recursos da plataforma Android | Não aplicáveis no desktop | **Não aplicável** |

## 2. Contrato com a API oficial

O cliente desktop usa o mesmo contrato observado no APK, sem burlar autenticação, DRM ou captcha:

- **Base:** `https://prod-api.tomatoanimes.com` (CDN `https://cdn.tomatoanimes.com`). Em testes, `BANANAANI_API_BASE` sobrescreve a base.
- **Cabeçalhos autenticados:** `Authorization: Bearer <token>`, `request-time`, `user-agent: tomato-android`, `x-app: 1.4.3`. O fingerprint do aplicativo oficial é mantido de propósito para compatibilidade com o serviço; a versão do produto Banana Ani é `1.5.2` (`APP_VERSION`).
- **User-Agent próprio:** `BananaAni/1.5.2 (Windows)` é usado nas páginas do leitor de mangá (MangaDex) e nas requisições de atualização/download de atualizações.
- **Token em POSTs autenticados:** além do cabeçalho, o corpo inclui `token` (por exemplo, na sincronização de recentes). Em `POST /v2/anime/recents`, o token vai exclusivamente no campo `token`, nunca em `recents`/`current_watching`.
- **Autenticação v3:** `POST /v3/auth/<operação>` com `Authorization` apenas em `GET /v3/auth/session`. `login` envia `{ email, password, verification, fingerprint, refresh_token, device_model }` e `register` acrescenta `username`; ambos usam User-Agent Chrome mobile, `accept-language: pt-BR,pt;q=0.9,en-US;q=0.8,en;q=0.7`, `Content-Type: application/json; charset=utf-8` e não enviam `x-app`. O `refresh_token` é gerado localmente (32 bytes aleatórios em base64url canônico). `refresh` envia `{ refresh_token, access_token?, device_model }` e `logout` envia `{ refresh_token }` sem `device_model`. Respostas de sucesso seguem `{ status: true, access_token, expires_in, session_id, account }`; erros seguem `{ status: false, error: { code, message, details } }` e são traduzidos para pt-BR. O refresh token é mantido em `session.json` criptografado (`safeStorage`) junto com o access token, `session_id`, expiração e `device_model`.
- **Sessões antigas:** `POST /tokenlogin` continua sendo usado para `session.json` legado (1.4.x/1.5.0, só com `token`); falhas de rede/servidor não desconectam.
- **Catálogo:** `POST /v2/content/search` com `content_type: "all"`, `search: ""`, `tags: [categoria]`, `page` 0-based, 50 itens por página; categorias em `/v2/content/categories`.
- **Conteúdo:** detalhes do anime, temporadas/episódios (`GET /v3/seasons/:id/episodes?order=asc|desc&limit=25&offset=`, paginado por `pagination.has_more`) e fontes de streaming (`GET /v3/episodes/:id/stream`); o fallback legado (`POST /season/:id/episodes` e `GET /v2/anime/episode/:id/stream`) fica restrito a sessões antigas (só token) quando a API v3 recusa o token antigo. Sessões v3 não caem no legado (401/403 = sessão inválida; 404 = conteúdo inexistente). Feed e detalhes de mangás em `/v2/manga/feed`, etc.
- **Mangás:** a lista de capítulos usa `GET /manga/chapters/query/:mangaId` e as páginas do Tomato Animes usam `GET /manga/pages/query/:chapter` com `Authorization: Bearer <token>` e `User-Agent: tomato-android`, como no APK. Capítulos `source=2` usam a API pública do MangaDex: `GET https://api.mangadex.org/at-home/server/:chapterUuid?forcePort443=false` e imagens de `{baseUrl}/data/{hash}/{arquivo}`; `BANANAANI_MANGADEX_API_BASE` sobrescreve a base apenas em testes.
- **Biblioteca:** favoritos (`/v2/user/favorites`, `/favoritesaction`) e sincronização de recentes (`/v2/anime/recents`).

### 2.1 Formato de `current_watching` em `/v2/anime/recents`

Validado no E2E: `recents` é a lista de IDs de animes recentes; `current_watching` contém até 10 objetos `{ anime_id, episode_id, percentage, order_id }` (um por anime, na ordem inversa do histórico recente, `order_id` 1..n, `percentage` inteiro 0–100). O payload enviado à API mantém o episódio mais recente do histórico por anime; a fileira visual “Continuar assistindo” usa a mesma regra de um cartão por anime, mas escolhe o episódio mais avançado em andamento para não promover um episódio antigo aberto por engano. Exemplo do teste:

```json
{
  "recents": [101, 104, 102],
  "current_watching": [
    { "anime_id": 102, "episode_id": 2011, "percentage": 51, "order_id": 1 },
    { "anime_id": 104, "episode_id": 4011, "percentage": 18, "order_id": 2 },
    { "anime_id": 101, "episode_id": 1021, "percentage": 24, "order_id": 3 }
  ],
  "token": "<token>"
}
```

## 3. O que foi adaptado para desktop

| Tema | Android | Desktop (decisão) |
| --- | --- | --- |
| Navegação | Abas/gestos móveis | Barra lateral fixa/recolhível + topbar com busca global; rotas hash; botões Voltar/Avançar do mouse, atalhos `Ctrl+K` e `/` para a busca e opção de reabrir na última tela visitada |
| Tela cheia | Botão do sistema/player | Fullscreen API do Chromium + tecla `F` configurável |
| Teclado | Sem foco principal | 10 atalhos configuráveis, HUD de feedback, detecção de conflito e persistência no SQLite; teclas de mídia do sistema controlam o player |
| Janela | Sempre em tela cheia móvel | Janela redimensionável/maximizável que lembra limites, suporte a múltiplos monitores, minimizar para a bandeja e mini player compacto sempre no topo |
| Sessão | Armazenamento seguro do Android | `safeStorage` (DPAPI) em `session.json`; nunca em texto claro |
| Cache | Cache do app | SQLite local + cache HTTP do Chromium; “Limpar cache” e Configurações → Armazenamento permitem limpeza seletiva por categoria sem apagar configurações/backups (“Outros” protegido) |
| Legendas | Faixas do servidor | Faixas da API + arquivo local `.srt`/`.vtt` convertido para WebVTT com ajuste de sincronia |
| Pular abertura / próximo episódio | A API não expõe metadados de abertura | Ações rápidas na barra inferior de controles: “Pular abertura” dentro do intervalo `{início, fim}` configurado por anime (com pulo automático opcional e **Desfazer**) e “Próximo episódio” (`Ep. N — Título`; salva o progresso e troca sem fechar o app). A barra inteira, incluindo essas ações, é ocultada durante a reprodução e reaparece ao mover o mouse ou pausar |
| Download offline e players externos | Download no app móvel | Fila de downloads MP4/HLS com qualidade e página dedicada; reprodução offline local; botão para abrir o episódio no VLC ou MPV instalado |
| Notificações e bandeja | Notificações push do Android | Notificações nativas locais do Windows para capítulos novos e atualizações, **desligadas por padrão**: silenciosas, exibidas apenas com o app em segundo plano (janela não visível/focada), consolidadas (uma por atualização de capítulos, uma por versão) e deduplicadas em SQLite (`notification_dedupe`, 30 dias, até 200 chaves); ícone banana na bandeja e na janela com Abrir/Sair |
| Diagnóstico | Não aplicável | Cópia de texto sem token/senha para suporte |
| Aparência | Tema do app móvel | Tema escuro editorial com acento padrão banana `#ffd43b` e mais cinco acentos; sobre o destaque, texto/ícones usam `--accent-ink` (`#171204` no banana) para contraste AA |
| Atualizações | Atualização do APK | Manifesto JSON no GitHub Pages/Releases com validação de URL/HTTPS, banner global dispensável, seção “Aplicativo”, notas em bloco próprio, metadados (tamanho/SHA-256), checagem manual e autoatualização real em cópias instaladas no Windows |

## 4. Decisões de escopo e limitações

### 4.1 Busca local em vez de busca textual remota

A busca por texto do endpoint oficial não entrega resultados consistentes. O Banana Ani sincroniza o catálogo real e busca localmente por título, gênero e autor com normalização de acentos. **Alternativa:** manter o campo de busca remota caso a API estabilize; a camada `liveProvider` está isolada para permitir essa troca.

### 4.2 Mangás com leitor integrado

O catálogo, a busca, os detalhes, os metadados e o link para a fonte são reais. A lista de capítulos vem de `GET /manga/chapters/query/:mangaId`, o mesmo endpoint usado pelo leitor nativo do APK, com a sessão do próprio usuário. O leitor do Banana Ani é próprio (React) e não embute WebView:

- **Tomato Animes (`source=4`):** páginas obtidas de `GET /manga/pages/query/:chapter` com `Authorization: Bearer <token>` e `User-Agent: tomato-android`; quando o capítulo não tem `source_url`, o `id` é usado como alvo, como no APK. A resposta traz `data: [{ page_url }]`.
- **MangaDex (`source=2`):** o UUID do capítulo é extraído de `source_url` (`/chapter/<uuid>`) e as páginas vêm da API pública `GET /at-home/server/:uuid?forcePort443=false` (`{ baseUrl, chapter: { hash, data[] } }`); as imagens são carregadas de `{baseUrl}/data/{hash}/{arquivo}` com `User-Agent: BananaAni/1.5.2 (Windows)`.
- **Outras fontes (`source=1` NineManga BR, `source=3` MangaLivre):** o capítulo aparece na lista, mas o leitor mostra um aviso claro de que a fonte externa não é compatível com o leitor integrado. Nenhuma raspagem é feita nessas fontes; o botão “Abrir página da fonte” continua disponível quando a obra informa `sourceUrl`.
- **Capítulos:** ordenados por número crescente (ordem de leitura), como no app oficial; falha ao carregar a lista mantém o detalhe do mangá visível com botão “Tentar novamente”. O detalhe tem busca de capítulos (título, número ou scanlator) e ordenação crescente/decrescente (`src/shared/chapters.ts`), progresso no cabeçalho, CTA único “Ler/Continuar lendo”, favoritar e marcação de capítulos lidos. O leitor tem seletor de capítulos, anterior/próximo (desabilitados nas pontas), atalhos `←`/`→` (trocar capítulo), `Esc` (voltar ao detalhe), `PageUp`/`PageDown`/`Espaço`/`Home`/`End` (rolagem/avanço de página), retry por página e estado de erro com retry por capítulo.
- **Modos e preferências do leitor:** página única, página dupla e rolagem vertical; ajuste de página livre/largura/altura; zoom de 60% a 200% em passos de 10%; RTL; brilho 50–150%; filtros de cor (sépia, escala de cinza, alto contraste, quente); espaçamento webtoon (0–48); avanço automático de capítulo opcional; marcador por capítulo (salvo em `bananaani:mangaBookmarks:v1`); preferências salvas em `localStorage` (`bananaani:mangaReaderPrefs:v1`, migrando a chave legada `tomapc:mangaReaderPrefs:v1`). As próximas páginas são pré-carregadas (`prefetchMangaPages`, até 6 por lote) para o cache local.
- **Cache local de páginas:** as imagens do leitor passam pelo protocolo próprio `banana-media://page/?u=<url>` (`mediaCache.ts`), que baixa a página no processo principal (sem `Referer`), guarda em `<userData>/manga-pages/` (limite de 30 MB por página) e serve do disco nas próximas leituras; “Limpar cache” em Configurações remove esse cache. O E2E confirma que a reabertura de um capítulo usa o cache sem novas requisições de página.
- **Imagens:** servidas pelo protocolo local a partir das URLs oficiais (`https:` liberado no `img-src` da CSP e `banana-media:`); nenhum token é enviado no carregamento de imagens.

### 4.3 Biblioteca de mangás, descoberta e atualizações

- **Favoritos, progresso e histórico:** `manga_favorites`, `manga_progress` (um por mangá), `manga_history` (um por mangá/capítulo) e `manga_chapters_read` no SQLite local. O progresso é salvo conforme a leitura avança (página atual, total, conclusão e próximo capítulo); “Continuar lendo” na home e o CTA do detalhe usam esse estado.
- **Atualizações de mangás:** `getUpdates` cruza os mangás acompanhados (favoritos, progresso e histórico) com a lista atual de capítulos; a primeira verificação de cada mangá vira linha de base e não gera alarme falso. Capítulos novos aparecem em `#/atualizacoes` (marcar como visto por mangá ou tudo), no badge da barra lateral e na fileira “Novos capítulos” da home; a contagem não vista é derivada de `manga_updates_seen`.
- **Seus gêneros:** a home calcula os gêneros mais frequentes no histórico e favoritos de animes e mangás (até 8), ligando cada chip ao catálogo filtrado.
- **Backup/restauração:** `src/shared/backup.ts` exporta `app: "Banana Ani"`, `kind: "bananaani-backup"`, `version: 1`, com validação e sanitização; nunca inclui token, sessão ou credenciais. A importação também aceita o formato legado `app: "TomaPC"`, `kind: "tomapc-backup"`, `version: 1`, normalizando para o formato novo; mescla histórico (mais recente por episódio), favoritos, mangás, preferências e configurações. Além do exportar/importar, o app mantém backups automáticos rotativos em `%APPDATA%\Banana Ani\backups` (diário ou semanal; 5 mais recentes) e backups manuais criados/restaurados pela lista em Configurações.
- **Compatibilidade de dados:** `localStorage` migra `tomapc.dismissedUpdateVersion` → `bananaani.dismissedUpdateVersion` e `tomapc:mangaReaderPrefs:v1` → `bananaani:mangaReaderPrefs:v1` quando as chaves novas ainda não existem e as antigas estão na mesma origem; `accent: "tomato"` é normalizado para `banana`. O banco novo é `%APPDATA%\Banana Ani\banana-ani.db` (16 tabelas, incluindo `downloads`); a migração do banco antigo é manual e está no [README](../README.md#migração-do-tomapc-130). No teste real, o token criptografado do TomaPC não foi descriptografável pelo app novo (login refeito após a migração), enquanto histórico, favoritos, progresso de mangás e configurações do SQLite foram preservados. Como a interface usa origem local com porta aleatória, as chaves antigas de `localStorage` normalmente não são reaproveitadas.

### 4.4 Atualizações do aplicativo

- **Agendamento:** o `AppContext` checa cerca de 4 s após abrir, a cada 6 h enquanto aberto e ao recuperar o foco/visibilidade após ≥30 min, com deduplicação de chamadas em andamento. Conteúdo novo de mangás é verificado a cada 30 min e ao focar após ≥5 min.
- **Resolução do servidor** (`resolveUpdateServer` em `src/shared/version.ts`): `BANANAANI_UPDATE_URL` no ambiente (`source: "env"`) > `settings.updateServerUrl` salvo em **Configurações → Atualizações do aplicativo** (`source: "settings"`; validado por `updateServerUrlError` — HTTPS ou HTTP só em loopback, sem credenciais, até 2048 caracteres — e normalizado por `normalizeUpdateServerUrl`) > URL embutida no build via `__BANANAANI_BUILD_UPDATE_URL__` (`source: "build"`, usada apenas com `app.isPackaged`). Sem nenhuma delas, `not-configured` (`source: "none"`).
- **Interface:** o campo de servidor valida a URL, salva (ou limpa) no SQLite e dispara nova checagem; a origem é exibida em Configurações (`update-server-current`), na seção “Aplicativo” em `#/atualizacoes` (`app-update-server`) e no diagnóstico do Perfil. `checkForUpdates` lê o manifesto `{ version, url?, sha256?, size?, notes? }`, compara versões e retorna `available` (com `canAutoUpdate`/`autoUpdateReason`), `up-to-date`, `not-configured` ou `error`, com `serverUrl`/`serverSource`.
- **Banner e página:** quando há versão nova, o `AppLayout` mostra o banner global (“Baixar atualização”, “Ver detalhes” e “Agora não”, dispensável por versão em `localStorage`) e `#/atualizacoes` exibe a seção “Aplicativo” acima de “Novidades dos mangás”, com servidor ativo/origem, notas em bloco próprio (`UpdateNotes`), metadados do instalador (tamanho e SHA-256), data da checagem e o botão “Configurar servidor”.
- **Autoatualização real:** habilitada somente em cópia instalada pelo Inno Setup no Windows (`bananaani-install.json` com `appId` `com.bananaani.pc`), com `url` HTTPS e `sha256`/tamanho válidos no manifesto, atualização automática ligada e `BANANAANI_DISABLE_AUTO_UPDATE !== '1'`. O `UpdateManager` baixa para `%TEMP%\BananaAni-Update` (`.part`), confere tamanho/SHA-256 em tempo constante, executa o instalador com `/VERYSILENT /SUPPRESSMSGBOXES /NORESTART /NOCLOSEAPPLICATIONS /RELAUNCH=1 /LOG=...`, encerra o app e o instalador relança `BananaAni.exe`. Cópias portáteis/desenvolvimento ou manifestos sem URL/hash apenas avisam e abrem o download.
- **Publicação pública:** `server/publish-github.mjs` (`npm run update-publish-github`) publica no repositório `tgcgore-cyber/banana-ani-updates`: release `v<versão>` com `BananaAni-Setup-<versão>.exe` e `latest.json`, branch `gh-pages` com manifesto/página/README, verificação HTTPS do asset e espera do Pages. O manifesto público da 1.5.2 fica em `https://tgcgore-cyber.github.io/banana-ani-updates/latest.json`; o build 1.5.2 já embute essa URL. O servidor Node local em `server/` permanece opcional (loopback ou proxy HTTPS próprio).

### 4.5 Legendas

Faixas oferecidas pela API são carregadas quando presentes. Como a API não garante legendas para todo conteúdo, o usuário pode carregar um arquivo local `.srt`/`.vtt`; SRT é convertido para WebVTT no processo principal e a faixa fica disponível na sessão do player. **Alternativa:** obter arquivos de legenda junto à fonte oficial ou usar legendas embutidas no vídeo.

### 4.6 Codecs e DRM

- MP4 H.264/AAC e HLS com variantes suportadas pelo Chromium são reproduzidos. H.265/HEVC e AV1 não são garantidos em todos os hardwares.
- Não há remoção de DRM, descriptografia de conteúdo protegido, spoof de assinatura nem contorno de captcha. Se a fonte exigir DRM não suportado pelo Chromium, o player exibirá um erro claro.

### 4.7 Ações rápidas: pular abertura e próximo episódio

A API oficial não informa onde começa ou termina a abertura de cada episódio. Em vez de adivinhar por detecção de cena, o início e o fim são configurados **por anime** no painel de ajustes do player (**Ajustes → Abertura deste anime**), em segundos (`{ start, end }`, com mínimo de 1 s e fim até 10 min); não existe duração global. Dados antigos com duração numérica (5–300 s) são migrados para `{ start: 0, end }`. A ação **“Pular abertura”** aparece na barra inferior somente quando o tempo atual está dentro do intervalo configurado para aquele anime, leva ao fim do intervalo (`min(duração - 0,5 s, fim)`) e nunca encerra o episódio. Em **Configurações → Reprodução**, o usuário pode ativar **“Pular abertura automaticamente”**: o player pula uma única vez ao entrar no intervalo, mostra HUD `Abertura pulada (+m:ss)` e um toast com a ação **Desfazer**, que restaura a posição anterior (HUD `Abertura restaurada`) e impede novo pulo no mesmo episódio/intervalo.

Ao lado dela, quando existe próximo episódio, fica a ação **“Próximo episódio”** com o rótulo do episódio seguinte (`Ep. 3 — A Nova Jornada`); o clique salva o progresso atual e abre o próximo episódio, trocando de temporada se necessário, sem fechar o app. No último episódio a ação não aparece (o botão equivalente da barra inferior fica desabilitado).

As duas ficam juntas na **barra inferior de controles**, em formato compacto, e são **ocultadas junto com a barra** após alguns segundos de reprodução sem atividade, reaparecendo ao mover o mouse, pausar ou interagir — assim não flutuam sobre o vídeo nem atrapalham a tela.

### 4.8 Lote de melhorias desktop (downloads, biblioteca, leitor e integração)

- **Downloads offline:** fila sequencial persistida no SQLite, escolha de qualidade (MP4 direto ou HLS com playlist/segmentos locais reescritos), página `#/downloads` com progresso, filtros, cancelar/retentar/remover e espaço livre. Episódios baixados ficam em `<userData>/downloads` e são reproduzidos sem rede via `banana-media://offline...`; `getStream` retorna `offline: true`, uma qualidade local e sem legendas.
- **Mini player e player externo:** o mini player abre em janela compacta sempre no topo (440×280, mín. 320×190) e libera a janela principal para navegar; o painel do player detecta VLC/MPV instalados e abre o episódio (ou o arquivo offline) no player escolhido em Configurações (`auto`, `vlc`, `mpv`).
- **Ferramentas de episódios e virtualização:** busca por número/título, filtro de não assistidos, “Próximo não assistido” com realce temporário e marcar/desmarcar temporada inteira; grades com mais de 40 episódios e listas com mais de 60 capítulos são virtualizadas.
- **Estatísticas e perfil:** tempo assistido na semana (desde segunda-feira) e no mês (desde o dia 1), episódios concluídos (≥95%), top 5 animes por tempo, capítulos de mangá concluídos, mangás em leitura e progresso por mangá.
- **Armazenamento e backups locais:** Configurações mostra o uso por categoria (catálogo, capas/cache, páginas de mangá, downloads, atualizações e “Outros” protegido) com limpeza seletiva e espaço livre/total; backups automáticos rotativos (diário/semanal, retenção de 5) e manuais ficam em `<userData>/backups`, com lista e restauração.
- **Windows e navegação:** minimizar para a bandeja, notificações nativas opcionais (desligadas por padrão, silenciosas, só em segundo plano, consolidadas e deduplicadas em `notification_dedupe`), ícone banana na janela/bandeja/barra de tarefas (AUMID `com.bananaani.pc.dev` em desenvolvimento no Windows e `com.bananaani.pc` no pacote), controles de mídia na barra de tarefas e teclas de mídia, botões Voltar/Avançar do mouse, atalhos `Ctrl+K`/`/`, lembrar a última tela (com opção para desligar) e player com salvamento/retomada refinados.

### 4.9 Recursos não portados

- Timer de sono.
- Capítulos de fontes externas sem contrato de páginas implementado (NineManga BR e MangaLivre; o leitor integrado cobre Tomato Animes e MangaDex).
- Notificações push, widgets, Android TV/cast e integrações específicas do sistema operacional móvel.
- Assinatura digital do executável/instalador: o build 1.5.2 **não é assinado**; a candidatura gratuita no SignPath Foundation foi analisada e não aprovada (o programa exige mais visibilidade pública), e o workflow de CI gera o instalador sem assinatura como artifact (veja [`SIGNPATH.md`](SIGNPATH.md)). Sem certificado, valem o aviso de SmartScreen e os hashes SHA-256 publicados.

## 5. Critérios de aceite verificados

- Catálogo real (animes + mangás + atualizações) via API oficial, sem dados fictícios no produto (o mock é apenas de teste).
- Leitura de mangás capítulo a capítulo no próprio aplicativo para capítulos do Tomato Animes e do MangaDex, com lista de capítulos, navegação, teclado, estados de erro e retry; fontes externas não compatíveis recebem aviso claro.
- Player reproduzindo MP4 direto e HLS, com troca de qualidade mantendo posição, legendas locais, sincronia, retomada, próximo automático, reassistir, tela cheia, abertura por intervalo `{início, fim}` configurável por anime com “Pular abertura” (e pulo automático opcional com **Desfazer**, sem encerrar o episódio) e “Próximo episódio” que salva o progresso e troca de episódio sem fechar o app; as duas ações ficam na barra inferior e são ocultadas junto com ela durante a reprodução. Mini player sempre no topo, player externo VLC/MPV e controles de mídia do Windows.
- Seletor de temporadas claro e acessível (índice, nome, selo DUB, `aria-selected`, ordem de episódios na mesma barra), busca de episódios por número/título, filtro “Não assistidos”, “Próximo não assistido”, marcar/desmarcar temporada inteira e virtualização de temporadas/listas longas.
- Histórico, favoritos, configurações, atalhos, última tela e sessão persistindo após fechar/reabrir; SQLite inspecionado diretamente.
- Biblioteca de mangás (favoritos, progresso, histórico, capítulos lidos, “Continuar lendo”), atualizações de capítulos novos com badge e tela dedicada, “Seus gêneros”, filtros/ordenações combinados com destaque na busca e rankings de catálogo.
- Player com preferências por conteúdo (qualidade/áudio/legenda), abertura por intervalo por anime, marcação manual de episódio assistido/não assistido, reconexão automática de HLS/rede e legendas `.srt`/`.vtt` por arrastar e soltar.
- Leitor de mangás com modos página única/dupla/rolagem, ajuste livre/largura/altura, zoom, RTL, brilho, filtros de cor, espaçamento webtoon, marcador por capítulo, pré-carregamento, avanço automático de capítulo, cache local de páginas e busca/ordenação de capítulos; título correto da janela em acesso direto.
- Downloads offline (MP4/HLS, fila, qualidade, progresso, cancelar/retentar/remover, reprodução sem rede), backup/restauração em JSON local sem sessão/token (incluindo importação do formato legado do TomaPC 1.3.0), backups automáticos rotativos/manuais e restauração pela lista, resumo de armazenamento por categoria com limpeza seletiva (“Outros” protegido).
- Estatísticas do perfil (semana/mês, episódios concluídos, top animes, progresso de mangás), atalhos `Ctrl+K`/`/`, botões Voltar/Avançar do mouse, notificações nativas opt-in (desligadas por padrão, silenciosas, só em segundo plano, consolidadas e deduplicadas), bandeja, ícone banana na barra de tarefas, lembrar última tela e detecção/abertura em VLC/MPV.
- Checagem de nova versão por manifesto JSON, automática e avisada (banner global dispensável, seção “Aplicativo” com servidor ativo/origem, notas em bloco próprio e metadados de tamanho/SHA-256, verificação manual, `not-configured` sem URL), endereço configurável em Configurações (prioridade ambiente > Configurações > build empacotado, validação HTTPS/loopback e nova checagem ao salvar), publicação no GitHub Pages + Releases (`tgcgore-cyber/banana-ani-updates`, presente no build 1.5.2) e autoatualização real em cópias instaladas (download HTTPS com redirecionamento validado, conferência de tamanho/SHA-256, instalação silenciosa e relançamento).
- QA visual/DPI (1366×768 com zoom 125%/150% e 1024×768) e acessibilidade (foco visível, contraste AA, nomes acessíveis, imagens com alt).
- Interface completa em português, tema escuro com acento banana `#ffd43b`, navegação lateral, animações, hover, capas e estados de erro/vazio.
- Instalador em português, ícone próprio, atalhos, marcador `bananaani-install.json` gravado pelo instalador, `CloseApplications=yes` para instalações manuais, execução silenciosa da autoatualização com `/NOCLOSEAPPLICATIONS` + `/RELAUNCH=1`, desinstalação limpa e preservação dos dados do usuário.

Resultados verificados na versão 1.5.2: **87/87** testes unitários (6 novos de episódios/stream v3, além dos 13 de autenticação v3), **1347/1347** verificações E2E (36 grupos, 174,0 s), QA visual **336/336** (5 perfis, 57,1 s) e smoke do pacote **21/21** (`release/win-unpacked-BananaAni-1.5.2/BananaAni.exe`). Os artefatos públicos das versões 1.5.1, 1.5.0 e 1.4.5 seguem preservados nas releases `v1.5.1`, `v1.5.0` e `v1.4.5`. Detalhes e comandos em [`TESTING.md`](TESTING.md) e [`BUILD.md`](BUILD.md).

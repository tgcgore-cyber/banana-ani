# Paridade com o Tomato Anime V1.4.3 (Android) — Banana Ani 1.4.5

Este documento compara o escopo do aplicativo Android de referência (**Tomato Anime V1.4.3**) com o **Banana Ani 1.4.5**, cliente desktop independente e não oficial para Windows. Ele registra o que foi portado, o que foi adaptado para desktop e o que ficou fora do escopo.

## 1. Resumo executivo

| Área | Android V1.4.3 | Banana Ani 1.4.5 | Situação |
| --- | --- | --- | --- |
| Catálogo real (animes) | Consome a API oficial do Tomato Animes | Sincroniza o catálogo real pela API oficial e indexa em SQLite local | **Paridade** |
| Catálogo real (mangás) | Consome a API oficial | Feed, busca e detalhes reais; favoritos, progresso, histórico e capítulos lidos; leitura integrada (Tomato Animes e MangaDex) com modos de página, zoom e cache local | **Paridade com adaptação** |
| Atualizações e novidades | Lista de recentes e novos episódios | Fileiras “Recém adicionados” e “Novos episódios”; página **Atualizações** com capítulos novos dos mangás acompanhados, badge na navegação e fileira “Novos capítulos” na home | **Paridade com adaptação** |
| Login e conta | Login oficial com hCaptcha e “Entrar pelo app” | Login oficial com hCaptcha na janela do app; token cifrado pelo Windows (`safeStorage`/DPAPI) | **Paridade** |
| Início | Destaques, categorias, fileiras | Destaque rotativo, continuar assistindo, continuar lendo, seus gêneros, novos capítulos, categorias, recém-adicionados, populares, recomendados e gêneros | **Paridade com adaptação** |
| Busca | Busca por animes/mangás | Busca instantânea em índice local, escopos anime/mangá, filtros de gênero e ordenação combinados, destaque do termo, sugestões e histórico | **Paridade com adaptação** |
| Categorias/gêneros | Filtros por categoria | Filtros combinados com ordenação por populares, recentes, ano, A–Z, nota e ordem do catálogo; paginação de 24 itens | **Paridade com adaptação** |
| Detalhes do anime | Sinopse, informações, temporadas, episódios | Sinopse, gêneros, informações, progresso no cabeçalho, seletor de temporadas (inclui dubladas, índice e selo DUB), ordem crescente/decrescente, marcação manual de assistido/não assistido, relacionados e favoritar | **Paridade com adaptação** |
| Player | Player nativo/WebView | Player HTML5 + `hls.js` com controles completos, “Pular abertura” e “Próximo episódio” na barra inferior, preferências por conteúdo, reconexão automática e legendas por arrastar e soltar | **Paridade funcional com adaptação** |
| Pular abertura | A API não fornece metadados de abertura | Ação rápida na barra inferior durante os primeiros 5 min: avança a duração configurada (padrão 90 s; 5–300 s; ajuste opcional por anime) sem encerrar o episódio | **Adaptação desktop** |
| Qualidades | Seleção de qualidade | 1080p/720p/480p conforme fontes, mantendo a posição; preferência global e por anime | **Paridade** |
| Legendas | Faixas do conteúdo | Faixas da API + legenda local `.srt`/`.vtt` pelo seletor ou arrastando ao player, com sincronia e aparência configuráveis; legenda escolhida lembrada por conteúdo | **Paridade com adaptação** |
| Histórico | Registro de episódios assistidos | Histórico local com posição, percentual, conclusão, filtros, busca e remoção; aba **Mangás** com capítulos lidos/em andamento | **Paridade com adaptação** |
| Favoritos | Lista sincronizada com a conta | Sincronização com a API + cópia local; adicionar/remover; favoritos de mangás no SQLite local | **Paridade com adaptação** |
| Continuar assistindo | Fileira de retomada | Um único cartão por anime (episódio mais avançado em andamento, ordenado pela atividade mais recente) + histórico + retomada automática no player | **Paridade** |
| Continuar lendo | Retomada de mangás | Fileira na home, progresso no detalhe, CTA único “Ler/Continuar lendo” e retomada na página salva | **Paridade com adaptação** |
| Backup e restauração | Backup local do app móvel | Exportação/importação de JSON local (histórico, favoritos, mangás, configurações e preferências) sem tokens/sessão, com validação e mesclagem; aceita backup legado do TomaPC 1.3.0 | **Adaptação desktop** |
| Atualização do app | Atualização do APK | Manifesto JSON no **GitHub Pages** (`https://tgcgore-cyber.github.io/banana-ani-updates/latest.json`) com instalador no **GitHub Releases**; servidor configurável em Configurações (prioridade ambiente > Configurações > URL embutida no build); banner dispensável, seção “Aplicativo” com notas e metadados, checagem manual e autoatualização real em cópias instaladas | **Paridade com adaptação** |
| Próximo episódio | Reprodução sequencial | Próximo manual, ação rápida “Próximo episódio” na barra inferior (salva o progresso e troca sem fechar o app), contagem regressiva configurável, cancelar, reassistir e próximo automático | **Paridade** |
| Perfil | Dados da conta e estatísticas | Perfil, estatísticas, diagnóstico sem token (modo, histórico, favoritos, atualização automática e servidor de atualizações/origem), pasta de dados, site oficial e sair | **Paridade com adaptação** |
| Configurações | Preferências do app | Aparência (6 acentos, tema escuro), reprodução, pular abertura, legendas, atalhos, sistema, backup/restauração, verificar atualizações, limpar cache e restaurar padrões | **Paridade com adaptação** |
| Leitor de mangás | Leitor nativo (Tachiyomi/Mihon) | Leitor integrado em tela cheia para capítulos do Tomato Animes e do MangaDex: página única/dupla/rolagem, zoom, pré-carregamento, avanço automático, cache local, busca/ordenação de capítulos, navegação e retry; fontes não compatíveis exibem aviso | **Paridade com adaptação** |
| Download offline | Recurso do app móvel | Não implementado (streaming online; catálogo/capas e páginas de mangá em cache local) | **Fora do escopo** |
| Integrações móveis (share, cast etc.) | Recursos da plataforma Android | Não aplicáveis no desktop | **Não aplicável** |

## 2. Contrato com a API oficial

O cliente desktop usa o mesmo contrato observado no APK, sem burlar autenticação, DRM ou captcha:

- **Base:** `https://prod-api.tomatoanimes.com` (CDN `https://cdn.tomatoanimes.com`). Em testes, `BANANAANI_API_BASE` sobrescreve a base.
- **Cabeçalhos autenticados:** `Authorization: Bearer <token>`, `request-time`, `user-agent: tomato-android`, `x-app: 1.4.3`. O fingerprint do aplicativo oficial é mantido de propósito para compatibilidade com o serviço; a versão do produto Banana Ani é `1.4.5` (`APP_VERSION`).
- **User-Agent próprio:** `BananaAni/1.4.5 (Windows)` é usado nas páginas do leitor de mangá (MangaDex) e nas requisições de atualização/download de atualizações.
- **Token em POSTs autenticados:** além do cabeçalho, o corpo inclui `token` (por exemplo, na sincronização de recentes). Em `POST /v2/anime/recents`, o token vai exclusivamente no campo `token`, nunca em `recents`/`current_watching`.
- **Validação de sessão:** `POST /tokenlogin` ao restaurar a sessão criptografada.
- **Catálogo:** `POST /v2/content/search` com `content_type: "all"`, `search: ""`, `tags: [categoria]`, `page` 0-based, 50 itens por página; categorias em `/v2/content/categories`.
- **Conteúdo:** detalhes do anime, temporadas/episódios (`/season/:id/episodes`), fontes de streaming (`/v2/anime/episode/:id/stream`), feed e detalhes de mangás (`/v2/manga/feed`, etc.).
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
| Navegação | Abas/gestos móveis | Barra lateral fixa/recolhível + topbar com busca global; rotas hash |
| Tela cheia | Botão do sistema/player | Fullscreen API do Chromium + tecla `F` configurável |
| Teclado | Sem foco principal | 10 atalhos configuráveis, HUD de feedback, detecção de conflito e persistência no SQLite |
| Janela | Sempre em tela cheia móvel | Janela redimensionável/maximizável que lembra limites, suporte a múltiplos monitores |
| Sessão | Armazenamento seguro do Android | `safeStorage` (DPAPI) em `session.json`; nunca em texto claro |
| Cache | Cache do app | SQLite local + cache HTTP do Chromium; “Limpar cache” não apaga o catálogo indexado |
| Legendas | Faixas do servidor | Faixas da API + arquivo local `.srt`/`.vtt` convertido para WebVTT com ajuste de sincronia |
| Pular abertura / próximo episódio | A API não expõe metadados de abertura | Ações rápidas na barra inferior de controles: “Pular abertura” (primeiros 5 min; duração configurável) e “Próximo episódio” (`Ep. N — Título`; salva o progresso e troca sem fechar o app). A barra inteira, incluindo essas ações, é ocultada durante a reprodução e reaparece ao mover o mouse ou pausar |
| Diagnóstico | Não aplicável | Cópia de texto sem token/senha para suporte |
| Aparência | Tema do app móvel | Tema escuro editorial com acento padrão banana `#ffd43b` e mais cinco acentos; sobre o destaque, texto/ícones usam `--accent-ink` (`#171204` no banana) para contraste AA |
| Atualizações | Atualização do APK | Manifesto JSON no GitHub Pages/Releases com validação de URL/HTTPS, banner global dispensável, seção “Aplicativo”, notas em bloco próprio, metadados (tamanho/SHA-256), checagem manual e autoatualização real em cópias instaladas no Windows |

## 4. Decisões de escopo e limitações

### 4.1 Busca local em vez de busca textual remota

A busca por texto do endpoint oficial não entrega resultados consistentes. O Banana Ani sincroniza o catálogo real e busca localmente por título, gênero e autor com normalização de acentos. **Alternativa:** manter o campo de busca remota caso a API estabilize; a camada `liveProvider` está isolada para permitir essa troca.

### 4.2 Mangás com leitor integrado

O catálogo, a busca, os detalhes, os metadados e o link para a fonte são reais. A lista de capítulos vem de `GET /manga/chapters/query/:mangaId`, o mesmo endpoint usado pelo leitor nativo do APK, com a sessão do próprio usuário. O leitor do Banana Ani é próprio (React) e não embute WebView:

- **Tomato Animes (`source=4`):** páginas obtidas de `GET /manga/pages/query/:chapter` com `Authorization: Bearer <token>` e `User-Agent: tomato-android`; quando o capítulo não tem `source_url`, o `id` é usado como alvo, como no APK. A resposta traz `data: [{ page_url }]`.
- **MangaDex (`source=2`):** o UUID do capítulo é extraído de `source_url` (`/chapter/<uuid>`) e as páginas vêm da API pública `GET /at-home/server/:uuid?forcePort443=false` (`{ baseUrl, chapter: { hash, data[] } }`); as imagens são carregadas de `{baseUrl}/data/{hash}/{arquivo}` com `User-Agent: BananaAni/1.4.5 (Windows)`.
- **Outras fontes (`source=1` NineManga BR, `source=3` MangaLivre):** o capítulo aparece na lista, mas o leitor mostra um aviso claro de que a fonte externa não é compatível com o leitor integrado. Nenhuma raspagem é feita nessas fontes; o botão “Abrir página da fonte” continua disponível quando a obra informa `sourceUrl`.
- **Capítulos:** ordenados por número crescente (ordem de leitura), como no app oficial; falha ao carregar a lista mantém o detalhe do mangá visível com botão “Tentar novamente”. O detalhe tem busca de capítulos (título, número ou scanlator) e ordenação crescente/decrescente (`src/shared/chapters.ts`), progresso no cabeçalho, CTA único “Ler/Continuar lendo”, favoritar e marcação de capítulos lidos. O leitor tem seletor de capítulos, anterior/próximo (desabilitados nas pontas), atalhos `←`/`→` (trocar capítulo), `Esc` (voltar ao detalhe), `PageUp`/`PageDown`/`Espaço`/`Home`/`End` (rolagem/avanço de página), retry por página e estado de erro com retry por capítulo.
- **Modos e preferências do leitor:** página única, página dupla e rolagem vertical; zoom de 60% a 200% em passos de 10%; avanço automático de capítulo opcional; preferências salvas em `localStorage` (`bananaani:mangaReaderPrefs:v1`). As próximas páginas são pré-carregadas (`prefetchMangaPages`, até 6 por lote) para o cache local.
- **Cache local de páginas:** as imagens do leitor passam pelo protocolo próprio `banana-media://page/?u=<url>` (`mediaCache.ts`), que baixa a página no processo principal (sem `Referer`), guarda em `<userData>/manga-pages/` (limite de 30 MB por página) e serve do disco nas próximas leituras; “Limpar cache” em Configurações remove esse cache. O E2E confirma que a reabertura de um capítulo usa o cache sem novas requisições de página.
- **Imagens:** servidas pelo protocolo local a partir das URLs oficiais (`https:` liberado no `img-src` da CSP e `banana-media:`); nenhum token é enviado no carregamento de imagens.

### 4.3 Biblioteca de mangás, descoberta e atualizações

- **Favoritos, progresso e histórico:** `manga_favorites`, `manga_progress` (um por mangá), `manga_history` (um por mangá/capítulo) e `manga_chapters_read` no SQLite local. O progresso é salvo conforme a leitura avança (página atual, total, conclusão e próximo capítulo); “Continuar lendo” na home e o CTA do detalhe usam esse estado.
- **Atualizações de mangás:** `getUpdates` cruza os mangás acompanhados (favoritos, progresso e histórico) com a lista atual de capítulos; a primeira verificação de cada mangá vira linha de base e não gera alarme falso. Capítulos novos aparecem em `#/atualizacoes` (marcar como visto por mangá ou tudo), no badge da barra lateral e na fileira “Novos capítulos” da home; a contagem não vista é derivada de `manga_updates_seen`.
- **Seus gêneros:** a home calcula os gêneros mais frequentes no histórico e favoritos de animes e mangás (até 8), ligando cada chip ao catálogo filtrado.
- **Backup/restauração:** `src/shared/backup.ts` exporta `app: "Banana Ani"`, `kind: "bananaani-backup"`, `version: 1`, com validação e sanitização; nunca inclui token, sessão ou credenciais. A importação também aceita o formato legado `app: "TomaPC"`, `kind: "tomapc-backup"`, `version: 1`, normalizando para o formato novo; mescla histórico (mais recente por episódio), favoritos, mangás, preferências e configurações.
- **Compatibilidade de dados:** `localStorage` migra `tomapc.dismissedUpdateVersion` → `bananaani.dismissedUpdateVersion` e `tomapc:mangaReaderPrefs:v1` → `bananaani:mangaReaderPrefs:v1` quando as chaves novas ainda não existem e as antigas estão na mesma origem; `accent: "tomato"` é normalizado para `banana`. O banco novo é `%APPDATA%\Banana Ani\banana-ani.db` (15 tabelas); a migração do banco antigo é manual e está no [README](../README.md#migração-do-tomapc-130). No teste real, o token criptografado do TomaPC não foi descriptografável pelo app novo (login refeito após a migração), enquanto histórico, favoritos, progresso de mangás e configurações do SQLite foram preservados. Como a interface usa origem local com porta aleatória, as chaves antigas de `localStorage` normalmente não são reaproveitadas.

### 4.4 Atualizações do aplicativo

- **Agendamento:** o `AppContext` checa cerca de 4 s após abrir, a cada 6 h enquanto aberto e ao recuperar o foco/visibilidade após ≥30 min, com deduplicação de chamadas em andamento. Conteúdo novo de mangás é verificado a cada 30 min e ao focar após ≥5 min.
- **Resolução do servidor** (`resolveUpdateServer` em `src/shared/version.ts`): `BANANAANI_UPDATE_URL` no ambiente (`source: "env"`) > `settings.updateServerUrl` salvo em **Configurações → Atualizações do aplicativo** (`source: "settings"`; validado por `updateServerUrlError` — HTTPS ou HTTP só em loopback, sem credenciais, até 2048 caracteres — e normalizado por `normalizeUpdateServerUrl`) > URL embutida no build via `__BANANAANI_BUILD_UPDATE_URL__` (`source: "build"`, usada apenas com `app.isPackaged`). Sem nenhuma delas, `not-configured` (`source: "none"`).
- **Interface:** o campo de servidor valida a URL, salva (ou limpa) no SQLite e dispara nova checagem; a origem é exibida em Configurações (`update-server-current`), na seção “Aplicativo” em `#/atualizacoes` (`app-update-server`) e no diagnóstico do Perfil. `checkForUpdates` lê o manifesto `{ version, url?, sha256?, size?, notes? }`, compara versões e retorna `available` (com `canAutoUpdate`/`autoUpdateReason`), `up-to-date`, `not-configured` ou `error`, com `serverUrl`/`serverSource`.
- **Banner e página:** quando há versão nova, o `AppLayout` mostra o banner global (“Baixar atualização”, “Ver detalhes” e “Agora não”, dispensável por versão em `localStorage`) e `#/atualizacoes` exibe a seção “Aplicativo” acima de “Novidades dos mangás”, com servidor ativo/origem, notas em bloco próprio (`UpdateNotes`), metadados do instalador (tamanho e SHA-256), data da checagem e o botão “Configurar servidor”.
- **Autoatualização real:** habilitada somente em cópia instalada pelo Inno Setup no Windows (`bananaani-install.json` com `appId` `com.bananaani.pc`), com `url` HTTPS e `sha256`/tamanho válidos no manifesto, atualização automática ligada e `BANANAANI_DISABLE_AUTO_UPDATE !== '1'`. O `UpdateManager` baixa para `%TEMP%\BananaAni-Update` (`.part`), confere tamanho/SHA-256 em tempo constante, executa o instalador com `/VERYSILENT /SUPPRESSMSGBOXES /NORESTART /NOCLOSEAPPLICATIONS /RELAUNCH=1 /LOG=...`, encerra o app e o instalador relança `BananaAni.exe`. Cópias portáteis/desenvolvimento ou manifestos sem URL/hash apenas avisam e abrem o download.
- **Publicação pública:** `server/publish-github.mjs` (`npm run update-publish-github`) publica no repositório `tgcgore-cyber/banana-ani-updates`: release `v<versão>` com `BananaAni-Setup-<versão>.exe` e `latest.json`, branch `gh-pages` com manifesto/página/README, verificação HTTPS do asset e espera do Pages. O manifesto público da 1.4.5 fica em `https://tgcgore-cyber.github.io/banana-ani-updates/latest.json`; o build 1.4.5 já embute essa URL. O servidor Node local em `server/` permanece opcional (loopback ou proxy HTTPS próprio).

### 4.5 Legendas

Faixas oferecidas pela API são carregadas quando presentes. Como a API não garante legendas para todo conteúdo, o usuário pode carregar um arquivo local `.srt`/`.vtt`; SRT é convertido para WebVTT no processo principal e a faixa fica disponível na sessão do player. **Alternativa:** obter arquivos de legenda junto à fonte oficial ou usar legendas embutidas no vídeo.

### 4.6 Codecs e DRM

- MP4 H.264/AAC e HLS com variantes suportadas pelo Chromium são reproduzidos. H.265/HEVC e AV1 não são garantidos em todos os hardwares.
- Não há remoção de DRM, descriptografia de conteúdo protegido, spoof de assinatura nem contorno de captcha. Se a fonte exigir DRM não suportado pelo Chromium, o player exibirá um erro claro.

### 4.7 Ações rápidas: pular abertura e próximo episódio

A API oficial não informa onde termina a abertura de cada episódio. Em vez de adivinhar por detecção de cena ou cortar o vídeo, o player oferece uma ação manual **“Pular abertura”** durante os primeiros 5 minutos: ao clicar, o tempo avança exatamente a duração configurada em **Configurações → Reprodução** (padrão 90 s, ajustável de 5 s a 300 s) e a reprodução continua normalmente. O botão nunca encerra o episódio e desaparece quando o tempo restante não é suficiente. A duração pode ser ajustada **por anime** no painel de ajustes do player (**Ajustes → Abertura deste anime**), sobrepondo-se ao padrão global; `anime_intro` guarda os valores por `animeId` (5–300 s).

Ao lado dela, quando existe próximo episódio, fica a ação **“Próximo episódio”** com o rótulo do episódio seguinte (`Ep. 3 — A Nova Jornada`); o clique salva o progresso atual e abre o próximo episódio, trocando de temporada se necessário, sem fechar o app. No último episódio a ação não aparece (o botão equivalente da barra inferior fica desabilitado).

As duas ficam juntas na **barra inferior de controles**, em formato compacto, e são **ocultadas junto com a barra** após alguns segundos de reprodução sem atividade, reaparecendo ao mover o mouse, pausar ou interagir — assim não flutuam sobre o vídeo nem atrapalham a tela.

### 4.8 Recursos não portados

- Download offline de episódios.
- Capítulos de fontes externas sem contrato de páginas implementado (NineManga BR e MangaLivre; o leitor integrado cobre Tomato Animes e MangaDex).
- Notificações push, widgets, Android TV/cast e integrações específicas do sistema operacional móvel.
- Assinatura digital do executável/instalador: o build 1.4.5 **não é assinado**; a candidatura gratuita no SignPath Foundation foi analisada e não aprovada (o programa exige mais visibilidade pública), e o workflow de CI gera o instalador sem assinatura como artifact (veja [`SIGNPATH.md`](SIGNPATH.md)). Sem certificado, valem o aviso de SmartScreen e os hashes SHA-256 publicados.

## 5. Critérios de aceite verificados

- Catálogo real (animes + mangás + atualizações) via API oficial, sem dados fictícios no produto (o mock é apenas de teste).
- Leitura de mangás capítulo a capítulo no próprio aplicativo para capítulos do Tomato Animes e do MangaDex, com lista de capítulos, navegação, teclado, estados de erro e retry; fontes externas não compatíveis recebem aviso claro.
- Player reproduzindo MP4 direto e HLS, com troca de qualidade mantendo posição, legendas locais, sincronia, retomada, próximo automático, reassistir, tela cheia, “Pular abertura” (duração configurável, sem encerrar o episódio) e “Próximo episódio” que salva o progresso e troca de episódio sem fechar o app; as duas ações ficam na barra inferior e são ocultadas junto com ela durante a reprodução.
- Seletor de temporadas claro e acessível (índice, nome, selo DUB, `aria-selected`, ordem de episódios na mesma barra).
- Histórico, favoritos, configurações, atalhos e sessão persistindo após fechar/reabrir; SQLite inspecionado diretamente.
- Biblioteca de mangás (favoritos, progresso, histórico, capítulos lidos, “Continuar lendo”), atualizações de capítulos novos com badge e tela dedicada, “Seus gêneros”, filtros/ordenações combinados com destaque na busca e rankings de catálogo.
- Player com preferências por conteúdo (qualidade/áudio/legenda), duração de abertura por anime, marcação manual de episódio assistido/não assistido, reconexão automática de HLS/rede e legendas `.srt`/`.vtt` por arrastar e soltar.
- Leitor de mangás com modos página única/dupla/rolagem, zoom, pré-carregamento, avanço automático de capítulo, cache local de páginas e busca/ordenação de capítulos; título correto da janela em acesso direto.
- Backup/restauração em JSON local sem sessão/token, incluindo importação do formato legado do TomaPC 1.3.0.
- Checagem de nova versão por manifesto JSON, automática e avisada (banner global dispensável, seção “Aplicativo” com servidor ativo/origem, notas em bloco próprio e metadados de tamanho/SHA-256, verificação manual, `not-configured` sem URL), endereço configurável em Configurações (prioridade ambiente > Configurações > build empacotado, validação HTTPS/loopback e nova checagem ao salvar), publicação no GitHub Pages + Releases (`tgcgore-cyber/banana-ani-updates`, presente no build 1.4.5) e autoatualização real em cópias instaladas (download HTTPS com redirecionamento validado, conferência de tamanho/SHA-256, instalação silenciosa e relançamento).
- QA visual/DPI (1366×768 com zoom 125%/150% e 1024×768) e acessibilidade (foco visível, contraste AA, nomes acessíveis, imagens com alt).
- Interface completa em português, tema escuro com acento banana `#ffd43b`, navegação lateral, animações, hover, capas e estados de erro/vazio.
- Instalador em português, ícone próprio, atalhos, marcador `bananaani-install.json` gravado pelo instalador, `CloseApplications=yes` para instalações manuais, execução silenciosa da autoatualização com `/NOCLOSEAPPLICATIONS` + `/RELAUNCH=1`, desinstalação limpa e preservação dos dados do usuário.

Resultados verificados da 1.4.5: **65/65** testes unitários, **963/963** verificações E2E (27 grupos, 126,1 s), **336/336** verificações de QA visual (5 perfis, 55,4 s) e **21/21** verificações do smoke do pacote. Detalhes e comandos em [`TESTING.md`](TESTING.md) e [`BUILD.md`](BUILD.md).

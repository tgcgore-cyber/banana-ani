# Assinatura de código — SignPath Foundation (candidatura não aprovada)

**Estado em dezembro de 2026:** o código está público em [tgcgore-cyber/banana-ani](https://github.com/tgcgore-cyber/banana-ani) (branch `main`) e a release 1.5.3 foi publicada em [tgcgore-cyber/banana-ani-updates](https://github.com/tgcgore-cyber/banana-ani-updates), preservando as releases 1.5.2, 1.5.1, 1.5.0 e 1.4.5, com instalador, [página pública](https://tgcgore-cyber.github.io/banana-ani-updates/) e [manifesto](https://tgcgore-cyber.github.io/banana-ani-updates/latest.json). A SignPath Foundation **analisou a candidatura enviada pelo mantenedor e não a aprovou** (resposta recebida em dezembro de 2026): segundo a SignPath, o programa Foundation exige mais sinais externos de confiança e visibilidade pública (adoção, comunidade, referências independentes, apoio institucional e atividade sustentada) do que o projeto tem hoje; a recusa não é uma avaliação negativa da qualidade do projeto. A SignPath incentivou continuar desenvolvendo e reaplicar quando houver mais reconhecimento, e indicou o plano pago como alternativa para assinar antes.

O projeto **não tem certificado de assinatura de código**. O instalador `BananaAni-Setup-1.5.3.exe` e o executável `BananaAni.exe` **não são assinados digitalmente**. O workflow [`.github/workflows/build.yml`](../.github/workflows/build.yml) continua gerando o instalador sem assinatura como artifact em CI. O Windows SmartScreen pode exibir aviso na primeira execução; os hashes SHA-256 publicados no README, na página de atualizações e no `latest.json` são a forma de conferir a integridade. README, página pública, notas da release e `latest.json` foram corrigidos para registrar a recusa e **não afirmam que o projeto usa a SignPath Foundation**.

Este documento registra os requisitos avaliados, o resultado da candidatura, o que permanece pronto no repositório e as opções para o futuro.

## 1. Requisitos da SignPath Foundation × situação do projeto

Referência: [Condições para projetos Open Source](https://signpath.org/terms.html) e [formulário de inscrição](https://signpath.org/apply).

| Requisito | Situação do Banana Ani |
| --- | --- |
| Sem malware/PUP | Atendido: cliente de catálogo/player/leitor; sem código ofensivo, mineração, coleta oculta ou burla de proteção |
| Licença OSI sem duplo licenciamento comercial | Atendido: `LICENSE` MIT para todo o código do projeto |
| Sem componente proprietário | Atendido: somente código MIT e dependências open source (Electron, React, Vite, hls.js, lucide-react, Inter etc.) |
| Projeto mantido | Atendido enquanto houver release/manutenção ativa pelo responsável |
| **Confiança e visibilidade pública** | **Não atendido na avaliação da SignPath Foundation (motivo da recusa):** projeto recém-publicado, com pouca adoção/visibilidade externa (estrelas, forks, contribuidores, artigos, referências ou discussões independentes, apoio institucional). A própria SignPath disse que isso não avalia a qualidade do projeto e sugeriu reaplicar após ganhar reconhecimento |
| Já lançado na forma que será assinada | Atendido: código público e releases 1.5.3/1.5.2/1.5.1/1.5.0/1.4.5 publicadas com instalador e manifesto público; o fluxo de CI gera o instalador com os mesmos metadados, porém **sem assinatura** |
| Documentado | Atendido: `README.md` descreve função, download, instalação, atualização e políticas |
| Assinar apenas projetos/binários próprios | Atendido: instalador e app são gerados a partir deste código; binários upstream (Electron/Chromium) entram como dependências open source não assinadas, permitido pelas regras |
| Não ser ferramenta de hacking | Atendido: usa a API oficial do Tomato Animes com a conta do próprio usuário; não contorna hCaptcha nem proteções |
| Privacidade e segurança | Atendido: `docs/PRIVACY.md` descreve dados locais e conexões; sem telemetria; backup não inclui token/sessão |
| Anunciar mudanças no sistema | Atendido: instalador/atalhos/registro de desinstalação documentados em `docs/BUILD.md`; desinstalação remove o programa e preserva dados |
| Desinstalação | Atendido: Inno Setup gera `unins000.exe`; testado em builds anteriores |
| Política de assinatura na página inicial | **Não se aplica fora do programa:** a frase exigida na candidatura (“Free code signing provided by SignPath.io, certificate by SignPath Foundation”) foi removida do README e da página pública após a recusa, para não sugerir assinatura ou vínculo atuais. O README mantém a seção “Code signing policy” com o status real sem assinatura |
| MFA em GitHub e SignPath | **Sem pendência para a candidatura recusada:** mantenha 2FA ativo na conta GitHub `tgcgore-cyber`; se reaplicar ou contratar SignPath, confirme MFA na conta SignPath |
| Papéis definidos (autores, revisores, aprovadores) | Mantenedor único `tgcgore-cyber` (autoria, revisão e publicação); não há aprovação de builds assinados enquanto não houver certificado |
| Builds verificáveis a partir do código | **Atendido tecnicamente, sem assinatura:** o workflow em CI gera o instalador a partir do código público, confere metadados e publica SHA-256 como artifact; o artefato é explicitamente **sem assinatura Authenticode** |
| Configuração de artefato com metadados | Não exigida enquanto o projeto não estiver no programa; nome do produto “Banana Ani” e versão já estão consistentes nos metadados do instalador e do app |

## 2. O que está pronto no repositório

- `LICENSE` (MIT) e `package.json` com `"license": "MIT"`.
- `README.md` com a seção **Code signing policy** atualizada: **sem assinatura de código**, candidatura à SignPath Foundation não aprovada, motivo resumido, orientação para conferir o SHA-256 e passo a passo do SmartScreen.
- `docs/PRIVACY.md` com dados locais, conexões de rede e contato.
- `docs/BUILD.md` com instruções reprodutíveis de build, empacotamento, instalador, publicação e CI.
- Metadados de versão:
  - `build/installer.iss`: `VersionInfoProductName=Banana Ani`, `VersionInfoProductVersion=1.5.3`, `VersionInfoCompany=Banana Ani`, `VersionInfoDescription` e `UninstallDisplayName` coerentes;
  - `BananaAni.exe`: `ProductName: Banana Ani`, `FileVersion: 1.5.3`, `CompanyName: Banana Ani` (electron-builder/metadados do Windows).
- Instalador com desinstalador, atalhos, marcador `bananaani-install.json` e opção silenciosa documentada.
- Publicação de atualizações por GitHub Releases + Pages com SHA-256 e aviso explícito de que o instalador não é assinado. Após a recusa da SignPath, a página pública de download (`https://tgcgore-cyber.github.io/banana-ani-updates/`), o `README.md` da branch `gh-pages`, as notas da release e o `latest.json` foram atualizados para registrar que a candidatura à SignPath Foundation não foi aprovada e que não há certificado de assinatura. A página pública e o README também trazem o passo a passo do SmartScreen e a release inclui `SHA256SUMS.txt`.
- **Código público:** [`tgcgore-cyber/banana-ani`](https://github.com/tgcgore-cyber/banana-ani) (branch `main`, commit inicial `5d129c4`), com os arquivos do projeto versionados; `release/`, `out/`, `node_modules/`, `docs/evidencias/`, `server/data/`, bancos, logs e `.env` ficam fora do repositório.
- **Release pública 1.5.3:** [`v1.5.3`](https://github.com/tgcgore-cyber/banana-ani-updates/releases/tag/v1.5.3) com `BananaAni-Setup-1.5.3.exe` (`109.818.505` bytes, SHA-256 `BE187466C615ECD20E1074FBB1FC98304844AE83B39D9F6491824A9AF76AC92C`), `latest.json` e `SHA256SUMS.txt`; [página pública](https://tgcgore-cyber.github.io/banana-ani-updates/) e [manifesto](https://tgcgore-cyber.github.io/banana-ani-updates/latest.json) ativos no GitHub Pages, com o aviso de que o instalador não é assinado e o SHA-256. As releases [`v1.5.2`](https://github.com/tgcgore-cyber/banana-ani-updates/releases/tag/v1.5.2), [`v1.5.1`](https://github.com/tgcgore-cyber/banana-ani-updates/releases/tag/v1.5.1), [`v1.5.0`](https://github.com/tgcgore-cyber/banana-ani-updates/releases/tag/v1.5.0) e [`v1.4.5`](https://github.com/tgcgore-cyber/banana-ani-updates/releases/tag/v1.4.5) e seus assets (`BananaAni-Setup-*.exe`, `latest.json` e `SHA256SUMS.txt`) foram preservados sem alteração.
- **Build em CI (sem assinatura):** `.github/workflows/build.yml` roda em `windows-latest` (Node.js 26.13.1), disparado por `push` em `main`/tags `v*` e `workflow_dispatch`, com actions fixadas por SHA. Executa `npm ci`, `npm run typecheck`, `npm run test:unit`, `npm run package` (com a URL pública do manifesto e `CSC_IDENTITY_AUTO_DISCOVERY=false`), localiza ou instala o Inno Setup 6, roda `npm run installer`, confere `ProductName`/`CompanyName`/versão do instalador e do `BananaAni.exe`, grava `SHA256SUMS.txt` e `ci-build.json` (commit, run, tamanho, hash e status Authenticode), gera uma **atestação de proveniência do GitHub** para o instalador e anexa o artifact `banana-ani-windows-installer` (14 dias). O artifact é explicitamente **sem assinatura Authenticode**; a atestação comprova a origem no workflow, mas não substitui Authenticode. Validação em 26/12/2026 (UTC): [run 51881803597](https://github.com/tgcgore-cyber/banana-ani/actions/runs/51881803597), commit `76219cb`, instalador de `109.740.851` bytes, SHA-256 `f555dee829562c697714dbe7edcef617bd9c9dbcf3e491aa0102ca7c479ece48`, `signed=false` (`NotSigned`); esse hash identifica apenas o artifact de CI e não altera os hashes publicados da 1.4.5, 1.5.0, 1.5.1, 1.5.2 nem da 1.5.3 (as quatro últimas publicadas a partir do build local de referência).

## 3. Resultado da candidatura e próximos passos

A SignPath Foundation respondeu em dezembro de 2026 recusando a candidatura ao programa Foundation. Em resumo, o programa é voltado a projetos com um nível estabelecido de confiança e visibilidade pública, avaliado por sinais externos (estrelas, forks, contribuidores, artigos, referências ou discussões independentes, apoio institucional e atividade sustentada); o Banana Ani, recém-publicado, ainda não apresentava esses sinais. A mensagem ressaltou que isso não é um julgamento da qualidade do projeto, incentivou a continuar desenvolvendo e a reaplicar quando houver mais reconhecimento, e indicou o plano pago da SignPath como caminho para assinar antes.

Consequências imediatas:

- nenhum build atual é anunciado como assinado; o aviso de SmartScreen e a conferência de SHA-256 continuam valendo;
- README, documentação, página pública, notas da release e `latest.json` deixam de dizer que o projeto usa a SignPath Foundation;
- o workflow de CI continua ativo como build verificável, sem assinatura;
- os instaladores publicados (1.5.3, 1.5.2, 1.5.1, 1.5.0 e 1.4.5) permanecem os mesmos (tamanho, SHA-256 e URL inalterados).

O que já dá para fazer sem assinatura:

- **Transparência:** aviso explícito de que não há assinatura, passo a passo do SmartScreen e opção de não instalar; nunca chamar o build de assinado.
- **Verificação fácil:** SHA-256 no README, na página pública, no `latest.json` e no `SHA256SUMS.txt` da release, com comando `Get-FileHash` documentado.
- **Origem verificável:** build em CI a partir do código público e atestação de proveniência do GitHub para o artefato gerado pelo workflow (`gh attestation verify ... --repo tgcgore-cyber/banana-ani`); a 1.5.3 (assim como a 1.5.2, a 1.5.1 e a 1.5.0) foi publicada a partir do build local de referência, então as próximas versões devem preferir o artefato gerado pelo CI.
- **Crescimento orgânico:** divulgar em comunidades relevantes, manter releases e documentação, responder issues e atrair contribuições/referências independentes para, no futuro, reaplicar ao Foundation (sem comprar ou inflar métricas).

Opções para o futuro (nenhuma garante aprovação ou remoção imediata do aviso do SmartScreen):

1. **Crescer de forma orgânica e reaplicar ao Foundation:** divulgar o projeto em comunidades e canais relevantes, manter releases e documentação, atrair uso, contribuições e referências independentes; reaplicar quando houver sinais reais de adoção. Evite comprar ou inflar estrelas/engajamento.
2. **Contratar assinatura paga:** avaliar o plano pago da SignPath (<https://docs.signpath.io/change-subscription>) ou um certificado de assinatura de código OV/EV de uma autoridade certificadora reconhecida. Envolve custo recorrente e configuração de identidade/segredos conforme o provedor; a reputação no SmartScreen é construída com o tempo.
3. **Não usar certificado autoassinado como solução:** ele não é confiável em outros computadores sem instalação manual do certificado e não reduz o aviso do SmartScreen para os usuários.
4. **Preparação já pronta:** o fluxo de CI e os metadados consistentes podem receber o passo de assinatura quando houver um certificado (seção 6).

## 4. Configuração prevista no SignPath (condicional: só após aprovação futura ou contratação)

- **Organização/projeto:** `banana-ani`, repositório `tgcgore-cyber/banana-ani-updates` ou `tgcgore-cyber/banana-ani` conforme orientação do provedor (o artefato a assinar é o instalador gerado pelo CI).
- **Artefato principal:** `BananaAni-Setup-*.exe` (nosso build Inno Setup). O `BananaAni.exe` empacotado é o runtime Electron renomeado com nossos metadados; a decisão de também assiná-lo (ou manter apenas o instalador assinado e os binários upstream não assinados) deve ser confirmada com a SignPath Foundation.
- **Restrições de metadados:** exigir `ProductName = Banana Ani` e a mesma versão de produto em todos os binários assinados do build (já preenchidos em `build/installer.iss` e no `electron-builder.yml`).
- **Política de assinatura:** aprovação manual por release (papel de *approver*: `tgcgore-cyber`), a partir do workflow do GitHub Actions.
- **Segredos/CI:** guardar tokens do SignPath somente nos segredos do GitHub Actions (nunca no repositório). Usar a GitHub Action oficial de submissão de pedido de assinatura (conectada à conta SignPath) e publicar o instalador **assinado** antes de gerar `latest.json`/SHA-256.
- **Verificação pós-assinatura:** `Get-AuthenticodeSignature` deve reportar `Valid` e `SignerCertificate.Subject` contendo `SignPath Foundation`; atualizar hashes no README e no manifesto.

## 5. Texto-base da candidatura recusada (em inglês)

O rascunho abaixo serviu de base para o formulário; o mantenedor concluiu e enviou os campos obrigatórios (incluindo Reputation, Code of Conduct e consentimento de dados). A candidatura foi recusada em dezembro de 2026; o texto fica como registro histórico e não deve ser publicado como declaração atual.

> **Project:** Banana Ani 1.4.5 — unofficial Windows desktop client (Electron/React) for browsing the Tomato Animes catalog, playing episodes and reading manga. Tagline: “animes e mangás no PC”. Source: https://github.com/tgcgore-cyber/banana-ani (MIT). Downloads/updates: https://github.com/tgcgore-cyber/banana-ani-updates (GitHub Releases + Pages manifest).
>
> **Why signing:** Windows SmartScreen warns users on every fresh install because the installer is unsigned. Signing the installer via SignPath Foundation will let users verify that the binary was built from the public source and reduce false-positive warnings.
>
> **Maintainer/roles:** single maintainer `tgcgore-cyber` (committer, reviewer and signing approver); MFA enabled on GitHub and SignPath.
>
> **Build:** GitHub Actions on Windows builds from the tagged commit (`npm ci`, `npm run typecheck`, `npm run test:unit`, `npm run build`, electron-builder, Inno Setup 6), producing `BananaAni-Setup-<version>.exe` with consistent product name `Banana Ani` and version metadata.
>
> **Privacy/security:** no telemetry, no project-operated servers; data stays local in `%APPDATA%\Banana Ani`; the app only talks to the official Tomato Animes API, MangaDex (when reading MangaDex chapters), hCaptcha (official login), and GitHub for update checks/downloads. Tokens are never included in backups/diagnostics. Uninstaller included. No malware, no hacking/security-circumvention features. Code signing policy and privacy policy are linked from the repository home page.

## 6. Se uma assinatura for obtida no futuro

1. Configurar organização/projeto/política no provedor (SignPath Foundation, se reaplicar e for aprovado, ou SignPath pago/autoridade certificadora) e adicionar ao workflow de CI o passo oficial de assinatura usando segredos do GitHub Actions (nunca gravar tokens no repositório).
2. Rodar a release pelo pipeline assinado e conferir `Get-AuthenticodeSignature` (`Valid`, certificado do provedor; na Fundação, `SignPath Foundation`) e o timestamp.
3. Publicar o instalador assinado, preferencialmente em uma nova versão, como `BananaAni-Setup-<versão>.exe` e regenerar `latest.json` com o novo SHA-256/tamanho.
4. Atualizar o status em `README.md`, `docs/SIGNPATH.md`, notas da release e na página pública de atualizações (remover o aviso de “sem assinatura”).
5. Lembrar que a reputação do certificado no SmartScreen é construída com o tempo; a assinatura OV/Fundação reduz o alerta, mas não garante sua ausência imediata em todos os computadores.

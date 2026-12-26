# Assinatura de código — SignPath Foundation (preparação)

**Estado após a publicação da versão 1.4.5 (26/12/2026 UTC):** o código está público em [tgcgore-cyber/banana-ani](https://github.com/tgcgore-cyber/banana-ani) (branch `main`) e a release 1.4.5 foi publicada em [tgcgore-cyber/banana-ani-updates](https://github.com/tgcgore-cyber/banana-ani-updates), com instalador, [página pública](https://tgcgore-cyber.github.io/banana-ani-updates/) e [manifesto](https://tgcgore-cyber.github.io/banana-ani-updates/latest.json). A inscrição no SignPath Foundation **ainda não foi enviada/aprovada**. O instalador `BananaAni-Setup-1.4.5.exe` e o executável `BananaAni.exe` **não são assinados digitalmente**. O Windows SmartScreen pode exibir aviso na primeira execução; até a aprovação, os hashes SHA-256 publicados são a forma de conferir a integridade.

Este documento reúne o diagnóstico de elegibilidade, o que já está pronto no repositório e o roteiro para o mantenedor concluir a inscrição no SignPath Foundation (assinatura OV gratuita para projetos open source elegíveis). A aprovação é manual, depende de dados do responsável e do repositório público, e **não é garantida** pela SignPath Foundation.

## 1. Requisitos da SignPath Foundation × situação do projeto

Referência: [Condições para projetos Open Source](https://signpath.org/terms.html) e [formulário de inscrição](https://signpath.org/apply).

| Requisito | Situação do Banana Ani |
| --- | --- |
| Sem malware/PUP | Atendido: cliente de catálogo/player/leitor; sem código ofensivo, mineração, coleta oculta ou burla de proteção |
| Licença OSI sem duplo licenciamento comercial | Atendido: `LICENSE` MIT para todo o código do projeto |
| Sem componente proprietário | Atendido: somente código MIT e dependências open source (Electron, React, Vite, hls.js, lucide-react, Inter etc.) |
| Projeto mantido | Atendido enquanto houver release/manutenção ativa pelo responsável |
| Já lançado na forma que será assinada | **Atendido:** código público e release 1.4.5 publicada com instalador e manifesto público; o binário a ser assinado deverá ser gerado em CI com os mesmos metadados (ver seção 3) |
| Documentado | Atendido: `README.md` descreve função, download, instalação, atualização e políticas |
| Assinar apenas projetos/binários próprios | Atendido: instalador e app são gerados a partir deste código; binários upstream (Electron/Chromium) entram como dependências open source não assinadas, permitido pelas regras |
| Não ser ferramenta de hacking | Atendido: usa a API oficial do Tomato Animes com a conta do próprio usuário; não contorna hCaptcha nem proteções |
| Privacidade e segurança | Atendido: `docs/PRIVACY.md` descreve dados locais e conexões; sem telemetria; backup não inclui token/sessão |
| Anunciar mudanças no sistema | Atendido: instalador/atalhos/registro de desinstalação documentados em `docs/BUILD.md`; desinstalação remove o programa e preserva dados |
| Desinstalação | Atendido: Inno Setup gera `unins000.exe`; testado em builds anteriores |
| Política de assinatura de código na página inicial | Atendido: seção “Code signing policy” no `README.md` com a frase exigida, papéis e link da política de privacidade |
| MFA em GitHub e SignPath | **Pendente do responsável:** ativar 2FA na conta GitHub `tgcgore-cyber` e na futura conta SignPath |
| Papéis definidos (autores, revisores, aprovadores) | Atendido para mantenedor único: `tgcgore-cyber` acumula autoria, revisão e aprovação, declarado no README |
| Builds verificáveis a partir do código | **Pendente:** o pacote 1.4.5 publicado foi gerado localmente; a SignPath exige que o artefato assinado seja gerado em CI a partir do repositório público (ver seção 3) |
| Configuração de artefato com metadados | **Pendente de configuração no SignPath:** nome do produto “Banana Ani” e versão consistentes já estão nos metadados do instalador e do app (ver seção 4) |

## 2. O que já está pronto no repositório

- `LICENSE` (MIT) e `package.json` com `"license": "MIT"`.
- `README.md` com a seção **Code signing policy** contendo a frase exigida:
  “Free code signing provided by SignPath.io, certificate by SignPath Foundation”, papéis do time e status atual sem assinatura.
- `docs/PRIVACY.md` com dados locais, conexões de rede e contato.
- `docs/BUILD.md` com instruções reprodutíveis de build, empacotamento, instalador e publicação.
- Metadados de versão:
  - `build/installer.iss`: `VersionInfoProductName=Banana Ani`, `VersionInfoProductVersion=1.4.5`, `VersionInfoCompany=Banana Ani`, `VersionInfoDescription` e `UninstallDisplayName` coerentes;
  - `BananaAni.exe`: `ProductName: Banana Ani`, `FileVersion: 1.4.5`, `CompanyName: Banana Ani` (electron-builder/metadados do Windows).
- Instalador com desinstalador, atalhos, marcador `bananaani-install.json` e opção silenciosa documentada.
- Publicação de atualizações por GitHub Releases + Pages com SHA-256 e aviso explícito de que o instalador ainda não é assinado. A página pública de download (`https://tgcgore-cyber.github.io/banana-ani-updates/`) e o `README.md` da branch `gh-pages` declaram que o Banana Ani usa a SignPath Foundation para assinatura de código, mantendo o aviso de que a 1.4.5 atual ainda não é assinada.
- **Código público:** [`tgcgore-cyber/banana-ani`](https://github.com/tgcgore-cyber/banana-ani) (branch `main`, commit inicial `5d129c4`), 123 arquivos versionados; `release/`, `out/`, `node_modules/`, `docs/evidencias/`, `server/data/`, bancos, logs e `.env` ficam fora do repositório.
- **Release pública 1.4.5:** [`v1.4.5`](https://github.com/tgcgore-cyber/banana-ani-updates/releases/tag/v1.4.5) com `BananaAni-Setup-1.4.5.exe` (`109.742.185` bytes, SHA-256 `BEE3B0C8B1357BD25147EC98FE1DA890543394A8EA80E21ED76924B908B53379`) e `latest.json`; [página pública](https://tgcgore-cyber.github.io/banana-ani-updates/) e [manifesto](https://tgcgore-cyber.github.io/banana-ani-updates/latest.json) ativos no GitHub Pages, com o aviso de assinatura pendente e o SHA-256. O download público foi conferido por HTTPS (`200`, tamanho e SHA-256 iguais ao artefato local).

## 3. O que falta antes de enviar a inscrição

Já concluído: publicar o código e a release 1.4.5 com o manifesto público. Restam:

1. **Ativar 2FA (MFA)** na conta GitHub do mantenedor (`tgcgore-cyber`) e criar a conta SignPath com MFA.
2. **Criar o fluxo de build em CI (GitHub Actions)** que gere o instalador a partir do código público. A SignPath verifica a origem do binário assinado; um build local não serve para a assinatura (o pacote 1.4.5 já publicado continua sendo a referência sem assinatura). Esboço do job `windows-latest`:
   - `actions/checkout` do commit/tag da release;
   - `actions/setup-node` com Node 22+ e `npm ci`;
   - `npm run typecheck`, `npm run test:unit` e `npm run build` com `BANANAANI_UPDATE_URL` definido;
   - `npx electron-builder --win --dir --config electron-builder.yml` com saída versionada;
   - instalar o Inno Setup 6 no runner e gerar `BananaAni-Setup-1.4.5.exe` com `BANANAANI_UNPACKED_DIR`/`BANANAANI_OUTPUT_DIR`;
   - calcular tamanho/SHA-256 e anexar o instalador ao artifact da release antes da etapa de assinatura.
3. **Enviar o formulário** em [signpath.org/apply](https://signpath.org/apply) com URL do repositório (`https://github.com/tgcgore-cyber/banana-ani`), licença MIT, descrição, página de download (`https://tgcgore-cyber.github.io/banana-ani-updates/`) e commit/tag da release (`v1.4.5`). Anexar/justificar a política de assinatura e a privacidade.

## 4. Configuração prevista no SignPath (após o onboarding)

- **Organização/projeto:** `banana-ani`, repositório `tgcgore-cyber/banana-ani-updates` ou `tgcgore-cyber/banana-ani` conforme orientação do onboarding (o artefato a assinar é o instalador gerado pelo CI).
- **Artefato principal:** `BananaAni-Setup-*.exe` (nosso build Inno Setup). O `BananaAni.exe` empacotado é o runtime Electron renomeado com nossos metadados; a decisão de também assiná-lo (ou manter apenas o instalador assinado e os binários upstream não assinados) deve ser confirmada com a SignPath Foundation.
- **Restrições de metadados:** exigir `ProductName = Banana Ani` e a mesma versão de produto em todos os binários assinados do build (já preenchidos em `build/installer.iss` e no `electron-builder.yml`).
- **Política de assinatura:** aprovação manual por release (papel de *approver*: `tgcgore-cyber`), a partir do workflow do GitHub Actions.
- **Segredos/CI:** guardar tokens do SignPath somente nos segredos do GitHub Actions (nunca no repositório). Usar a GitHub Action oficial de submissão de pedido de assinatura (conectada à conta SignPath) e publicar o instalador **assinado** antes de gerar `latest.json`/SHA-256.
- **Verificação pós-assinatura:** `Get-AuthenticodeSignature` deve reportar `Valid` e `SignerCertificate.Subject` contendo `SignPath Foundation`; atualizar hashes no README e no manifesto.

## 5. Rascunho de inscrição (em inglês, para colar no formulário)

> **Project:** Banana Ani 1.4.5 — unofficial Windows desktop client (Electron/React) for browsing the Tomato Animes catalog, playing episodes and reading manga. Tagline: “animes e mangás no PC”. Source: https://github.com/tgcgore-cyber/banana-ani (MIT). Downloads/updates: https://github.com/tgcgore-cyber/banana-ani-updates (GitHub Releases + Pages manifest).
>
> **Why signing:** Windows SmartScreen warns users on every fresh install because the installer is unsigned. Signing the installer via SignPath Foundation will let users verify that the binary was built from the public source and reduce false-positive warnings.
>
> **Maintainer/roles:** single maintainer `tgcgore-cyber` (committer, reviewer and signing approver); MFA enabled on GitHub and SignPath.
>
> **Build:** GitHub Actions on Windows builds from the tagged commit (`npm ci`, `npm run typecheck`, `npm run test:unit`, `npm run build`, electron-builder, Inno Setup 6), producing `BananaAni-Setup-<version>.exe` with consistent product name `Banana Ani` and version metadata.
>
> **Privacy/security:** no telemetry, no project-operated servers; data stays local in `%APPDATA%\Banana Ani`; the app only talks to the official Tomato Animes API, MangaDex (when reading MangaDex chapters), hCaptcha (official login), and GitHub for update checks/downloads. Tokens are never included in backups/diagnostics. Uninstaller included. No malware, no hacking/security-circumvention features. Code signing policy and privacy policy are linked from the repository home page.

## 6. Depois da aprovação

1. Rodar a release pelo pipeline assinado e conferir a assinatura e o timestamp.
2. Publicar o instalador assinado como `BananaAni-Setup-<versão>.exe` e regenerar `latest.json` com o novo SHA-256/tamanho.
3. Atualizar o status em `README.md`, `docs/SIGNPATH.md` e na página pública de atualizações (remover o aviso de “sem assinatura”).
4. Lembrar que a reputação do certificado no SmartScreen é construída com o tempo; a assinatura OV/Fundação reduz o alerta, mas não garante sua ausência imediata em todos os computadores.

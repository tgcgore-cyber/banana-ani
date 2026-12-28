; Instalador do Banana Ani (Inno Setup 6)
; Gera release/BananaAni-Setup-<versão>.exe a partir da pasta descompactada do app.
; Requer ter executado "npm run package" antes (ou use "npm run dist").

#define MyAppName "Banana Ani"
#define MyAppId "com.bananaani.pc"
#define MyAppAumid "com.bananaani.pc.app"
#define MyAppVersion "1.5.3"
#define MyAppPublisher "Banana Ani"
#define MyAppURL "https://tomatoanimes.com"
#define MyAppExeName "BananaAni.exe"

[Setup]
AppId={#MyAppId}
AppName={#MyAppName}
AppVersion={#MyAppVersion}
AppVerName={#MyAppName} {#MyAppVersion}
AppPublisher={#MyAppPublisher}
AppPublisherURL={#MyAppURL}
AppSupportURL={#MyAppURL}
AppUpdatesURL={#MyAppURL}
VersionInfoVersion={#MyAppVersion}.0
VersionInfoProductName={#MyAppName}
VersionInfoProductVersion={#MyAppVersion}
VersionInfoCompany={#MyAppPublisher}
VersionInfoDescription=Instalador do Banana Ani - aplicativo desktop para Windows
VersionInfoCopyright=Copyright (c) 2026 Banana Ani

; Instalação por usuário, sem exigir privilégios de administrador.
PrivilegesRequired=lowest
PrivilegesRequiredOverridesAllowed=dialog
DefaultDirName={autopf}\{#MyAppName}
DefaultGroupName={#MyAppName}
DisableProgramGroupPage=yes
AllowNoIcons=yes
UsePreviousAppDir=yes
UsePreviousTasks=yes

ArchitecturesAllowed=x64compatible
ArchitecturesInstallIn64BitMode=x64compatible
MinVersion=10.0

OutputDir=..\release
OutputBaseFilename=BananaAni-Setup-{#MyAppVersion}
SetupIconFile=icon.ico
UninstallDisplayIcon={app}\{#MyAppExeName}
UninstallDisplayName={#MyAppName} {#MyAppVersion}
WizardStyle=modern
WizardSizePercent=110
ShowLanguageDialog=no
LanguageDetectionMethod=uilanguage
CloseApplications=yes
RestartApplications=no
SetupLogging=yes
Compression=lzma2/max
SolidCompression=yes
LZMAUseSeparateProcess=yes

[Languages]
Name: "brazilianportuguese"; MessagesFile: "compiler:Languages\BrazilianPortuguese.isl"

[Tasks]
Name: "desktopicon"; Description: "Criar atalho na Área de Trabalho"; GroupDescription: "Atalhos:"; Flags: checkedonce

[Files]
Source: "..\release\win-unpacked\*"; DestDir: "{app}"; Flags: ignoreversion recursesubdirs createallsubdirs

[Icons]
Name: "{autoprograms}\{#MyAppName}"; Filename: "{app}\{#MyAppExeName}"; WorkingDir: "{app}"; IconFilename: "{app}\{#MyAppExeName}"; AppUserModelID: "{#MyAppAumid}"; Comment: "Banana Ani - animes e mangás no PC"
Name: "{autodesktop}\{#MyAppName}"; Filename: "{app}\{#MyAppExeName}"; WorkingDir: "{app}"; IconFilename: "{app}\{#MyAppExeName}"; AppUserModelID: "{#MyAppAumid}"; Tasks: desktopicon; Comment: "Banana Ani - animes e mangás no PC"

[Run]
Filename: "{app}\{#MyAppExeName}"; Description: "Abrir {#MyAppName} agora"; Flags: nowait postinstall skipifsilent shellexec
; Atualização silenciosa iniciada pelo próprio app (/RELAUNCH=1): reabre o Banana Ani ao final.
Filename: "{app}\{#MyAppExeName}"; Flags: nowait; Check: ShouldRelaunchAfterUpdate

[UninstallDelete]
Type: filesandordirs; Name: "{app}\resources\app.asar.unpacked"
Type: files; Name: "{app}\bananaani-install.json"

[Code]
function ShouldRelaunchAfterUpdate(): Boolean;
begin
  Result := ExpandConstant('{param:RELAUNCH|0}') = '1';
end;

procedure CurStepChanged(CurStep: TSetupStep);
var
  MarkerPath: String;
begin
  if CurStep = ssPostInstall then
  begin
    // Marcador lido pelo app (src/main/installInfo.ts) para saber que esta copia
    // foi instalada pelo instalador e pode se autoatualizar.
    MarkerPath := ExpandConstant('{app}\bananaani-install.json');
    SaveStringToFile(MarkerPath, '{"appId":"{#MyAppId}","version":"{#MyAppVersion}"}', False);
  end;
end;

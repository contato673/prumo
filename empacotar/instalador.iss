; Instalador do Prumo (Inno Setup 6). Instala só para a pessoa atual, sem pedir senha de administrador.
; Uso: iscc /DVersao=1.0.0 empacotar\instalador.iss
#ifndef Versao
  #define Versao "0.0.0"
#endif

[Setup]
AppId={{6E0B1B5E-2B0D-4C53-9C6A-0A6B6F1D7C21}
AppName=Prumo
AppVersion={#Versao}
AppPublisher=Prumo
DefaultDirName={autopf}\Prumo
DisableProgramGroupPage=yes
DisableDirPage=yes
PrivilegesRequired=lowest
ArchitecturesAllowed=x64compatible
ArchitecturesInstallIn64BitMode=x64compatible
MinVersion=10.0.17763
OutputDir=..\dist
OutputBaseFilename=Prumo-Instalar
SetupIconFile=prumo.ico
UninstallDisplayIcon={app}\Prumo.exe
Compression=lzma2/max
SolidCompression=yes
WizardStyle=modern
CloseApplications=yes

[Languages]
Name: "pt"; MessagesFile: "compiler:Languages\BrazilianPortuguese.isl"

[Tasks]
Name: "atalho"; Description: "Criar um atalho na área de trabalho"

[InstallDelete]
Type: filesandordirs; Name: "{app}\_internal"

[Files]
Source: "..\dist\Prumo\*"; DestDir: "{app}"; Flags: recursesubdirs ignoreversion

[Icons]
Name: "{autoprograms}\Prumo"; Filename: "{app}\Prumo.exe"
Name: "{autodesktop}\Prumo"; Filename: "{app}\Prumo.exe"; Tasks: atalho

[Run]
Filename: "{app}\Prumo.exe"; Description: "Abrir o Prumo agora"; Flags: nowait postinstall skipifsilent

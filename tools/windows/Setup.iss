[Setup]
AppId=Noway.Shot
AppName=Noway Shot
AppVersion=0.2.0
AppPublisher=Noway
DefaultDirName={localappdata}\Programs\Noway Shot
DefaultGroupName=Noway Shot
DisableProgramGroupPage=yes
ArchitecturesAllowed=x64compatible
ArchitecturesInstallIn64BitMode=x64compatible
PrivilegesRequired=lowest
MinVersion=10.0.18362
OutputDir=..\..\build\package
OutputBaseFilename=NowayShot-Setup-x64
SetupIconFile=..\..\build\NowayShot.ico
UninstallDisplayIcon={app}\NowayShot.exe
WizardStyle=modern
Compression=lzma2
SolidCompression=yes

[Tasks]
Name: "desktopicon"; Description: "Create a desktop shortcut"; Flags: unchecked

[Files]
Source: "..\..\build\package\NowayShot.exe"; DestDir: "{app}"; Flags: ignoreversion
Source: "..\..\NOTICE.txt"; DestDir: "{app}"; Flags: ignoreversion

[Icons]
Name: "{group}\Noway Shot"; Filename: "{app}\NowayShot.exe"
Name: "{autodesktop}\Noway Shot"; Filename: "{app}\NowayShot.exe"; Tasks: desktopicon

[Run]
Filename: "{app}\NowayShot.exe"; Description: "Launch Noway Shot"; Flags: nowait postinstall skipifsilent

[UninstallDelete]
Type: files; Name: "{localappdata}\Noway Shot\Engine\*\NowayShot.Capture.exe"

#ifndef PackagePath
#define PackagePath "..\..\build\package"
#endif
#ifndef StudioPath
#define StudioPath "..\..\build\package\Studio"
#endif
[Setup]
AppId=Noway.Shot
AppName=Noway Shot Studio
AppVersion=2.0.0-alpha.8
AppPublisher=Noway
DefaultDirName={localappdata}\Programs\Noway Shot
DefaultGroupName=Noway Shot
DisableProgramGroupPage=yes
ArchitecturesAllowed=x64compatible
ArchitecturesInstallIn64BitMode=x64compatible
PrivilegesRequired=lowest
MinVersion=10.0.18362
OutputDir={#PackagePath}
OutputBaseFilename=NowayShot-Setup-x64
SetupIconFile=..\..\build\NowayShot.ico
UninstallDisplayIcon={app}\resources\NowayShot.ico
WizardStyle=modern
Compression=lzma2/fast
SolidCompression=yes

[Tasks]
Name: "desktopicon"; Description: "Create a desktop shortcut"; Flags: unchecked

[Files]
Source: "{#StudioPath}\*"; DestDir: "{app}"; Flags: ignoreversion recursesubdirs createallsubdirs
Source: "{#PackagePath}\NowayShot.exe"; DestDir: "{app}"; Flags: ignoreversion
Source: "..\..\NOTICE.txt"; DestDir: "{app}"; Flags: ignoreversion

[InstallDelete]
Type: files; Name: "{group}\Noway Shot.lnk"
Type: files; Name: "{autodesktop}\Noway Shot.lnk"

[Icons]
Name: "{group}\Noway Shot Studio"; Filename: "{app}\NowayShotStudio.exe"; IconFilename: "{app}\resources\NowayShot.ico"
Name: "{group}\Noway Shot Recorder"; Filename: "{app}\NowayShot.exe"
Name: "{autodesktop}\Noway Shot Studio"; Filename: "{app}\NowayShotStudio.exe"; IconFilename: "{app}\resources\NowayShot.ico"; Tasks: desktopicon

[Run]
Filename: "{app}\NowayShotStudio.exe"; Description: "Launch Noway Shot Studio"; Flags: nowait postinstall skipifsilent

[UninstallDelete]
Type: filesandordirs; Name: "{localappdata}\Noway Shot\Engine"

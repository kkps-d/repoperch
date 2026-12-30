$ErrorActionPreference = 'Stop'
$principal = [Security.Principal.WindowsPrincipal]::new([Security.Principal.WindowsIdentity]::GetCurrent())
if (-not $principal.IsInRole([Security.Principal.WindowsBuiltInRole]::Administrator)) {
    throw 'Installing a Windows service requires an elevated terminal.'
}
$root = Join-Path $env:ProgramFiles 'RepoPerchAgent'
$state = Join-Path $root 'state'
$hostExe = Join-Path $root 'service.exe'
$source = Join-Path $env:REPOPERCH_STATE 'identity.json'
if (!(Test-Path -LiteralPath $source -PathType Leaf)) { throw 'Pair the agent first.' }
if ((Get-Service RepoPerchAgent -ErrorAction SilentlyContinue) -or (Test-Path -LiteralPath $root)) {
    throw 'RepoPerchAgent already exists. Refusing to replace an existing installation.'
}
$null = New-Item -ItemType Directory -Path $root
Copy-Item -LiteralPath $env:REPOPERCH_BINARY -Destination (Join-Path $root 'agent.exe')
# Use the Windows Service Control Manager under a dedicated virtual account.
$code = @'
using System;
using System.Diagnostics;
using System.IO;
using System.ServiceProcess;
sealed class RepoPerchService : ServiceBase {
    Process agent;
    volatile bool stopping;
    static void Main() { Run(new RepoPerchService { ServiceName = "RepoPerchAgent" }); }
    protected override void OnStart(string[] args) {
        string root = AppDomain.CurrentDomain.BaseDirectory;
        agent = new Process {
            StartInfo = new ProcessStartInfo(Path.Combine(root,"agent.exe"), "run --state state") {
                WorkingDirectory = root, CreateNoWindow = true, UseShellExecute = false
            },
            EnableRaisingEvents = true
        };
        agent.Exited += delegate { if (!stopping) Environment.Exit(1); };
        agent.Start();
    }
    protected override void OnStop() {
        stopping = true;
        if (agent != null && !agent.HasExited) { agent.Kill(); agent.WaitForExit(5000); }
    }
}
'@
Add-Type -TypeDefinition $code -Language CSharp -ReferencedAssemblies System.ServiceProcess.dll,System.dll -OutputAssembly $hostExe -OutputType ConsoleApplication
$account = 'NT SERVICE\RepoPerchAgent'
& "$env:SystemRoot\System32\sc.exe" create RepoPerchAgent binPath= ('\"' + $hostExe + '\"') start= auto obj= $account
if ($LASTEXITCODE -ne 0) { throw 'Cannot register service.' }
$null = New-Item -ItemType Directory -Path $state
$acl = New-Object System.Security.AccessControl.DirectorySecurity
$acl.SetAccessRuleProtection($true,$false)
foreach ($sid in @('S-1-5-18','S-1-5-32-544')) {
    $id = [System.Security.Principal.SecurityIdentifier]::new($sid)
    $acl.AddAccessRule([System.Security.AccessControl.FileSystemAccessRule]::new($id,'FullControl','ContainerInherit,ObjectInherit','None','Allow'))
}
$acl.AddAccessRule([System.Security.AccessControl.FileSystemAccessRule]::new($account,'Modify','ContainerInherit,ObjectInherit','None','Allow'))
Set-Acl -LiteralPath $state -AclObject $acl
foreach ($file in @('identity.json','registrations.json')) {
    $inputPath = Join-Path $env:REPOPERCH_STATE $file
    if (Test-Path -LiteralPath $inputPath) {
        [System.IO.File]::WriteAllBytes((Join-Path $state $file), [System.IO.File]::ReadAllBytes($inputPath))
    }
}
Start-Service RepoPerchAgent
Write-Output 'Service installed. Grant NT SERVICE\RepoPerchAgent read and traverse permissions on the desired repositories.'

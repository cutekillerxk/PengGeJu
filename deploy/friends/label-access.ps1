# Provision an independent Windows-user-only credential. Emit only its server digest.
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName System.Security
$directory = Join-Path $env:LOCALAPPDATA 'PengGeJu'
$reader = Join-Path $directory 'viewer.dpapi'
if (-not (Test-Path -LiteralPath $reader -PathType Leaf)) { throw 'Configure the read-only viewer first.' }
$destination = Join-Path $directory 'labels.dpapi'
$scope = [Security.Cryptography.DataProtectionScope]::CurrentUser
if (Test-Path -LiteralPath $destination -PathType Leaf) {
    $plain = [Security.Cryptography.ProtectedData]::Unprotect([IO.File]::ReadAllBytes($destination), $null, $scope)
    if ([Text.Encoding]::ASCII.GetString($plain) -cnotmatch '^[A-Za-z0-9_-]{43}$') { throw 'Invalid local credential' }
} else {
    $bytes = New-Object byte[] 32
    $rng = [Security.Cryptography.RandomNumberGenerator]::Create()
    try { $rng.GetBytes($bytes) } finally { $rng.Dispose() }
    $plain = [Text.Encoding]::ASCII.GetBytes([Convert]::ToBase64String($bytes).TrimEnd('=').Replace('+','-').Replace('/','_'))
    $sealed = [Security.Cryptography.ProtectedData]::Protect($plain, $null, $scope)
    $stream = [IO.File]::Open($destination, [IO.FileMode]::CreateNew, [IO.FileAccess]::Write, [IO.FileShare]::None)
    try { $stream.Write($sealed, 0, $sealed.Length) } finally { $stream.Dispose() }
}
$hasher = [Security.Cryptography.SHA256]::Create()
try {
    $digest = [BitConverter]::ToString($hasher.ComputeHash($plain)).Replace('-','').ToLowerInvariant()
    Write-Output $digest
} finally {
    $hasher.Dispose()
    [Array]::Clear($plain, 0, $plain.Length)
}

param([string]$SdkArchive)
$ErrorActionPreference='Stop'
$stage=Join-Path $env:TEMP ("orbita-build-"+[guid]::NewGuid().ToString('N'))
$runtime=Join-Path $PSScriptRoot 'runtime'
New-Item -Path $stage,$runtime -ItemType Directory -Force | Out-Null
if (!$SdkArchive) {
    $SdkArchive=Join-Path $stage 'sdk.zip'
    Invoke-WebRequest -UseBasicParsing -Uri 'https://api.nuget.org/v3-flatcontainer/microsoft.web.webview2/1.0.2903.40/microsoft.web.webview2.1.0.2903.40.nupkg' -OutFile $SdkArchive
}
if ((Get-FileHash -LiteralPath $SdkArchive -Algorithm SHA256).Hash -ne 'EF128016DD1E51C59178C827ED5B8AA3322C57AFA8675D930F8109505542AD74') {throw 'SDK checksum mismatch'}
Expand-Archive -LiteralPath $SdkArchive -DestinationPath "$stage/sdk"
Copy-Item -LiteralPath "$stage/sdk/lib/net462/Microsoft.Web.WebView2.Core.dll","$stage/sdk/lib/net462/Microsoft.Web.WebView2.WinForms.dll","$stage/sdk/runtimes/win-x64/native/WebView2Loader.dll","$stage/sdk/LICENSE.txt","$stage/sdk/NOTICE.txt" -Destination $runtime -Force
& "$env:WINDIR/Microsoft.NET/Framework64/v4.0.30319/csc.exe" /nologo /codepage:65001 /target:winexe /platform:x64 /optimize+ "/out:$PSScriptRoot\Orbita.exe" "/win32icon:$PSScriptRoot\src\orbita.ico" "/win32manifest:$PSScriptRoot\src\app.manifest" /reference:System.Windows.Forms.dll /reference:System.Drawing.dll "/reference:$runtime\Microsoft.Web.WebView2.Core.dll" "/reference:$runtime\Microsoft.Web.WebView2.WinForms.dll" "$PSScriptRoot\src\Orbita.cs"
if($LASTEXITCODE){throw 'C# build failed'}

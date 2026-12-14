$ErrorActionPreference = 'Stop'

function Find-Chrome {
    $candidates = @()
    $programFilesX86 = [Environment]::GetEnvironmentVariable('ProgramFiles(x86)')

    if ($env:ProgramFiles) {
        $candidates += Join-Path $env:ProgramFiles 'Google\Chrome\Application\chrome.exe'
    }
    if ($programFilesX86) {
        $candidates += Join-Path $programFilesX86 'Google\Chrome\Application\chrome.exe'
    }
    if ($env:LOCALAPPDATA) {
        $candidates += Join-Path $env:LOCALAPPDATA 'Google\Chrome\Application\chrome.exe'
    }

    $registryPaths = @(
        'HKCU:\Software\Microsoft\Windows\CurrentVersion\App Paths\chrome.exe',
        'HKLM:\Software\Microsoft\Windows\CurrentVersion\App Paths\chrome.exe',
        'HKLM:\Software\WOW6432Node\Microsoft\Windows\CurrentVersion\App Paths\chrome.exe'
    )
    foreach ($registryPath in $registryPaths) {
        if (Test-Path -LiteralPath $registryPath) {
            $registeredPath = (Get-Item -LiteralPath $registryPath).GetValue('')
            if ($registeredPath) {
                $candidates += $registeredPath.Trim('"')
            }
        }
    }

    $chromeCommand = Get-Command chrome.exe -ErrorAction SilentlyContinue
    if ($chromeCommand) {
        $candidates += $chromeCommand.Source
    }

    foreach ($candidate in $candidates | Select-Object -Unique) {
        if (Test-Path -LiteralPath $candidate -PathType Leaf) {
            return $candidate
        }
    }

    return $null
}

$stage = 'checking Windows settings'
$temporarySourceDirectory = $null
try {
    if (-not $env:LOCALAPPDATA) {
        throw 'Your Windows local application data folder could not be found.'
    }

    $stage = 'locating Google Chrome'
    $chromePath = Find-Chrome
    if (-not $chromePath) {
        throw 'Google Chrome was not found. Install Chrome, then run this installer again.'
    }

    $stage = 'checking the extracted extension files'
    $requiredFiles = @('manifest.json', 'popup.html', 'popup.css', 'popup.js', 'location-utils.js')
    $sourceDirectory = $PSScriptRoot
    $missingFiles = @($requiredFiles | Where-Object {
        -not (Test-Path -LiteralPath (Join-Path $sourceDirectory $_) -PathType Leaf)
    })
    if ($missingFiles.Count -gt 0) {
        $stage = 'downloading the project files'
        if (-not $env:TEMP) {
            throw 'Your Windows temporary folder could not be found.'
        }

        [Net.ServicePointManager]::SecurityProtocol = [Net.ServicePointManager]::SecurityProtocol -bor [Net.SecurityProtocolType]::Tls12
        $temporarySourceDirectory = Join-Path $env:TEMP ('LocationTimeMap-' + [guid]::NewGuid().ToString('N'))
        New-Item -ItemType Directory -Path $temporarySourceDirectory -Force | Out-Null
        $archivePath = Join-Path $temporarySourceDirectory 'locationtimemap.zip'
        $extractDirectory = Join-Path $temporarySourceDirectory 'source'
        Invoke-WebRequest -UseBasicParsing -Uri 'https://github.com/trebleCode/locationtimemap/archive/refs/heads/master.zip' -OutFile $archivePath
        Expand-Archive -LiteralPath $archivePath -DestinationPath $extractDirectory -Force

        $projectDirectories = @(Get-ChildItem -LiteralPath $extractDirectory -Directory | Where-Object {
            Test-Path -LiteralPath (Join-Path $_.FullName 'manifest.json') -PathType Leaf
        })
        if ($projectDirectories.Count -ne 1) {
            throw 'The downloaded project archive did not contain exactly one extension folder.'
        }
        $sourceDirectory = $projectDirectories[0].FullName
        $stage = 'checking the extracted extension files'
    }

    foreach ($file in $requiredFiles) {
        if (-not (Test-Path -LiteralPath (Join-Path $sourceDirectory $file) -PathType Leaf)) {
            throw "Required file '$file' is missing. Extract the complete project folder and retry."
        }
    }

    $manifest = Get-Content -LiteralPath (Join-Path $sourceDirectory 'manifest.json') -Raw | ConvertFrom-Json
    if ($manifest.manifest_version -ne 3 -or $manifest.action.default_popup -ne 'popup.html') {
        throw 'The extension manifest is invalid or does not match this installer.'
    }

    $stage = 'copying the extension and preparing its Chrome profile'
    $appDirectory = Join-Path $env:LOCALAPPDATA 'LocationTimeMap'
    $extensionDirectory = Join-Path $appDirectory 'Extension'
    $profileDirectory = Join-Path $appDirectory 'ChromeProfile'
    New-Item -ItemType Directory -Path $extensionDirectory -Force | Out-Null
    New-Item -ItemType Directory -Path $profileDirectory -Force | Out-Null

    foreach ($file in $requiredFiles) {
        Copy-Item -LiteralPath (Join-Path $sourceDirectory $file) -Destination $extensionDirectory -Force
    }

    $stage = 'creating the desktop shortcut'
    $desktopDirectory = [Environment]::GetFolderPath('Desktop')
    if (-not $desktopDirectory) {
        throw 'Your Windows Desktop folder could not be found, so the launch shortcut could not be created.'
    }

    $chromeArguments = '--user-data-dir="{0}" --load-extension="{1}" --no-first-run --no-default-browser-check chrome://extensions/' -f $profileDirectory, $extensionDirectory
    $shortcutPath = Join-Path $desktopDirectory 'Location Time Map.lnk'
    $shell = New-Object -ComObject WScript.Shell
    $shortcut = $shell.CreateShortcut($shortcutPath)
    $shortcut.TargetPath = $chromePath
    $shortcut.Arguments = $chromeArguments
    $shortcut.WorkingDirectory = Split-Path -Parent $chromePath
    $shortcut.Description = 'Open Location Time Map in its own Chrome profile'
    $shortcut.IconLocation = "$chromePath,0"
    $shortcut.Save()

    $stage = 'opening Chrome'
    Start-Process -FilePath $chromePath -ArgumentList $chromeArguments
    Write-Host 'Setup is complete. Chrome is opening the Location Time Map profile.' -ForegroundColor Green
    Write-Host 'On the Extensions page, pin Location Time Map to the toolbar for easy access.'
    Write-Host "For future use, double-click '$shortcutPath'."
}
catch {
    $recoveryHint = switch ($stage) {
        'checking Windows settings' {
            'Restart Windows if needed, then run the installer again.'
        }
        'locating Google Chrome' {
            'Install Google Chrome from google.com/chrome, then run the installer again.'
        }
        'checking the extracted extension files' {
            'Extract the complete ZIP folder and double-click the installer from that folder.'
        }
        'downloading the project files' {
            'Check your internet connection, or download and extract the complete project ZIP before running the installer.'
        }
        'copying the extension and preparing its Chrome profile' {
            'Check that your Windows account can write to its Local AppData folder and that the drive has free space.'
        }
        'creating the desktop shortcut' {
            'Check that your Desktop folder exists and is writable. The extension files may already have been copied; you can safely rerun the installer.'
        }
        'opening Chrome' {
            'Close any Location Time Map Chrome window, then double-click the desktop shortcut to try again.'
        }
        default {
            'Check that Chrome is installed and that you extracted the complete project folder, then try again.'
        }
    }

    Write-Host ''
    Write-Host "Location Time Map setup could not finish while $stage." -ForegroundColor Red
    Write-Host "Details: $($_.Exception.Message)"
    Write-Host $recoveryHint
    exit 1
}
finally {
    if ($temporarySourceDirectory -and (Test-Path -LiteralPath $temporarySourceDirectory)) {
        Remove-Item -LiteralPath $temporarySourceDirectory -Recurse -Force -ErrorAction SilentlyContinue
    }
}

$ErrorActionPreference='Stop'
try {
  $request=[Console]::In.ReadToEnd() | ConvertFrom-Json
  $name=[string]$request.name
  $a=$request.args
  function Out($x){$x | ConvertTo-Json -Depth 8 -Compress;exit 0}

  function AppList {
    $apps = [System.Collections.Generic.List[psobject]]::new()
    try {
      $uwp = Get-StartApps -ErrorAction SilentlyContinue
      if ($uwp) {
        foreach ($app in $uwp) {
          $apps.Add([pscustomobject]@{name=$app.Name; id=$app.AppID; type='uwp'})
        }
      }
    } catch {}

    $dirs = @("$env:APPDATA\Microsoft\Windows\Start Menu\Programs", "$env:ProgramData\Microsoft\Windows\Start Menu\Programs")
    foreach ($dir in $dirs) {
      if ([System.IO.Directory]::Exists($dir)) {
        try {
          $files = [System.IO.Directory]::EnumerateFiles($dir, '*.lnk', [System.IO.SearchOption]::AllDirectories)
          foreach ($f in $files) {
            $baseName = [System.IO.Path]::GetFileNameWithoutExtension($f)
            $apps.Add([pscustomobject]@{name=$baseName; id=$f; type='start_menu'})
          }
        } catch {}
      }
    }
    return @($apps | Sort-Object name -Unique)
  }

  function NormalizeAppQuery([string]$value) {
    if ([string]::IsNullOrWhiteSpace($value)) { return '' }
    $q = $value.Normalize([System.Text.NormalizationForm]::FormKC).Trim()
    $q = $q -replace '^[\s,;:.!?،۔]+|[\s,;:.!?،۔]+
    return [regex]::Unescape($esc)
  }

  function FindExecutable([string[]]$candidates) {
    foreach($c in $candidates){
      if([string]::IsNullOrWhiteSpace($c)){ continue }
      if(Test-Path -LiteralPath $c){ return $c }
      $cmd = Get-Command $c -CommandType Application -ErrorAction SilentlyContinue | Select-Object -First 1
      if($cmd -and $cmd.Source){ return $cmd.Source }
      $leaf = [System.IO.Path]::GetFileName($c)
      foreach($regRoot in @('HKCU:\Software\Microsoft\Windows\CurrentVersion\App Paths','HKLM:\Software\Microsoft\Windows\CurrentVersion\App Paths')){
        $regKey = Join-Path $regRoot $leaf
        if(Test-Path -LiteralPath $regKey){
          try {
            $regVal = (Get-ItemProperty -LiteralPath $regKey -ErrorAction SilentlyContinue).'(default)'
            if($regVal -and (Test-Path -LiteralPath ([string]$regVal).Trim('"'))){
              return ([string]$regVal).Trim('"')
            }
          } catch {}
        }
      }
    }
    return $null
  }

  function FindRunningAppWindow([string[]]$procNames, [string[]]$titleKeywords) {
    $all = @(Get-Process -ErrorAction SilentlyContinue | Where-Object { $_.MainWindowHandle -ne 0 })
    foreach($pn in $procNames){
      if([string]::IsNullOrWhiteSpace($pn)){ continue }
      $hit = @($all | Where-Object { $_.ProcessName -ieq $pn -or $_.ProcessName -like ('*'+$pn+'*') })
      $titled = @($hit | Where-Object { $_.MainWindowTitle.Trim().Length -gt 0 })
      if($titled.Count -gt 0){ return $titled[0] }
      if($hit.Count -gt 0){ return $hit[0] }
    }
    foreach($tk in $titleKeywords){
      if([string]::IsNullOrWhiteSpace($tk)){ continue }
      $hit = @($all | Where-Object { $_.MainWindowTitle -like ('*'+$tk+'*') })
      if($hit.Count -gt 0){ return $hit[0] }
    }
    return $null
  }

  function TargetProcess($argsInput) {
    if($argsInput.pid){
      $p = Get-Process -Id ([int]$argsInput.pid) -ErrorAction SilentlyContinue
      if(-not $p){throw "Process with PID $($argsInput.pid) not found"}
      return $p
    }
    if(-not $argsInput.name){throw 'Provide app name or PID'}
    $search=([string]$argsInput.name).Trim()
    $lower=$search.ToLowerInvariant() -replace '^(?:the|my)\s+','' -replace '\s+(?:window|app|application)$',''
    $aliasMap = @{
      'vs code' = @('Code','Visual Studio Code');
      'vscode' = @('Code','Visual Studio Code');
      'vs cod' = @('Code','Visual Studio Code');
      'vscod' = @('Code','Visual Studio Code');
      'visual studio code' = @('Code','Visual Studio Code');
      'code' = @('Code','Visual Studio Code');
      'chrome' = @('chrome','Google Chrome');
      'google chrome' = @('chrome','Google Chrome');
      'edge' = @('msedge','Microsoft Edge');
      'microsoft edge' = @('msedge','Microsoft Edge');
      'calc' = @('CalculatorApp','Calculator');
      'calculator' = @('CalculatorApp','Calculator');
      'notepad' = @('Notepad','notepad');
      'terminal' = @('WindowsTerminal','Terminal','Windows PowerShell');
      'windows terminal' = @('WindowsTerminal','Terminal');
      'task manager' = @('Taskmgr','Task Manager');
      'paint' = @('mspaint','Paint');
      'settings' = @('SystemSettings','Settings')
    }
    $terms = @($search, $search.Replace(' ',''))
    if($aliasMap.ContainsKey($lower)){
      $terms = @($aliasMap[$lower]) + $terms
    }

    $visible = @(Get-Process -ErrorAction SilentlyContinue | Where-Object {$_.MainWindowHandle -ne 0})
    $found = @()
    foreach($t in $terms){
      if([string]::IsNullOrWhiteSpace($t)){ continue }
      $found = @($visible | Where-Object {$_.ProcessName -ieq $t -or $_.ProcessName -like ('*'+$t+'*') -or $_.MainWindowTitle -like ('*'+$t+'*')})
      if($found.Count -gt 0){ break }
    }
    if($found.Count -eq 0){
      $allProcs = @(Get-Process -ErrorAction SilentlyContinue)
      foreach($t in $terms){
        if([string]::IsNullOrWhiteSpace($t)){ continue }
        $found = @($allProcs | Where-Object {$_.ProcessName -ieq $t -or $_.ProcessName -like ('*'+$t+'*')})
        if($found.Count -gt 0){ break }
      }
    }
    if($found.Count -eq 0){throw "No running window or process found for '$search'"}
    $titled=@($found | Where-Object {$_.MainWindowTitle.Trim().Length -gt 0})
    if($titled.Count -gt 0){return $titled[0]}
    return $found[0]
  }

  function EditDistance([string]$left,[string]$right) {
    $previous=@(0..$right.Length)
    for($i=1;$i -le $left.Length;$i++){
      $current=New-Object int[] ($right.Length+1)
      $current[0]=$i
      for($j=1;$j -le $right.Length;$j++){
        $cost=if($left[$i-1] -eq $right[$j-1]){0}else{1}
        $current[$j]=[Math]::Min([Math]::Min($current[$j-1]+1,$previous[$j]+1),$previous[$j-1]+$cost)
      }
      $previous=$current
    }
    return $previous[$right.Length]
  }

  function WinApi {
   if(-not ('NativeWindows' -as [type])) {
    Add-Type -TypeDefinition @'
using System;
using System.Runtime.InteropServices;
public class NativeWindows {
 [DllImport("user32.dll")] public static extern bool ShowWindow(IntPtr h,int cmd);
 [DllImport("user32.dll")] public static extern bool IsZoomed(IntPtr h);
 [DllImport("user32.dll")] public static extern bool SetForegroundWindow(IntPtr h);
 [DllImport("user32.dll")] public static extern bool GetWindowRect(IntPtr h,out RECT r);
 [DllImport("user32.dll")] public static extern bool MoveWindow(IntPtr h,int x,int y,int w,int hgt,bool repaint);
 [DllImport("user32.dll")] public static extern IntPtr MonitorFromWindow(IntPtr hwnd,uint flags);
 [DllImport("user32.dll")] public static extern void keybd_event(byte key,byte scan,int flags,UIntPtr info);
 [DllImport("user32.dll")] public static extern bool SetWindowPos(IntPtr hWnd, IntPtr hWndInsertAfter, int X, int Y, int cx, int cy, uint uFlags);
 [DllImport("user32.dll")] public static extern uint GetWindowLong(IntPtr hWnd, int nIndex);
 [DllImport("user32.dll")] public static extern bool IsWindowVisible(IntPtr hWnd);
 [DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow();
 [StructLayout(LayoutKind.Sequential)] public struct RECT {public int left,top,right,bottom;}
}
'@
   }
  }

  switch($name){
   'normalize_app_query' {
     Out @{status='ok'; query=(NormalizeAppQuery ([string]$a.query))}
   }

   'list_installed_apps' {
     $apps=@(AppList)
     Out @{apps=$apps; count=$apps.Count; status='ok'; actualState='Enumerated installed Start Menu and UWP applications'}
   }

   'open_app' {
    $rawQ=([string]$a.name).Trim()
    $workspaceArg=if($a.workspace){([string]$a.workspace).Trim()}else{''}
    $q = NormalizeAppQuery $rawQ

    WinApi

    # Structured known desktop app specs so process verification & executable discovery work across standard Windows installs
    $knownApps = @(
      @{
        keys=@('code','vscode','vs code','vs cod','vscod','vs-code','visual studio code','microsoft vs code','vs studio code','code editor','vs');
        display='Visual Studio Code';
        procNames=@('Code');
        titleKeys=@('Visual Studio Code');
        candidates=@(
          "$env:LOCALAPPDATA\Programs\Microsoft VS Code\Code.exe",
          "$env:ProgramFiles\Microsoft VS Code\Code.exe",
          "${env:ProgramFiles(x86)}\Microsoft VS Code\Code.exe",
          "$env:APPDATA\Microsoft\Windows\Start Menu\Programs\Visual Studio Code\Visual Studio Code.lnk",
          "$env:ProgramData\Microsoft\Windows\Start Menu\Programs\Visual Studio Code\Visual Studio Code.lnk",
          'Code.exe',
          'code.cmd'
        )
      },
      @{
        keys=@('chrome','google chrome',(U '\u06A9\u0631\u0648\u0645'),(U '\u06AF\u0648\u06AF\u0644\u0020\u06A9\u0631\u0648\u0645'),(U '\u0915\u094D\u0930\u094B\u092E'));
        display='Google Chrome';
        procNames=@('chrome');
        titleKeys=@('Google Chrome');
        candidates=@(
          "$env:ProgramFiles\Google\Chrome\Application\chrome.exe",
          "${env:ProgramFiles(x86)}\Google\Chrome\Application\chrome.exe",
          "$env:LOCALAPPDATA\Google\Chrome\Application\chrome.exe",
          'chrome.exe'
        )
      },
      @{
        keys=@('edge','microsoft edge','msedge');
        display='Microsoft Edge';
        procNames=@('msedge');
        titleKeys=@('Microsoft Edge');
        candidates=@(
          "$env:ProgramFiles\Microsoft\Edge\Application\msedge.exe",
          "${env:ProgramFiles(x86)}\Microsoft\Edge\Application\msedge.exe",
          "$env:LOCALAPPDATA\Microsoft\Edge\Application\msedge.exe",
          'msedge.exe'
        )
      },
      @{
        keys=@('calc','calculator','the calculator','hisaab','hisab',(U '\u062D\u0633\u0627\u0628'),(U '\u06A9\u06CC\u0644\u06A9\u0648\u0644\u06CC\u0679\u0631'),(U '\u0917\u0923\u0915'),(U '\u0915\u0948\u0932\u0915\u0941\u0932\u0947\u091F\u0930'));
        display='Calculator';
        procNames=@('CalculatorApp','calc');
        titleKeys=@('Calculator');
        candidates=@('calc.exe')
      },
      @{
        keys=@('notepad','note','khat','likho',(U '\u0646\u0648\u0679\u0020\u067E\u06CC\u0688'),(U '\u062A\u062D\u0631\u06CC\u0631'),(U '\u0928\u094B\u091F\u092A\u0948\u0921'));
        display='Notepad';
        procNames=@('Notepad','notepad');
        titleKeys=@('Notepad');
        candidates=@('notepad.exe')
      },
      @{
        keys=@('explorer','file explorer','files','dastavez','failein',(U '\u0641\u0627\u0626\u0644\u06CC\u06BA'),(U '\u0627\u06CC\u06A9\u0633\u067E\u0644\u0648\u0631\u0631'),(U '\u092B\u093C\u093E\u0907\u0932\u0947\u0902'));
        display='File Explorer';
        procNames=@(); # explorer.exe always runs as shell; launch a new window unless folder specified
        titleKeys=@('File Explorer');
        candidates=@('explorer.exe')
      },
      @{
        keys=@('task manager','taskmgr','kam',(U '\u0679\u0627\u0633\u06A9\u0020\u0645\u06CC\u0646\u06CC\u062C\u0631'),(U '\u091F\u093E\u0938\u094D\u0915\u0020\u092E\u0948\u0928\u0947\u091C\u0930'));
        display='Task Manager';
        procNames=@('Taskmgr');
        titleKeys=@('Task Manager');
        candidates=@('taskmgr.exe')
      },
      @{
        keys=@('cmd','command prompt',(U '\u06A9\u0645\u0627\u0646\u0688\u0020\u067E\u0631\u0627\u0645\u067E\u0679'));
        display='Command Prompt';
        procNames=@('cmd');
        titleKeys=@('Command Prompt');
        candidates=@('cmd.exe')
      },
      @{
        keys=@('terminal','windows terminal','wt',(U '\u0679\u0631\u0645\u06CC\u0646\u0644'),(U '\u091F\u0930\u094D\u092E\u093F\u0928\u0932'));
        display='Windows Terminal';
        procNames=@('WindowsTerminal');
        titleKeys=@('Windows PowerShell','Terminal','Command Prompt');
        candidates=@('wt.exe')
      },
      @{
        keys=@('powershell','pwsh');
        display='PowerShell';
        procNames=@('powershell','pwsh');
        titleKeys=@('PowerShell');
        candidates=@('powershell.exe')
      },
      @{
        keys=@('paint','drawing','mspaint',(U '\u067E\u06CC\u0646\u0679'),(U '\u092A\u0947\u0902\u091F'));
        display='Paint';
        procNames=@('mspaint');
        titleKeys=@('Paint');
        candidates=@('mspaint.exe')
      },
      @{
        keys=@('settings','setting','tanzimat',(U '\u0633\u06CC\u0679\u0646\u06AF\u0632'),(U '\u062A\u0646\u0638\u06CC\u0645\u0627\u062A'),(U '\u0938\u0947\u091F\u093F\u0902\u0917\u094D\u0938'));
        display='Windows Settings';
        procNames=@('SystemSettings');
        titleKeys=@('Settings');
        candidates=@('ms-settings:')
      },
      @{
        keys=@('control panel');
        display='Control Panel';
        procNames=@();
        titleKeys=@('Control Panel');
        candidates=@('control.exe')
      },
      @{
        keys=@('camera','tasveer',(U '\u06A9\u06CC\u0645\u0631\u06C1'),(U '\u0915\u0948\u092E\u0930\u093E'));
        display='Camera';
        procNames=@('WindowsCamera');
        titleKeys=@('Camera');
        candidates=@('microsoft.windows.camera:')
      }
    )

    $matchedSpec = $knownApps | Where-Object { $_.keys -contains $q } | Select-Object -First 1

    $targetLaunch = $null
    $targetName = $q
    $verifyProcs = @($q)
    $verifyTitles = @($q)

    if($matchedSpec){
      $targetName = [string]$matchedSpec.display
      $verifyProcs = @($matchedSpec.procNames)
      $verifyTitles = @($matchedSpec.titleKeys)

      # Focus already running instance instead of launching duplicates (unless workspace/folder was explicitly requested)
      if([string]::IsNullOrWhiteSpace($workspaceArg) -and ($verifyProcs.Count -gt 0 -or $verifyTitles.Count -gt 0)){
        $existing = FindRunningAppWindow $verifyProcs $verifyTitles
        if($existing){
          [NativeWindows]::ShowWindow($existing.MainWindowHandle, 9) | Out-Null
          [NativeWindows]::SetForegroundWindow($existing.MainWindowHandle) | Out-Null
          Out @{
            status='already_running';
            alreadyRunning=$true;
            verified=$true;
            app=$targetName;
            pid=$existing.Id;
            processName=$existing.ProcessName;
            windowTitle=$existing.MainWindowTitle;
            actualState="$targetName is already running. Brought it to the front ($($existing.MainWindowTitle)).";
            message="$targetName is already running. Bringing it forward."
          }
        }
      }

      foreach($cand in $matchedSpec.candidates){
        if($cand.EndsWith(':')){
          $targetLaunch = $cand
          break
        }
        $resolvedExe = FindExecutable @($cand)
        if($resolvedExe){
          $targetLaunch = $resolvedExe
          break
        }
      }
    }

    if(-not $targetLaunch -and -not $matchedSpec -and -not [string]::IsNullOrWhiteSpace($q)){
      # Resolve ordinary executable names (including apps installed outside the Start Menu).
      $resolvedExe = FindExecutable @($q, ($q + '.exe'))
      if($resolvedExe){
        $targetLaunch = $resolvedExe
        $targetName = [System.IO.Path]::GetFileNameWithoutExtension($resolvedExe)
        $verifyProcs = @($targetName)
        $verifyTitles = @($q)
        if([string]::IsNullOrWhiteSpace($workspaceArg)){
          $existingExe = FindRunningAppWindow $verifyProcs $verifyTitles
          if($existingExe){
            [NativeWindows]::ShowWindow($existingExe.MainWindowHandle, 9) | Out-Null
            [NativeWindows]::SetForegroundWindow($existingExe.MainWindowHandle) | Out-Null
            Out @{
              status='already_running'
              alreadyRunning=$true
              verified=$true
              app=$targetName
              pid=$existingExe.Id
              processName=$existingExe.ProcessName
              windowTitle=$existingExe.MainWindowTitle
              actualState="$targetName is already running. Brought it to the front ($($existingExe.MainWindowTitle))."
              message="$targetName is already running. Bringing it forward."
            }
          }
        }
      }
    }

    if(-not $targetLaunch){
      # Search Start Menu and UWP apps
      $apps=@(AppList)
      $ranked=@($apps | ForEach-Object {
        $label=[string]$_.name
        $lower=$label.ToLowerInvariant()
        $normalizedLabel=NormalizeAppQuery $label
        $score=if($normalizedLabel -eq $q -or $lower -eq $q){0}
               elseif($normalizedLabel.StartsWith($q) -or $lower.StartsWith($q)){1}
               elseif($normalizedLabel.Contains($q) -or $lower.Contains($q)){2}
               else{
                 $dist=EditDistance $normalizedLabel $q
                 if($dist -le [Math]::Max(2, [Math]::Ceiling($q.Length * 0.3))){3 + $dist}else{100}
               }
        if($score -lt 100){@{name=$label;id=$_.id;type=$_.type;score=$score}}
      } | Sort-Object score,name)

      if($a.selection){
        $chosen=$ranked | Where-Object {$_.id -eq $a.selection} | Select-Object -First 1
      } elseif($ranked.Count -gt 0 -and $ranked[0].score -le 3){
        $chosen=$ranked[0]
      } elseif($ranked.Count -gt 1 -and $ranked[0].score -gt 3){
        Out @{
          status='ambiguous';
          verified=$false;
          choices=@($ranked | Select-Object -First 6);
          actualState="Multiple possible applications found matching '$rawQ'";
          message="Multiple apps matched '$rawQ'. Please specify which one."
        }
      } else {
        Out @{
          status='not_found';
          verified=$false;
          query=$rawQ;
          actualState="No application matching '$rawQ' was found in Start Menu or UWP index";
          message="Could not find an application matching '$rawQ'. Check the name or installed programs."
        }
      }

      if(-not $chosen){
        Out @{
          status='not_found';
          verified=$false;
          query=$rawQ;
          actualState="No application matching '$rawQ' was found in Start Menu or UWP index";
          message="Could not find an application matching '$rawQ'."
        }
      }

      $targetName = [string]$chosen.name
      $verifyProcs = @($verifyProcs + $targetName)
      $verifyTitles = @($verifyTitles + $targetName)

      # Check if matched app is already running
      if([string]::IsNullOrWhiteSpace($workspaceArg)){
        $existingMatched = FindRunningAppWindow $verifyProcs $verifyTitles
        if($existingMatched){
          [NativeWindows]::ShowWindow($existingMatched.MainWindowHandle, 9) | Out-Null
          [NativeWindows]::SetForegroundWindow($existingMatched.MainWindowHandle) | Out-Null
          Out @{
            status='already_running';
            alreadyRunning=$true;
            verified=$true;
            app=$targetName;
            pid=$existingMatched.Id;
            processName=$existingMatched.ProcessName;
            windowTitle=$existingMatched.MainWindowTitle;
            actualState="$targetName is already running. Brought it to the front ($($existingMatched.MainWindowTitle)).";
            message="$targetName is already running. Bringing it forward."
          }
        }
      }

      $id = [string]$chosen.id
      if($id.EndsWith('.lnk')){
        $targetLaunch = $id
      } else {
        $targetLaunch = "shell:AppsFolder\$id"
      }
    }

    # Execute Launch (with safe quoting for paths containing spaces)
    try {
      if($targetLaunch.StartsWith('shell:AppsFolder\')){
        Start-Process -FilePath 'explorer.exe' -ArgumentList @($targetLaunch)
      } elseif(-not [string]::IsNullOrWhiteSpace($workspaceArg)){
        $resolvedWs = $workspaceArg.Trim('"')
        $safeWs = "`"$resolvedWs`""
        if($targetLaunch -like '*.cmd' -or $targetLaunch -like '*.bat'){
          Start-Process -FilePath 'cmd.exe' -ArgumentList @('/c', "`"$targetLaunch`" $safeWs") -WindowStyle Hidden
        } else {
          Start-Process -FilePath $targetLaunch -ArgumentList @($safeWs)
        }
      } else {
        if($targetLaunch -like '*.cmd' -or $targetLaunch -like '*.bat'){
          Start-Process -FilePath 'cmd.exe' -ArgumentList @('/c', "`"$targetLaunch`"") -WindowStyle Hidden
        } else {
          Start-Process -FilePath $targetLaunch
        }
      }
    } catch [System.UnauthorizedAccessException] {
      Out @{
        status='permission_denied';
        verified=$false;
        error=$_.Exception.Message;
        actualState="Permission denied when launching '$targetLaunch'";
        message="Permission denied starting ${targetName}: $($_.Exception.Message)"
      }
    } catch [System.ComponentModel.Win32Exception] {
      $errCode = $_.Exception.NativeErrorCode
      $errStatus = if($errCode -eq 5){'permission_denied'}elseif($errCode -eq 2 -or $errCode -eq 3){'not_installed'}else{'launch_failed'}
      Out @{
        status=$errStatus;
        verified=$false;
        error=$_.Exception.Message;
        actualState="Win32 launch error ($errStatus) for '$targetLaunch'";
        message="Failed to start ${targetName} ($errStatus): $($_.Exception.Message)"
      }
    } catch {
      Out @{
        status='launch_failed';
        verified=$false;
        error=$_.Exception.Message;
        actualState="Failed to spawn '$targetLaunch'";
        message="Failed to start ${targetName}: $($_.Exception.Message)"
      }
    }

    # Post-Verification Loop: Verify that the real target process/window initialized (including Electron handoff)
    $verified = $false
    $procInfo = $null
    for($i=0;$i -lt 28;$i++){
      Start-Sleep -Milliseconds 150
      $proc = FindRunningAppWindow $verifyProcs $verifyTitles
      if(-not $proc){
        try { $proc = TargetProcess @{name=$targetName} } catch {}
      }
      if($proc -and $proc.MainWindowHandle -ne 0){
        [NativeWindows]::ShowWindow($proc.MainWindowHandle, 9) | Out-Null
        [NativeWindows]::SetForegroundWindow($proc.MainWindowHandle) | Out-Null
        $verified = $true
        $procInfo = @{pid=$proc.Id; processName=$proc.ProcessName; windowTitle=$proc.MainWindowTitle}
        break
      }
    }

    # Secondary check: did process launch without a MainWindowHandle yet?
    if(-not $verified){
      foreach($pn in $verifyProcs){
        if([string]::IsNullOrWhiteSpace($pn)){ continue }
        $bgProc = Get-Process -ErrorAction SilentlyContinue | Where-Object { $_.ProcessName -ieq $pn -or $_.ProcessName -like ('*'+$pn+'*') } | Select-Object -First 1
        if($bgProc){
          $verified = $true
          $procInfo = @{pid=$bgProc.Id; processName=$bgProc.ProcessName; windowTitle=$bgProc.MainWindowTitle}
          break
        }
      }
    }

    Out @{
      status='opened';
      verified=$verified;
      alreadyRunning=$false;
      app=$targetName;
      pid=if($procInfo){$procInfo.pid}else{$null};
      processName=if($procInfo){$procInfo.processName}else{$null};
      windowTitle=if($procInfo){$procInfo.windowTitle}else{''};
      actualState=if($verified -and $procInfo.windowTitle){"Process $($procInfo.processName) (PID $($procInfo.pid)) active ($($procInfo.windowTitle))"}elseif($verified){"Process $($procInfo.processName) (PID $($procInfo.pid)) running"}else{'Process launched cleanly; window still initializing'};
      message=if($workspaceArg){"Opened $targetName with workspace $workspaceArg."}else{"Opened $targetName."}
    }
   }

   'list_running_apps' {
     $procs=@(Get-Process | Where-Object {$_.MainWindowHandle -ne 0} | Select-Object ProcessName,Id,MainWindowTitle)
     Out @{apps=$procs;count=$procs.Count;actualState="Enumerated $($procs.Count) visible desktop windows"}
   }

   'close_app' {
     $p=TargetProcess $a
     $pidNum=$p.Id
     $nameStr=$p.ProcessName
     $closed=$p.CloseMainWindow()
     if(-not $closed){try{$p.Kill();$closed=$true}catch{}}
     Start-Sleep -Milliseconds 250
     $stillRunning=(Get-Process -Id $pidNum -ErrorAction SilentlyContinue) -ne $null
     Out @{
       requested=$closed;
       closed=(-not $stillRunning);
       pid=$pidNum;
       processName=$nameStr;
       actualState=if(-not $stillRunning){"Process $nameStr (PID $pidNum) terminated"}else{"Process $nameStr still running"}
     }
   }

   'focus_app' {
     $p=TargetProcess $a
     WinApi
     $hwnd=$p.MainWindowHandle
     [NativeWindows]::ShowWindow($hwnd,9)|Out-Null
     $ok=[NativeWindows]::SetForegroundWindow($hwnd)
     $fg=[NativeWindows]::GetForegroundWindow()
     Out @{
       focused=($fg -eq $hwnd -or $ok);
       processName=$p.ProcessName;
       pid=$p.Id;
       title=$p.MainWindowTitle;
       actualState="Window $($p.MainWindowTitle) brought to foreground"
     }
   }

   'open_settings' {
     $p=if($a.page){[string]$a.page}else{''}
     $uri=if($p -and $p -notmatch '^ms-settings:'){'ms-settings:'+$p}elseif($p){$p}else{'ms-settings:'}
     Start-Process -FilePath $uri
     Out @{status='opened';settingsPage=$uri;actualState="Dispatched Windows settings protocol $uri"}
   }

   'window_control' {
     Add-Type -AssemblyName System.Windows.Forms -ErrorAction SilentlyContinue
     WinApi

     # Global shell window commands that do not target a specific process
     if($a.action -eq 'minimize_all'){
       $shell=New-Object -ComObject Shell.Application
       $shell.MinimizeAll()
       Out @{ok=$true;action='minimize_all';actualState='All desktop windows minimized to taskbar';message='Minimized all windows.'}
     }
     if($a.action -eq 'restore_all'){
       $shell=New-Object -ComObject Shell.Application
       $shell.UndoMinimizeALL()
       Out @{ok=$true;action='restore_all';actualState='All minimized windows restored';message='Restored all windows.'}
     }

     # Target specific window
     $p = $null
     try {
       $p = TargetProcess $a
     } catch {
       Out @{
         status='not_found';
         verified=$false;
         error=$_.Exception.Message;
         actualState="Window matching '$($a.name)' not found";
         message="Could not find an open window for '$($a.name)'."
       }
     }
     if($p.MainWindowHandle -eq 0){
       Out @{
         status='no_window';
         verified=$false;
         actualState="Process '$($p.ProcessName)' has no visible top-level window";
         message="Process '$($p.ProcessName)' is running in the background without a visible window."
       }
     }
     $hwnd=$p.MainWindowHandle

     switch($a.action){
      'minimize' {
        $ok=[NativeWindows]::ShowWindow($hwnd,6)
        Out @{ok=[bool]$ok;action='minimize';pid=$p.Id;processName=$p.ProcessName;actualState='Window minimized'}
      }
      'maximize' {
        [NativeWindows]::ShowWindow($hwnd,3)|Out-Null
        [NativeWindows]::SetForegroundWindow($hwnd)|Out-Null
        Start-Sleep -Milliseconds 100
        $isMax=[NativeWindows]::IsZoomed($hwnd)
        Out @{ok=$true;verified=$isMax;action='maximize';pid=$p.Id;processName=$p.ProcessName;windowTitle=$p.MainWindowTitle;actualState="Maximized $($p.ProcessName) ($($p.MainWindowTitle))"}
      }
      'restore' {
        [NativeWindows]::ShowWindow($hwnd,9)|Out-Null
        $ok=[NativeWindows]::SetForegroundWindow($hwnd)
        Out @{ok=[bool]$ok;action='restore';pid=$p.Id;processName=$p.ProcessName;actualState='Window restored'}
      }
      'close' {
        $ok=$p.CloseMainWindow()
        Start-Sleep -Milliseconds 200
        $stillAlive=(Get-Process -Id $p.Id -ErrorAction SilentlyContinue) -ne $null
        Out @{ok=[bool]$ok;action='close';pid=$p.Id;processName=$p.ProcessName;actualState=if(-not $stillAlive){'Window closed'}else{'Close signal dispatched'}}
      }
      'focus' {
        [NativeWindows]::ShowWindow($hwnd,9)|Out-Null
        $ok=[NativeWindows]::SetForegroundWindow($hwnd)
        $fg=[NativeWindows]::GetForegroundWindow()
        Out @{ok=[bool]$ok;action='focus';focused=($fg -eq $hwnd -or $ok);pid=$p.Id;processName=$p.ProcessName;windowTitle=$p.MainWindowTitle;actualState="Window $($p.MainWindowTitle) foregrounded"}
      }
      'left' {
        # Snap Left 50%
        $rect=[NativeWindows+RECT]::new()
        [NativeWindows]::GetWindowRect($hwnd,[ref]$rect)|Out-Null
        $screen=[System.Windows.Forms.Screen]::FromHandle($hwnd).WorkingArea
        $w=[int]($screen.Width / 2)
        [NativeWindows]::ShowWindow($hwnd, 9)|Out-Null # Restore before move
        $ok=[NativeWindows]::MoveWindow($hwnd, $screen.Left, $screen.Top, $w, $screen.Height, $true)
        [NativeWindows]::SetForegroundWindow($hwnd)|Out-Null
        Out @{ok=[bool]$ok;action='left';pid=$p.Id;processName=$p.ProcessName;actualState="Snapped to left 50% ($($screen.Left), $($screen.Top), $w x $($screen.Height))"}
      }
      'right' {
        # Snap Right 50%
        $rect=[NativeWindows+RECT]::new()
        [NativeWindows]::GetWindowRect($hwnd,[ref]$rect)|Out-Null
        $screen=[System.Windows.Forms.Screen]::FromHandle($hwnd).WorkingArea
        $w=[int]($screen.Width / 2)
        $x=$screen.Left + $w
        [NativeWindows]::ShowWindow($hwnd, 9)|Out-Null
        $ok=[NativeWindows]::MoveWindow($hwnd, $x, $screen.Top, $w, $screen.Height, $true)
        [NativeWindows]::SetForegroundWindow($hwnd)|Out-Null
        Out @{ok=[bool]$ok;action='right';pid=$p.Id;processName=$p.ProcessName;actualState="Snapped to right 50% ($x, $($screen.Top), $w x $($screen.Height))"}
      }
      'always_on_top' {
        # Check current topmost style: WS_EX_TOPMOST = 0x00000008
        $currentStyle=[NativeWindows]::GetWindowLong($hwnd, -20)
        $isTopmost=($currentStyle -band 0x00000008) -ne 0
        $setTop=if($a.alwaysOnTop -ne $null){[bool]$a.alwaysOnTop}else{-not $isTopmost}
        $insertAfter=if($setTop){[IntPtr](-1)}else{[IntPtr](-2)} # HWND_TOPMOST (-1) / HWND_NOTOPMOST (-2)
        $ok=[NativeWindows]::SetWindowPos($hwnd, $insertAfter, 0, 0, 0, 0, 3) # SWP_NOMOVE | SWP_NOSIZE
        $afterStyle=[NativeWindows]::GetWindowLong($hwnd, -20)
        $verifiedTop=($afterStyle -band 0x00000008) -ne 0
        Out @{ok=[bool]$ok;action='always_on_top';alwaysOnTop=$verifiedTop;pid=$p.Id;processName=$p.ProcessName;actualState=if($verifiedTop){"Window pinned always-on-top"}else{"Window unpinned from always-on-top"}}
      }
      'monitor_next' {
        $screens=[System.Windows.Forms.Screen]::AllScreens
        if($screens.Count -lt 2){
          Out @{ok=$false;action='monitor_next';actualState='Only one monitor detected on this system'}
        }
        $current=[System.Windows.Forms.Screen]::FromHandle($hwnd)
        $curIdx=[Array]::FindIndex($screens,[Predicate[System.Windows.Forms.Screen]]{param($s) $s.DeviceName -eq $current.DeviceName})
        $nextIdx=($curIdx + 1) % $screens.Count
        $targetArea=$screens[$nextIdx].WorkingArea
        $rect=[NativeWindows+RECT]::new()
        [NativeWindows]::GetWindowRect($hwnd,[ref]$rect)|Out-Null
        [NativeWindows]::ShowWindow($hwnd, 9)|Out-Null
        $w=[Math]::Min(($rect.right - $rect.left), $targetArea.Width)
        $h=[Math]::Min(($rect.bottom - $rect.top), $targetArea.Height)
        $ok=[NativeWindows]::MoveWindow($hwnd, $targetArea.Left, $targetArea.Top, $w, $h, $true)
        [NativeWindows]::SetForegroundWindow($hwnd)|Out-Null
        $newMon=[System.Windows.Forms.Screen]::FromHandle($hwnd)
        Out @{ok=[bool]$ok;action='monitor_next';targetMonitor=$nextIdx;deviceName=$newMon.DeviceName;pid=$p.Id;processName=$p.ProcessName;actualState="Moved to monitor $nextIdx ($($newMon.DeviceName))"}
      }
      'move_to_monitor' {
        $screens=[System.Windows.Forms.Screen]::AllScreens
        if($screens.Count -lt 2){
          Out @{ok=$false;action='move_to_monitor';actualState='Only one monitor detected on this system'}
        }
        $targetIdx=if($a.monitorIndex -ne $null){[int]$a.monitorIndex % $screens.Count}else{0}
        $targetArea=$screens[$targetIdx].WorkingArea
        $rect=[NativeWindows+RECT]::new()
        [NativeWindows]::GetWindowRect($hwnd,[ref]$rect)|Out-Null
        [NativeWindows]::ShowWindow($hwnd, 9)|Out-Null
        $w=[Math]::Min(($rect.right - $rect.left), $targetArea.Width)
        $h=[Math]::Min(($rect.bottom - $rect.top), $targetArea.Height)
        $ok=[NativeWindows]::MoveWindow($hwnd, $targetArea.Left, $targetArea.Top, $w, $h, $true)
        [NativeWindows]::SetForegroundWindow($hwnd)|Out-Null
        $newMon=[System.Windows.Forms.Screen]::FromHandle($hwnd)
        Out @{ok=[bool]$ok;action='move_to_monitor';targetMonitor=$targetIdx;deviceName=$newMon.DeviceName;pid=$p.Id;processName=$p.ProcessName;actualState="Moved to monitor $targetIdx ($($newMon.DeviceName))"}
      }
      default {throw "Unknown window_control action '$($a.action)'"}
     }
   }

   'media_control' {
     WinApi
     $act=([string]$a.action).ToLowerInvariant()
     # 179: VK_MEDIA_PLAY_PAUSE, 176: VK_MEDIA_NEXT_TRACK, 177: VK_MEDIA_PREV_TRACK, 178: VK_MEDIA_STOP
     $vk=switch($act){
       'play_pause' {179}
       'play' {179}
       'pause' {179}
       'next' {176}
       'next_track' {176}
       'previous' {177}
       'prev_track' {177}
       'stop' {178}
       default {179}
     }
     [NativeWindows]::keybd_event([byte]$vk, 0, 0, [UIntPtr]::Zero)
     Start-Sleep -Milliseconds 35
     [NativeWindows]::keybd_event([byte]$vk, 0, 2, [UIntPtr]::Zero)
     Out @{ok=$true;action=$act;keyCode=$vk;actualState="Dispatched media key $act to Windows audio subsystem"}
   }

   'system_volume' {
      WinApi
      $key=if($a.action -eq 'up'){175}elseif($a.action -eq 'down'){174}else{173}
      [NativeWindows]::keybd_event([byte]$key,0,0,[UIntPtr]::Zero)
      Start-Sleep -Milliseconds 35
      [NativeWindows]::keybd_event([byte]$key,0,2,[UIntPtr]::Zero)
      Out @{requested=$a.action;actualState="Adjusted system volume ($($a.action))"}
   }

   'mic_mute' {
      # Mute microphone via CoreAudio endpoint volume or Win+Alt+K shortcut
      WinApi
      try {
        Add-Type -TypeDefinition @'
using System;
using System.Runtime.InteropServices;
[ComImport]
[Guid("5CDF2C82-841E-4546-9722-0CF74078229A")]
[InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
interface IAudioEndpointVolume {
    int f(); int g(); int h(); int i();
    int SetMasterVolumeLevel(float fLevelDB, ref Guid pguidEventContext);
    int SetMasterVolumeLevelScalar(float fLevel, ref Guid pguidEventContext);
    int GetMasterVolumeLevel(out float pfLevelDB);
    int GetMasterVolumeLevelScalar(out float pfLevel);
    int SetMute([MarshalAs(UnmanagedType.Bool)] bool bMute, ref Guid pguidEventContext);
    int GetMute(out bool pbMute);
}
[ComImport]
[Guid("D666063F-1587-4E43-81F1-B948E807363F")]
[InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
interface IMMDevice {
    int Activate(ref Guid id, int clsCtx, int activationParams, [MarshalAs(UnmanagedType.IUnknown)] out object interfacePointer);
}
[ComImport]
[Guid("A95664D2-9614-4F35-A746-DE8DB63617E6")]
[InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
interface IMMDeviceEnumerator {
    int GetDefaultAudioEndpoint(int dataFlow, int role, out IMMDevice endpoint);
}
[ComImport]
[Guid("BCDE0395-E52F-467C-8E3D-C4579291692E")]
class MMDeviceEnumeratorComObject {}
public class MicHelper {
    public static bool SetMute(bool? targetMute) {
        var enumerator = (IMMDeviceEnumerator)(new MMDeviceEnumeratorComObject());
        IMMDevice dev;
        enumerator.GetDefaultAudioEndpoint(1, 1, out dev); // 1 = eCapture
        Guid IID_IAudioEndpointVolume = typeof(IAudioEndpointVolume).GUID;
        object epvObj;
        dev.Activate(ref IID_IAudioEndpointVolume, 23, 0, out epvObj);
        var epv = (IAudioEndpointVolume)epvObj;
        bool cur;
        epv.GetMute(out cur);
        bool n = targetMute.HasValue ? targetMute.Value : !cur;
        Guid ctx = Guid.Empty;
        epv.SetMute(n, ref ctx);
        return n;
    }
}
'@ -ErrorAction SilentlyContinue
        $target=if($a.mute -ne $null){[bool]$a.mute}else{$null}
        $isMuted=[MicHelper]::SetMute($target)
        Out @{ok=$true;muted=$isMuted;actualState=if($isMuted){'Microphone is MUTED'}else{'Microphone is ACTIVE/UNMUTED'}}
      } catch {
        # Fallback to Windows 11 Win+Alt+K shortcut
        [NativeWindows]::keybd_event(91,0,0,[UIntPtr]::Zero) # Win
        [NativeWindows]::keybd_event(18,0,0,[UIntPtr]::Zero) # Alt
        [NativeWindows]::keybd_event(75,0,0,[UIntPtr]::Zero) # K
        Start-Sleep -Milliseconds 30
        [NativeWindows]::keybd_event(75,0,2,[UIntPtr]::Zero)
        [NativeWindows]::keybd_event(18,0,2,[UIntPtr]::Zero)
        [NativeWindows]::keybd_event(91,0,2,[UIntPtr]::Zero)
        Out @{ok=$true;action='toggle';actualState='Dispatched microphone mute shortcut (Win+Alt+K)'}
      }
   }

   'lock_screen' {
     Start-Process -FilePath 'rundll32.exe' -ArgumentList @('user32.dll,LockWorkStation')
     Out @{ok=$true;requested=$true;actualState='Windows workstation session locked'}
   }

   'sleep_pc' {
     Start-Process -FilePath 'rundll32.exe' -ArgumentList @('powrprof.dll,SetSuspendState','0,1,0')
     Out @{ok=$true;requested=$true;actualState='System sleep (SetSuspendState) initiated'}
   }

   'shutdown_pc' {
     $secs=if($a.countdownSeconds){[Math]::Max(0,[int]$a.countdownSeconds)}else{30}
     $reason=if($a.reason){[string]$a.reason}else{'JARVIS Scheduled Shutdown'}
     Start-Process -FilePath 'shutdown.exe' -ArgumentList @('/s', "/t $secs", "/c `"$reason`"")
     Out @{
       ok=$true;
       action='shutdown';
       countdownSeconds=$secs;
       reason=$reason;
       actualState="System shutdown initiated with $secs second countdown (run abort_shutdown to cancel)"
     }
   }

   'restart_pc' {
     $secs=if($a.countdownSeconds){[Math]::Max(0,[int]$a.countdownSeconds)}else{30}
     $reason=if($a.reason){[string]$a.reason}else{'JARVIS Scheduled Restart'}
     Start-Process -FilePath 'shutdown.exe' -ArgumentList @('/r', "/t $secs", "/c `"$reason`"")
     Out @{
       ok=$true;
       action='restart';
       countdownSeconds=$secs;
       reason=$reason;
       actualState="System restart initiated with $secs second countdown (run abort_shutdown to cancel)"
     }
   }

   'abort_shutdown' {
     Start-Process -FilePath 'shutdown.exe' -ArgumentList @('/a')
     Out @{ok=$true;action='abort_shutdown';actualState='Pending system shutdown or restart cancelled successfully'}
   }

   'ui_click_button' {
     Add-Type -AssemblyName UIAutomationClient
     Add-Type -AssemblyName UIAutomationTypes
     $proc=TargetProcess $a
     if($proc.MainWindowHandle -eq 0){throw "Process $($proc.ProcessName) has no visible window"}
     $root=[System.Windows.Automation.AutomationElement]::FromHandle($proc.MainWindowHandle)
     if($null -eq $root){throw 'Window automation tree is inaccessible'}

     $buttonName=[string]$a.name
     # Search for Button with matching Name
     $nameCondition=New-Object System.Windows.Automation.PropertyCondition([System.Windows.Automation.AutomationElement]::NameProperty, $buttonName)
     $target=$root.FindFirst([System.Windows.Automation.TreeScope]::Descendants, $nameCondition)

     # Fallback: search case-insensitive substring
     if($null -eq $target){
       $allButtons=$root.FindAll([System.Windows.Automation.TreeScope]::Descendants, [System.Windows.Automation.Condition]::TrueCondition)
       foreach($el in $allButtons){
         if($el.Current.Name -like "*$buttonName*" -and ($el.Current.ControlType.ProgrammaticName -match 'Button|MenuItem|Hyperlink|ListItem')){
           $target=$el; break
         }
       }
     }

     if($null -eq $target){throw "Button or clickable element '$buttonName' not found in $($proc.ProcessName)"}

     $invPattern=$null
     if($target.TryGetCurrentPattern([System.Windows.Automation.InvokePattern]::Pattern, [ref]$invPattern)){
       $invPattern.Invoke()
       Out @{ok=$true;clicked=$true;buttonName=$buttonName;pid=$proc.Id;processName=$proc.ProcessName;actualState="Clicked button '$buttonName' via InvokePattern"}
     }
     $togPattern=$null
     if($target.TryGetCurrentPattern([System.Windows.Automation.TogglePattern]::Pattern, [ref]$togPattern)){
       $togPattern.Toggle()
       Out @{ok=$true;clicked=$true;buttonName=$buttonName;pid=$proc.Id;processName=$proc.ProcessName;actualState="Toggled control '$buttonName' via TogglePattern"}
     }
     throw "Control '$buttonName' exists but does not support Invoke or Toggle pattern"
   }

   'ui_type_text' {
     Add-Type -AssemblyName UIAutomationClient
     Add-Type -AssemblyName UIAutomationTypes
     Add-Type -AssemblyName System.Windows.Forms
     WinApi

     if($a.name -or $a.pid){
       $proc=TargetProcess $a
       if($proc.MainWindowHandle -ne 0){
         [NativeWindows]::ShowWindow($proc.MainWindowHandle, 9)|Out-Null
         [NativeWindows]::SetForegroundWindow($proc.MainWindowHandle)|Out-Null
         Start-Sleep -Milliseconds 150
       }
     }

     $text=[string]$a.text
     $focused=[System.Windows.Automation.AutomationElement]::FocusedElement
     $usedValuePattern=$false

     if($focused){
       $valPattern=$null
       if($focused.TryGetCurrentPattern([System.Windows.Automation.ValuePattern]::Pattern, [ref]$valPattern)){
         if(-not $valPattern.Current.IsReadOnly){
           $valPattern.SetValue($text)
           $usedValuePattern=$true
           Out @{ok=$true;typed=$true;method='ValuePattern';textLength=$text.Length;actualState="Entered $text.Length characters via ValuePattern"}
         }
       }
     }

     # Fallback: SendKeys
     [System.Windows.Forms.SendKeys]::SendWait($text)
     Out @{ok=$true;typed=$true;method='SendKeys';textLength=$text.Length;actualState="Dispatched $text.Length characters via SendKeys into focused element"}
   }

   'ui_read_window_text' {
     Add-Type -AssemblyName UIAutomationClient
     Add-Type -AssemblyName UIAutomationTypes
     $proc=TargetProcess $a
     if($proc.MainWindowHandle -eq 0){throw "Target process $($proc.ProcessName) has no visible window"}
     $root=[System.Windows.Automation.AutomationElement]::FromHandle($proc.MainWindowHandle)
     if($null -eq $root){throw 'Window automation tree is inaccessible'}

     $limit=if($a.limit){[int]$a.limit}else{100}
     $children=$root.FindAll([System.Windows.Automation.TreeScope]::Descendants, [System.Windows.Automation.Condition]::TrueCondition)
     $lines=@()
     foreach($c in $children){
       if($lines.Count -ge $limit){break}
       try{
         $n=[string]$c.Current.Name
         if($n.Trim().Length -gt 0 -and $lines -notcontains $n){
           $lines += $n.Trim()
         }
       }catch{}
     }
     $textBlock=$lines -join "`n"
     Out @{
       pid=$proc.Id;
       processName=$proc.ProcessName;
       windowTitle=$proc.MainWindowTitle;
       elementCount=$lines.Count;
       text=$textBlock;
       actualState="Extracted $($lines.Count) visible text elements from $($proc.MainWindowTitle)"
     }
   }

   'open_website' {
     Start-Process -FilePath ([string]$a.url)
     Out @{opened=$a.url;actualState="Opened URL $($a.url) in default browser"}
   }

   'youtube_search' {
     $u='https://www.youtube.com/results?search_query='+[uri]::EscapeDataString([string]$a.query)
     Start-Process $u
     Out @{opened=$u;query=$a.query;actualState="Opened YouTube search results for '$($a.query)'"}
   }

   'screen_brightness' {
     $m=Get-CimInstance -Namespace root/WMI -ClassName WmiMonitorBrightnessMethods -ErrorAction Stop|Select-Object -First 1
     if(-not $m){throw 'Brightness control not supported on this monitor'}
     $m|Invoke-CimMethod -MethodName WmiSetBrightness -Arguments @{Timeout=1;Brightness=[byte]$a.percent}|Out-Null
     Out @{brightness=$a.percent;actualState="Set internal display brightness to $($a.percent)%"}
   }

   'system_radio' {
     if($a.device -ne 'wifi'){
       $uri=if($a.device -eq 'bluetooth'){'ms-settings:bluetooth'}else{'ms-settings:network-airplanemode'}
       Start-Process -FilePath $uri
       Out @{status='manual_action_required';device=$a.device;requestedEnabled=$a.enabled;settingsOpened=$uri;actualState="Opened settings page $uri"}
     }
     $identity=[System.Security.Principal.WindowsIdentity]::GetCurrent()
     $principal=New-Object System.Security.Principal.WindowsPrincipal($identity)
     if(-not $principal.IsInRole([System.Security.Principal.WindowsBuiltInRole]::Administrator)){
       throw 'Wi-Fi adapter changes require Administrator rights. Jarvis will not elevate itself.'
     }
     $adapt=Get-NetAdapter -Physical|Where-Object {$_.InterfaceDescription -match 'Wi-Fi|Wireless|802.11'}|Select-Object -First 1
     if(-not $adapt){throw 'Wi-Fi adapter not found'}
     if($a.enabled){Enable-NetAdapter -Name $adapt.Name -Confirm:$false -ErrorAction Stop}else{Disable-NetAdapter -Name $adapt.Name -Confirm:$false -ErrorAction Stop}
     Out @{ok=$true;requiresAdmin=$true;actualState="Wi-Fi adapter $($adapt.Name) $(if($a.enabled){'enabled'}else{'disabled'})"}
   }

   'dark_mode' {
     $reg='HKCU:\Software\Microsoft\Windows\CurrentVersion\Themes\Personalize'
     Set-ItemProperty -Path $reg -Name AppsUseLightTheme -Value ([int](!$a.enabled))
     Set-ItemProperty -Path $reg -Name SystemUsesLightTheme -Value ([int](!$a.enabled))
     Out @{ok=$true;darkMode=[bool]$a.enabled;actualState=if($a.enabled){'Windows dark mode enabled'}else{'Windows light mode enabled'}}
   }

   'open_folder' {
     if(-not (Test-Path -LiteralPath ([string]$a.path) -PathType Container)){throw "Folder not found: $($a.path)"}
     Start-Process -FilePath 'explorer.exe' -ArgumentList @([string]$a.path)
     Out @{opened=$a.path;actualState="Opened Explorer in $($a.path)"}
   }

   'find_file' {
     $searchName = [string]$a.name
     $roots = if($a.root){
       if(-not(Test-Path -LiteralPath ([string]$a.root) -PathType Container)){throw "Search root missing: $($a.root)"}
       @([string]$a.root)
     } else {
       @(
         "$env:USERPROFILE\Downloads",
         "$env:USERPROFILE\Desktop",
         [Environment]::GetFolderPath('MyDocuments'),
         "$env:USERPROFILE\Projects",
         "$env:USERPROFILE\source"
       ) | Where-Object { $_ -and (Test-Path -LiteralPath $_ -PathType Container) }
     }
     $fileItems = New-Object 'System.Collections.Generic.List[string]'
     $dirItems = New-Object 'System.Collections.Generic.List[string]'
     foreach($r in $roots){
       if($dirItems.Count -lt 15){
         Get-ChildItem -LiteralPath $r -Directory -Depth 3 -ErrorAction SilentlyContinue |
           Where-Object { $_.Name -like ('*'+$searchName+'*') -and $_.FullName -notmatch '\\(?:node_modules|\.git|\.next|dist)\\' } |
           Select-Object -First 15 |
           ForEach-Object { if(-not $dirItems.Contains($_.FullName)){ [void]$dirItems.Add($_.FullName) } }
       }
       if($fileItems.Count -lt 30){
         Get-ChildItem -LiteralPath $r -File -Depth 4 -ErrorAction SilentlyContinue |
           Where-Object { $_.Name -like ('*'+$searchName+'*') -and $_.FullName -notmatch '\\(?:node_modules|\.git|\.next|dist)\\' } |
           Select-Object -First 30 |
           ForEach-Object { if(-not $fileItems.Contains($_.FullName)){ [void]$fileItems.Add($_.FullName) } }
       }
     }
     $allMatches = @($dirItems.ToArray() + $fileItems.ToArray())
     Out @{
       files=@($fileItems.ToArray());
       directories=@($dirItems.ToArray());
       matches=$allMatches;
       truncated=($fileItems.Count -ge 30 -or $dirItems.Count -ge 15);
       actualState="Found $($allMatches.Count) matching items ($($dirItems.Count) folders, $($fileItems.Count) files)"
     }
   }

   'open_file' {
     if(-not(Test-Path -LiteralPath ([string]$a.path) -PathType Leaf)){throw "File not found: $($a.path)"}
     Start-Process -FilePath ([string]$a.path)
     Out @{opened=$a.path;actualState="Launched file $($a.path)"}
   }

   'move_file' {
     if(-not(Test-Path -LiteralPath ([string]$a.source) -PathType Leaf)){throw "Source file missing: $($a.source)"}
     Move-Item -LiteralPath ([string]$a.source) -Destination ([string]$a.destination) -ErrorAction Stop
     $moved=(Test-Path -LiteralPath ([string]$a.destination) -PathType Leaf)
     Out @{moved=$moved;actualState="Moved $($a.source) to $($a.destination)"}
   }

   'delete_file' {
     Add-Type -AssemblyName Microsoft.VisualBasic
     [Microsoft.VisualBasic.FileIO.FileSystem]::DeleteFile([string]$a.path,'OnlyErrorDialogs','SendToRecycleBin')
     $gone=-not(Test-Path -LiteralPath ([string]$a.path))
     Out @{recycled=$gone;actualState="Moved $($a.path) to Windows Recycle Bin"}
   }

   'clipboard_read' {
     Add-Type -AssemblyName System.Windows.Forms
     $t=[System.Windows.Forms.Clipboard]::GetText()
     Out @{text=$t;length=$t.Length;actualState="Read $($t.Length) characters from clipboard"}
   }

   'clipboard_write' {
     Set-Clipboard -Value ([string]$a.text)
     Out @{written=$true;length=([string]$a.text).Length;actualState="Wrote $([string]$a.text).Length characters to clipboard"}
   }

   'screenshot' {
     Add-Type -AssemblyName System.Windows.Forms
     Add-Type -AssemblyName System.Drawing
     $rect=[System.Windows.Forms.SystemInformation]::VirtualScreen
     $bmp=New-Object System.Drawing.Bitmap($rect.Width,$rect.Height)
     $g=[System.Drawing.Graphics]::FromImage($bmp)
     $g.CopyFromScreen($rect.Left,$rect.Top,0,0,$bmp.Size)
     $file=Join-Path ([Environment]::GetFolderPath('MyPictures')) ('Jarvis-'+(Get-Date -Format 'yyyyMMdd-HHmmss')+'.png')
     $bmp.Save($file)
     $g.Dispose()
     $bmp.Dispose()
     Out @{path=$file;actualState="Saved screenshot to $file"}
   }

   'ui_inspect' {
      Add-Type -AssemblyName UIAutomationClient
      Add-Type -AssemblyName UIAutomationTypes
      $proc=TargetProcess $a
      if($proc.MainWindowHandle -eq 0){throw "Target process $($proc.ProcessName) has no accessible main window"}
      $root=[System.Windows.Automation.AutomationElement]::FromHandle($proc.MainWindowHandle)
      if($null -eq $root){throw 'Target window is inaccessible'}
      $limit=[Math]::Min(100,[Math]::Max(1,[int]$a.limit));if(-not $a.limit){$limit=60}
      $found=New-Object 'System.Collections.ArrayList'
      $queue=New-Object 'System.Collections.Queue'
      $queue.Enqueue(@{element=$root;depth=0})
      $scanned=0
      while($queue.Count -gt 0 -and $found.Count -lt $limit -and $scanned -lt 500){
        $next=$queue.Dequeue()
        $scanned++
        if($next.depth -ge 6){continue}
        try{$children=$next.element.FindAll([System.Windows.Automation.TreeScope]::Children,[System.Windows.Automation.Condition]::TrueCondition)}catch{continue}
        foreach($control in $children){
          if($found.Count -ge $limit){break}
          try{
            $cur=$control.Current
            $controlId=[string]$cur.AutomationId
            $display=[string]$cur.Name
            $ctype=[string]$cur.ControlType.ProgrammaticName
            if($controlId -or $display){
              [void]$found.Add(@{
                automationId=$controlId;
                name=$display.Substring(0,[Math]::Min(160,$display.Length));
                controlType=$ctype;
                enabled=[bool]$cur.IsEnabled
              })
            }
            if($next.depth -lt 5){$queue.Enqueue(@{element=$control;depth=$next.depth+1})}
          }catch{}
        }
      }
      Out @{
        pid=$proc.Id;
        processName=$proc.ProcessName;
        windowTitle=$proc.MainWindowTitle;
        controls=@($found.ToArray());
        truncated=($found.Count -ge $limit -or $queue.Count -gt 0);
        actualState="Inspected $($found.Count) controls in $($proc.MainWindowTitle)"
      }
   }

   'ui_automation' {
      Add-Type -AssemblyName UIAutomationClient
      Add-Type -AssemblyName UIAutomationTypes
      $proc=TargetProcess $a
      if($proc.MainWindowHandle -eq 0){throw "Target process $($proc.ProcessName) has no accessible main window"}
      $root=[System.Windows.Automation.AutomationElement]::FromHandle($proc.MainWindowHandle)
      if($null -eq $root){throw 'Target window is inaccessible'}
      $condition=New-Object System.Windows.Automation.PropertyCondition([System.Windows.Automation.AutomationElement]::AutomationIdProperty,[string]$a.automationId)
      $target=$root.FindFirst([System.Windows.Automation.TreeScope]::Descendants,$condition)
      if($null -eq $target){throw "AutomationId '$($a.automationId)' not found in selected window"}
      if($a.expectedName -and [string]$target.Current.Name -cne [string]$a.expectedName){throw 'Control name changed; inspect again before clicking'}
      $patternId=switch([string]$a.action){
        'invoke' {[System.Windows.Automation.InvokePattern]::Pattern}
        'toggle' {[System.Windows.Automation.TogglePattern]::Pattern}
        'set_value' {[System.Windows.Automation.ValuePattern]::Pattern}
      }
      $pattern=$null
      if(-not $target.TryGetCurrentPattern($patternId,[ref]$pattern)){throw 'Control does not expose requested UI Automation pattern'}
      switch([string]$a.action){
        'invoke' {$pattern.Invoke()}
        'toggle' {$pattern.Toggle()}
        'set_value' {if($pattern.Current.IsReadOnly){throw 'Control is read-only'};$pattern.SetValue([string]$a.value)}
      }
      Out @{ok=$true;pid=$proc.Id;automationId=$a.automationId;action=$a.action;actualState="Executed $($a.action) on automationId $($a.automationId)"}
   }

   default {throw "Unknown or blocked tool '$name'"}
  }
}catch{ @{error=$_.Exception.Message;actualState='Execution aborted due to error'}|ConvertTo-Json -Compress;exit 1}
, ''
    for ($i = 0; $i -lt 4; $i++) {
      $before = $q
      $q = $q -replace '^(?:(?:hey|hi|hello|okay|ok)\s+)?(?:jarvis|جاروس)\s*[,،:;-]?\s*', ''
      $q = $q -replace '^(?:(?:please|pls|kindly|plz)\s+)?(?:can|could|would|will)\s+you\s+(?:please\s+)?', ''
      $q = $q -replace '^(?:please|pls|kindly|plz)\s+', ''
      $q = $q -replace '^(?:open|launch|start|run|khol\s+do|kholo|chalao|chalu\s+karo|$(U '\u06A9\u06BE\u0648\u0644\u0648')|$(U '\u06A9\u06BE\u0648\u0644\s+\u062F\u0648'))\s+', ''
      $q = $q -replace '^(?:the|an|a|my)\s+', ''
      $q = $q -replace '\s+(?:please|pls|kindly|for me|now|thanks?)
    return [regex]::Unescape($esc)
  }

  function FindExecutable([string[]]$candidates) {
    foreach($c in $candidates){
      if([string]::IsNullOrWhiteSpace($c)){ continue }
      if(Test-Path -LiteralPath $c){ return $c }
      $cmd = Get-Command $c -ErrorAction SilentlyContinue | Select-Object -First 1
      if($cmd -and $cmd.Source){ return $cmd.Source }
      $leaf = [System.IO.Path]::GetFileName($c)
      foreach($regRoot in @('HKCU:\Software\Microsoft\Windows\CurrentVersion\App Paths','HKLM:\Software\Microsoft\Windows\CurrentVersion\App Paths')){
        $regKey = Join-Path $regRoot $leaf
        if(Test-Path -LiteralPath $regKey){
          try {
            $regVal = (Get-ItemProperty -LiteralPath $regKey -ErrorAction SilentlyContinue).'(default)'
            if($regVal -and (Test-Path -LiteralPath ([string]$regVal).Trim('"'))){
              return ([string]$regVal).Trim('"')
            }
          } catch {}
        }
      }
    }
    return $null
  }

  function FindRunningAppWindow([string[]]$procNames, [string[]]$titleKeywords) {
    $all = @(Get-Process -ErrorAction SilentlyContinue | Where-Object { $_.MainWindowHandle -ne 0 })
    foreach($pn in $procNames){
      if([string]::IsNullOrWhiteSpace($pn)){ continue }
      $hit = @($all | Where-Object { $_.ProcessName -ieq $pn -or $_.ProcessName -like ('*'+$pn+'*') })
      $titled = @($hit | Where-Object { $_.MainWindowTitle.Trim().Length -gt 0 })
      if($titled.Count -gt 0){ return $titled[0] }
      if($hit.Count -gt 0){ return $hit[0] }
    }
    foreach($tk in $titleKeywords){
      if([string]::IsNullOrWhiteSpace($tk)){ continue }
      $hit = @($all | Where-Object { $_.MainWindowTitle -like ('*'+$tk+'*') })
      if($hit.Count -gt 0){ return $hit[0] }
    }
    return $null
  }

  function TargetProcess($argsInput) {
    if($argsInput.pid){
      $p = Get-Process -Id ([int]$argsInput.pid) -ErrorAction SilentlyContinue
      if(-not $p){throw "Process with PID $($argsInput.pid) not found"}
      return $p
    }
    if(-not $argsInput.name){throw 'Provide app name or PID'}
    $search=([string]$argsInput.name).Trim()
    $lower=$search.ToLowerInvariant() -replace '^(?:the|my)\s+','' -replace '\s+(?:window|app|application)$',''
    $aliasMap = @{
      'vs code' = @('Code','Visual Studio Code');
      'vscode' = @('Code','Visual Studio Code');
      'vs cod' = @('Code','Visual Studio Code');
      'vscod' = @('Code','Visual Studio Code');
      'visual studio code' = @('Code','Visual Studio Code');
      'code' = @('Code','Visual Studio Code');
      'chrome' = @('chrome','Google Chrome');
      'google chrome' = @('chrome','Google Chrome');
      'edge' = @('msedge','Microsoft Edge');
      'microsoft edge' = @('msedge','Microsoft Edge');
      'calc' = @('CalculatorApp','Calculator');
      'calculator' = @('CalculatorApp','Calculator');
      'notepad' = @('Notepad','notepad');
      'terminal' = @('WindowsTerminal','Terminal','Windows PowerShell');
      'windows terminal' = @('WindowsTerminal','Terminal');
      'task manager' = @('Taskmgr','Task Manager');
      'paint' = @('mspaint','Paint');
      'settings' = @('SystemSettings','Settings')
    }
    $terms = @($search, $search.Replace(' ',''))
    if($aliasMap.ContainsKey($lower)){
      $terms = @($aliasMap[$lower]) + $terms
    }

    $visible = @(Get-Process -ErrorAction SilentlyContinue | Where-Object {$_.MainWindowHandle -ne 0})
    $found = @()
    foreach($t in $terms){
      if([string]::IsNullOrWhiteSpace($t)){ continue }
      $found = @($visible | Where-Object {$_.ProcessName -ieq $t -or $_.ProcessName -like ('*'+$t+'*') -or $_.MainWindowTitle -like ('*'+$t+'*')})
      if($found.Count -gt 0){ break }
    }
    if($found.Count -eq 0){
      $allProcs = @(Get-Process -ErrorAction SilentlyContinue)
      foreach($t in $terms){
        if([string]::IsNullOrWhiteSpace($t)){ continue }
        $found = @($allProcs | Where-Object {$_.ProcessName -ieq $t -or $_.ProcessName -like ('*'+$t+'*')})
        if($found.Count -gt 0){ break }
      }
    }
    if($found.Count -eq 0){throw "No running window or process found for '$search'"}
    $titled=@($found | Where-Object {$_.MainWindowTitle.Trim().Length -gt 0})
    if($titled.Count -gt 0){return $titled[0]}
    return $found[0]
  }

  function EditDistance([string]$left,[string]$right) {
    $previous=@(0..$right.Length)
    for($i=1;$i -le $left.Length;$i++){
      $current=New-Object int[] ($right.Length+1)
      $current[0]=$i
      for($j=1;$j -le $right.Length;$j++){
        $cost=if($left[$i-1] -eq $right[$j-1]){0}else{1}
        $current[$j]=[Math]::Min([Math]::Min($current[$j-1]+1,$previous[$j]+1),$previous[$j-1]+$cost)
      }
      $previous=$current
    }
    return $previous[$right.Length]
  }

  function WinApi {
   if(-not ('NativeWindows' -as [type])) {
    Add-Type -TypeDefinition @'
using System;
using System.Runtime.InteropServices;
public class NativeWindows {
 [DllImport("user32.dll")] public static extern bool ShowWindow(IntPtr h,int cmd);
 [DllImport("user32.dll")] public static extern bool IsZoomed(IntPtr h);
 [DllImport("user32.dll")] public static extern bool SetForegroundWindow(IntPtr h);
 [DllImport("user32.dll")] public static extern bool GetWindowRect(IntPtr h,out RECT r);
 [DllImport("user32.dll")] public static extern bool MoveWindow(IntPtr h,int x,int y,int w,int hgt,bool repaint);
 [DllImport("user32.dll")] public static extern IntPtr MonitorFromWindow(IntPtr hwnd,uint flags);
 [DllImport("user32.dll")] public static extern void keybd_event(byte key,byte scan,int flags,UIntPtr info);
 [DllImport("user32.dll")] public static extern bool SetWindowPos(IntPtr hWnd, IntPtr hWndInsertAfter, int X, int Y, int cx, int cy, uint uFlags);
 [DllImport("user32.dll")] public static extern uint GetWindowLong(IntPtr hWnd, int nIndex);
 [DllImport("user32.dll")] public static extern bool IsWindowVisible(IntPtr hWnd);
 [DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow();
 [StructLayout(LayoutKind.Sequential)] public struct RECT {public int left,top,right,bottom;}
}
'@
   }
  }

  switch($name){
   'list_installed_apps' {
     $apps=@(AppList)
     Out @{apps=$apps; count=$apps.Count; status='ok'; actualState='Enumerated installed Start Menu and UWP applications'}
   }

   'open_app' {
    $rawQ=([string]$a.name).Trim()
    $workspaceArg=if($a.workspace){([string]$a.workspace).Trim()}else{''}
    $verbPat = "^(?:open|launch|start|run|khol\s+do|kholo|chalao|chalu\s+karo|$(U '\u0916\u094B\u0932\u094B')|$(U '\u0916\u094B\u0932\u0947\u0902')|$(U '\u06A9\u06BE\u0648\u0644\u0648'))\s+"
    $q=$rawQ.ToLowerInvariant() -replace $verbPat,''
    $q=$q -replace '^(?:the|an|a)\s+',''
    $q=$q.Trim()

    WinApi

    # Structured known desktop app specs so process verification & executable discovery work across standard Windows installs
    $knownApps = @(
      @{
        keys=@('code','vscode','vs code','vs cod','vscod','vs-code','visual studio code','microsoft vs code','vs studio code','code editor','vs');
        display='Visual Studio Code';
        procNames=@('Code');
        titleKeys=@('Visual Studio Code');
        candidates=@(
          "$env:LOCALAPPDATA\Programs\Microsoft VS Code\Code.exe",
          "$env:ProgramFiles\Microsoft VS Code\Code.exe",
          "${env:ProgramFiles(x86)}\Microsoft VS Code\Code.exe",
          "$env:APPDATA\Microsoft\Windows\Start Menu\Programs\Visual Studio Code\Visual Studio Code.lnk",
          "$env:ProgramData\Microsoft\Windows\Start Menu\Programs\Visual Studio Code\Visual Studio Code.lnk",
          'Code.exe',
          'code.cmd'
        )
      },
      @{
        keys=@('chrome','google chrome',(U '\u06A9\u0631\u0648\u0645'),(U '\u06AF\u0648\u06AF\u0644\u0020\u06A9\u0631\u0648\u0645'),(U '\u0915\u094D\u0930\u094B\u092E'));
        display='Google Chrome';
        procNames=@('chrome');
        titleKeys=@('Google Chrome');
        candidates=@(
          "$env:ProgramFiles\Google\Chrome\Application\chrome.exe",
          "${env:ProgramFiles(x86)}\Google\Chrome\Application\chrome.exe",
          "$env:LOCALAPPDATA\Google\Chrome\Application\chrome.exe",
          'chrome.exe'
        )
      },
      @{
        keys=@('edge','microsoft edge','msedge');
        display='Microsoft Edge';
        procNames=@('msedge');
        titleKeys=@('Microsoft Edge');
        candidates=@(
          "$env:ProgramFiles\Microsoft\Edge\Application\msedge.exe",
          "${env:ProgramFiles(x86)}\Microsoft\Edge\Application\msedge.exe",
          "$env:LOCALAPPDATA\Microsoft\Edge\Application\msedge.exe",
          'msedge.exe'
        )
      },
      @{
        keys=@('calc','calculator','the calculator','hisaab','hisab',(U '\u062D\u0633\u0627\u0628'),(U '\u06A9\u06CC\u0644\u06A9\u0648\u0644\u06CC\u0679\u0631'),(U '\u0917\u0923\u0915'),(U '\u0915\u0948\u0932\u0915\u0941\u0932\u0947\u091F\u0930'));
        display='Calculator';
        procNames=@('CalculatorApp','calc');
        titleKeys=@('Calculator');
        candidates=@('calc.exe')
      },
      @{
        keys=@('notepad','note','khat','likho',(U '\u0646\u0648\u0679\u0020\u067E\u06CC\u0688'),(U '\u062A\u062D\u0631\u06CC\u0631'),(U '\u0928\u094B\u091F\u092A\u0948\u0921'));
        display='Notepad';
        procNames=@('Notepad','notepad');
        titleKeys=@('Notepad');
        candidates=@('notepad.exe')
      },
      @{
        keys=@('explorer','file explorer','files','dastavez','failein',(U '\u0641\u0627\u0626\u0644\u06CC\u06BA'),(U '\u0627\u06CC\u06A9\u0633\u067E\u0644\u0648\u0631\u0631'),(U '\u092B\u093C\u093E\u0907\u0932\u0947\u0902'));
        display='File Explorer';
        procNames=@(); # explorer.exe always runs as shell; launch a new window unless folder specified
        titleKeys=@('File Explorer');
        candidates=@('explorer.exe')
      },
      @{
        keys=@('task manager','taskmgr','kam',(U '\u0679\u0627\u0633\u06A9\u0020\u0645\u06CC\u0646\u06CC\u062C\u0631'),(U '\u091F\u093E\u0938\u094D\u0915\u0020\u092E\u0948\u0928\u0947\u091C\u0930'));
        display='Task Manager';
        procNames=@('Taskmgr');
        titleKeys=@('Task Manager');
        candidates=@('taskmgr.exe')
      },
      @{
        keys=@('cmd','command prompt',(U '\u06A9\u0645\u0627\u0646\u0688\u0020\u067E\u0631\u0627\u0645\u067E\u0679'));
        display='Command Prompt';
        procNames=@('cmd');
        titleKeys=@('Command Prompt');
        candidates=@('cmd.exe')
      },
      @{
        keys=@('terminal','windows terminal','wt',(U '\u0679\u0631\u0645\u06CC\u0646\u0644'),(U '\u091F\u0930\u094D\u092E\u093F\u0928\u0932'));
        display='Windows Terminal';
        procNames=@('WindowsTerminal');
        titleKeys=@('Windows PowerShell','Terminal','Command Prompt');
        candidates=@('wt.exe')
      },
      @{
        keys=@('powershell','pwsh');
        display='PowerShell';
        procNames=@('powershell','pwsh');
        titleKeys=@('PowerShell');
        candidates=@('powershell.exe')
      },
      @{
        keys=@('paint','drawing','mspaint',(U '\u067E\u06CC\u0646\u0679'),(U '\u092A\u0947\u0902\u091F'));
        display='Paint';
        procNames=@('mspaint');
        titleKeys=@('Paint');
        candidates=@('mspaint.exe')
      },
      @{
        keys=@('settings','setting','tanzimat',(U '\u0633\u06CC\u0679\u0646\u06AF\u0632'),(U '\u062A\u0646\u0638\u06CC\u0645\u0627\u062A'),(U '\u0938\u0947\u091F\u093F\u0902\u0917\u094D\u0938'));
        display='Windows Settings';
        procNames=@('SystemSettings');
        titleKeys=@('Settings');
        candidates=@('ms-settings:')
      },
      @{
        keys=@('control panel');
        display='Control Panel';
        procNames=@();
        titleKeys=@('Control Panel');
        candidates=@('control.exe')
      },
      @{
        keys=@('camera','tasveer',(U '\u06A9\u06CC\u0645\u0631\u06C1'),(U '\u0915\u0948\u092E\u0930\u093E'));
        display='Camera';
        procNames=@('WindowsCamera');
        titleKeys=@('Camera');
        candidates=@('microsoft.windows.camera:')
      }
    )

    $matchedSpec = $knownApps | Where-Object { $_.keys -contains $q } | Select-Object -First 1

    $targetLaunch = $null
    $targetName = $q
    $verifyProcs = @($q)
    $verifyTitles = @($q)

    if($matchedSpec){
      $targetName = [string]$matchedSpec.display
      $verifyProcs = @($matchedSpec.procNames)
      $verifyTitles = @($matchedSpec.titleKeys)

      # Focus already running instance instead of launching duplicates (unless workspace/folder was explicitly requested)
      if([string]::IsNullOrWhiteSpace($workspaceArg) -and ($verifyProcs.Count -gt 0 -or $verifyTitles.Count -gt 0)){
        $existing = FindRunningAppWindow $verifyProcs $verifyTitles
        if($existing){
          [NativeWindows]::ShowWindow($existing.MainWindowHandle, 9) | Out-Null
          [NativeWindows]::SetForegroundWindow($existing.MainWindowHandle) | Out-Null
          Out @{
            status='already_running';
            alreadyRunning=$true;
            verified=$true;
            app=$targetName;
            pid=$existing.Id;
            processName=$existing.ProcessName;
            windowTitle=$existing.MainWindowTitle;
            actualState="$targetName is already running. Brought it to the front ($($existing.MainWindowTitle)).";
            message="$targetName is already running. Bringing it forward."
          }
        }
      }

      foreach($cand in $matchedSpec.candidates){
        if($cand.EndsWith(':')){
          $targetLaunch = $cand
          break
        }
        $resolvedExe = FindExecutable @($cand)
        if($resolvedExe){
          $targetLaunch = $resolvedExe
          break
        }
      }
    }

    if(-not $targetLaunch){
      # Search Start Menu and UWP apps
      $apps=@(AppList)
      $ranked=@($apps | ForEach-Object {
        $label=[string]$_.name
        $lower=$label.ToLowerInvariant()
        $score=if($lower -eq $q){0}
               elseif($lower.StartsWith($q)){1}
               elseif($lower.Contains($q)){2}
               else{
                 $dist=EditDistance $lower $q
                 if($dist -le [Math]::Max(2, [Math]::Ceiling($q.Length * 0.3))){3 + $dist}else{100}
               }
        if($score -lt 100){@{name=$label;id=$_.id;type=$_.type;score=$score}}
      } | Sort-Object score,name)

      if($a.selection){
        $chosen=$ranked | Where-Object {$_.id -eq $a.selection} | Select-Object -First 1
      } elseif($ranked.Count -gt 0 -and $ranked[0].score -le 3){
        $chosen=$ranked[0]
      } elseif($ranked.Count -gt 1 -and $ranked[0].score -gt 3){
        Out @{
          status='ambiguous';
          verified=$false;
          choices=@($ranked | Select-Object -First 6);
          actualState="Multiple possible applications found matching '$rawQ'";
          message="Multiple apps matched '$rawQ'. Please specify which one."
        }
      } else {
        Out @{
          status='not_found';
          verified=$false;
          query=$rawQ;
          actualState="No application matching '$rawQ' was found in Start Menu or UWP index";
          message="Could not find an application matching '$rawQ'. Check the name or installed programs."
        }
      }

      if(-not $chosen){
        Out @{
          status='not_found';
          verified=$false;
          query=$rawQ;
          actualState="No application matching '$rawQ' was found in Start Menu or UWP index";
          message="Could not find an application matching '$rawQ'."
        }
      }

      $targetName = [string]$chosen.name
      $verifyProcs = @($verifyProcs + $targetName)
      $verifyTitles = @($verifyTitles + $targetName)

      # Check if matched app is already running
      if([string]::IsNullOrWhiteSpace($workspaceArg)){
        $existingMatched = FindRunningAppWindow $verifyProcs $verifyTitles
        if($existingMatched){
          [NativeWindows]::ShowWindow($existingMatched.MainWindowHandle, 9) | Out-Null
          [NativeWindows]::SetForegroundWindow($existingMatched.MainWindowHandle) | Out-Null
          Out @{
            status='already_running';
            alreadyRunning=$true;
            verified=$true;
            app=$targetName;
            pid=$existingMatched.Id;
            processName=$existingMatched.ProcessName;
            windowTitle=$existingMatched.MainWindowTitle;
            actualState="$targetName is already running. Brought it to the front ($($existingMatched.MainWindowTitle)).";
            message="$targetName is already running. Bringing it forward."
          }
        }
      }

      $id = [string]$chosen.id
      if($id.EndsWith('.lnk')){
        $targetLaunch = $id
      } else {
        $targetLaunch = "shell:AppsFolder\$id"
      }
    }

    # Execute Launch (with safe quoting for paths containing spaces)
    try {
      if($targetLaunch.StartsWith('shell:AppsFolder\')){
        Start-Process -FilePath 'explorer.exe' -ArgumentList @($targetLaunch)
      } elseif(-not [string]::IsNullOrWhiteSpace($workspaceArg)){
        $resolvedWs = $workspaceArg.Trim('"')
        $safeWs = "`"$resolvedWs`""
        if($targetLaunch -like '*.cmd' -or $targetLaunch -like '*.bat'){
          Start-Process -FilePath 'cmd.exe' -ArgumentList @('/c', "`"$targetLaunch`" $safeWs") -WindowStyle Hidden
        } else {
          Start-Process -FilePath $targetLaunch -ArgumentList @($safeWs)
        }
      } else {
        if($targetLaunch -like '*.cmd' -or $targetLaunch -like '*.bat'){
          Start-Process -FilePath 'cmd.exe' -ArgumentList @('/c', "`"$targetLaunch`"") -WindowStyle Hidden
        } else {
          Start-Process -FilePath $targetLaunch
        }
      }
    } catch [System.UnauthorizedAccessException] {
      Out @{
        status='permission_denied';
        verified=$false;
        error=$_.Exception.Message;
        actualState="Permission denied when launching '$targetLaunch'";
        message="Permission denied starting ${targetName}: $($_.Exception.Message)"
      }
    } catch [System.ComponentModel.Win32Exception] {
      $errCode = $_.Exception.NativeErrorCode
      $errStatus = if($errCode -eq 5){'permission_denied'}elseif($errCode -eq 2 -or $errCode -eq 3){'not_installed'}else{'launch_failed'}
      Out @{
        status=$errStatus;
        verified=$false;
        error=$_.Exception.Message;
        actualState="Win32 launch error ($errStatus) for '$targetLaunch'";
        message="Failed to start ${targetName} ($errStatus): $($_.Exception.Message)"
      }
    } catch {
      Out @{
        status='launch_failed';
        verified=$false;
        error=$_.Exception.Message;
        actualState="Failed to spawn '$targetLaunch'";
        message="Failed to start ${targetName}: $($_.Exception.Message)"
      }
    }

    # Post-Verification Loop: Verify that the real target process/window initialized (including Electron handoff)
    $verified = $false
    $procInfo = $null
    for($i=0;$i -lt 28;$i++){
      Start-Sleep -Milliseconds 150
      $proc = FindRunningAppWindow $verifyProcs $verifyTitles
      if(-not $proc){
        try { $proc = TargetProcess @{name=$targetName} } catch {}
      }
      if($proc -and $proc.MainWindowHandle -ne 0){
        [NativeWindows]::ShowWindow($proc.MainWindowHandle, 9) | Out-Null
        [NativeWindows]::SetForegroundWindow($proc.MainWindowHandle) | Out-Null
        $verified = $true
        $procInfo = @{pid=$proc.Id; processName=$proc.ProcessName; windowTitle=$proc.MainWindowTitle}
        break
      }
    }

    # Secondary check: did process launch without a MainWindowHandle yet?
    if(-not $verified){
      foreach($pn in $verifyProcs){
        if([string]::IsNullOrWhiteSpace($pn)){ continue }
        $bgProc = Get-Process -ErrorAction SilentlyContinue | Where-Object { $_.ProcessName -ieq $pn -or $_.ProcessName -like ('*'+$pn+'*') } | Select-Object -First 1
        if($bgProc){
          $verified = $true
          $procInfo = @{pid=$bgProc.Id; processName=$bgProc.ProcessName; windowTitle=$bgProc.MainWindowTitle}
          break
        }
      }
    }

    Out @{
      status='opened';
      verified=$verified;
      alreadyRunning=$false;
      app=$targetName;
      pid=if($procInfo){$procInfo.pid}else{$null};
      processName=if($procInfo){$procInfo.processName}else{$null};
      windowTitle=if($procInfo){$procInfo.windowTitle}else{''};
      actualState=if($verified -and $procInfo.windowTitle){"Process $($procInfo.processName) (PID $($procInfo.pid)) active ($($procInfo.windowTitle))"}elseif($verified){"Process $($procInfo.processName) (PID $($procInfo.pid)) running"}else{'Process launched cleanly; window still initializing'};
      message=if($workspaceArg){"Opened $targetName with workspace $workspaceArg."}else{"Opened $targetName."}
    }
   }

   'list_running_apps' {
     $procs=@(Get-Process | Where-Object {$_.MainWindowHandle -ne 0} | Select-Object ProcessName,Id,MainWindowTitle)
     Out @{apps=$procs;count=$procs.Count;actualState="Enumerated $($procs.Count) visible desktop windows"}
   }

   'close_app' {
     $p=TargetProcess $a
     $pidNum=$p.Id
     $nameStr=$p.ProcessName
     $closed=$p.CloseMainWindow()
     if(-not $closed){try{$p.Kill();$closed=$true}catch{}}
     Start-Sleep -Milliseconds 250
     $stillRunning=(Get-Process -Id $pidNum -ErrorAction SilentlyContinue) -ne $null
     Out @{
       requested=$closed;
       closed=(-not $stillRunning);
       pid=$pidNum;
       processName=$nameStr;
       actualState=if(-not $stillRunning){"Process $nameStr (PID $pidNum) terminated"}else{"Process $nameStr still running"}
     }
   }

   'focus_app' {
     $p=TargetProcess $a
     WinApi
     $hwnd=$p.MainWindowHandle
     [NativeWindows]::ShowWindow($hwnd,9)|Out-Null
     $ok=[NativeWindows]::SetForegroundWindow($hwnd)
     $fg=[NativeWindows]::GetForegroundWindow()
     Out @{
       focused=($fg -eq $hwnd -or $ok);
       processName=$p.ProcessName;
       pid=$p.Id;
       title=$p.MainWindowTitle;
       actualState="Window $($p.MainWindowTitle) brought to foreground"
     }
   }

   'open_settings' {
     $p=if($a.page){[string]$a.page}else{''}
     $uri=if($p -and $p -notmatch '^ms-settings:'){'ms-settings:'+$p}elseif($p){$p}else{'ms-settings:'}
     Start-Process -FilePath $uri
     Out @{status='opened';settingsPage=$uri;actualState="Dispatched Windows settings protocol $uri"}
   }

   'window_control' {
     Add-Type -AssemblyName System.Windows.Forms -ErrorAction SilentlyContinue
     WinApi

     # Global shell window commands that do not target a specific process
     if($a.action -eq 'minimize_all'){
       $shell=New-Object -ComObject Shell.Application
       $shell.MinimizeAll()
       Out @{ok=$true;action='minimize_all';actualState='All desktop windows minimized to taskbar';message='Minimized all windows.'}
     }
     if($a.action -eq 'restore_all'){
       $shell=New-Object -ComObject Shell.Application
       $shell.UndoMinimizeALL()
       Out @{ok=$true;action='restore_all';actualState='All minimized windows restored';message='Restored all windows.'}
     }

     # Target specific window
     $p = $null
     try {
       $p = TargetProcess $a
     } catch {
       Out @{
         status='not_found';
         verified=$false;
         error=$_.Exception.Message;
         actualState="Window matching '$($a.name)' not found";
         message="Could not find an open window for '$($a.name)'."
       }
     }
     if($p.MainWindowHandle -eq 0){
       Out @{
         status='no_window';
         verified=$false;
         actualState="Process '$($p.ProcessName)' has no visible top-level window";
         message="Process '$($p.ProcessName)' is running in the background without a visible window."
       }
     }
     $hwnd=$p.MainWindowHandle

     switch($a.action){
      'minimize' {
        $ok=[NativeWindows]::ShowWindow($hwnd,6)
        Out @{ok=[bool]$ok;action='minimize';pid=$p.Id;processName=$p.ProcessName;actualState='Window minimized'}
      }
      'maximize' {
        [NativeWindows]::ShowWindow($hwnd,3)|Out-Null
        [NativeWindows]::SetForegroundWindow($hwnd)|Out-Null
        Start-Sleep -Milliseconds 100
        $isMax=[NativeWindows]::IsZoomed($hwnd)
        Out @{ok=$true;verified=$isMax;action='maximize';pid=$p.Id;processName=$p.ProcessName;windowTitle=$p.MainWindowTitle;actualState="Maximized $($p.ProcessName) ($($p.MainWindowTitle))"}
      }
      'restore' {
        [NativeWindows]::ShowWindow($hwnd,9)|Out-Null
        $ok=[NativeWindows]::SetForegroundWindow($hwnd)
        Out @{ok=[bool]$ok;action='restore';pid=$p.Id;processName=$p.ProcessName;actualState='Window restored'}
      }
      'close' {
        $ok=$p.CloseMainWindow()
        Start-Sleep -Milliseconds 200
        $stillAlive=(Get-Process -Id $p.Id -ErrorAction SilentlyContinue) -ne $null
        Out @{ok=[bool]$ok;action='close';pid=$p.Id;processName=$p.ProcessName;actualState=if(-not $stillAlive){'Window closed'}else{'Close signal dispatched'}}
      }
      'focus' {
        [NativeWindows]::ShowWindow($hwnd,9)|Out-Null
        $ok=[NativeWindows]::SetForegroundWindow($hwnd)
        $fg=[NativeWindows]::GetForegroundWindow()
        Out @{ok=[bool]$ok;action='focus';focused=($fg -eq $hwnd -or $ok);pid=$p.Id;processName=$p.ProcessName;windowTitle=$p.MainWindowTitle;actualState="Window $($p.MainWindowTitle) foregrounded"}
      }
      'left' {
        # Snap Left 50%
        $rect=[NativeWindows+RECT]::new()
        [NativeWindows]::GetWindowRect($hwnd,[ref]$rect)|Out-Null
        $screen=[System.Windows.Forms.Screen]::FromHandle($hwnd).WorkingArea
        $w=[int]($screen.Width / 2)
        [NativeWindows]::ShowWindow($hwnd, 9)|Out-Null # Restore before move
        $ok=[NativeWindows]::MoveWindow($hwnd, $screen.Left, $screen.Top, $w, $screen.Height, $true)
        [NativeWindows]::SetForegroundWindow($hwnd)|Out-Null
        Out @{ok=[bool]$ok;action='left';pid=$p.Id;processName=$p.ProcessName;actualState="Snapped to left 50% ($($screen.Left), $($screen.Top), $w x $($screen.Height))"}
      }
      'right' {
        # Snap Right 50%
        $rect=[NativeWindows+RECT]::new()
        [NativeWindows]::GetWindowRect($hwnd,[ref]$rect)|Out-Null
        $screen=[System.Windows.Forms.Screen]::FromHandle($hwnd).WorkingArea
        $w=[int]($screen.Width / 2)
        $x=$screen.Left + $w
        [NativeWindows]::ShowWindow($hwnd, 9)|Out-Null
        $ok=[NativeWindows]::MoveWindow($hwnd, $x, $screen.Top, $w, $screen.Height, $true)
        [NativeWindows]::SetForegroundWindow($hwnd)|Out-Null
        Out @{ok=[bool]$ok;action='right';pid=$p.Id;processName=$p.ProcessName;actualState="Snapped to right 50% ($x, $($screen.Top), $w x $($screen.Height))"}
      }
      'always_on_top' {
        # Check current topmost style: WS_EX_TOPMOST = 0x00000008
        $currentStyle=[NativeWindows]::GetWindowLong($hwnd, -20)
        $isTopmost=($currentStyle -band 0x00000008) -ne 0
        $setTop=if($a.alwaysOnTop -ne $null){[bool]$a.alwaysOnTop}else{-not $isTopmost}
        $insertAfter=if($setTop){[IntPtr](-1)}else{[IntPtr](-2)} # HWND_TOPMOST (-1) / HWND_NOTOPMOST (-2)
        $ok=[NativeWindows]::SetWindowPos($hwnd, $insertAfter, 0, 0, 0, 0, 3) # SWP_NOMOVE | SWP_NOSIZE
        $afterStyle=[NativeWindows]::GetWindowLong($hwnd, -20)
        $verifiedTop=($afterStyle -band 0x00000008) -ne 0
        Out @{ok=[bool]$ok;action='always_on_top';alwaysOnTop=$verifiedTop;pid=$p.Id;processName=$p.ProcessName;actualState=if($verifiedTop){"Window pinned always-on-top"}else{"Window unpinned from always-on-top"}}
      }
      'monitor_next' {
        $screens=[System.Windows.Forms.Screen]::AllScreens
        if($screens.Count -lt 2){
          Out @{ok=$false;action='monitor_next';actualState='Only one monitor detected on this system'}
        }
        $current=[System.Windows.Forms.Screen]::FromHandle($hwnd)
        $curIdx=[Array]::FindIndex($screens,[Predicate[System.Windows.Forms.Screen]]{param($s) $s.DeviceName -eq $current.DeviceName})
        $nextIdx=($curIdx + 1) % $screens.Count
        $targetArea=$screens[$nextIdx].WorkingArea
        $rect=[NativeWindows+RECT]::new()
        [NativeWindows]::GetWindowRect($hwnd,[ref]$rect)|Out-Null
        [NativeWindows]::ShowWindow($hwnd, 9)|Out-Null
        $w=[Math]::Min(($rect.right - $rect.left), $targetArea.Width)
        $h=[Math]::Min(($rect.bottom - $rect.top), $targetArea.Height)
        $ok=[NativeWindows]::MoveWindow($hwnd, $targetArea.Left, $targetArea.Top, $w, $h, $true)
        [NativeWindows]::SetForegroundWindow($hwnd)|Out-Null
        $newMon=[System.Windows.Forms.Screen]::FromHandle($hwnd)
        Out @{ok=[bool]$ok;action='monitor_next';targetMonitor=$nextIdx;deviceName=$newMon.DeviceName;pid=$p.Id;processName=$p.ProcessName;actualState="Moved to monitor $nextIdx ($($newMon.DeviceName))"}
      }
      'move_to_monitor' {
        $screens=[System.Windows.Forms.Screen]::AllScreens
        if($screens.Count -lt 2){
          Out @{ok=$false;action='move_to_monitor';actualState='Only one monitor detected on this system'}
        }
        $targetIdx=if($a.monitorIndex -ne $null){[int]$a.monitorIndex % $screens.Count}else{0}
        $targetArea=$screens[$targetIdx].WorkingArea
        $rect=[NativeWindows+RECT]::new()
        [NativeWindows]::GetWindowRect($hwnd,[ref]$rect)|Out-Null
        [NativeWindows]::ShowWindow($hwnd, 9)|Out-Null
        $w=[Math]::Min(($rect.right - $rect.left), $targetArea.Width)
        $h=[Math]::Min(($rect.bottom - $rect.top), $targetArea.Height)
        $ok=[NativeWindows]::MoveWindow($hwnd, $targetArea.Left, $targetArea.Top, $w, $h, $true)
        [NativeWindows]::SetForegroundWindow($hwnd)|Out-Null
        $newMon=[System.Windows.Forms.Screen]::FromHandle($hwnd)
        Out @{ok=[bool]$ok;action='move_to_monitor';targetMonitor=$targetIdx;deviceName=$newMon.DeviceName;pid=$p.Id;processName=$p.ProcessName;actualState="Moved to monitor $targetIdx ($($newMon.DeviceName))"}
      }
      default {throw "Unknown window_control action '$($a.action)'"}
     }
   }

   'media_control' {
     WinApi
     $act=([string]$a.action).ToLowerInvariant()
     # 179: VK_MEDIA_PLAY_PAUSE, 176: VK_MEDIA_NEXT_TRACK, 177: VK_MEDIA_PREV_TRACK, 178: VK_MEDIA_STOP
     $vk=switch($act){
       'play_pause' {179}
       'play' {179}
       'pause' {179}
       'next' {176}
       'next_track' {176}
       'previous' {177}
       'prev_track' {177}
       'stop' {178}
       default {179}
     }
     [NativeWindows]::keybd_event([byte]$vk, 0, 0, [UIntPtr]::Zero)
     Start-Sleep -Milliseconds 35
     [NativeWindows]::keybd_event([byte]$vk, 0, 2, [UIntPtr]::Zero)
     Out @{ok=$true;action=$act;keyCode=$vk;actualState="Dispatched media key $act to Windows audio subsystem"}
   }

   'system_volume' {
      WinApi
      $key=if($a.action -eq 'up'){175}elseif($a.action -eq 'down'){174}else{173}
      [NativeWindows]::keybd_event([byte]$key,0,0,[UIntPtr]::Zero)
      Start-Sleep -Milliseconds 35
      [NativeWindows]::keybd_event([byte]$key,0,2,[UIntPtr]::Zero)
      Out @{requested=$a.action;actualState="Adjusted system volume ($($a.action))"}
   }

   'mic_mute' {
      # Mute microphone via CoreAudio endpoint volume or Win+Alt+K shortcut
      WinApi
      try {
        Add-Type -TypeDefinition @'
using System;
using System.Runtime.InteropServices;
[ComImport]
[Guid("5CDF2C82-841E-4546-9722-0CF74078229A")]
[InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
interface IAudioEndpointVolume {
    int f(); int g(); int h(); int i();
    int SetMasterVolumeLevel(float fLevelDB, ref Guid pguidEventContext);
    int SetMasterVolumeLevelScalar(float fLevel, ref Guid pguidEventContext);
    int GetMasterVolumeLevel(out float pfLevelDB);
    int GetMasterVolumeLevelScalar(out float pfLevel);
    int SetMute([MarshalAs(UnmanagedType.Bool)] bool bMute, ref Guid pguidEventContext);
    int GetMute(out bool pbMute);
}
[ComImport]
[Guid("D666063F-1587-4E43-81F1-B948E807363F")]
[InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
interface IMMDevice {
    int Activate(ref Guid id, int clsCtx, int activationParams, [MarshalAs(UnmanagedType.IUnknown)] out object interfacePointer);
}
[ComImport]
[Guid("A95664D2-9614-4F35-A746-DE8DB63617E6")]
[InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
interface IMMDeviceEnumerator {
    int GetDefaultAudioEndpoint(int dataFlow, int role, out IMMDevice endpoint);
}
[ComImport]
[Guid("BCDE0395-E52F-467C-8E3D-C4579291692E")]
class MMDeviceEnumeratorComObject {}
public class MicHelper {
    public static bool SetMute(bool? targetMute) {
        var enumerator = (IMMDeviceEnumerator)(new MMDeviceEnumeratorComObject());
        IMMDevice dev;
        enumerator.GetDefaultAudioEndpoint(1, 1, out dev); // 1 = eCapture
        Guid IID_IAudioEndpointVolume = typeof(IAudioEndpointVolume).GUID;
        object epvObj;
        dev.Activate(ref IID_IAudioEndpointVolume, 23, 0, out epvObj);
        var epv = (IAudioEndpointVolume)epvObj;
        bool cur;
        epv.GetMute(out cur);
        bool n = targetMute.HasValue ? targetMute.Value : !cur;
        Guid ctx = Guid.Empty;
        epv.SetMute(n, ref ctx);
        return n;
    }
}
'@ -ErrorAction SilentlyContinue
        $target=if($a.mute -ne $null){[bool]$a.mute}else{$null}
        $isMuted=[MicHelper]::SetMute($target)
        Out @{ok=$true;muted=$isMuted;actualState=if($isMuted){'Microphone is MUTED'}else{'Microphone is ACTIVE/UNMUTED'}}
      } catch {
        # Fallback to Windows 11 Win+Alt+K shortcut
        [NativeWindows]::keybd_event(91,0,0,[UIntPtr]::Zero) # Win
        [NativeWindows]::keybd_event(18,0,0,[UIntPtr]::Zero) # Alt
        [NativeWindows]::keybd_event(75,0,0,[UIntPtr]::Zero) # K
        Start-Sleep -Milliseconds 30
        [NativeWindows]::keybd_event(75,0,2,[UIntPtr]::Zero)
        [NativeWindows]::keybd_event(18,0,2,[UIntPtr]::Zero)
        [NativeWindows]::keybd_event(91,0,2,[UIntPtr]::Zero)
        Out @{ok=$true;action='toggle';actualState='Dispatched microphone mute shortcut (Win+Alt+K)'}
      }
   }

   'lock_screen' {
     Start-Process -FilePath 'rundll32.exe' -ArgumentList @('user32.dll,LockWorkStation')
     Out @{ok=$true;requested=$true;actualState='Windows workstation session locked'}
   }

   'sleep_pc' {
     Start-Process -FilePath 'rundll32.exe' -ArgumentList @('powrprof.dll,SetSuspendState','0,1,0')
     Out @{ok=$true;requested=$true;actualState='System sleep (SetSuspendState) initiated'}
   }

   'shutdown_pc' {
     $secs=if($a.countdownSeconds){[Math]::Max(0,[int]$a.countdownSeconds)}else{30}
     $reason=if($a.reason){[string]$a.reason}else{'JARVIS Scheduled Shutdown'}
     Start-Process -FilePath 'shutdown.exe' -ArgumentList @('/s', "/t $secs", "/c `"$reason`"")
     Out @{
       ok=$true;
       action='shutdown';
       countdownSeconds=$secs;
       reason=$reason;
       actualState="System shutdown initiated with $secs second countdown (run abort_shutdown to cancel)"
     }
   }

   'restart_pc' {
     $secs=if($a.countdownSeconds){[Math]::Max(0,[int]$a.countdownSeconds)}else{30}
     $reason=if($a.reason){[string]$a.reason}else{'JARVIS Scheduled Restart'}
     Start-Process -FilePath 'shutdown.exe' -ArgumentList @('/r', "/t $secs", "/c `"$reason`"")
     Out @{
       ok=$true;
       action='restart';
       countdownSeconds=$secs;
       reason=$reason;
       actualState="System restart initiated with $secs second countdown (run abort_shutdown to cancel)"
     }
   }

   'abort_shutdown' {
     Start-Process -FilePath 'shutdown.exe' -ArgumentList @('/a')
     Out @{ok=$true;action='abort_shutdown';actualState='Pending system shutdown or restart cancelled successfully'}
   }

   'ui_click_button' {
     Add-Type -AssemblyName UIAutomationClient
     Add-Type -AssemblyName UIAutomationTypes
     $proc=TargetProcess $a
     if($proc.MainWindowHandle -eq 0){throw "Process $($proc.ProcessName) has no visible window"}
     $root=[System.Windows.Automation.AutomationElement]::FromHandle($proc.MainWindowHandle)
     if($null -eq $root){throw 'Window automation tree is inaccessible'}

     $buttonName=[string]$a.name
     # Search for Button with matching Name
     $nameCondition=New-Object System.Windows.Automation.PropertyCondition([System.Windows.Automation.AutomationElement]::NameProperty, $buttonName)
     $target=$root.FindFirst([System.Windows.Automation.TreeScope]::Descendants, $nameCondition)

     # Fallback: search case-insensitive substring
     if($null -eq $target){
       $allButtons=$root.FindAll([System.Windows.Automation.TreeScope]::Descendants, [System.Windows.Automation.Condition]::TrueCondition)
       foreach($el in $allButtons){
         if($el.Current.Name -like "*$buttonName*" -and ($el.Current.ControlType.ProgrammaticName -match 'Button|MenuItem|Hyperlink|ListItem')){
           $target=$el; break
         }
       }
     }

     if($null -eq $target){throw "Button or clickable element '$buttonName' not found in $($proc.ProcessName)"}

     $invPattern=$null
     if($target.TryGetCurrentPattern([System.Windows.Automation.InvokePattern]::Pattern, [ref]$invPattern)){
       $invPattern.Invoke()
       Out @{ok=$true;clicked=$true;buttonName=$buttonName;pid=$proc.Id;processName=$proc.ProcessName;actualState="Clicked button '$buttonName' via InvokePattern"}
     }
     $togPattern=$null
     if($target.TryGetCurrentPattern([System.Windows.Automation.TogglePattern]::Pattern, [ref]$togPattern)){
       $togPattern.Toggle()
       Out @{ok=$true;clicked=$true;buttonName=$buttonName;pid=$proc.Id;processName=$proc.ProcessName;actualState="Toggled control '$buttonName' via TogglePattern"}
     }
     throw "Control '$buttonName' exists but does not support Invoke or Toggle pattern"
   }

   'ui_type_text' {
     Add-Type -AssemblyName UIAutomationClient
     Add-Type -AssemblyName UIAutomationTypes
     Add-Type -AssemblyName System.Windows.Forms
     WinApi

     if($a.name -or $a.pid){
       $proc=TargetProcess $a
       if($proc.MainWindowHandle -ne 0){
         [NativeWindows]::ShowWindow($proc.MainWindowHandle, 9)|Out-Null
         [NativeWindows]::SetForegroundWindow($proc.MainWindowHandle)|Out-Null
         Start-Sleep -Milliseconds 150
       }
     }

     $text=[string]$a.text
     $focused=[System.Windows.Automation.AutomationElement]::FocusedElement
     $usedValuePattern=$false

     if($focused){
       $valPattern=$null
       if($focused.TryGetCurrentPattern([System.Windows.Automation.ValuePattern]::Pattern, [ref]$valPattern)){
         if(-not $valPattern.Current.IsReadOnly){
           $valPattern.SetValue($text)
           $usedValuePattern=$true
           Out @{ok=$true;typed=$true;method='ValuePattern';textLength=$text.Length;actualState="Entered $text.Length characters via ValuePattern"}
         }
       }
     }

     # Fallback: SendKeys
     [System.Windows.Forms.SendKeys]::SendWait($text)
     Out @{ok=$true;typed=$true;method='SendKeys';textLength=$text.Length;actualState="Dispatched $text.Length characters via SendKeys into focused element"}
   }

   'ui_read_window_text' {
     Add-Type -AssemblyName UIAutomationClient
     Add-Type -AssemblyName UIAutomationTypes
     $proc=TargetProcess $a
     if($proc.MainWindowHandle -eq 0){throw "Target process $($proc.ProcessName) has no visible window"}
     $root=[System.Windows.Automation.AutomationElement]::FromHandle($proc.MainWindowHandle)
     if($null -eq $root){throw 'Window automation tree is inaccessible'}

     $limit=if($a.limit){[int]$a.limit}else{100}
     $children=$root.FindAll([System.Windows.Automation.TreeScope]::Descendants, [System.Windows.Automation.Condition]::TrueCondition)
     $lines=@()
     foreach($c in $children){
       if($lines.Count -ge $limit){break}
       try{
         $n=[string]$c.Current.Name
         if($n.Trim().Length -gt 0 -and $lines -notcontains $n){
           $lines += $n.Trim()
         }
       }catch{}
     }
     $textBlock=$lines -join "`n"
     Out @{
       pid=$proc.Id;
       processName=$proc.ProcessName;
       windowTitle=$proc.MainWindowTitle;
       elementCount=$lines.Count;
       text=$textBlock;
       actualState="Extracted $($lines.Count) visible text elements from $($proc.MainWindowTitle)"
     }
   }

   'open_website' {
     Start-Process -FilePath ([string]$a.url)
     Out @{opened=$a.url;actualState="Opened URL $($a.url) in default browser"}
   }

   'youtube_search' {
     $u='https://www.youtube.com/results?search_query='+[uri]::EscapeDataString([string]$a.query)
     Start-Process $u
     Out @{opened=$u;query=$a.query;actualState="Opened YouTube search results for '$($a.query)'"}
   }

   'screen_brightness' {
     $m=Get-CimInstance -Namespace root/WMI -ClassName WmiMonitorBrightnessMethods -ErrorAction Stop|Select-Object -First 1
     if(-not $m){throw 'Brightness control not supported on this monitor'}
     $m|Invoke-CimMethod -MethodName WmiSetBrightness -Arguments @{Timeout=1;Brightness=[byte]$a.percent}|Out-Null
     Out @{brightness=$a.percent;actualState="Set internal display brightness to $($a.percent)%"}
   }

   'system_radio' {
     if($a.device -ne 'wifi'){
       $uri=if($a.device -eq 'bluetooth'){'ms-settings:bluetooth'}else{'ms-settings:network-airplanemode'}
       Start-Process -FilePath $uri
       Out @{status='manual_action_required';device=$a.device;requestedEnabled=$a.enabled;settingsOpened=$uri;actualState="Opened settings page $uri"}
     }
     $identity=[System.Security.Principal.WindowsIdentity]::GetCurrent()
     $principal=New-Object System.Security.Principal.WindowsPrincipal($identity)
     if(-not $principal.IsInRole([System.Security.Principal.WindowsBuiltInRole]::Administrator)){
       throw 'Wi-Fi adapter changes require Administrator rights. Jarvis will not elevate itself.'
     }
     $adapt=Get-NetAdapter -Physical|Where-Object {$_.InterfaceDescription -match 'Wi-Fi|Wireless|802.11'}|Select-Object -First 1
     if(-not $adapt){throw 'Wi-Fi adapter not found'}
     if($a.enabled){Enable-NetAdapter -Name $adapt.Name -Confirm:$false -ErrorAction Stop}else{Disable-NetAdapter -Name $adapt.Name -Confirm:$false -ErrorAction Stop}
     Out @{ok=$true;requiresAdmin=$true;actualState="Wi-Fi adapter $($adapt.Name) $(if($a.enabled){'enabled'}else{'disabled'})"}
   }

   'dark_mode' {
     $reg='HKCU:\Software\Microsoft\Windows\CurrentVersion\Themes\Personalize'
     Set-ItemProperty -Path $reg -Name AppsUseLightTheme -Value ([int](!$a.enabled))
     Set-ItemProperty -Path $reg -Name SystemUsesLightTheme -Value ([int](!$a.enabled))
     Out @{ok=$true;darkMode=[bool]$a.enabled;actualState=if($a.enabled){'Windows dark mode enabled'}else{'Windows light mode enabled'}}
   }

   'open_folder' {
     if(-not (Test-Path -LiteralPath ([string]$a.path) -PathType Container)){throw "Folder not found: $($a.path)"}
     Start-Process -FilePath 'explorer.exe' -ArgumentList @([string]$a.path)
     Out @{opened=$a.path;actualState="Opened Explorer in $($a.path)"}
   }

   'find_file' {
     $searchName = [string]$a.name
     $roots = if($a.root){
       if(-not(Test-Path -LiteralPath ([string]$a.root) -PathType Container)){throw "Search root missing: $($a.root)"}
       @([string]$a.root)
     } else {
       @(
         "$env:USERPROFILE\Downloads",
         "$env:USERPROFILE\Desktop",
         [Environment]::GetFolderPath('MyDocuments'),
         "$env:USERPROFILE\Projects",
         "$env:USERPROFILE\source"
       ) | Where-Object { $_ -and (Test-Path -LiteralPath $_ -PathType Container) }
     }
     $fileItems = New-Object 'System.Collections.Generic.List[string]'
     $dirItems = New-Object 'System.Collections.Generic.List[string]'
     foreach($r in $roots){
       if($dirItems.Count -lt 15){
         Get-ChildItem -LiteralPath $r -Directory -Depth 3 -ErrorAction SilentlyContinue |
           Where-Object { $_.Name -like ('*'+$searchName+'*') -and $_.FullName -notmatch '\\(?:node_modules|\.git|\.next|dist)\\' } |
           Select-Object -First 15 |
           ForEach-Object { if(-not $dirItems.Contains($_.FullName)){ [void]$dirItems.Add($_.FullName) } }
       }
       if($fileItems.Count -lt 30){
         Get-ChildItem -LiteralPath $r -File -Depth 4 -ErrorAction SilentlyContinue |
           Where-Object { $_.Name -like ('*'+$searchName+'*') -and $_.FullName -notmatch '\\(?:node_modules|\.git|\.next|dist)\\' } |
           Select-Object -First 30 |
           ForEach-Object { if(-not $fileItems.Contains($_.FullName)){ [void]$fileItems.Add($_.FullName) } }
       }
     }
     $allMatches = @($dirItems.ToArray() + $fileItems.ToArray())
     Out @{
       files=@($fileItems.ToArray());
       directories=@($dirItems.ToArray());
       matches=$allMatches;
       truncated=($fileItems.Count -ge 30 -or $dirItems.Count -ge 15);
       actualState="Found $($allMatches.Count) matching items ($($dirItems.Count) folders, $($fileItems.Count) files)"
     }
   }

   'open_file' {
     if(-not(Test-Path -LiteralPath ([string]$a.path) -PathType Leaf)){throw "File not found: $($a.path)"}
     Start-Process -FilePath ([string]$a.path)
     Out @{opened=$a.path;actualState="Launched file $($a.path)"}
   }

   'move_file' {
     if(-not(Test-Path -LiteralPath ([string]$a.source) -PathType Leaf)){throw "Source file missing: $($a.source)"}
     Move-Item -LiteralPath ([string]$a.source) -Destination ([string]$a.destination) -ErrorAction Stop
     $moved=(Test-Path -LiteralPath ([string]$a.destination) -PathType Leaf)
     Out @{moved=$moved;actualState="Moved $($a.source) to $($a.destination)"}
   }

   'delete_file' {
     Add-Type -AssemblyName Microsoft.VisualBasic
     [Microsoft.VisualBasic.FileIO.FileSystem]::DeleteFile([string]$a.path,'OnlyErrorDialogs','SendToRecycleBin')
     $gone=-not(Test-Path -LiteralPath ([string]$a.path))
     Out @{recycled=$gone;actualState="Moved $($a.path) to Windows Recycle Bin"}
   }

   'clipboard_read' {
     Add-Type -AssemblyName System.Windows.Forms
     $t=[System.Windows.Forms.Clipboard]::GetText()
     Out @{text=$t;length=$t.Length;actualState="Read $($t.Length) characters from clipboard"}
   }

   'clipboard_write' {
     Set-Clipboard -Value ([string]$a.text)
     Out @{written=$true;length=([string]$a.text).Length;actualState="Wrote $([string]$a.text).Length characters to clipboard"}
   }

   'screenshot' {
     Add-Type -AssemblyName System.Windows.Forms
     Add-Type -AssemblyName System.Drawing
     $rect=[System.Windows.Forms.SystemInformation]::VirtualScreen
     $bmp=New-Object System.Drawing.Bitmap($rect.Width,$rect.Height)
     $g=[System.Drawing.Graphics]::FromImage($bmp)
     $g.CopyFromScreen($rect.Left,$rect.Top,0,0,$bmp.Size)
     $file=Join-Path ([Environment]::GetFolderPath('MyPictures')) ('Jarvis-'+(Get-Date -Format 'yyyyMMdd-HHmmss')+'.png')
     $bmp.Save($file)
     $g.Dispose()
     $bmp.Dispose()
     Out @{path=$file;actualState="Saved screenshot to $file"}
   }

   'ui_inspect' {
      Add-Type -AssemblyName UIAutomationClient
      Add-Type -AssemblyName UIAutomationTypes
      $proc=TargetProcess $a
      if($proc.MainWindowHandle -eq 0){throw "Target process $($proc.ProcessName) has no accessible main window"}
      $root=[System.Windows.Automation.AutomationElement]::FromHandle($proc.MainWindowHandle)
      if($null -eq $root){throw 'Target window is inaccessible'}
      $limit=[Math]::Min(100,[Math]::Max(1,[int]$a.limit));if(-not $a.limit){$limit=60}
      $found=New-Object 'System.Collections.ArrayList'
      $queue=New-Object 'System.Collections.Queue'
      $queue.Enqueue(@{element=$root;depth=0})
      $scanned=0
      while($queue.Count -gt 0 -and $found.Count -lt $limit -and $scanned -lt 500){
        $next=$queue.Dequeue()
        $scanned++
        if($next.depth -ge 6){continue}
        try{$children=$next.element.FindAll([System.Windows.Automation.TreeScope]::Children,[System.Windows.Automation.Condition]::TrueCondition)}catch{continue}
        foreach($control in $children){
          if($found.Count -ge $limit){break}
          try{
            $cur=$control.Current
            $controlId=[string]$cur.AutomationId
            $display=[string]$cur.Name
            $ctype=[string]$cur.ControlType.ProgrammaticName
            if($controlId -or $display){
              [void]$found.Add(@{
                automationId=$controlId;
                name=$display.Substring(0,[Math]::Min(160,$display.Length));
                controlType=$ctype;
                enabled=[bool]$cur.IsEnabled
              })
            }
            if($next.depth -lt 5){$queue.Enqueue(@{element=$control;depth=$next.depth+1})}
          }catch{}
        }
      }
      Out @{
        pid=$proc.Id;
        processName=$proc.ProcessName;
        windowTitle=$proc.MainWindowTitle;
        controls=@($found.ToArray());
        truncated=($found.Count -ge $limit -or $queue.Count -gt 0);
        actualState="Inspected $($found.Count) controls in $($proc.MainWindowTitle)"
      }
   }

   'ui_automation' {
      Add-Type -AssemblyName UIAutomationClient
      Add-Type -AssemblyName UIAutomationTypes
      $proc=TargetProcess $a
      if($proc.MainWindowHandle -eq 0){throw "Target process $($proc.ProcessName) has no accessible main window"}
      $root=[System.Windows.Automation.AutomationElement]::FromHandle($proc.MainWindowHandle)
      if($null -eq $root){throw 'Target window is inaccessible'}
      $condition=New-Object System.Windows.Automation.PropertyCondition([System.Windows.Automation.AutomationElement]::AutomationIdProperty,[string]$a.automationId)
      $target=$root.FindFirst([System.Windows.Automation.TreeScope]::Descendants,$condition)
      if($null -eq $target){throw "AutomationId '$($a.automationId)' not found in selected window"}
      if($a.expectedName -and [string]$target.Current.Name -cne [string]$a.expectedName){throw 'Control name changed; inspect again before clicking'}
      $patternId=switch([string]$a.action){
        'invoke' {[System.Windows.Automation.InvokePattern]::Pattern}
        'toggle' {[System.Windows.Automation.TogglePattern]::Pattern}
        'set_value' {[System.Windows.Automation.ValuePattern]::Pattern}
      }
      $pattern=$null
      if(-not $target.TryGetCurrentPattern($patternId,[ref]$pattern)){throw 'Control does not expose requested UI Automation pattern'}
      switch([string]$a.action){
        'invoke' {$pattern.Invoke()}
        'toggle' {$pattern.Toggle()}
        'set_value' {if($pattern.Current.IsReadOnly){throw 'Control is read-only'};$pattern.SetValue([string]$a.value)}
      }
      Out @{ok=$true;pid=$proc.Id;automationId=$a.automationId;action=$a.action;actualState="Executed $($a.action) on automationId $($a.automationId)"}
   }

   default {throw "Unknown or blocked tool '$name'"}
  }
}catch{ @{error=$_.Exception.Message;actualState='Execution aborted due to error'}|ConvertTo-Json -Compress;exit 1}
, ''
      $q = $q -replace '\s+(?:desktop\s+app|application|app|program|software|window|ko|کو|ایپ)
    return [regex]::Unescape($esc)
  }

  function FindExecutable([string[]]$candidates) {
    foreach($c in $candidates){
      if([string]::IsNullOrWhiteSpace($c)){ continue }
      if(Test-Path -LiteralPath $c){ return $c }
      $cmd = Get-Command $c -ErrorAction SilentlyContinue | Select-Object -First 1
      if($cmd -and $cmd.Source){ return $cmd.Source }
      $leaf = [System.IO.Path]::GetFileName($c)
      foreach($regRoot in @('HKCU:\Software\Microsoft\Windows\CurrentVersion\App Paths','HKLM:\Software\Microsoft\Windows\CurrentVersion\App Paths')){
        $regKey = Join-Path $regRoot $leaf
        if(Test-Path -LiteralPath $regKey){
          try {
            $regVal = (Get-ItemProperty -LiteralPath $regKey -ErrorAction SilentlyContinue).'(default)'
            if($regVal -and (Test-Path -LiteralPath ([string]$regVal).Trim('"'))){
              return ([string]$regVal).Trim('"')
            }
          } catch {}
        }
      }
    }
    return $null
  }

  function FindRunningAppWindow([string[]]$procNames, [string[]]$titleKeywords) {
    $all = @(Get-Process -ErrorAction SilentlyContinue | Where-Object { $_.MainWindowHandle -ne 0 })
    foreach($pn in $procNames){
      if([string]::IsNullOrWhiteSpace($pn)){ continue }
      $hit = @($all | Where-Object { $_.ProcessName -ieq $pn -or $_.ProcessName -like ('*'+$pn+'*') })
      $titled = @($hit | Where-Object { $_.MainWindowTitle.Trim().Length -gt 0 })
      if($titled.Count -gt 0){ return $titled[0] }
      if($hit.Count -gt 0){ return $hit[0] }
    }
    foreach($tk in $titleKeywords){
      if([string]::IsNullOrWhiteSpace($tk)){ continue }
      $hit = @($all | Where-Object { $_.MainWindowTitle -like ('*'+$tk+'*') })
      if($hit.Count -gt 0){ return $hit[0] }
    }
    return $null
  }

  function TargetProcess($argsInput) {
    if($argsInput.pid){
      $p = Get-Process -Id ([int]$argsInput.pid) -ErrorAction SilentlyContinue
      if(-not $p){throw "Process with PID $($argsInput.pid) not found"}
      return $p
    }
    if(-not $argsInput.name){throw 'Provide app name or PID'}
    $search=([string]$argsInput.name).Trim()
    $lower=$search.ToLowerInvariant() -replace '^(?:the|my)\s+','' -replace '\s+(?:window|app|application)$',''
    $aliasMap = @{
      'vs code' = @('Code','Visual Studio Code');
      'vscode' = @('Code','Visual Studio Code');
      'vs cod' = @('Code','Visual Studio Code');
      'vscod' = @('Code','Visual Studio Code');
      'visual studio code' = @('Code','Visual Studio Code');
      'code' = @('Code','Visual Studio Code');
      'chrome' = @('chrome','Google Chrome');
      'google chrome' = @('chrome','Google Chrome');
      'edge' = @('msedge','Microsoft Edge');
      'microsoft edge' = @('msedge','Microsoft Edge');
      'calc' = @('CalculatorApp','Calculator');
      'calculator' = @('CalculatorApp','Calculator');
      'notepad' = @('Notepad','notepad');
      'terminal' = @('WindowsTerminal','Terminal','Windows PowerShell');
      'windows terminal' = @('WindowsTerminal','Terminal');
      'task manager' = @('Taskmgr','Task Manager');
      'paint' = @('mspaint','Paint');
      'settings' = @('SystemSettings','Settings')
    }
    $terms = @($search, $search.Replace(' ',''))
    if($aliasMap.ContainsKey($lower)){
      $terms = @($aliasMap[$lower]) + $terms
    }

    $visible = @(Get-Process -ErrorAction SilentlyContinue | Where-Object {$_.MainWindowHandle -ne 0})
    $found = @()
    foreach($t in $terms){
      if([string]::IsNullOrWhiteSpace($t)){ continue }
      $found = @($visible | Where-Object {$_.ProcessName -ieq $t -or $_.ProcessName -like ('*'+$t+'*') -or $_.MainWindowTitle -like ('*'+$t+'*')})
      if($found.Count -gt 0){ break }
    }
    if($found.Count -eq 0){
      $allProcs = @(Get-Process -ErrorAction SilentlyContinue)
      foreach($t in $terms){
        if([string]::IsNullOrWhiteSpace($t)){ continue }
        $found = @($allProcs | Where-Object {$_.ProcessName -ieq $t -or $_.ProcessName -like ('*'+$t+'*')})
        if($found.Count -gt 0){ break }
      }
    }
    if($found.Count -eq 0){throw "No running window or process found for '$search'"}
    $titled=@($found | Where-Object {$_.MainWindowTitle.Trim().Length -gt 0})
    if($titled.Count -gt 0){return $titled[0]}
    return $found[0]
  }

  function EditDistance([string]$left,[string]$right) {
    $previous=@(0..$right.Length)
    for($i=1;$i -le $left.Length;$i++){
      $current=New-Object int[] ($right.Length+1)
      $current[0]=$i
      for($j=1;$j -le $right.Length;$j++){
        $cost=if($left[$i-1] -eq $right[$j-1]){0}else{1}
        $current[$j]=[Math]::Min([Math]::Min($current[$j-1]+1,$previous[$j]+1),$previous[$j-1]+$cost)
      }
      $previous=$current
    }
    return $previous[$right.Length]
  }

  function WinApi {
   if(-not ('NativeWindows' -as [type])) {
    Add-Type -TypeDefinition @'
using System;
using System.Runtime.InteropServices;
public class NativeWindows {
 [DllImport("user32.dll")] public static extern bool ShowWindow(IntPtr h,int cmd);
 [DllImport("user32.dll")] public static extern bool IsZoomed(IntPtr h);
 [DllImport("user32.dll")] public static extern bool SetForegroundWindow(IntPtr h);
 [DllImport("user32.dll")] public static extern bool GetWindowRect(IntPtr h,out RECT r);
 [DllImport("user32.dll")] public static extern bool MoveWindow(IntPtr h,int x,int y,int w,int hgt,bool repaint);
 [DllImport("user32.dll")] public static extern IntPtr MonitorFromWindow(IntPtr hwnd,uint flags);
 [DllImport("user32.dll")] public static extern void keybd_event(byte key,byte scan,int flags,UIntPtr info);
 [DllImport("user32.dll")] public static extern bool SetWindowPos(IntPtr hWnd, IntPtr hWndInsertAfter, int X, int Y, int cx, int cy, uint uFlags);
 [DllImport("user32.dll")] public static extern uint GetWindowLong(IntPtr hWnd, int nIndex);
 [DllImport("user32.dll")] public static extern bool IsWindowVisible(IntPtr hWnd);
 [DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow();
 [StructLayout(LayoutKind.Sequential)] public struct RECT {public int left,top,right,bottom;}
}
'@
   }
  }

  switch($name){
   'list_installed_apps' {
     $apps=@(AppList)
     Out @{apps=$apps; count=$apps.Count; status='ok'; actualState='Enumerated installed Start Menu and UWP applications'}
   }

   'open_app' {
    $rawQ=([string]$a.name).Trim()
    $workspaceArg=if($a.workspace){([string]$a.workspace).Trim()}else{''}
    $verbPat = "^(?:open|launch|start|run|khol\s+do|kholo|chalao|chalu\s+karo|$(U '\u0916\u094B\u0932\u094B')|$(U '\u0916\u094B\u0932\u0947\u0902')|$(U '\u06A9\u06BE\u0648\u0644\u0648'))\s+"
    $q=$rawQ.ToLowerInvariant() -replace $verbPat,''
    $q=$q -replace '^(?:the|an|a)\s+',''
    $q=$q.Trim()

    WinApi

    # Structured known desktop app specs so process verification & executable discovery work across standard Windows installs
    $knownApps = @(
      @{
        keys=@('code','vscode','vs code','vs cod','vscod','vs-code','visual studio code','microsoft vs code','vs studio code','code editor','vs');
        display='Visual Studio Code';
        procNames=@('Code');
        titleKeys=@('Visual Studio Code');
        candidates=@(
          "$env:LOCALAPPDATA\Programs\Microsoft VS Code\Code.exe",
          "$env:ProgramFiles\Microsoft VS Code\Code.exe",
          "${env:ProgramFiles(x86)}\Microsoft VS Code\Code.exe",
          "$env:APPDATA\Microsoft\Windows\Start Menu\Programs\Visual Studio Code\Visual Studio Code.lnk",
          "$env:ProgramData\Microsoft\Windows\Start Menu\Programs\Visual Studio Code\Visual Studio Code.lnk",
          'Code.exe',
          'code.cmd'
        )
      },
      @{
        keys=@('chrome','google chrome',(U '\u06A9\u0631\u0648\u0645'),(U '\u06AF\u0648\u06AF\u0644\u0020\u06A9\u0631\u0648\u0645'),(U '\u0915\u094D\u0930\u094B\u092E'));
        display='Google Chrome';
        procNames=@('chrome');
        titleKeys=@('Google Chrome');
        candidates=@(
          "$env:ProgramFiles\Google\Chrome\Application\chrome.exe",
          "${env:ProgramFiles(x86)}\Google\Chrome\Application\chrome.exe",
          "$env:LOCALAPPDATA\Google\Chrome\Application\chrome.exe",
          'chrome.exe'
        )
      },
      @{
        keys=@('edge','microsoft edge','msedge');
        display='Microsoft Edge';
        procNames=@('msedge');
        titleKeys=@('Microsoft Edge');
        candidates=@(
          "$env:ProgramFiles\Microsoft\Edge\Application\msedge.exe",
          "${env:ProgramFiles(x86)}\Microsoft\Edge\Application\msedge.exe",
          "$env:LOCALAPPDATA\Microsoft\Edge\Application\msedge.exe",
          'msedge.exe'
        )
      },
      @{
        keys=@('calc','calculator','the calculator','hisaab','hisab',(U '\u062D\u0633\u0627\u0628'),(U '\u06A9\u06CC\u0644\u06A9\u0648\u0644\u06CC\u0679\u0631'),(U '\u0917\u0923\u0915'),(U '\u0915\u0948\u0932\u0915\u0941\u0932\u0947\u091F\u0930'));
        display='Calculator';
        procNames=@('CalculatorApp','calc');
        titleKeys=@('Calculator');
        candidates=@('calc.exe')
      },
      @{
        keys=@('notepad','note','khat','likho',(U '\u0646\u0648\u0679\u0020\u067E\u06CC\u0688'),(U '\u062A\u062D\u0631\u06CC\u0631'),(U '\u0928\u094B\u091F\u092A\u0948\u0921'));
        display='Notepad';
        procNames=@('Notepad','notepad');
        titleKeys=@('Notepad');
        candidates=@('notepad.exe')
      },
      @{
        keys=@('explorer','file explorer','files','dastavez','failein',(U '\u0641\u0627\u0626\u0644\u06CC\u06BA'),(U '\u0627\u06CC\u06A9\u0633\u067E\u0644\u0648\u0631\u0631'),(U '\u092B\u093C\u093E\u0907\u0932\u0947\u0902'));
        display='File Explorer';
        procNames=@(); # explorer.exe always runs as shell; launch a new window unless folder specified
        titleKeys=@('File Explorer');
        candidates=@('explorer.exe')
      },
      @{
        keys=@('task manager','taskmgr','kam',(U '\u0679\u0627\u0633\u06A9\u0020\u0645\u06CC\u0646\u06CC\u062C\u0631'),(U '\u091F\u093E\u0938\u094D\u0915\u0020\u092E\u0948\u0928\u0947\u091C\u0930'));
        display='Task Manager';
        procNames=@('Taskmgr');
        titleKeys=@('Task Manager');
        candidates=@('taskmgr.exe')
      },
      @{
        keys=@('cmd','command prompt',(U '\u06A9\u0645\u0627\u0646\u0688\u0020\u067E\u0631\u0627\u0645\u067E\u0679'));
        display='Command Prompt';
        procNames=@('cmd');
        titleKeys=@('Command Prompt');
        candidates=@('cmd.exe')
      },
      @{
        keys=@('terminal','windows terminal','wt',(U '\u0679\u0631\u0645\u06CC\u0646\u0644'),(U '\u091F\u0930\u094D\u092E\u093F\u0928\u0932'));
        display='Windows Terminal';
        procNames=@('WindowsTerminal');
        titleKeys=@('Windows PowerShell','Terminal','Command Prompt');
        candidates=@('wt.exe')
      },
      @{
        keys=@('powershell','pwsh');
        display='PowerShell';
        procNames=@('powershell','pwsh');
        titleKeys=@('PowerShell');
        candidates=@('powershell.exe')
      },
      @{
        keys=@('paint','drawing','mspaint',(U '\u067E\u06CC\u0646\u0679'),(U '\u092A\u0947\u0902\u091F'));
        display='Paint';
        procNames=@('mspaint');
        titleKeys=@('Paint');
        candidates=@('mspaint.exe')
      },
      @{
        keys=@('settings','setting','tanzimat',(U '\u0633\u06CC\u0679\u0646\u06AF\u0632'),(U '\u062A\u0646\u0638\u06CC\u0645\u0627\u062A'),(U '\u0938\u0947\u091F\u093F\u0902\u0917\u094D\u0938'));
        display='Windows Settings';
        procNames=@('SystemSettings');
        titleKeys=@('Settings');
        candidates=@('ms-settings:')
      },
      @{
        keys=@('control panel');
        display='Control Panel';
        procNames=@();
        titleKeys=@('Control Panel');
        candidates=@('control.exe')
      },
      @{
        keys=@('camera','tasveer',(U '\u06A9\u06CC\u0645\u0631\u06C1'),(U '\u0915\u0948\u092E\u0930\u093E'));
        display='Camera';
        procNames=@('WindowsCamera');
        titleKeys=@('Camera');
        candidates=@('microsoft.windows.camera:')
      }
    )

    $matchedSpec = $knownApps | Where-Object { $_.keys -contains $q } | Select-Object -First 1

    $targetLaunch = $null
    $targetName = $q
    $verifyProcs = @($q)
    $verifyTitles = @($q)

    if($matchedSpec){
      $targetName = [string]$matchedSpec.display
      $verifyProcs = @($matchedSpec.procNames)
      $verifyTitles = @($matchedSpec.titleKeys)

      # Focus already running instance instead of launching duplicates (unless workspace/folder was explicitly requested)
      if([string]::IsNullOrWhiteSpace($workspaceArg) -and ($verifyProcs.Count -gt 0 -or $verifyTitles.Count -gt 0)){
        $existing = FindRunningAppWindow $verifyProcs $verifyTitles
        if($existing){
          [NativeWindows]::ShowWindow($existing.MainWindowHandle, 9) | Out-Null
          [NativeWindows]::SetForegroundWindow($existing.MainWindowHandle) | Out-Null
          Out @{
            status='already_running';
            alreadyRunning=$true;
            verified=$true;
            app=$targetName;
            pid=$existing.Id;
            processName=$existing.ProcessName;
            windowTitle=$existing.MainWindowTitle;
            actualState="$targetName is already running. Brought it to the front ($($existing.MainWindowTitle)).";
            message="$targetName is already running. Bringing it forward."
          }
        }
      }

      foreach($cand in $matchedSpec.candidates){
        if($cand.EndsWith(':')){
          $targetLaunch = $cand
          break
        }
        $resolvedExe = FindExecutable @($cand)
        if($resolvedExe){
          $targetLaunch = $resolvedExe
          break
        }
      }
    }

    if(-not $targetLaunch){
      # Search Start Menu and UWP apps
      $apps=@(AppList)
      $ranked=@($apps | ForEach-Object {
        $label=[string]$_.name
        $lower=$label.ToLowerInvariant()
        $score=if($lower -eq $q){0}
               elseif($lower.StartsWith($q)){1}
               elseif($lower.Contains($q)){2}
               else{
                 $dist=EditDistance $lower $q
                 if($dist -le [Math]::Max(2, [Math]::Ceiling($q.Length * 0.3))){3 + $dist}else{100}
               }
        if($score -lt 100){@{name=$label;id=$_.id;type=$_.type;score=$score}}
      } | Sort-Object score,name)

      if($a.selection){
        $chosen=$ranked | Where-Object {$_.id -eq $a.selection} | Select-Object -First 1
      } elseif($ranked.Count -gt 0 -and $ranked[0].score -le 3){
        $chosen=$ranked[0]
      } elseif($ranked.Count -gt 1 -and $ranked[0].score -gt 3){
        Out @{
          status='ambiguous';
          verified=$false;
          choices=@($ranked | Select-Object -First 6);
          actualState="Multiple possible applications found matching '$rawQ'";
          message="Multiple apps matched '$rawQ'. Please specify which one."
        }
      } else {
        Out @{
          status='not_found';
          verified=$false;
          query=$rawQ;
          actualState="No application matching '$rawQ' was found in Start Menu or UWP index";
          message="Could not find an application matching '$rawQ'. Check the name or installed programs."
        }
      }

      if(-not $chosen){
        Out @{
          status='not_found';
          verified=$false;
          query=$rawQ;
          actualState="No application matching '$rawQ' was found in Start Menu or UWP index";
          message="Could not find an application matching '$rawQ'."
        }
      }

      $targetName = [string]$chosen.name
      $verifyProcs = @($verifyProcs + $targetName)
      $verifyTitles = @($verifyTitles + $targetName)

      # Check if matched app is already running
      if([string]::IsNullOrWhiteSpace($workspaceArg)){
        $existingMatched = FindRunningAppWindow $verifyProcs $verifyTitles
        if($existingMatched){
          [NativeWindows]::ShowWindow($existingMatched.MainWindowHandle, 9) | Out-Null
          [NativeWindows]::SetForegroundWindow($existingMatched.MainWindowHandle) | Out-Null
          Out @{
            status='already_running';
            alreadyRunning=$true;
            verified=$true;
            app=$targetName;
            pid=$existingMatched.Id;
            processName=$existingMatched.ProcessName;
            windowTitle=$existingMatched.MainWindowTitle;
            actualState="$targetName is already running. Brought it to the front ($($existingMatched.MainWindowTitle)).";
            message="$targetName is already running. Bringing it forward."
          }
        }
      }

      $id = [string]$chosen.id
      if($id.EndsWith('.lnk')){
        $targetLaunch = $id
      } else {
        $targetLaunch = "shell:AppsFolder\$id"
      }
    }

    # Execute Launch (with safe quoting for paths containing spaces)
    try {
      if($targetLaunch.StartsWith('shell:AppsFolder\')){
        Start-Process -FilePath 'explorer.exe' -ArgumentList @($targetLaunch)
      } elseif(-not [string]::IsNullOrWhiteSpace($workspaceArg)){
        $resolvedWs = $workspaceArg.Trim('"')
        $safeWs = "`"$resolvedWs`""
        if($targetLaunch -like '*.cmd' -or $targetLaunch -like '*.bat'){
          Start-Process -FilePath 'cmd.exe' -ArgumentList @('/c', "`"$targetLaunch`" $safeWs") -WindowStyle Hidden
        } else {
          Start-Process -FilePath $targetLaunch -ArgumentList @($safeWs)
        }
      } else {
        if($targetLaunch -like '*.cmd' -or $targetLaunch -like '*.bat'){
          Start-Process -FilePath 'cmd.exe' -ArgumentList @('/c', "`"$targetLaunch`"") -WindowStyle Hidden
        } else {
          Start-Process -FilePath $targetLaunch
        }
      }
    } catch [System.UnauthorizedAccessException] {
      Out @{
        status='permission_denied';
        verified=$false;
        error=$_.Exception.Message;
        actualState="Permission denied when launching '$targetLaunch'";
        message="Permission denied starting ${targetName}: $($_.Exception.Message)"
      }
    } catch [System.ComponentModel.Win32Exception] {
      $errCode = $_.Exception.NativeErrorCode
      $errStatus = if($errCode -eq 5){'permission_denied'}elseif($errCode -eq 2 -or $errCode -eq 3){'not_installed'}else{'launch_failed'}
      Out @{
        status=$errStatus;
        verified=$false;
        error=$_.Exception.Message;
        actualState="Win32 launch error ($errStatus) for '$targetLaunch'";
        message="Failed to start ${targetName} ($errStatus): $($_.Exception.Message)"
      }
    } catch {
      Out @{
        status='launch_failed';
        verified=$false;
        error=$_.Exception.Message;
        actualState="Failed to spawn '$targetLaunch'";
        message="Failed to start ${targetName}: $($_.Exception.Message)"
      }
    }

    # Post-Verification Loop: Verify that the real target process/window initialized (including Electron handoff)
    $verified = $false
    $procInfo = $null
    for($i=0;$i -lt 28;$i++){
      Start-Sleep -Milliseconds 150
      $proc = FindRunningAppWindow $verifyProcs $verifyTitles
      if(-not $proc){
        try { $proc = TargetProcess @{name=$targetName} } catch {}
      }
      if($proc -and $proc.MainWindowHandle -ne 0){
        [NativeWindows]::ShowWindow($proc.MainWindowHandle, 9) | Out-Null
        [NativeWindows]::SetForegroundWindow($proc.MainWindowHandle) | Out-Null
        $verified = $true
        $procInfo = @{pid=$proc.Id; processName=$proc.ProcessName; windowTitle=$proc.MainWindowTitle}
        break
      }
    }

    # Secondary check: did process launch without a MainWindowHandle yet?
    if(-not $verified){
      foreach($pn in $verifyProcs){
        if([string]::IsNullOrWhiteSpace($pn)){ continue }
        $bgProc = Get-Process -ErrorAction SilentlyContinue | Where-Object { $_.ProcessName -ieq $pn -or $_.ProcessName -like ('*'+$pn+'*') } | Select-Object -First 1
        if($bgProc){
          $verified = $true
          $procInfo = @{pid=$bgProc.Id; processName=$bgProc.ProcessName; windowTitle=$bgProc.MainWindowTitle}
          break
        }
      }
    }

    Out @{
      status='opened';
      verified=$verified;
      alreadyRunning=$false;
      app=$targetName;
      pid=if($procInfo){$procInfo.pid}else{$null};
      processName=if($procInfo){$procInfo.processName}else{$null};
      windowTitle=if($procInfo){$procInfo.windowTitle}else{''};
      actualState=if($verified -and $procInfo.windowTitle){"Process $($procInfo.processName) (PID $($procInfo.pid)) active ($($procInfo.windowTitle))"}elseif($verified){"Process $($procInfo.processName) (PID $($procInfo.pid)) running"}else{'Process launched cleanly; window still initializing'};
      message=if($workspaceArg){"Opened $targetName with workspace $workspaceArg."}else{"Opened $targetName."}
    }
   }

   'list_running_apps' {
     $procs=@(Get-Process | Where-Object {$_.MainWindowHandle -ne 0} | Select-Object ProcessName,Id,MainWindowTitle)
     Out @{apps=$procs;count=$procs.Count;actualState="Enumerated $($procs.Count) visible desktop windows"}
   }

   'close_app' {
     $p=TargetProcess $a
     $pidNum=$p.Id
     $nameStr=$p.ProcessName
     $closed=$p.CloseMainWindow()
     if(-not $closed){try{$p.Kill();$closed=$true}catch{}}
     Start-Sleep -Milliseconds 250
     $stillRunning=(Get-Process -Id $pidNum -ErrorAction SilentlyContinue) -ne $null
     Out @{
       requested=$closed;
       closed=(-not $stillRunning);
       pid=$pidNum;
       processName=$nameStr;
       actualState=if(-not $stillRunning){"Process $nameStr (PID $pidNum) terminated"}else{"Process $nameStr still running"}
     }
   }

   'focus_app' {
     $p=TargetProcess $a
     WinApi
     $hwnd=$p.MainWindowHandle
     [NativeWindows]::ShowWindow($hwnd,9)|Out-Null
     $ok=[NativeWindows]::SetForegroundWindow($hwnd)
     $fg=[NativeWindows]::GetForegroundWindow()
     Out @{
       focused=($fg -eq $hwnd -or $ok);
       processName=$p.ProcessName;
       pid=$p.Id;
       title=$p.MainWindowTitle;
       actualState="Window $($p.MainWindowTitle) brought to foreground"
     }
   }

   'open_settings' {
     $p=if($a.page){[string]$a.page}else{''}
     $uri=if($p -and $p -notmatch '^ms-settings:'){'ms-settings:'+$p}elseif($p){$p}else{'ms-settings:'}
     Start-Process -FilePath $uri
     Out @{status='opened';settingsPage=$uri;actualState="Dispatched Windows settings protocol $uri"}
   }

   'window_control' {
     Add-Type -AssemblyName System.Windows.Forms -ErrorAction SilentlyContinue
     WinApi

     # Global shell window commands that do not target a specific process
     if($a.action -eq 'minimize_all'){
       $shell=New-Object -ComObject Shell.Application
       $shell.MinimizeAll()
       Out @{ok=$true;action='minimize_all';actualState='All desktop windows minimized to taskbar';message='Minimized all windows.'}
     }
     if($a.action -eq 'restore_all'){
       $shell=New-Object -ComObject Shell.Application
       $shell.UndoMinimizeALL()
       Out @{ok=$true;action='restore_all';actualState='All minimized windows restored';message='Restored all windows.'}
     }

     # Target specific window
     $p = $null
     try {
       $p = TargetProcess $a
     } catch {
       Out @{
         status='not_found';
         verified=$false;
         error=$_.Exception.Message;
         actualState="Window matching '$($a.name)' not found";
         message="Could not find an open window for '$($a.name)'."
       }
     }
     if($p.MainWindowHandle -eq 0){
       Out @{
         status='no_window';
         verified=$false;
         actualState="Process '$($p.ProcessName)' has no visible top-level window";
         message="Process '$($p.ProcessName)' is running in the background without a visible window."
       }
     }
     $hwnd=$p.MainWindowHandle

     switch($a.action){
      'minimize' {
        $ok=[NativeWindows]::ShowWindow($hwnd,6)
        Out @{ok=[bool]$ok;action='minimize';pid=$p.Id;processName=$p.ProcessName;actualState='Window minimized'}
      }
      'maximize' {
        [NativeWindows]::ShowWindow($hwnd,3)|Out-Null
        [NativeWindows]::SetForegroundWindow($hwnd)|Out-Null
        Start-Sleep -Milliseconds 100
        $isMax=[NativeWindows]::IsZoomed($hwnd)
        Out @{ok=$true;verified=$isMax;action='maximize';pid=$p.Id;processName=$p.ProcessName;windowTitle=$p.MainWindowTitle;actualState="Maximized $($p.ProcessName) ($($p.MainWindowTitle))"}
      }
      'restore' {
        [NativeWindows]::ShowWindow($hwnd,9)|Out-Null
        $ok=[NativeWindows]::SetForegroundWindow($hwnd)
        Out @{ok=[bool]$ok;action='restore';pid=$p.Id;processName=$p.ProcessName;actualState='Window restored'}
      }
      'close' {
        $ok=$p.CloseMainWindow()
        Start-Sleep -Milliseconds 200
        $stillAlive=(Get-Process -Id $p.Id -ErrorAction SilentlyContinue) -ne $null
        Out @{ok=[bool]$ok;action='close';pid=$p.Id;processName=$p.ProcessName;actualState=if(-not $stillAlive){'Window closed'}else{'Close signal dispatched'}}
      }
      'focus' {
        [NativeWindows]::ShowWindow($hwnd,9)|Out-Null
        $ok=[NativeWindows]::SetForegroundWindow($hwnd)
        $fg=[NativeWindows]::GetForegroundWindow()
        Out @{ok=[bool]$ok;action='focus';focused=($fg -eq $hwnd -or $ok);pid=$p.Id;processName=$p.ProcessName;windowTitle=$p.MainWindowTitle;actualState="Window $($p.MainWindowTitle) foregrounded"}
      }
      'left' {
        # Snap Left 50%
        $rect=[NativeWindows+RECT]::new()
        [NativeWindows]::GetWindowRect($hwnd,[ref]$rect)|Out-Null
        $screen=[System.Windows.Forms.Screen]::FromHandle($hwnd).WorkingArea
        $w=[int]($screen.Width / 2)
        [NativeWindows]::ShowWindow($hwnd, 9)|Out-Null # Restore before move
        $ok=[NativeWindows]::MoveWindow($hwnd, $screen.Left, $screen.Top, $w, $screen.Height, $true)
        [NativeWindows]::SetForegroundWindow($hwnd)|Out-Null
        Out @{ok=[bool]$ok;action='left';pid=$p.Id;processName=$p.ProcessName;actualState="Snapped to left 50% ($($screen.Left), $($screen.Top), $w x $($screen.Height))"}
      }
      'right' {
        # Snap Right 50%
        $rect=[NativeWindows+RECT]::new()
        [NativeWindows]::GetWindowRect($hwnd,[ref]$rect)|Out-Null
        $screen=[System.Windows.Forms.Screen]::FromHandle($hwnd).WorkingArea
        $w=[int]($screen.Width / 2)
        $x=$screen.Left + $w
        [NativeWindows]::ShowWindow($hwnd, 9)|Out-Null
        $ok=[NativeWindows]::MoveWindow($hwnd, $x, $screen.Top, $w, $screen.Height, $true)
        [NativeWindows]::SetForegroundWindow($hwnd)|Out-Null
        Out @{ok=[bool]$ok;action='right';pid=$p.Id;processName=$p.ProcessName;actualState="Snapped to right 50% ($x, $($screen.Top), $w x $($screen.Height))"}
      }
      'always_on_top' {
        # Check current topmost style: WS_EX_TOPMOST = 0x00000008
        $currentStyle=[NativeWindows]::GetWindowLong($hwnd, -20)
        $isTopmost=($currentStyle -band 0x00000008) -ne 0
        $setTop=if($a.alwaysOnTop -ne $null){[bool]$a.alwaysOnTop}else{-not $isTopmost}
        $insertAfter=if($setTop){[IntPtr](-1)}else{[IntPtr](-2)} # HWND_TOPMOST (-1) / HWND_NOTOPMOST (-2)
        $ok=[NativeWindows]::SetWindowPos($hwnd, $insertAfter, 0, 0, 0, 0, 3) # SWP_NOMOVE | SWP_NOSIZE
        $afterStyle=[NativeWindows]::GetWindowLong($hwnd, -20)
        $verifiedTop=($afterStyle -band 0x00000008) -ne 0
        Out @{ok=[bool]$ok;action='always_on_top';alwaysOnTop=$verifiedTop;pid=$p.Id;processName=$p.ProcessName;actualState=if($verifiedTop){"Window pinned always-on-top"}else{"Window unpinned from always-on-top"}}
      }
      'monitor_next' {
        $screens=[System.Windows.Forms.Screen]::AllScreens
        if($screens.Count -lt 2){
          Out @{ok=$false;action='monitor_next';actualState='Only one monitor detected on this system'}
        }
        $current=[System.Windows.Forms.Screen]::FromHandle($hwnd)
        $curIdx=[Array]::FindIndex($screens,[Predicate[System.Windows.Forms.Screen]]{param($s) $s.DeviceName -eq $current.DeviceName})
        $nextIdx=($curIdx + 1) % $screens.Count
        $targetArea=$screens[$nextIdx].WorkingArea
        $rect=[NativeWindows+RECT]::new()
        [NativeWindows]::GetWindowRect($hwnd,[ref]$rect)|Out-Null
        [NativeWindows]::ShowWindow($hwnd, 9)|Out-Null
        $w=[Math]::Min(($rect.right - $rect.left), $targetArea.Width)
        $h=[Math]::Min(($rect.bottom - $rect.top), $targetArea.Height)
        $ok=[NativeWindows]::MoveWindow($hwnd, $targetArea.Left, $targetArea.Top, $w, $h, $true)
        [NativeWindows]::SetForegroundWindow($hwnd)|Out-Null
        $newMon=[System.Windows.Forms.Screen]::FromHandle($hwnd)
        Out @{ok=[bool]$ok;action='monitor_next';targetMonitor=$nextIdx;deviceName=$newMon.DeviceName;pid=$p.Id;processName=$p.ProcessName;actualState="Moved to monitor $nextIdx ($($newMon.DeviceName))"}
      }
      'move_to_monitor' {
        $screens=[System.Windows.Forms.Screen]::AllScreens
        if($screens.Count -lt 2){
          Out @{ok=$false;action='move_to_monitor';actualState='Only one monitor detected on this system'}
        }
        $targetIdx=if($a.monitorIndex -ne $null){[int]$a.monitorIndex % $screens.Count}else{0}
        $targetArea=$screens[$targetIdx].WorkingArea
        $rect=[NativeWindows+RECT]::new()
        [NativeWindows]::GetWindowRect($hwnd,[ref]$rect)|Out-Null
        [NativeWindows]::ShowWindow($hwnd, 9)|Out-Null
        $w=[Math]::Min(($rect.right - $rect.left), $targetArea.Width)
        $h=[Math]::Min(($rect.bottom - $rect.top), $targetArea.Height)
        $ok=[NativeWindows]::MoveWindow($hwnd, $targetArea.Left, $targetArea.Top, $w, $h, $true)
        [NativeWindows]::SetForegroundWindow($hwnd)|Out-Null
        $newMon=[System.Windows.Forms.Screen]::FromHandle($hwnd)
        Out @{ok=[bool]$ok;action='move_to_monitor';targetMonitor=$targetIdx;deviceName=$newMon.DeviceName;pid=$p.Id;processName=$p.ProcessName;actualState="Moved to monitor $targetIdx ($($newMon.DeviceName))"}
      }
      default {throw "Unknown window_control action '$($a.action)'"}
     }
   }

   'media_control' {
     WinApi
     $act=([string]$a.action).ToLowerInvariant()
     # 179: VK_MEDIA_PLAY_PAUSE, 176: VK_MEDIA_NEXT_TRACK, 177: VK_MEDIA_PREV_TRACK, 178: VK_MEDIA_STOP
     $vk=switch($act){
       'play_pause' {179}
       'play' {179}
       'pause' {179}
       'next' {176}
       'next_track' {176}
       'previous' {177}
       'prev_track' {177}
       'stop' {178}
       default {179}
     }
     [NativeWindows]::keybd_event([byte]$vk, 0, 0, [UIntPtr]::Zero)
     Start-Sleep -Milliseconds 35
     [NativeWindows]::keybd_event([byte]$vk, 0, 2, [UIntPtr]::Zero)
     Out @{ok=$true;action=$act;keyCode=$vk;actualState="Dispatched media key $act to Windows audio subsystem"}
   }

   'system_volume' {
      WinApi
      $key=if($a.action -eq 'up'){175}elseif($a.action -eq 'down'){174}else{173}
      [NativeWindows]::keybd_event([byte]$key,0,0,[UIntPtr]::Zero)
      Start-Sleep -Milliseconds 35
      [NativeWindows]::keybd_event([byte]$key,0,2,[UIntPtr]::Zero)
      Out @{requested=$a.action;actualState="Adjusted system volume ($($a.action))"}
   }

   'mic_mute' {
      # Mute microphone via CoreAudio endpoint volume or Win+Alt+K shortcut
      WinApi
      try {
        Add-Type -TypeDefinition @'
using System;
using System.Runtime.InteropServices;
[ComImport]
[Guid("5CDF2C82-841E-4546-9722-0CF74078229A")]
[InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
interface IAudioEndpointVolume {
    int f(); int g(); int h(); int i();
    int SetMasterVolumeLevel(float fLevelDB, ref Guid pguidEventContext);
    int SetMasterVolumeLevelScalar(float fLevel, ref Guid pguidEventContext);
    int GetMasterVolumeLevel(out float pfLevelDB);
    int GetMasterVolumeLevelScalar(out float pfLevel);
    int SetMute([MarshalAs(UnmanagedType.Bool)] bool bMute, ref Guid pguidEventContext);
    int GetMute(out bool pbMute);
}
[ComImport]
[Guid("D666063F-1587-4E43-81F1-B948E807363F")]
[InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
interface IMMDevice {
    int Activate(ref Guid id, int clsCtx, int activationParams, [MarshalAs(UnmanagedType.IUnknown)] out object interfacePointer);
}
[ComImport]
[Guid("A95664D2-9614-4F35-A746-DE8DB63617E6")]
[InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
interface IMMDeviceEnumerator {
    int GetDefaultAudioEndpoint(int dataFlow, int role, out IMMDevice endpoint);
}
[ComImport]
[Guid("BCDE0395-E52F-467C-8E3D-C4579291692E")]
class MMDeviceEnumeratorComObject {}
public class MicHelper {
    public static bool SetMute(bool? targetMute) {
        var enumerator = (IMMDeviceEnumerator)(new MMDeviceEnumeratorComObject());
        IMMDevice dev;
        enumerator.GetDefaultAudioEndpoint(1, 1, out dev); // 1 = eCapture
        Guid IID_IAudioEndpointVolume = typeof(IAudioEndpointVolume).GUID;
        object epvObj;
        dev.Activate(ref IID_IAudioEndpointVolume, 23, 0, out epvObj);
        var epv = (IAudioEndpointVolume)epvObj;
        bool cur;
        epv.GetMute(out cur);
        bool n = targetMute.HasValue ? targetMute.Value : !cur;
        Guid ctx = Guid.Empty;
        epv.SetMute(n, ref ctx);
        return n;
    }
}
'@ -ErrorAction SilentlyContinue
        $target=if($a.mute -ne $null){[bool]$a.mute}else{$null}
        $isMuted=[MicHelper]::SetMute($target)
        Out @{ok=$true;muted=$isMuted;actualState=if($isMuted){'Microphone is MUTED'}else{'Microphone is ACTIVE/UNMUTED'}}
      } catch {
        # Fallback to Windows 11 Win+Alt+K shortcut
        [NativeWindows]::keybd_event(91,0,0,[UIntPtr]::Zero) # Win
        [NativeWindows]::keybd_event(18,0,0,[UIntPtr]::Zero) # Alt
        [NativeWindows]::keybd_event(75,0,0,[UIntPtr]::Zero) # K
        Start-Sleep -Milliseconds 30
        [NativeWindows]::keybd_event(75,0,2,[UIntPtr]::Zero)
        [NativeWindows]::keybd_event(18,0,2,[UIntPtr]::Zero)
        [NativeWindows]::keybd_event(91,0,2,[UIntPtr]::Zero)
        Out @{ok=$true;action='toggle';actualState='Dispatched microphone mute shortcut (Win+Alt+K)'}
      }
   }

   'lock_screen' {
     Start-Process -FilePath 'rundll32.exe' -ArgumentList @('user32.dll,LockWorkStation')
     Out @{ok=$true;requested=$true;actualState='Windows workstation session locked'}
   }

   'sleep_pc' {
     Start-Process -FilePath 'rundll32.exe' -ArgumentList @('powrprof.dll,SetSuspendState','0,1,0')
     Out @{ok=$true;requested=$true;actualState='System sleep (SetSuspendState) initiated'}
   }

   'shutdown_pc' {
     $secs=if($a.countdownSeconds){[Math]::Max(0,[int]$a.countdownSeconds)}else{30}
     $reason=if($a.reason){[string]$a.reason}else{'JARVIS Scheduled Shutdown'}
     Start-Process -FilePath 'shutdown.exe' -ArgumentList @('/s', "/t $secs", "/c `"$reason`"")
     Out @{
       ok=$true;
       action='shutdown';
       countdownSeconds=$secs;
       reason=$reason;
       actualState="System shutdown initiated with $secs second countdown (run abort_shutdown to cancel)"
     }
   }

   'restart_pc' {
     $secs=if($a.countdownSeconds){[Math]::Max(0,[int]$a.countdownSeconds)}else{30}
     $reason=if($a.reason){[string]$a.reason}else{'JARVIS Scheduled Restart'}
     Start-Process -FilePath 'shutdown.exe' -ArgumentList @('/r', "/t $secs", "/c `"$reason`"")
     Out @{
       ok=$true;
       action='restart';
       countdownSeconds=$secs;
       reason=$reason;
       actualState="System restart initiated with $secs second countdown (run abort_shutdown to cancel)"
     }
   }

   'abort_shutdown' {
     Start-Process -FilePath 'shutdown.exe' -ArgumentList @('/a')
     Out @{ok=$true;action='abort_shutdown';actualState='Pending system shutdown or restart cancelled successfully'}
   }

   'ui_click_button' {
     Add-Type -AssemblyName UIAutomationClient
     Add-Type -AssemblyName UIAutomationTypes
     $proc=TargetProcess $a
     if($proc.MainWindowHandle -eq 0){throw "Process $($proc.ProcessName) has no visible window"}
     $root=[System.Windows.Automation.AutomationElement]::FromHandle($proc.MainWindowHandle)
     if($null -eq $root){throw 'Window automation tree is inaccessible'}

     $buttonName=[string]$a.name
     # Search for Button with matching Name
     $nameCondition=New-Object System.Windows.Automation.PropertyCondition([System.Windows.Automation.AutomationElement]::NameProperty, $buttonName)
     $target=$root.FindFirst([System.Windows.Automation.TreeScope]::Descendants, $nameCondition)

     # Fallback: search case-insensitive substring
     if($null -eq $target){
       $allButtons=$root.FindAll([System.Windows.Automation.TreeScope]::Descendants, [System.Windows.Automation.Condition]::TrueCondition)
       foreach($el in $allButtons){
         if($el.Current.Name -like "*$buttonName*" -and ($el.Current.ControlType.ProgrammaticName -match 'Button|MenuItem|Hyperlink|ListItem')){
           $target=$el; break
         }
       }
     }

     if($null -eq $target){throw "Button or clickable element '$buttonName' not found in $($proc.ProcessName)"}

     $invPattern=$null
     if($target.TryGetCurrentPattern([System.Windows.Automation.InvokePattern]::Pattern, [ref]$invPattern)){
       $invPattern.Invoke()
       Out @{ok=$true;clicked=$true;buttonName=$buttonName;pid=$proc.Id;processName=$proc.ProcessName;actualState="Clicked button '$buttonName' via InvokePattern"}
     }
     $togPattern=$null
     if($target.TryGetCurrentPattern([System.Windows.Automation.TogglePattern]::Pattern, [ref]$togPattern)){
       $togPattern.Toggle()
       Out @{ok=$true;clicked=$true;buttonName=$buttonName;pid=$proc.Id;processName=$proc.ProcessName;actualState="Toggled control '$buttonName' via TogglePattern"}
     }
     throw "Control '$buttonName' exists but does not support Invoke or Toggle pattern"
   }

   'ui_type_text' {
     Add-Type -AssemblyName UIAutomationClient
     Add-Type -AssemblyName UIAutomationTypes
     Add-Type -AssemblyName System.Windows.Forms
     WinApi

     if($a.name -or $a.pid){
       $proc=TargetProcess $a
       if($proc.MainWindowHandle -ne 0){
         [NativeWindows]::ShowWindow($proc.MainWindowHandle, 9)|Out-Null
         [NativeWindows]::SetForegroundWindow($proc.MainWindowHandle)|Out-Null
         Start-Sleep -Milliseconds 150
       }
     }

     $text=[string]$a.text
     $focused=[System.Windows.Automation.AutomationElement]::FocusedElement
     $usedValuePattern=$false

     if($focused){
       $valPattern=$null
       if($focused.TryGetCurrentPattern([System.Windows.Automation.ValuePattern]::Pattern, [ref]$valPattern)){
         if(-not $valPattern.Current.IsReadOnly){
           $valPattern.SetValue($text)
           $usedValuePattern=$true
           Out @{ok=$true;typed=$true;method='ValuePattern';textLength=$text.Length;actualState="Entered $text.Length characters via ValuePattern"}
         }
       }
     }

     # Fallback: SendKeys
     [System.Windows.Forms.SendKeys]::SendWait($text)
     Out @{ok=$true;typed=$true;method='SendKeys';textLength=$text.Length;actualState="Dispatched $text.Length characters via SendKeys into focused element"}
   }

   'ui_read_window_text' {
     Add-Type -AssemblyName UIAutomationClient
     Add-Type -AssemblyName UIAutomationTypes
     $proc=TargetProcess $a
     if($proc.MainWindowHandle -eq 0){throw "Target process $($proc.ProcessName) has no visible window"}
     $root=[System.Windows.Automation.AutomationElement]::FromHandle($proc.MainWindowHandle)
     if($null -eq $root){throw 'Window automation tree is inaccessible'}

     $limit=if($a.limit){[int]$a.limit}else{100}
     $children=$root.FindAll([System.Windows.Automation.TreeScope]::Descendants, [System.Windows.Automation.Condition]::TrueCondition)
     $lines=@()
     foreach($c in $children){
       if($lines.Count -ge $limit){break}
       try{
         $n=[string]$c.Current.Name
         if($n.Trim().Length -gt 0 -and $lines -notcontains $n){
           $lines += $n.Trim()
         }
       }catch{}
     }
     $textBlock=$lines -join "`n"
     Out @{
       pid=$proc.Id;
       processName=$proc.ProcessName;
       windowTitle=$proc.MainWindowTitle;
       elementCount=$lines.Count;
       text=$textBlock;
       actualState="Extracted $($lines.Count) visible text elements from $($proc.MainWindowTitle)"
     }
   }

   'open_website' {
     Start-Process -FilePath ([string]$a.url)
     Out @{opened=$a.url;actualState="Opened URL $($a.url) in default browser"}
   }

   'youtube_search' {
     $u='https://www.youtube.com/results?search_query='+[uri]::EscapeDataString([string]$a.query)
     Start-Process $u
     Out @{opened=$u;query=$a.query;actualState="Opened YouTube search results for '$($a.query)'"}
   }

   'screen_brightness' {
     $m=Get-CimInstance -Namespace root/WMI -ClassName WmiMonitorBrightnessMethods -ErrorAction Stop|Select-Object -First 1
     if(-not $m){throw 'Brightness control not supported on this monitor'}
     $m|Invoke-CimMethod -MethodName WmiSetBrightness -Arguments @{Timeout=1;Brightness=[byte]$a.percent}|Out-Null
     Out @{brightness=$a.percent;actualState="Set internal display brightness to $($a.percent)%"}
   }

   'system_radio' {
     if($a.device -ne 'wifi'){
       $uri=if($a.device -eq 'bluetooth'){'ms-settings:bluetooth'}else{'ms-settings:network-airplanemode'}
       Start-Process -FilePath $uri
       Out @{status='manual_action_required';device=$a.device;requestedEnabled=$a.enabled;settingsOpened=$uri;actualState="Opened settings page $uri"}
     }
     $identity=[System.Security.Principal.WindowsIdentity]::GetCurrent()
     $principal=New-Object System.Security.Principal.WindowsPrincipal($identity)
     if(-not $principal.IsInRole([System.Security.Principal.WindowsBuiltInRole]::Administrator)){
       throw 'Wi-Fi adapter changes require Administrator rights. Jarvis will not elevate itself.'
     }
     $adapt=Get-NetAdapter -Physical|Where-Object {$_.InterfaceDescription -match 'Wi-Fi|Wireless|802.11'}|Select-Object -First 1
     if(-not $adapt){throw 'Wi-Fi adapter not found'}
     if($a.enabled){Enable-NetAdapter -Name $adapt.Name -Confirm:$false -ErrorAction Stop}else{Disable-NetAdapter -Name $adapt.Name -Confirm:$false -ErrorAction Stop}
     Out @{ok=$true;requiresAdmin=$true;actualState="Wi-Fi adapter $($adapt.Name) $(if($a.enabled){'enabled'}else{'disabled'})"}
   }

   'dark_mode' {
     $reg='HKCU:\Software\Microsoft\Windows\CurrentVersion\Themes\Personalize'
     Set-ItemProperty -Path $reg -Name AppsUseLightTheme -Value ([int](!$a.enabled))
     Set-ItemProperty -Path $reg -Name SystemUsesLightTheme -Value ([int](!$a.enabled))
     Out @{ok=$true;darkMode=[bool]$a.enabled;actualState=if($a.enabled){'Windows dark mode enabled'}else{'Windows light mode enabled'}}
   }

   'open_folder' {
     if(-not (Test-Path -LiteralPath ([string]$a.path) -PathType Container)){throw "Folder not found: $($a.path)"}
     Start-Process -FilePath 'explorer.exe' -ArgumentList @([string]$a.path)
     Out @{opened=$a.path;actualState="Opened Explorer in $($a.path)"}
   }

   'find_file' {
     $searchName = [string]$a.name
     $roots = if($a.root){
       if(-not(Test-Path -LiteralPath ([string]$a.root) -PathType Container)){throw "Search root missing: $($a.root)"}
       @([string]$a.root)
     } else {
       @(
         "$env:USERPROFILE\Downloads",
         "$env:USERPROFILE\Desktop",
         [Environment]::GetFolderPath('MyDocuments'),
         "$env:USERPROFILE\Projects",
         "$env:USERPROFILE\source"
       ) | Where-Object { $_ -and (Test-Path -LiteralPath $_ -PathType Container) }
     }
     $fileItems = New-Object 'System.Collections.Generic.List[string]'
     $dirItems = New-Object 'System.Collections.Generic.List[string]'
     foreach($r in $roots){
       if($dirItems.Count -lt 15){
         Get-ChildItem -LiteralPath $r -Directory -Depth 3 -ErrorAction SilentlyContinue |
           Where-Object { $_.Name -like ('*'+$searchName+'*') -and $_.FullName -notmatch '\\(?:node_modules|\.git|\.next|dist)\\' } |
           Select-Object -First 15 |
           ForEach-Object { if(-not $dirItems.Contains($_.FullName)){ [void]$dirItems.Add($_.FullName) } }
       }
       if($fileItems.Count -lt 30){
         Get-ChildItem -LiteralPath $r -File -Depth 4 -ErrorAction SilentlyContinue |
           Where-Object { $_.Name -like ('*'+$searchName+'*') -and $_.FullName -notmatch '\\(?:node_modules|\.git|\.next|dist)\\' } |
           Select-Object -First 30 |
           ForEach-Object { if(-not $fileItems.Contains($_.FullName)){ [void]$fileItems.Add($_.FullName) } }
       }
     }
     $allMatches = @($dirItems.ToArray() + $fileItems.ToArray())
     Out @{
       files=@($fileItems.ToArray());
       directories=@($dirItems.ToArray());
       matches=$allMatches;
       truncated=($fileItems.Count -ge 30 -or $dirItems.Count -ge 15);
       actualState="Found $($allMatches.Count) matching items ($($dirItems.Count) folders, $($fileItems.Count) files)"
     }
   }

   'open_file' {
     if(-not(Test-Path -LiteralPath ([string]$a.path) -PathType Leaf)){throw "File not found: $($a.path)"}
     Start-Process -FilePath ([string]$a.path)
     Out @{opened=$a.path;actualState="Launched file $($a.path)"}
   }

   'move_file' {
     if(-not(Test-Path -LiteralPath ([string]$a.source) -PathType Leaf)){throw "Source file missing: $($a.source)"}
     Move-Item -LiteralPath ([string]$a.source) -Destination ([string]$a.destination) -ErrorAction Stop
     $moved=(Test-Path -LiteralPath ([string]$a.destination) -PathType Leaf)
     Out @{moved=$moved;actualState="Moved $($a.source) to $($a.destination)"}
   }

   'delete_file' {
     Add-Type -AssemblyName Microsoft.VisualBasic
     [Microsoft.VisualBasic.FileIO.FileSystem]::DeleteFile([string]$a.path,'OnlyErrorDialogs','SendToRecycleBin')
     $gone=-not(Test-Path -LiteralPath ([string]$a.path))
     Out @{recycled=$gone;actualState="Moved $($a.path) to Windows Recycle Bin"}
   }

   'clipboard_read' {
     Add-Type -AssemblyName System.Windows.Forms
     $t=[System.Windows.Forms.Clipboard]::GetText()
     Out @{text=$t;length=$t.Length;actualState="Read $($t.Length) characters from clipboard"}
   }

   'clipboard_write' {
     Set-Clipboard -Value ([string]$a.text)
     Out @{written=$true;length=([string]$a.text).Length;actualState="Wrote $([string]$a.text).Length characters to clipboard"}
   }

   'screenshot' {
     Add-Type -AssemblyName System.Windows.Forms
     Add-Type -AssemblyName System.Drawing
     $rect=[System.Windows.Forms.SystemInformation]::VirtualScreen
     $bmp=New-Object System.Drawing.Bitmap($rect.Width,$rect.Height)
     $g=[System.Drawing.Graphics]::FromImage($bmp)
     $g.CopyFromScreen($rect.Left,$rect.Top,0,0,$bmp.Size)
     $file=Join-Path ([Environment]::GetFolderPath('MyPictures')) ('Jarvis-'+(Get-Date -Format 'yyyyMMdd-HHmmss')+'.png')
     $bmp.Save($file)
     $g.Dispose()
     $bmp.Dispose()
     Out @{path=$file;actualState="Saved screenshot to $file"}
   }

   'ui_inspect' {
      Add-Type -AssemblyName UIAutomationClient
      Add-Type -AssemblyName UIAutomationTypes
      $proc=TargetProcess $a
      if($proc.MainWindowHandle -eq 0){throw "Target process $($proc.ProcessName) has no accessible main window"}
      $root=[System.Windows.Automation.AutomationElement]::FromHandle($proc.MainWindowHandle)
      if($null -eq $root){throw 'Target window is inaccessible'}
      $limit=[Math]::Min(100,[Math]::Max(1,[int]$a.limit));if(-not $a.limit){$limit=60}
      $found=New-Object 'System.Collections.ArrayList'
      $queue=New-Object 'System.Collections.Queue'
      $queue.Enqueue(@{element=$root;depth=0})
      $scanned=0
      while($queue.Count -gt 0 -and $found.Count -lt $limit -and $scanned -lt 500){
        $next=$queue.Dequeue()
        $scanned++
        if($next.depth -ge 6){continue}
        try{$children=$next.element.FindAll([System.Windows.Automation.TreeScope]::Children,[System.Windows.Automation.Condition]::TrueCondition)}catch{continue}
        foreach($control in $children){
          if($found.Count -ge $limit){break}
          try{
            $cur=$control.Current
            $controlId=[string]$cur.AutomationId
            $display=[string]$cur.Name
            $ctype=[string]$cur.ControlType.ProgrammaticName
            if($controlId -or $display){
              [void]$found.Add(@{
                automationId=$controlId;
                name=$display.Substring(0,[Math]::Min(160,$display.Length));
                controlType=$ctype;
                enabled=[bool]$cur.IsEnabled
              })
            }
            if($next.depth -lt 5){$queue.Enqueue(@{element=$control;depth=$next.depth+1})}
          }catch{}
        }
      }
      Out @{
        pid=$proc.Id;
        processName=$proc.ProcessName;
        windowTitle=$proc.MainWindowTitle;
        controls=@($found.ToArray());
        truncated=($found.Count -ge $limit -or $queue.Count -gt 0);
        actualState="Inspected $($found.Count) controls in $($proc.MainWindowTitle)"
      }
   }

   'ui_automation' {
      Add-Type -AssemblyName UIAutomationClient
      Add-Type -AssemblyName UIAutomationTypes
      $proc=TargetProcess $a
      if($proc.MainWindowHandle -eq 0){throw "Target process $($proc.ProcessName) has no accessible main window"}
      $root=[System.Windows.Automation.AutomationElement]::FromHandle($proc.MainWindowHandle)
      if($null -eq $root){throw 'Target window is inaccessible'}
      $condition=New-Object System.Windows.Automation.PropertyCondition([System.Windows.Automation.AutomationElement]::AutomationIdProperty,[string]$a.automationId)
      $target=$root.FindFirst([System.Windows.Automation.TreeScope]::Descendants,$condition)
      if($null -eq $target){throw "AutomationId '$($a.automationId)' not found in selected window"}
      if($a.expectedName -and [string]$target.Current.Name -cne [string]$a.expectedName){throw 'Control name changed; inspect again before clicking'}
      $patternId=switch([string]$a.action){
        'invoke' {[System.Windows.Automation.InvokePattern]::Pattern}
        'toggle' {[System.Windows.Automation.TogglePattern]::Pattern}
        'set_value' {[System.Windows.Automation.ValuePattern]::Pattern}
      }
      $pattern=$null
      if(-not $target.TryGetCurrentPattern($patternId,[ref]$pattern)){throw 'Control does not expose requested UI Automation pattern'}
      switch([string]$a.action){
        'invoke' {$pattern.Invoke()}
        'toggle' {$pattern.Toggle()}
        'set_value' {if($pattern.Current.IsReadOnly){throw 'Control is read-only'};$pattern.SetValue([string]$a.value)}
      }
      Out @{ok=$true;pid=$proc.Id;automationId=$a.automationId;action=$a.action;actualState="Executed $($a.action) on automationId $($a.automationId)"}
   }

   default {throw "Unknown or blocked tool '$name'"}
  }
}catch{ @{error=$_.Exception.Message;actualState='Execution aborted due to error'}|ConvertTo-Json -Compress;exit 1}
, ''
      $q = $q.Trim() -replace '^[\s,;:.!?،۔]+|[\s,;:.!?،۔]+
    return [regex]::Unescape($esc)
  }

  function FindExecutable([string[]]$candidates) {
    foreach($c in $candidates){
      if([string]::IsNullOrWhiteSpace($c)){ continue }
      if(Test-Path -LiteralPath $c){ return $c }
      $cmd = Get-Command $c -ErrorAction SilentlyContinue | Select-Object -First 1
      if($cmd -and $cmd.Source){ return $cmd.Source }
      $leaf = [System.IO.Path]::GetFileName($c)
      foreach($regRoot in @('HKCU:\Software\Microsoft\Windows\CurrentVersion\App Paths','HKLM:\Software\Microsoft\Windows\CurrentVersion\App Paths')){
        $regKey = Join-Path $regRoot $leaf
        if(Test-Path -LiteralPath $regKey){
          try {
            $regVal = (Get-ItemProperty -LiteralPath $regKey -ErrorAction SilentlyContinue).'(default)'
            if($regVal -and (Test-Path -LiteralPath ([string]$regVal).Trim('"'))){
              return ([string]$regVal).Trim('"')
            }
          } catch {}
        }
      }
    }
    return $null
  }

  function FindRunningAppWindow([string[]]$procNames, [string[]]$titleKeywords) {
    $all = @(Get-Process -ErrorAction SilentlyContinue | Where-Object { $_.MainWindowHandle -ne 0 })
    foreach($pn in $procNames){
      if([string]::IsNullOrWhiteSpace($pn)){ continue }
      $hit = @($all | Where-Object { $_.ProcessName -ieq $pn -or $_.ProcessName -like ('*'+$pn+'*') })
      $titled = @($hit | Where-Object { $_.MainWindowTitle.Trim().Length -gt 0 })
      if($titled.Count -gt 0){ return $titled[0] }
      if($hit.Count -gt 0){ return $hit[0] }
    }
    foreach($tk in $titleKeywords){
      if([string]::IsNullOrWhiteSpace($tk)){ continue }
      $hit = @($all | Where-Object { $_.MainWindowTitle -like ('*'+$tk+'*') })
      if($hit.Count -gt 0){ return $hit[0] }
    }
    return $null
  }

  function TargetProcess($argsInput) {
    if($argsInput.pid){
      $p = Get-Process -Id ([int]$argsInput.pid) -ErrorAction SilentlyContinue
      if(-not $p){throw "Process with PID $($argsInput.pid) not found"}
      return $p
    }
    if(-not $argsInput.name){throw 'Provide app name or PID'}
    $search=([string]$argsInput.name).Trim()
    $lower=$search.ToLowerInvariant() -replace '^(?:the|my)\s+','' -replace '\s+(?:window|app|application)$',''
    $aliasMap = @{
      'vs code' = @('Code','Visual Studio Code');
      'vscode' = @('Code','Visual Studio Code');
      'vs cod' = @('Code','Visual Studio Code');
      'vscod' = @('Code','Visual Studio Code');
      'visual studio code' = @('Code','Visual Studio Code');
      'code' = @('Code','Visual Studio Code');
      'chrome' = @('chrome','Google Chrome');
      'google chrome' = @('chrome','Google Chrome');
      'edge' = @('msedge','Microsoft Edge');
      'microsoft edge' = @('msedge','Microsoft Edge');
      'calc' = @('CalculatorApp','Calculator');
      'calculator' = @('CalculatorApp','Calculator');
      'notepad' = @('Notepad','notepad');
      'terminal' = @('WindowsTerminal','Terminal','Windows PowerShell');
      'windows terminal' = @('WindowsTerminal','Terminal');
      'task manager' = @('Taskmgr','Task Manager');
      'paint' = @('mspaint','Paint');
      'settings' = @('SystemSettings','Settings')
    }
    $terms = @($search, $search.Replace(' ',''))
    if($aliasMap.ContainsKey($lower)){
      $terms = @($aliasMap[$lower]) + $terms
    }

    $visible = @(Get-Process -ErrorAction SilentlyContinue | Where-Object {$_.MainWindowHandle -ne 0})
    $found = @()
    foreach($t in $terms){
      if([string]::IsNullOrWhiteSpace($t)){ continue }
      $found = @($visible | Where-Object {$_.ProcessName -ieq $t -or $_.ProcessName -like ('*'+$t+'*') -or $_.MainWindowTitle -like ('*'+$t+'*')})
      if($found.Count -gt 0){ break }
    }
    if($found.Count -eq 0){
      $allProcs = @(Get-Process -ErrorAction SilentlyContinue)
      foreach($t in $terms){
        if([string]::IsNullOrWhiteSpace($t)){ continue }
        $found = @($allProcs | Where-Object {$_.ProcessName -ieq $t -or $_.ProcessName -like ('*'+$t+'*')})
        if($found.Count -gt 0){ break }
      }
    }
    if($found.Count -eq 0){throw "No running window or process found for '$search'"}
    $titled=@($found | Where-Object {$_.MainWindowTitle.Trim().Length -gt 0})
    if($titled.Count -gt 0){return $titled[0]}
    return $found[0]
  }

  function EditDistance([string]$left,[string]$right) {
    $previous=@(0..$right.Length)
    for($i=1;$i -le $left.Length;$i++){
      $current=New-Object int[] ($right.Length+1)
      $current[0]=$i
      for($j=1;$j -le $right.Length;$j++){
        $cost=if($left[$i-1] -eq $right[$j-1]){0}else{1}
        $current[$j]=[Math]::Min([Math]::Min($current[$j-1]+1,$previous[$j]+1),$previous[$j-1]+$cost)
      }
      $previous=$current
    }
    return $previous[$right.Length]
  }

  function WinApi {
   if(-not ('NativeWindows' -as [type])) {
    Add-Type -TypeDefinition @'
using System;
using System.Runtime.InteropServices;
public class NativeWindows {
 [DllImport("user32.dll")] public static extern bool ShowWindow(IntPtr h,int cmd);
 [DllImport("user32.dll")] public static extern bool IsZoomed(IntPtr h);
 [DllImport("user32.dll")] public static extern bool SetForegroundWindow(IntPtr h);
 [DllImport("user32.dll")] public static extern bool GetWindowRect(IntPtr h,out RECT r);
 [DllImport("user32.dll")] public static extern bool MoveWindow(IntPtr h,int x,int y,int w,int hgt,bool repaint);
 [DllImport("user32.dll")] public static extern IntPtr MonitorFromWindow(IntPtr hwnd,uint flags);
 [DllImport("user32.dll")] public static extern void keybd_event(byte key,byte scan,int flags,UIntPtr info);
 [DllImport("user32.dll")] public static extern bool SetWindowPos(IntPtr hWnd, IntPtr hWndInsertAfter, int X, int Y, int cx, int cy, uint uFlags);
 [DllImport("user32.dll")] public static extern uint GetWindowLong(IntPtr hWnd, int nIndex);
 [DllImport("user32.dll")] public static extern bool IsWindowVisible(IntPtr hWnd);
 [DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow();
 [StructLayout(LayoutKind.Sequential)] public struct RECT {public int left,top,right,bottom;}
}
'@
   }
  }

  switch($name){
   'list_installed_apps' {
     $apps=@(AppList)
     Out @{apps=$apps; count=$apps.Count; status='ok'; actualState='Enumerated installed Start Menu and UWP applications'}
   }

   'open_app' {
    $rawQ=([string]$a.name).Trim()
    $workspaceArg=if($a.workspace){([string]$a.workspace).Trim()}else{''}
    $verbPat = "^(?:open|launch|start|run|khol\s+do|kholo|chalao|chalu\s+karo|$(U '\u0916\u094B\u0932\u094B')|$(U '\u0916\u094B\u0932\u0947\u0902')|$(U '\u06A9\u06BE\u0648\u0644\u0648'))\s+"
    $q=$rawQ.ToLowerInvariant() -replace $verbPat,''
    $q=$q -replace '^(?:the|an|a)\s+',''
    $q=$q.Trim()

    WinApi

    # Structured known desktop app specs so process verification & executable discovery work across standard Windows installs
    $knownApps = @(
      @{
        keys=@('code','vscode','vs code','vs cod','vscod','vs-code','visual studio code','microsoft vs code','vs studio code','code editor','vs');
        display='Visual Studio Code';
        procNames=@('Code');
        titleKeys=@('Visual Studio Code');
        candidates=@(
          "$env:LOCALAPPDATA\Programs\Microsoft VS Code\Code.exe",
          "$env:ProgramFiles\Microsoft VS Code\Code.exe",
          "${env:ProgramFiles(x86)}\Microsoft VS Code\Code.exe",
          "$env:APPDATA\Microsoft\Windows\Start Menu\Programs\Visual Studio Code\Visual Studio Code.lnk",
          "$env:ProgramData\Microsoft\Windows\Start Menu\Programs\Visual Studio Code\Visual Studio Code.lnk",
          'Code.exe',
          'code.cmd'
        )
      },
      @{
        keys=@('chrome','google chrome',(U '\u06A9\u0631\u0648\u0645'),(U '\u06AF\u0648\u06AF\u0644\u0020\u06A9\u0631\u0648\u0645'),(U '\u0915\u094D\u0930\u094B\u092E'));
        display='Google Chrome';
        procNames=@('chrome');
        titleKeys=@('Google Chrome');
        candidates=@(
          "$env:ProgramFiles\Google\Chrome\Application\chrome.exe",
          "${env:ProgramFiles(x86)}\Google\Chrome\Application\chrome.exe",
          "$env:LOCALAPPDATA\Google\Chrome\Application\chrome.exe",
          'chrome.exe'
        )
      },
      @{
        keys=@('edge','microsoft edge','msedge');
        display='Microsoft Edge';
        procNames=@('msedge');
        titleKeys=@('Microsoft Edge');
        candidates=@(
          "$env:ProgramFiles\Microsoft\Edge\Application\msedge.exe",
          "${env:ProgramFiles(x86)}\Microsoft\Edge\Application\msedge.exe",
          "$env:LOCALAPPDATA\Microsoft\Edge\Application\msedge.exe",
          'msedge.exe'
        )
      },
      @{
        keys=@('calc','calculator','the calculator','hisaab','hisab',(U '\u062D\u0633\u0627\u0628'),(U '\u06A9\u06CC\u0644\u06A9\u0648\u0644\u06CC\u0679\u0631'),(U '\u0917\u0923\u0915'),(U '\u0915\u0948\u0932\u0915\u0941\u0932\u0947\u091F\u0930'));
        display='Calculator';
        procNames=@('CalculatorApp','calc');
        titleKeys=@('Calculator');
        candidates=@('calc.exe')
      },
      @{
        keys=@('notepad','note','khat','likho',(U '\u0646\u0648\u0679\u0020\u067E\u06CC\u0688'),(U '\u062A\u062D\u0631\u06CC\u0631'),(U '\u0928\u094B\u091F\u092A\u0948\u0921'));
        display='Notepad';
        procNames=@('Notepad','notepad');
        titleKeys=@('Notepad');
        candidates=@('notepad.exe')
      },
      @{
        keys=@('explorer','file explorer','files','dastavez','failein',(U '\u0641\u0627\u0626\u0644\u06CC\u06BA'),(U '\u0627\u06CC\u06A9\u0633\u067E\u0644\u0648\u0631\u0631'),(U '\u092B\u093C\u093E\u0907\u0932\u0947\u0902'));
        display='File Explorer';
        procNames=@(); # explorer.exe always runs as shell; launch a new window unless folder specified
        titleKeys=@('File Explorer');
        candidates=@('explorer.exe')
      },
      @{
        keys=@('task manager','taskmgr','kam',(U '\u0679\u0627\u0633\u06A9\u0020\u0645\u06CC\u0646\u06CC\u062C\u0631'),(U '\u091F\u093E\u0938\u094D\u0915\u0020\u092E\u0948\u0928\u0947\u091C\u0930'));
        display='Task Manager';
        procNames=@('Taskmgr');
        titleKeys=@('Task Manager');
        candidates=@('taskmgr.exe')
      },
      @{
        keys=@('cmd','command prompt',(U '\u06A9\u0645\u0627\u0646\u0688\u0020\u067E\u0631\u0627\u0645\u067E\u0679'));
        display='Command Prompt';
        procNames=@('cmd');
        titleKeys=@('Command Prompt');
        candidates=@('cmd.exe')
      },
      @{
        keys=@('terminal','windows terminal','wt',(U '\u0679\u0631\u0645\u06CC\u0646\u0644'),(U '\u091F\u0930\u094D\u092E\u093F\u0928\u0932'));
        display='Windows Terminal';
        procNames=@('WindowsTerminal');
        titleKeys=@('Windows PowerShell','Terminal','Command Prompt');
        candidates=@('wt.exe')
      },
      @{
        keys=@('powershell','pwsh');
        display='PowerShell';
        procNames=@('powershell','pwsh');
        titleKeys=@('PowerShell');
        candidates=@('powershell.exe')
      },
      @{
        keys=@('paint','drawing','mspaint',(U '\u067E\u06CC\u0646\u0679'),(U '\u092A\u0947\u0902\u091F'));
        display='Paint';
        procNames=@('mspaint');
        titleKeys=@('Paint');
        candidates=@('mspaint.exe')
      },
      @{
        keys=@('settings','setting','tanzimat',(U '\u0633\u06CC\u0679\u0646\u06AF\u0632'),(U '\u062A\u0646\u0638\u06CC\u0645\u0627\u062A'),(U '\u0938\u0947\u091F\u093F\u0902\u0917\u094D\u0938'));
        display='Windows Settings';
        procNames=@('SystemSettings');
        titleKeys=@('Settings');
        candidates=@('ms-settings:')
      },
      @{
        keys=@('control panel');
        display='Control Panel';
        procNames=@();
        titleKeys=@('Control Panel');
        candidates=@('control.exe')
      },
      @{
        keys=@('camera','tasveer',(U '\u06A9\u06CC\u0645\u0631\u06C1'),(U '\u0915\u0948\u092E\u0930\u093E'));
        display='Camera';
        procNames=@('WindowsCamera');
        titleKeys=@('Camera');
        candidates=@('microsoft.windows.camera:')
      }
    )

    $matchedSpec = $knownApps | Where-Object { $_.keys -contains $q } | Select-Object -First 1

    $targetLaunch = $null
    $targetName = $q
    $verifyProcs = @($q)
    $verifyTitles = @($q)

    if($matchedSpec){
      $targetName = [string]$matchedSpec.display
      $verifyProcs = @($matchedSpec.procNames)
      $verifyTitles = @($matchedSpec.titleKeys)

      # Focus already running instance instead of launching duplicates (unless workspace/folder was explicitly requested)
      if([string]::IsNullOrWhiteSpace($workspaceArg) -and ($verifyProcs.Count -gt 0 -or $verifyTitles.Count -gt 0)){
        $existing = FindRunningAppWindow $verifyProcs $verifyTitles
        if($existing){
          [NativeWindows]::ShowWindow($existing.MainWindowHandle, 9) | Out-Null
          [NativeWindows]::SetForegroundWindow($existing.MainWindowHandle) | Out-Null
          Out @{
            status='already_running';
            alreadyRunning=$true;
            verified=$true;
            app=$targetName;
            pid=$existing.Id;
            processName=$existing.ProcessName;
            windowTitle=$existing.MainWindowTitle;
            actualState="$targetName is already running. Brought it to the front ($($existing.MainWindowTitle)).";
            message="$targetName is already running. Bringing it forward."
          }
        }
      }

      foreach($cand in $matchedSpec.candidates){
        if($cand.EndsWith(':')){
          $targetLaunch = $cand
          break
        }
        $resolvedExe = FindExecutable @($cand)
        if($resolvedExe){
          $targetLaunch = $resolvedExe
          break
        }
      }
    }

    if(-not $targetLaunch){
      # Search Start Menu and UWP apps
      $apps=@(AppList)
      $ranked=@($apps | ForEach-Object {
        $label=[string]$_.name
        $lower=$label.ToLowerInvariant()
        $score=if($lower -eq $q){0}
               elseif($lower.StartsWith($q)){1}
               elseif($lower.Contains($q)){2}
               else{
                 $dist=EditDistance $lower $q
                 if($dist -le [Math]::Max(2, [Math]::Ceiling($q.Length * 0.3))){3 + $dist}else{100}
               }
        if($score -lt 100){@{name=$label;id=$_.id;type=$_.type;score=$score}}
      } | Sort-Object score,name)

      if($a.selection){
        $chosen=$ranked | Where-Object {$_.id -eq $a.selection} | Select-Object -First 1
      } elseif($ranked.Count -gt 0 -and $ranked[0].score -le 3){
        $chosen=$ranked[0]
      } elseif($ranked.Count -gt 1 -and $ranked[0].score -gt 3){
        Out @{
          status='ambiguous';
          verified=$false;
          choices=@($ranked | Select-Object -First 6);
          actualState="Multiple possible applications found matching '$rawQ'";
          message="Multiple apps matched '$rawQ'. Please specify which one."
        }
      } else {
        Out @{
          status='not_found';
          verified=$false;
          query=$rawQ;
          actualState="No application matching '$rawQ' was found in Start Menu or UWP index";
          message="Could not find an application matching '$rawQ'. Check the name or installed programs."
        }
      }

      if(-not $chosen){
        Out @{
          status='not_found';
          verified=$false;
          query=$rawQ;
          actualState="No application matching '$rawQ' was found in Start Menu or UWP index";
          message="Could not find an application matching '$rawQ'."
        }
      }

      $targetName = [string]$chosen.name
      $verifyProcs = @($verifyProcs + $targetName)
      $verifyTitles = @($verifyTitles + $targetName)

      # Check if matched app is already running
      if([string]::IsNullOrWhiteSpace($workspaceArg)){
        $existingMatched = FindRunningAppWindow $verifyProcs $verifyTitles
        if($existingMatched){
          [NativeWindows]::ShowWindow($existingMatched.MainWindowHandle, 9) | Out-Null
          [NativeWindows]::SetForegroundWindow($existingMatched.MainWindowHandle) | Out-Null
          Out @{
            status='already_running';
            alreadyRunning=$true;
            verified=$true;
            app=$targetName;
            pid=$existingMatched.Id;
            processName=$existingMatched.ProcessName;
            windowTitle=$existingMatched.MainWindowTitle;
            actualState="$targetName is already running. Brought it to the front ($($existingMatched.MainWindowTitle)).";
            message="$targetName is already running. Bringing it forward."
          }
        }
      }

      $id = [string]$chosen.id
      if($id.EndsWith('.lnk')){
        $targetLaunch = $id
      } else {
        $targetLaunch = "shell:AppsFolder\$id"
      }
    }

    # Execute Launch (with safe quoting for paths containing spaces)
    try {
      if($targetLaunch.StartsWith('shell:AppsFolder\')){
        Start-Process -FilePath 'explorer.exe' -ArgumentList @($targetLaunch)
      } elseif(-not [string]::IsNullOrWhiteSpace($workspaceArg)){
        $resolvedWs = $workspaceArg.Trim('"')
        $safeWs = "`"$resolvedWs`""
        if($targetLaunch -like '*.cmd' -or $targetLaunch -like '*.bat'){
          Start-Process -FilePath 'cmd.exe' -ArgumentList @('/c', "`"$targetLaunch`" $safeWs") -WindowStyle Hidden
        } else {
          Start-Process -FilePath $targetLaunch -ArgumentList @($safeWs)
        }
      } else {
        if($targetLaunch -like '*.cmd' -or $targetLaunch -like '*.bat'){
          Start-Process -FilePath 'cmd.exe' -ArgumentList @('/c', "`"$targetLaunch`"") -WindowStyle Hidden
        } else {
          Start-Process -FilePath $targetLaunch
        }
      }
    } catch [System.UnauthorizedAccessException] {
      Out @{
        status='permission_denied';
        verified=$false;
        error=$_.Exception.Message;
        actualState="Permission denied when launching '$targetLaunch'";
        message="Permission denied starting ${targetName}: $($_.Exception.Message)"
      }
    } catch [System.ComponentModel.Win32Exception] {
      $errCode = $_.Exception.NativeErrorCode
      $errStatus = if($errCode -eq 5){'permission_denied'}elseif($errCode -eq 2 -or $errCode -eq 3){'not_installed'}else{'launch_failed'}
      Out @{
        status=$errStatus;
        verified=$false;
        error=$_.Exception.Message;
        actualState="Win32 launch error ($errStatus) for '$targetLaunch'";
        message="Failed to start ${targetName} ($errStatus): $($_.Exception.Message)"
      }
    } catch {
      Out @{
        status='launch_failed';
        verified=$false;
        error=$_.Exception.Message;
        actualState="Failed to spawn '$targetLaunch'";
        message="Failed to start ${targetName}: $($_.Exception.Message)"
      }
    }

    # Post-Verification Loop: Verify that the real target process/window initialized (including Electron handoff)
    $verified = $false
    $procInfo = $null
    for($i=0;$i -lt 28;$i++){
      Start-Sleep -Milliseconds 150
      $proc = FindRunningAppWindow $verifyProcs $verifyTitles
      if(-not $proc){
        try { $proc = TargetProcess @{name=$targetName} } catch {}
      }
      if($proc -and $proc.MainWindowHandle -ne 0){
        [NativeWindows]::ShowWindow($proc.MainWindowHandle, 9) | Out-Null
        [NativeWindows]::SetForegroundWindow($proc.MainWindowHandle) | Out-Null
        $verified = $true
        $procInfo = @{pid=$proc.Id; processName=$proc.ProcessName; windowTitle=$proc.MainWindowTitle}
        break
      }
    }

    # Secondary check: did process launch without a MainWindowHandle yet?
    if(-not $verified){
      foreach($pn in $verifyProcs){
        if([string]::IsNullOrWhiteSpace($pn)){ continue }
        $bgProc = Get-Process -ErrorAction SilentlyContinue | Where-Object { $_.ProcessName -ieq $pn -or $_.ProcessName -like ('*'+$pn+'*') } | Select-Object -First 1
        if($bgProc){
          $verified = $true
          $procInfo = @{pid=$bgProc.Id; processName=$bgProc.ProcessName; windowTitle=$bgProc.MainWindowTitle}
          break
        }
      }
    }

    Out @{
      status='opened';
      verified=$verified;
      alreadyRunning=$false;
      app=$targetName;
      pid=if($procInfo){$procInfo.pid}else{$null};
      processName=if($procInfo){$procInfo.processName}else{$null};
      windowTitle=if($procInfo){$procInfo.windowTitle}else{''};
      actualState=if($verified -and $procInfo.windowTitle){"Process $($procInfo.processName) (PID $($procInfo.pid)) active ($($procInfo.windowTitle))"}elseif($verified){"Process $($procInfo.processName) (PID $($procInfo.pid)) running"}else{'Process launched cleanly; window still initializing'};
      message=if($workspaceArg){"Opened $targetName with workspace $workspaceArg."}else{"Opened $targetName."}
    }
   }

   'list_running_apps' {
     $procs=@(Get-Process | Where-Object {$_.MainWindowHandle -ne 0} | Select-Object ProcessName,Id,MainWindowTitle)
     Out @{apps=$procs;count=$procs.Count;actualState="Enumerated $($procs.Count) visible desktop windows"}
   }

   'close_app' {
     $p=TargetProcess $a
     $pidNum=$p.Id
     $nameStr=$p.ProcessName
     $closed=$p.CloseMainWindow()
     if(-not $closed){try{$p.Kill();$closed=$true}catch{}}
     Start-Sleep -Milliseconds 250
     $stillRunning=(Get-Process -Id $pidNum -ErrorAction SilentlyContinue) -ne $null
     Out @{
       requested=$closed;
       closed=(-not $stillRunning);
       pid=$pidNum;
       processName=$nameStr;
       actualState=if(-not $stillRunning){"Process $nameStr (PID $pidNum) terminated"}else{"Process $nameStr still running"}
     }
   }

   'focus_app' {
     $p=TargetProcess $a
     WinApi
     $hwnd=$p.MainWindowHandle
     [NativeWindows]::ShowWindow($hwnd,9)|Out-Null
     $ok=[NativeWindows]::SetForegroundWindow($hwnd)
     $fg=[NativeWindows]::GetForegroundWindow()
     Out @{
       focused=($fg -eq $hwnd -or $ok);
       processName=$p.ProcessName;
       pid=$p.Id;
       title=$p.MainWindowTitle;
       actualState="Window $($p.MainWindowTitle) brought to foreground"
     }
   }

   'open_settings' {
     $p=if($a.page){[string]$a.page}else{''}
     $uri=if($p -and $p -notmatch '^ms-settings:'){'ms-settings:'+$p}elseif($p){$p}else{'ms-settings:'}
     Start-Process -FilePath $uri
     Out @{status='opened';settingsPage=$uri;actualState="Dispatched Windows settings protocol $uri"}
   }

   'window_control' {
     Add-Type -AssemblyName System.Windows.Forms -ErrorAction SilentlyContinue
     WinApi

     # Global shell window commands that do not target a specific process
     if($a.action -eq 'minimize_all'){
       $shell=New-Object -ComObject Shell.Application
       $shell.MinimizeAll()
       Out @{ok=$true;action='minimize_all';actualState='All desktop windows minimized to taskbar';message='Minimized all windows.'}
     }
     if($a.action -eq 'restore_all'){
       $shell=New-Object -ComObject Shell.Application
       $shell.UndoMinimizeALL()
       Out @{ok=$true;action='restore_all';actualState='All minimized windows restored';message='Restored all windows.'}
     }

     # Target specific window
     $p = $null
     try {
       $p = TargetProcess $a
     } catch {
       Out @{
         status='not_found';
         verified=$false;
         error=$_.Exception.Message;
         actualState="Window matching '$($a.name)' not found";
         message="Could not find an open window for '$($a.name)'."
       }
     }
     if($p.MainWindowHandle -eq 0){
       Out @{
         status='no_window';
         verified=$false;
         actualState="Process '$($p.ProcessName)' has no visible top-level window";
         message="Process '$($p.ProcessName)' is running in the background without a visible window."
       }
     }
     $hwnd=$p.MainWindowHandle

     switch($a.action){
      'minimize' {
        $ok=[NativeWindows]::ShowWindow($hwnd,6)
        Out @{ok=[bool]$ok;action='minimize';pid=$p.Id;processName=$p.ProcessName;actualState='Window minimized'}
      }
      'maximize' {
        [NativeWindows]::ShowWindow($hwnd,3)|Out-Null
        [NativeWindows]::SetForegroundWindow($hwnd)|Out-Null
        Start-Sleep -Milliseconds 100
        $isMax=[NativeWindows]::IsZoomed($hwnd)
        Out @{ok=$true;verified=$isMax;action='maximize';pid=$p.Id;processName=$p.ProcessName;windowTitle=$p.MainWindowTitle;actualState="Maximized $($p.ProcessName) ($($p.MainWindowTitle))"}
      }
      'restore' {
        [NativeWindows]::ShowWindow($hwnd,9)|Out-Null
        $ok=[NativeWindows]::SetForegroundWindow($hwnd)
        Out @{ok=[bool]$ok;action='restore';pid=$p.Id;processName=$p.ProcessName;actualState='Window restored'}
      }
      'close' {
        $ok=$p.CloseMainWindow()
        Start-Sleep -Milliseconds 200
        $stillAlive=(Get-Process -Id $p.Id -ErrorAction SilentlyContinue) -ne $null
        Out @{ok=[bool]$ok;action='close';pid=$p.Id;processName=$p.ProcessName;actualState=if(-not $stillAlive){'Window closed'}else{'Close signal dispatched'}}
      }
      'focus' {
        [NativeWindows]::ShowWindow($hwnd,9)|Out-Null
        $ok=[NativeWindows]::SetForegroundWindow($hwnd)
        $fg=[NativeWindows]::GetForegroundWindow()
        Out @{ok=[bool]$ok;action='focus';focused=($fg -eq $hwnd -or $ok);pid=$p.Id;processName=$p.ProcessName;windowTitle=$p.MainWindowTitle;actualState="Window $($p.MainWindowTitle) foregrounded"}
      }
      'left' {
        # Snap Left 50%
        $rect=[NativeWindows+RECT]::new()
        [NativeWindows]::GetWindowRect($hwnd,[ref]$rect)|Out-Null
        $screen=[System.Windows.Forms.Screen]::FromHandle($hwnd).WorkingArea
        $w=[int]($screen.Width / 2)
        [NativeWindows]::ShowWindow($hwnd, 9)|Out-Null # Restore before move
        $ok=[NativeWindows]::MoveWindow($hwnd, $screen.Left, $screen.Top, $w, $screen.Height, $true)
        [NativeWindows]::SetForegroundWindow($hwnd)|Out-Null
        Out @{ok=[bool]$ok;action='left';pid=$p.Id;processName=$p.ProcessName;actualState="Snapped to left 50% ($($screen.Left), $($screen.Top), $w x $($screen.Height))"}
      }
      'right' {
        # Snap Right 50%
        $rect=[NativeWindows+RECT]::new()
        [NativeWindows]::GetWindowRect($hwnd,[ref]$rect)|Out-Null
        $screen=[System.Windows.Forms.Screen]::FromHandle($hwnd).WorkingArea
        $w=[int]($screen.Width / 2)
        $x=$screen.Left + $w
        [NativeWindows]::ShowWindow($hwnd, 9)|Out-Null
        $ok=[NativeWindows]::MoveWindow($hwnd, $x, $screen.Top, $w, $screen.Height, $true)
        [NativeWindows]::SetForegroundWindow($hwnd)|Out-Null
        Out @{ok=[bool]$ok;action='right';pid=$p.Id;processName=$p.ProcessName;actualState="Snapped to right 50% ($x, $($screen.Top), $w x $($screen.Height))"}
      }
      'always_on_top' {
        # Check current topmost style: WS_EX_TOPMOST = 0x00000008
        $currentStyle=[NativeWindows]::GetWindowLong($hwnd, -20)
        $isTopmost=($currentStyle -band 0x00000008) -ne 0
        $setTop=if($a.alwaysOnTop -ne $null){[bool]$a.alwaysOnTop}else{-not $isTopmost}
        $insertAfter=if($setTop){[IntPtr](-1)}else{[IntPtr](-2)} # HWND_TOPMOST (-1) / HWND_NOTOPMOST (-2)
        $ok=[NativeWindows]::SetWindowPos($hwnd, $insertAfter, 0, 0, 0, 0, 3) # SWP_NOMOVE | SWP_NOSIZE
        $afterStyle=[NativeWindows]::GetWindowLong($hwnd, -20)
        $verifiedTop=($afterStyle -band 0x00000008) -ne 0
        Out @{ok=[bool]$ok;action='always_on_top';alwaysOnTop=$verifiedTop;pid=$p.Id;processName=$p.ProcessName;actualState=if($verifiedTop){"Window pinned always-on-top"}else{"Window unpinned from always-on-top"}}
      }
      'monitor_next' {
        $screens=[System.Windows.Forms.Screen]::AllScreens
        if($screens.Count -lt 2){
          Out @{ok=$false;action='monitor_next';actualState='Only one monitor detected on this system'}
        }
        $current=[System.Windows.Forms.Screen]::FromHandle($hwnd)
        $curIdx=[Array]::FindIndex($screens,[Predicate[System.Windows.Forms.Screen]]{param($s) $s.DeviceName -eq $current.DeviceName})
        $nextIdx=($curIdx + 1) % $screens.Count
        $targetArea=$screens[$nextIdx].WorkingArea
        $rect=[NativeWindows+RECT]::new()
        [NativeWindows]::GetWindowRect($hwnd,[ref]$rect)|Out-Null
        [NativeWindows]::ShowWindow($hwnd, 9)|Out-Null
        $w=[Math]::Min(($rect.right - $rect.left), $targetArea.Width)
        $h=[Math]::Min(($rect.bottom - $rect.top), $targetArea.Height)
        $ok=[NativeWindows]::MoveWindow($hwnd, $targetArea.Left, $targetArea.Top, $w, $h, $true)
        [NativeWindows]::SetForegroundWindow($hwnd)|Out-Null
        $newMon=[System.Windows.Forms.Screen]::FromHandle($hwnd)
        Out @{ok=[bool]$ok;action='monitor_next';targetMonitor=$nextIdx;deviceName=$newMon.DeviceName;pid=$p.Id;processName=$p.ProcessName;actualState="Moved to monitor $nextIdx ($($newMon.DeviceName))"}
      }
      'move_to_monitor' {
        $screens=[System.Windows.Forms.Screen]::AllScreens
        if($screens.Count -lt 2){
          Out @{ok=$false;action='move_to_monitor';actualState='Only one monitor detected on this system'}
        }
        $targetIdx=if($a.monitorIndex -ne $null){[int]$a.monitorIndex % $screens.Count}else{0}
        $targetArea=$screens[$targetIdx].WorkingArea
        $rect=[NativeWindows+RECT]::new()
        [NativeWindows]::GetWindowRect($hwnd,[ref]$rect)|Out-Null
        [NativeWindows]::ShowWindow($hwnd, 9)|Out-Null
        $w=[Math]::Min(($rect.right - $rect.left), $targetArea.Width)
        $h=[Math]::Min(($rect.bottom - $rect.top), $targetArea.Height)
        $ok=[NativeWindows]::MoveWindow($hwnd, $targetArea.Left, $targetArea.Top, $w, $h, $true)
        [NativeWindows]::SetForegroundWindow($hwnd)|Out-Null
        $newMon=[System.Windows.Forms.Screen]::FromHandle($hwnd)
        Out @{ok=[bool]$ok;action='move_to_monitor';targetMonitor=$targetIdx;deviceName=$newMon.DeviceName;pid=$p.Id;processName=$p.ProcessName;actualState="Moved to monitor $targetIdx ($($newMon.DeviceName))"}
      }
      default {throw "Unknown window_control action '$($a.action)'"}
     }
   }

   'media_control' {
     WinApi
     $act=([string]$a.action).ToLowerInvariant()
     # 179: VK_MEDIA_PLAY_PAUSE, 176: VK_MEDIA_NEXT_TRACK, 177: VK_MEDIA_PREV_TRACK, 178: VK_MEDIA_STOP
     $vk=switch($act){
       'play_pause' {179}
       'play' {179}
       'pause' {179}
       'next' {176}
       'next_track' {176}
       'previous' {177}
       'prev_track' {177}
       'stop' {178}
       default {179}
     }
     [NativeWindows]::keybd_event([byte]$vk, 0, 0, [UIntPtr]::Zero)
     Start-Sleep -Milliseconds 35
     [NativeWindows]::keybd_event([byte]$vk, 0, 2, [UIntPtr]::Zero)
     Out @{ok=$true;action=$act;keyCode=$vk;actualState="Dispatched media key $act to Windows audio subsystem"}
   }

   'system_volume' {
      WinApi
      $key=if($a.action -eq 'up'){175}elseif($a.action -eq 'down'){174}else{173}
      [NativeWindows]::keybd_event([byte]$key,0,0,[UIntPtr]::Zero)
      Start-Sleep -Milliseconds 35
      [NativeWindows]::keybd_event([byte]$key,0,2,[UIntPtr]::Zero)
      Out @{requested=$a.action;actualState="Adjusted system volume ($($a.action))"}
   }

   'mic_mute' {
      # Mute microphone via CoreAudio endpoint volume or Win+Alt+K shortcut
      WinApi
      try {
        Add-Type -TypeDefinition @'
using System;
using System.Runtime.InteropServices;
[ComImport]
[Guid("5CDF2C82-841E-4546-9722-0CF74078229A")]
[InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
interface IAudioEndpointVolume {
    int f(); int g(); int h(); int i();
    int SetMasterVolumeLevel(float fLevelDB, ref Guid pguidEventContext);
    int SetMasterVolumeLevelScalar(float fLevel, ref Guid pguidEventContext);
    int GetMasterVolumeLevel(out float pfLevelDB);
    int GetMasterVolumeLevelScalar(out float pfLevel);
    int SetMute([MarshalAs(UnmanagedType.Bool)] bool bMute, ref Guid pguidEventContext);
    int GetMute(out bool pbMute);
}
[ComImport]
[Guid("D666063F-1587-4E43-81F1-B948E807363F")]
[InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
interface IMMDevice {
    int Activate(ref Guid id, int clsCtx, int activationParams, [MarshalAs(UnmanagedType.IUnknown)] out object interfacePointer);
}
[ComImport]
[Guid("A95664D2-9614-4F35-A746-DE8DB63617E6")]
[InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
interface IMMDeviceEnumerator {
    int GetDefaultAudioEndpoint(int dataFlow, int role, out IMMDevice endpoint);
}
[ComImport]
[Guid("BCDE0395-E52F-467C-8E3D-C4579291692E")]
class MMDeviceEnumeratorComObject {}
public class MicHelper {
    public static bool SetMute(bool? targetMute) {
        var enumerator = (IMMDeviceEnumerator)(new MMDeviceEnumeratorComObject());
        IMMDevice dev;
        enumerator.GetDefaultAudioEndpoint(1, 1, out dev); // 1 = eCapture
        Guid IID_IAudioEndpointVolume = typeof(IAudioEndpointVolume).GUID;
        object epvObj;
        dev.Activate(ref IID_IAudioEndpointVolume, 23, 0, out epvObj);
        var epv = (IAudioEndpointVolume)epvObj;
        bool cur;
        epv.GetMute(out cur);
        bool n = targetMute.HasValue ? targetMute.Value : !cur;
        Guid ctx = Guid.Empty;
        epv.SetMute(n, ref ctx);
        return n;
    }
}
'@ -ErrorAction SilentlyContinue
        $target=if($a.mute -ne $null){[bool]$a.mute}else{$null}
        $isMuted=[MicHelper]::SetMute($target)
        Out @{ok=$true;muted=$isMuted;actualState=if($isMuted){'Microphone is MUTED'}else{'Microphone is ACTIVE/UNMUTED'}}
      } catch {
        # Fallback to Windows 11 Win+Alt+K shortcut
        [NativeWindows]::keybd_event(91,0,0,[UIntPtr]::Zero) # Win
        [NativeWindows]::keybd_event(18,0,0,[UIntPtr]::Zero) # Alt
        [NativeWindows]::keybd_event(75,0,0,[UIntPtr]::Zero) # K
        Start-Sleep -Milliseconds 30
        [NativeWindows]::keybd_event(75,0,2,[UIntPtr]::Zero)
        [NativeWindows]::keybd_event(18,0,2,[UIntPtr]::Zero)
        [NativeWindows]::keybd_event(91,0,2,[UIntPtr]::Zero)
        Out @{ok=$true;action='toggle';actualState='Dispatched microphone mute shortcut (Win+Alt+K)'}
      }
   }

   'lock_screen' {
     Start-Process -FilePath 'rundll32.exe' -ArgumentList @('user32.dll,LockWorkStation')
     Out @{ok=$true;requested=$true;actualState='Windows workstation session locked'}
   }

   'sleep_pc' {
     Start-Process -FilePath 'rundll32.exe' -ArgumentList @('powrprof.dll,SetSuspendState','0,1,0')
     Out @{ok=$true;requested=$true;actualState='System sleep (SetSuspendState) initiated'}
   }

   'shutdown_pc' {
     $secs=if($a.countdownSeconds){[Math]::Max(0,[int]$a.countdownSeconds)}else{30}
     $reason=if($a.reason){[string]$a.reason}else{'JARVIS Scheduled Shutdown'}
     Start-Process -FilePath 'shutdown.exe' -ArgumentList @('/s', "/t $secs", "/c `"$reason`"")
     Out @{
       ok=$true;
       action='shutdown';
       countdownSeconds=$secs;
       reason=$reason;
       actualState="System shutdown initiated with $secs second countdown (run abort_shutdown to cancel)"
     }
   }

   'restart_pc' {
     $secs=if($a.countdownSeconds){[Math]::Max(0,[int]$a.countdownSeconds)}else{30}
     $reason=if($a.reason){[string]$a.reason}else{'JARVIS Scheduled Restart'}
     Start-Process -FilePath 'shutdown.exe' -ArgumentList @('/r', "/t $secs", "/c `"$reason`"")
     Out @{
       ok=$true;
       action='restart';
       countdownSeconds=$secs;
       reason=$reason;
       actualState="System restart initiated with $secs second countdown (run abort_shutdown to cancel)"
     }
   }

   'abort_shutdown' {
     Start-Process -FilePath 'shutdown.exe' -ArgumentList @('/a')
     Out @{ok=$true;action='abort_shutdown';actualState='Pending system shutdown or restart cancelled successfully'}
   }

   'ui_click_button' {
     Add-Type -AssemblyName UIAutomationClient
     Add-Type -AssemblyName UIAutomationTypes
     $proc=TargetProcess $a
     if($proc.MainWindowHandle -eq 0){throw "Process $($proc.ProcessName) has no visible window"}
     $root=[System.Windows.Automation.AutomationElement]::FromHandle($proc.MainWindowHandle)
     if($null -eq $root){throw 'Window automation tree is inaccessible'}

     $buttonName=[string]$a.name
     # Search for Button with matching Name
     $nameCondition=New-Object System.Windows.Automation.PropertyCondition([System.Windows.Automation.AutomationElement]::NameProperty, $buttonName)
     $target=$root.FindFirst([System.Windows.Automation.TreeScope]::Descendants, $nameCondition)

     # Fallback: search case-insensitive substring
     if($null -eq $target){
       $allButtons=$root.FindAll([System.Windows.Automation.TreeScope]::Descendants, [System.Windows.Automation.Condition]::TrueCondition)
       foreach($el in $allButtons){
         if($el.Current.Name -like "*$buttonName*" -and ($el.Current.ControlType.ProgrammaticName -match 'Button|MenuItem|Hyperlink|ListItem')){
           $target=$el; break
         }
       }
     }

     if($null -eq $target){throw "Button or clickable element '$buttonName' not found in $($proc.ProcessName)"}

     $invPattern=$null
     if($target.TryGetCurrentPattern([System.Windows.Automation.InvokePattern]::Pattern, [ref]$invPattern)){
       $invPattern.Invoke()
       Out @{ok=$true;clicked=$true;buttonName=$buttonName;pid=$proc.Id;processName=$proc.ProcessName;actualState="Clicked button '$buttonName' via InvokePattern"}
     }
     $togPattern=$null
     if($target.TryGetCurrentPattern([System.Windows.Automation.TogglePattern]::Pattern, [ref]$togPattern)){
       $togPattern.Toggle()
       Out @{ok=$true;clicked=$true;buttonName=$buttonName;pid=$proc.Id;processName=$proc.ProcessName;actualState="Toggled control '$buttonName' via TogglePattern"}
     }
     throw "Control '$buttonName' exists but does not support Invoke or Toggle pattern"
   }

   'ui_type_text' {
     Add-Type -AssemblyName UIAutomationClient
     Add-Type -AssemblyName UIAutomationTypes
     Add-Type -AssemblyName System.Windows.Forms
     WinApi

     if($a.name -or $a.pid){
       $proc=TargetProcess $a
       if($proc.MainWindowHandle -ne 0){
         [NativeWindows]::ShowWindow($proc.MainWindowHandle, 9)|Out-Null
         [NativeWindows]::SetForegroundWindow($proc.MainWindowHandle)|Out-Null
         Start-Sleep -Milliseconds 150
       }
     }

     $text=[string]$a.text
     $focused=[System.Windows.Automation.AutomationElement]::FocusedElement
     $usedValuePattern=$false

     if($focused){
       $valPattern=$null
       if($focused.TryGetCurrentPattern([System.Windows.Automation.ValuePattern]::Pattern, [ref]$valPattern)){
         if(-not $valPattern.Current.IsReadOnly){
           $valPattern.SetValue($text)
           $usedValuePattern=$true
           Out @{ok=$true;typed=$true;method='ValuePattern';textLength=$text.Length;actualState="Entered $text.Length characters via ValuePattern"}
         }
       }
     }

     # Fallback: SendKeys
     [System.Windows.Forms.SendKeys]::SendWait($text)
     Out @{ok=$true;typed=$true;method='SendKeys';textLength=$text.Length;actualState="Dispatched $text.Length characters via SendKeys into focused element"}
   }

   'ui_read_window_text' {
     Add-Type -AssemblyName UIAutomationClient
     Add-Type -AssemblyName UIAutomationTypes
     $proc=TargetProcess $a
     if($proc.MainWindowHandle -eq 0){throw "Target process $($proc.ProcessName) has no visible window"}
     $root=[System.Windows.Automation.AutomationElement]::FromHandle($proc.MainWindowHandle)
     if($null -eq $root){throw 'Window automation tree is inaccessible'}

     $limit=if($a.limit){[int]$a.limit}else{100}
     $children=$root.FindAll([System.Windows.Automation.TreeScope]::Descendants, [System.Windows.Automation.Condition]::TrueCondition)
     $lines=@()
     foreach($c in $children){
       if($lines.Count -ge $limit){break}
       try{
         $n=[string]$c.Current.Name
         if($n.Trim().Length -gt 0 -and $lines -notcontains $n){
           $lines += $n.Trim()
         }
       }catch{}
     }
     $textBlock=$lines -join "`n"
     Out @{
       pid=$proc.Id;
       processName=$proc.ProcessName;
       windowTitle=$proc.MainWindowTitle;
       elementCount=$lines.Count;
       text=$textBlock;
       actualState="Extracted $($lines.Count) visible text elements from $($proc.MainWindowTitle)"
     }
   }

   'open_website' {
     Start-Process -FilePath ([string]$a.url)
     Out @{opened=$a.url;actualState="Opened URL $($a.url) in default browser"}
   }

   'youtube_search' {
     $u='https://www.youtube.com/results?search_query='+[uri]::EscapeDataString([string]$a.query)
     Start-Process $u
     Out @{opened=$u;query=$a.query;actualState="Opened YouTube search results for '$($a.query)'"}
   }

   'screen_brightness' {
     $m=Get-CimInstance -Namespace root/WMI -ClassName WmiMonitorBrightnessMethods -ErrorAction Stop|Select-Object -First 1
     if(-not $m){throw 'Brightness control not supported on this monitor'}
     $m|Invoke-CimMethod -MethodName WmiSetBrightness -Arguments @{Timeout=1;Brightness=[byte]$a.percent}|Out-Null
     Out @{brightness=$a.percent;actualState="Set internal display brightness to $($a.percent)%"}
   }

   'system_radio' {
     if($a.device -ne 'wifi'){
       $uri=if($a.device -eq 'bluetooth'){'ms-settings:bluetooth'}else{'ms-settings:network-airplanemode'}
       Start-Process -FilePath $uri
       Out @{status='manual_action_required';device=$a.device;requestedEnabled=$a.enabled;settingsOpened=$uri;actualState="Opened settings page $uri"}
     }
     $identity=[System.Security.Principal.WindowsIdentity]::GetCurrent()
     $principal=New-Object System.Security.Principal.WindowsPrincipal($identity)
     if(-not $principal.IsInRole([System.Security.Principal.WindowsBuiltInRole]::Administrator)){
       throw 'Wi-Fi adapter changes require Administrator rights. Jarvis will not elevate itself.'
     }
     $adapt=Get-NetAdapter -Physical|Where-Object {$_.InterfaceDescription -match 'Wi-Fi|Wireless|802.11'}|Select-Object -First 1
     if(-not $adapt){throw 'Wi-Fi adapter not found'}
     if($a.enabled){Enable-NetAdapter -Name $adapt.Name -Confirm:$false -ErrorAction Stop}else{Disable-NetAdapter -Name $adapt.Name -Confirm:$false -ErrorAction Stop}
     Out @{ok=$true;requiresAdmin=$true;actualState="Wi-Fi adapter $($adapt.Name) $(if($a.enabled){'enabled'}else{'disabled'})"}
   }

   'dark_mode' {
     $reg='HKCU:\Software\Microsoft\Windows\CurrentVersion\Themes\Personalize'
     Set-ItemProperty -Path $reg -Name AppsUseLightTheme -Value ([int](!$a.enabled))
     Set-ItemProperty -Path $reg -Name SystemUsesLightTheme -Value ([int](!$a.enabled))
     Out @{ok=$true;darkMode=[bool]$a.enabled;actualState=if($a.enabled){'Windows dark mode enabled'}else{'Windows light mode enabled'}}
   }

   'open_folder' {
     if(-not (Test-Path -LiteralPath ([string]$a.path) -PathType Container)){throw "Folder not found: $($a.path)"}
     Start-Process -FilePath 'explorer.exe' -ArgumentList @([string]$a.path)
     Out @{opened=$a.path;actualState="Opened Explorer in $($a.path)"}
   }

   'find_file' {
     $searchName = [string]$a.name
     $roots = if($a.root){
       if(-not(Test-Path -LiteralPath ([string]$a.root) -PathType Container)){throw "Search root missing: $($a.root)"}
       @([string]$a.root)
     } else {
       @(
         "$env:USERPROFILE\Downloads",
         "$env:USERPROFILE\Desktop",
         [Environment]::GetFolderPath('MyDocuments'),
         "$env:USERPROFILE\Projects",
         "$env:USERPROFILE\source"
       ) | Where-Object { $_ -and (Test-Path -LiteralPath $_ -PathType Container) }
     }
     $fileItems = New-Object 'System.Collections.Generic.List[string]'
     $dirItems = New-Object 'System.Collections.Generic.List[string]'
     foreach($r in $roots){
       if($dirItems.Count -lt 15){
         Get-ChildItem -LiteralPath $r -Directory -Depth 3 -ErrorAction SilentlyContinue |
           Where-Object { $_.Name -like ('*'+$searchName+'*') -and $_.FullName -notmatch '\\(?:node_modules|\.git|\.next|dist)\\' } |
           Select-Object -First 15 |
           ForEach-Object { if(-not $dirItems.Contains($_.FullName)){ [void]$dirItems.Add($_.FullName) } }
       }
       if($fileItems.Count -lt 30){
         Get-ChildItem -LiteralPath $r -File -Depth 4 -ErrorAction SilentlyContinue |
           Where-Object { $_.Name -like ('*'+$searchName+'*') -and $_.FullName -notmatch '\\(?:node_modules|\.git|\.next|dist)\\' } |
           Select-Object -First 30 |
           ForEach-Object { if(-not $fileItems.Contains($_.FullName)){ [void]$fileItems.Add($_.FullName) } }
       }
     }
     $allMatches = @($dirItems.ToArray() + $fileItems.ToArray())
     Out @{
       files=@($fileItems.ToArray());
       directories=@($dirItems.ToArray());
       matches=$allMatches;
       truncated=($fileItems.Count -ge 30 -or $dirItems.Count -ge 15);
       actualState="Found $($allMatches.Count) matching items ($($dirItems.Count) folders, $($fileItems.Count) files)"
     }
   }

   'open_file' {
     if(-not(Test-Path -LiteralPath ([string]$a.path) -PathType Leaf)){throw "File not found: $($a.path)"}
     Start-Process -FilePath ([string]$a.path)
     Out @{opened=$a.path;actualState="Launched file $($a.path)"}
   }

   'move_file' {
     if(-not(Test-Path -LiteralPath ([string]$a.source) -PathType Leaf)){throw "Source file missing: $($a.source)"}
     Move-Item -LiteralPath ([string]$a.source) -Destination ([string]$a.destination) -ErrorAction Stop
     $moved=(Test-Path -LiteralPath ([string]$a.destination) -PathType Leaf)
     Out @{moved=$moved;actualState="Moved $($a.source) to $($a.destination)"}
   }

   'delete_file' {
     Add-Type -AssemblyName Microsoft.VisualBasic
     [Microsoft.VisualBasic.FileIO.FileSystem]::DeleteFile([string]$a.path,'OnlyErrorDialogs','SendToRecycleBin')
     $gone=-not(Test-Path -LiteralPath ([string]$a.path))
     Out @{recycled=$gone;actualState="Moved $($a.path) to Windows Recycle Bin"}
   }

   'clipboard_read' {
     Add-Type -AssemblyName System.Windows.Forms
     $t=[System.Windows.Forms.Clipboard]::GetText()
     Out @{text=$t;length=$t.Length;actualState="Read $($t.Length) characters from clipboard"}
   }

   'clipboard_write' {
     Set-Clipboard -Value ([string]$a.text)
     Out @{written=$true;length=([string]$a.text).Length;actualState="Wrote $([string]$a.text).Length characters to clipboard"}
   }

   'screenshot' {
     Add-Type -AssemblyName System.Windows.Forms
     Add-Type -AssemblyName System.Drawing
     $rect=[System.Windows.Forms.SystemInformation]::VirtualScreen
     $bmp=New-Object System.Drawing.Bitmap($rect.Width,$rect.Height)
     $g=[System.Drawing.Graphics]::FromImage($bmp)
     $g.CopyFromScreen($rect.Left,$rect.Top,0,0,$bmp.Size)
     $file=Join-Path ([Environment]::GetFolderPath('MyPictures')) ('Jarvis-'+(Get-Date -Format 'yyyyMMdd-HHmmss')+'.png')
     $bmp.Save($file)
     $g.Dispose()
     $bmp.Dispose()
     Out @{path=$file;actualState="Saved screenshot to $file"}
   }

   'ui_inspect' {
      Add-Type -AssemblyName UIAutomationClient
      Add-Type -AssemblyName UIAutomationTypes
      $proc=TargetProcess $a
      if($proc.MainWindowHandle -eq 0){throw "Target process $($proc.ProcessName) has no accessible main window"}
      $root=[System.Windows.Automation.AutomationElement]::FromHandle($proc.MainWindowHandle)
      if($null -eq $root){throw 'Target window is inaccessible'}
      $limit=[Math]::Min(100,[Math]::Max(1,[int]$a.limit));if(-not $a.limit){$limit=60}
      $found=New-Object 'System.Collections.ArrayList'
      $queue=New-Object 'System.Collections.Queue'
      $queue.Enqueue(@{element=$root;depth=0})
      $scanned=0
      while($queue.Count -gt 0 -and $found.Count -lt $limit -and $scanned -lt 500){
        $next=$queue.Dequeue()
        $scanned++
        if($next.depth -ge 6){continue}
        try{$children=$next.element.FindAll([System.Windows.Automation.TreeScope]::Children,[System.Windows.Automation.Condition]::TrueCondition)}catch{continue}
        foreach($control in $children){
          if($found.Count -ge $limit){break}
          try{
            $cur=$control.Current
            $controlId=[string]$cur.AutomationId
            $display=[string]$cur.Name
            $ctype=[string]$cur.ControlType.ProgrammaticName
            if($controlId -or $display){
              [void]$found.Add(@{
                automationId=$controlId;
                name=$display.Substring(0,[Math]::Min(160,$display.Length));
                controlType=$ctype;
                enabled=[bool]$cur.IsEnabled
              })
            }
            if($next.depth -lt 5){$queue.Enqueue(@{element=$control;depth=$next.depth+1})}
          }catch{}
        }
      }
      Out @{
        pid=$proc.Id;
        processName=$proc.ProcessName;
        windowTitle=$proc.MainWindowTitle;
        controls=@($found.ToArray());
        truncated=($found.Count -ge $limit -or $queue.Count -gt 0);
        actualState="Inspected $($found.Count) controls in $($proc.MainWindowTitle)"
      }
   }

   'ui_automation' {
      Add-Type -AssemblyName UIAutomationClient
      Add-Type -AssemblyName UIAutomationTypes
      $proc=TargetProcess $a
      if($proc.MainWindowHandle -eq 0){throw "Target process $($proc.ProcessName) has no accessible main window"}
      $root=[System.Windows.Automation.AutomationElement]::FromHandle($proc.MainWindowHandle)
      if($null -eq $root){throw 'Target window is inaccessible'}
      $condition=New-Object System.Windows.Automation.PropertyCondition([System.Windows.Automation.AutomationElement]::AutomationIdProperty,[string]$a.automationId)
      $target=$root.FindFirst([System.Windows.Automation.TreeScope]::Descendants,$condition)
      if($null -eq $target){throw "AutomationId '$($a.automationId)' not found in selected window"}
      if($a.expectedName -and [string]$target.Current.Name -cne [string]$a.expectedName){throw 'Control name changed; inspect again before clicking'}
      $patternId=switch([string]$a.action){
        'invoke' {[System.Windows.Automation.InvokePattern]::Pattern}
        'toggle' {[System.Windows.Automation.TogglePattern]::Pattern}
        'set_value' {[System.Windows.Automation.ValuePattern]::Pattern}
      }
      $pattern=$null
      if(-not $target.TryGetCurrentPattern($patternId,[ref]$pattern)){throw 'Control does not expose requested UI Automation pattern'}
      switch([string]$a.action){
        'invoke' {$pattern.Invoke()}
        'toggle' {$pattern.Toggle()}
        'set_value' {if($pattern.Current.IsReadOnly){throw 'Control is read-only'};$pattern.SetValue([string]$a.value)}
      }
      Out @{ok=$true;pid=$proc.Id;automationId=$a.automationId;action=$a.action;actualState="Executed $($a.action) on automationId $($a.automationId)"}
   }

   default {throw "Unknown or blocked tool '$name'"}
  }
}catch{ @{error=$_.Exception.Message;actualState='Execution aborted due to error'}|ConvertTo-Json -Compress;exit 1}
, ''
      if ($q -eq $before) { break }
    }
    return (($q -replace '\s+', ' ').Trim().ToLowerInvariant())
  }

  function U([string]$esc) {
    return [regex]::Unescape($esc)
  }

  function FindExecutable([string[]]$candidates) {
    foreach($c in $candidates){
      if([string]::IsNullOrWhiteSpace($c)){ continue }
      if(Test-Path -LiteralPath $c){ return $c }
      $cmd = Get-Command $c -ErrorAction SilentlyContinue | Select-Object -First 1
      if($cmd -and $cmd.Source){ return $cmd.Source }
      $leaf = [System.IO.Path]::GetFileName($c)
      foreach($regRoot in @('HKCU:\Software\Microsoft\Windows\CurrentVersion\App Paths','HKLM:\Software\Microsoft\Windows\CurrentVersion\App Paths')){
        $regKey = Join-Path $regRoot $leaf
        if(Test-Path -LiteralPath $regKey){
          try {
            $regVal = (Get-ItemProperty -LiteralPath $regKey -ErrorAction SilentlyContinue).'(default)'
            if($regVal -and (Test-Path -LiteralPath ([string]$regVal).Trim('"'))){
              return ([string]$regVal).Trim('"')
            }
          } catch {}
        }
      }
    }
    return $null
  }

  function FindRunningAppWindow([string[]]$procNames, [string[]]$titleKeywords) {
    $all = @(Get-Process -ErrorAction SilentlyContinue | Where-Object { $_.MainWindowHandle -ne 0 })
    foreach($pn in $procNames){
      if([string]::IsNullOrWhiteSpace($pn)){ continue }
      $hit = @($all | Where-Object { $_.ProcessName -ieq $pn -or $_.ProcessName -like ('*'+$pn+'*') })
      $titled = @($hit | Where-Object { $_.MainWindowTitle.Trim().Length -gt 0 })
      if($titled.Count -gt 0){ return $titled[0] }
      if($hit.Count -gt 0){ return $hit[0] }
    }
    foreach($tk in $titleKeywords){
      if([string]::IsNullOrWhiteSpace($tk)){ continue }
      $hit = @($all | Where-Object { $_.MainWindowTitle -like ('*'+$tk+'*') })
      if($hit.Count -gt 0){ return $hit[0] }
    }
    return $null
  }

  function TargetProcess($argsInput) {
    if($argsInput.pid){
      $p = Get-Process -Id ([int]$argsInput.pid) -ErrorAction SilentlyContinue
      if(-not $p){throw "Process with PID $($argsInput.pid) not found"}
      return $p
    }
    if(-not $argsInput.name){throw 'Provide app name or PID'}
    $search=([string]$argsInput.name).Trim()
    $lower=$search.ToLowerInvariant() -replace '^(?:the|my)\s+','' -replace '\s+(?:window|app|application)$',''
    $aliasMap = @{
      'vs code' = @('Code','Visual Studio Code');
      'vscode' = @('Code','Visual Studio Code');
      'vs cod' = @('Code','Visual Studio Code');
      'vscod' = @('Code','Visual Studio Code');
      'visual studio code' = @('Code','Visual Studio Code');
      'code' = @('Code','Visual Studio Code');
      'chrome' = @('chrome','Google Chrome');
      'google chrome' = @('chrome','Google Chrome');
      'edge' = @('msedge','Microsoft Edge');
      'microsoft edge' = @('msedge','Microsoft Edge');
      'calc' = @('CalculatorApp','Calculator');
      'calculator' = @('CalculatorApp','Calculator');
      'notepad' = @('Notepad','notepad');
      'terminal' = @('WindowsTerminal','Terminal','Windows PowerShell');
      'windows terminal' = @('WindowsTerminal','Terminal');
      'task manager' = @('Taskmgr','Task Manager');
      'paint' = @('mspaint','Paint');
      'settings' = @('SystemSettings','Settings')
    }
    $terms = @($search, $search.Replace(' ',''))
    if($aliasMap.ContainsKey($lower)){
      $terms = @($aliasMap[$lower]) + $terms
    }

    $visible = @(Get-Process -ErrorAction SilentlyContinue | Where-Object {$_.MainWindowHandle -ne 0})
    $found = @()
    foreach($t in $terms){
      if([string]::IsNullOrWhiteSpace($t)){ continue }
      $found = @($visible | Where-Object {$_.ProcessName -ieq $t -or $_.ProcessName -like ('*'+$t+'*') -or $_.MainWindowTitle -like ('*'+$t+'*')})
      if($found.Count -gt 0){ break }
    }
    if($found.Count -eq 0){
      $allProcs = @(Get-Process -ErrorAction SilentlyContinue)
      foreach($t in $terms){
        if([string]::IsNullOrWhiteSpace($t)){ continue }
        $found = @($allProcs | Where-Object {$_.ProcessName -ieq $t -or $_.ProcessName -like ('*'+$t+'*')})
        if($found.Count -gt 0){ break }
      }
    }
    if($found.Count -eq 0){throw "No running window or process found for '$search'"}
    $titled=@($found | Where-Object {$_.MainWindowTitle.Trim().Length -gt 0})
    if($titled.Count -gt 0){return $titled[0]}
    return $found[0]
  }

  function EditDistance([string]$left,[string]$right) {
    $previous=@(0..$right.Length)
    for($i=1;$i -le $left.Length;$i++){
      $current=New-Object int[] ($right.Length+1)
      $current[0]=$i
      for($j=1;$j -le $right.Length;$j++){
        $cost=if($left[$i-1] -eq $right[$j-1]){0}else{1}
        $current[$j]=[Math]::Min([Math]::Min($current[$j-1]+1,$previous[$j]+1),$previous[$j-1]+$cost)
      }
      $previous=$current
    }
    return $previous[$right.Length]
  }

  function WinApi {
   if(-not ('NativeWindows' -as [type])) {
    Add-Type -TypeDefinition @'
using System;
using System.Runtime.InteropServices;
public class NativeWindows {
 [DllImport("user32.dll")] public static extern bool ShowWindow(IntPtr h,int cmd);
 [DllImport("user32.dll")] public static extern bool IsZoomed(IntPtr h);
 [DllImport("user32.dll")] public static extern bool SetForegroundWindow(IntPtr h);
 [DllImport("user32.dll")] public static extern bool GetWindowRect(IntPtr h,out RECT r);
 [DllImport("user32.dll")] public static extern bool MoveWindow(IntPtr h,int x,int y,int w,int hgt,bool repaint);
 [DllImport("user32.dll")] public static extern IntPtr MonitorFromWindow(IntPtr hwnd,uint flags);
 [DllImport("user32.dll")] public static extern void keybd_event(byte key,byte scan,int flags,UIntPtr info);
 [DllImport("user32.dll")] public static extern bool SetWindowPos(IntPtr hWnd, IntPtr hWndInsertAfter, int X, int Y, int cx, int cy, uint uFlags);
 [DllImport("user32.dll")] public static extern uint GetWindowLong(IntPtr hWnd, int nIndex);
 [DllImport("user32.dll")] public static extern bool IsWindowVisible(IntPtr hWnd);
 [DllImport("user32.dll")] public static extern IntPtr GetForegroundWindow();
 [StructLayout(LayoutKind.Sequential)] public struct RECT {public int left,top,right,bottom;}
}
'@
   }
  }

  switch($name){
   'list_installed_apps' {
     $apps=@(AppList)
     Out @{apps=$apps; count=$apps.Count; status='ok'; actualState='Enumerated installed Start Menu and UWP applications'}
   }

   'open_app' {
    $rawQ=([string]$a.name).Trim()
    $workspaceArg=if($a.workspace){([string]$a.workspace).Trim()}else{''}
    $verbPat = "^(?:open|launch|start|run|khol\s+do|kholo|chalao|chalu\s+karo|$(U '\u0916\u094B\u0932\u094B')|$(U '\u0916\u094B\u0932\u0947\u0902')|$(U '\u06A9\u06BE\u0648\u0644\u0648'))\s+"
    $q=$rawQ.ToLowerInvariant() -replace $verbPat,''
    $q=$q -replace '^(?:the|an|a)\s+',''
    $q=$q.Trim()

    WinApi

    # Structured known desktop app specs so process verification & executable discovery work across standard Windows installs
    $knownApps = @(
      @{
        keys=@('code','vscode','vs code','vs cod','vscod','vs-code','visual studio code','microsoft vs code','vs studio code','code editor','vs');
        display='Visual Studio Code';
        procNames=@('Code');
        titleKeys=@('Visual Studio Code');
        candidates=@(
          "$env:LOCALAPPDATA\Programs\Microsoft VS Code\Code.exe",
          "$env:ProgramFiles\Microsoft VS Code\Code.exe",
          "${env:ProgramFiles(x86)}\Microsoft VS Code\Code.exe",
          "$env:APPDATA\Microsoft\Windows\Start Menu\Programs\Visual Studio Code\Visual Studio Code.lnk",
          "$env:ProgramData\Microsoft\Windows\Start Menu\Programs\Visual Studio Code\Visual Studio Code.lnk",
          'Code.exe',
          'code.cmd'
        )
      },
      @{
        keys=@('chrome','google chrome',(U '\u06A9\u0631\u0648\u0645'),(U '\u06AF\u0648\u06AF\u0644\u0020\u06A9\u0631\u0648\u0645'),(U '\u0915\u094D\u0930\u094B\u092E'));
        display='Google Chrome';
        procNames=@('chrome');
        titleKeys=@('Google Chrome');
        candidates=@(
          "$env:ProgramFiles\Google\Chrome\Application\chrome.exe",
          "${env:ProgramFiles(x86)}\Google\Chrome\Application\chrome.exe",
          "$env:LOCALAPPDATA\Google\Chrome\Application\chrome.exe",
          'chrome.exe'
        )
      },
      @{
        keys=@('edge','microsoft edge','msedge');
        display='Microsoft Edge';
        procNames=@('msedge');
        titleKeys=@('Microsoft Edge');
        candidates=@(
          "$env:ProgramFiles\Microsoft\Edge\Application\msedge.exe",
          "${env:ProgramFiles(x86)}\Microsoft\Edge\Application\msedge.exe",
          "$env:LOCALAPPDATA\Microsoft\Edge\Application\msedge.exe",
          'msedge.exe'
        )
      },
      @{
        keys=@('calc','calculator','the calculator','hisaab','hisab',(U '\u062D\u0633\u0627\u0628'),(U '\u06A9\u06CC\u0644\u06A9\u0648\u0644\u06CC\u0679\u0631'),(U '\u0917\u0923\u0915'),(U '\u0915\u0948\u0932\u0915\u0941\u0932\u0947\u091F\u0930'));
        display='Calculator';
        procNames=@('CalculatorApp','calc');
        titleKeys=@('Calculator');
        candidates=@('calc.exe')
      },
      @{
        keys=@('notepad','note','khat','likho',(U '\u0646\u0648\u0679\u0020\u067E\u06CC\u0688'),(U '\u062A\u062D\u0631\u06CC\u0631'),(U '\u0928\u094B\u091F\u092A\u0948\u0921'));
        display='Notepad';
        procNames=@('Notepad','notepad');
        titleKeys=@('Notepad');
        candidates=@('notepad.exe')
      },
      @{
        keys=@('explorer','file explorer','files','dastavez','failein',(U '\u0641\u0627\u0626\u0644\u06CC\u06BA'),(U '\u0627\u06CC\u06A9\u0633\u067E\u0644\u0648\u0631\u0631'),(U '\u092B\u093C\u093E\u0907\u0932\u0947\u0902'));
        display='File Explorer';
        procNames=@(); # explorer.exe always runs as shell; launch a new window unless folder specified
        titleKeys=@('File Explorer');
        candidates=@('explorer.exe')
      },
      @{
        keys=@('task manager','taskmgr','kam',(U '\u0679\u0627\u0633\u06A9\u0020\u0645\u06CC\u0646\u06CC\u062C\u0631'),(U '\u091F\u093E\u0938\u094D\u0915\u0020\u092E\u0948\u0928\u0947\u091C\u0930'));
        display='Task Manager';
        procNames=@('Taskmgr');
        titleKeys=@('Task Manager');
        candidates=@('taskmgr.exe')
      },
      @{
        keys=@('cmd','command prompt',(U '\u06A9\u0645\u0627\u0646\u0688\u0020\u067E\u0631\u0627\u0645\u067E\u0679'));
        display='Command Prompt';
        procNames=@('cmd');
        titleKeys=@('Command Prompt');
        candidates=@('cmd.exe')
      },
      @{
        keys=@('terminal','windows terminal','wt',(U '\u0679\u0631\u0645\u06CC\u0646\u0644'),(U '\u091F\u0930\u094D\u092E\u093F\u0928\u0932'));
        display='Windows Terminal';
        procNames=@('WindowsTerminal');
        titleKeys=@('Windows PowerShell','Terminal','Command Prompt');
        candidates=@('wt.exe')
      },
      @{
        keys=@('powershell','pwsh');
        display='PowerShell';
        procNames=@('powershell','pwsh');
        titleKeys=@('PowerShell');
        candidates=@('powershell.exe')
      },
      @{
        keys=@('paint','drawing','mspaint',(U '\u067E\u06CC\u0646\u0679'),(U '\u092A\u0947\u0902\u091F'));
        display='Paint';
        procNames=@('mspaint');
        titleKeys=@('Paint');
        candidates=@('mspaint.exe')
      },
      @{
        keys=@('settings','setting','tanzimat',(U '\u0633\u06CC\u0679\u0646\u06AF\u0632'),(U '\u062A\u0646\u0638\u06CC\u0645\u0627\u062A'),(U '\u0938\u0947\u091F\u093F\u0902\u0917\u094D\u0938'));
        display='Windows Settings';
        procNames=@('SystemSettings');
        titleKeys=@('Settings');
        candidates=@('ms-settings:')
      },
      @{
        keys=@('control panel');
        display='Control Panel';
        procNames=@();
        titleKeys=@('Control Panel');
        candidates=@('control.exe')
      },
      @{
        keys=@('camera','tasveer',(U '\u06A9\u06CC\u0645\u0631\u06C1'),(U '\u0915\u0948\u092E\u0930\u093E'));
        display='Camera';
        procNames=@('WindowsCamera');
        titleKeys=@('Camera');
        candidates=@('microsoft.windows.camera:')
      }
    )

    $matchedSpec = $knownApps | Where-Object { $_.keys -contains $q } | Select-Object -First 1

    $targetLaunch = $null
    $targetName = $q
    $verifyProcs = @($q)
    $verifyTitles = @($q)

    if($matchedSpec){
      $targetName = [string]$matchedSpec.display
      $verifyProcs = @($matchedSpec.procNames)
      $verifyTitles = @($matchedSpec.titleKeys)

      # Focus already running instance instead of launching duplicates (unless workspace/folder was explicitly requested)
      if([string]::IsNullOrWhiteSpace($workspaceArg) -and ($verifyProcs.Count -gt 0 -or $verifyTitles.Count -gt 0)){
        $existing = FindRunningAppWindow $verifyProcs $verifyTitles
        if($existing){
          [NativeWindows]::ShowWindow($existing.MainWindowHandle, 9) | Out-Null
          [NativeWindows]::SetForegroundWindow($existing.MainWindowHandle) | Out-Null
          Out @{
            status='already_running';
            alreadyRunning=$true;
            verified=$true;
            app=$targetName;
            pid=$existing.Id;
            processName=$existing.ProcessName;
            windowTitle=$existing.MainWindowTitle;
            actualState="$targetName is already running. Brought it to the front ($($existing.MainWindowTitle)).";
            message="$targetName is already running. Bringing it forward."
          }
        }
      }

      foreach($cand in $matchedSpec.candidates){
        if($cand.EndsWith(':')){
          $targetLaunch = $cand
          break
        }
        $resolvedExe = FindExecutable @($cand)
        if($resolvedExe){
          $targetLaunch = $resolvedExe
          break
        }
      }
    }

    if(-not $targetLaunch){
      # Search Start Menu and UWP apps
      $apps=@(AppList)
      $ranked=@($apps | ForEach-Object {
        $label=[string]$_.name
        $lower=$label.ToLowerInvariant()
        $score=if($lower -eq $q){0}
               elseif($lower.StartsWith($q)){1}
               elseif($lower.Contains($q)){2}
               else{
                 $dist=EditDistance $lower $q
                 if($dist -le [Math]::Max(2, [Math]::Ceiling($q.Length * 0.3))){3 + $dist}else{100}
               }
        if($score -lt 100){@{name=$label;id=$_.id;type=$_.type;score=$score}}
      } | Sort-Object score,name)

      if($a.selection){
        $chosen=$ranked | Where-Object {$_.id -eq $a.selection} | Select-Object -First 1
      } elseif($ranked.Count -gt 0 -and $ranked[0].score -le 3){
        $chosen=$ranked[0]
      } elseif($ranked.Count -gt 1 -and $ranked[0].score -gt 3){
        Out @{
          status='ambiguous';
          verified=$false;
          choices=@($ranked | Select-Object -First 6);
          actualState="Multiple possible applications found matching '$rawQ'";
          message="Multiple apps matched '$rawQ'. Please specify which one."
        }
      } else {
        Out @{
          status='not_found';
          verified=$false;
          query=$rawQ;
          actualState="No application matching '$rawQ' was found in Start Menu or UWP index";
          message="Could not find an application matching '$rawQ'. Check the name or installed programs."
        }
      }

      if(-not $chosen){
        Out @{
          status='not_found';
          verified=$false;
          query=$rawQ;
          actualState="No application matching '$rawQ' was found in Start Menu or UWP index";
          message="Could not find an application matching '$rawQ'."
        }
      }

      $targetName = [string]$chosen.name
      $verifyProcs = @($verifyProcs + $targetName)
      $verifyTitles = @($verifyTitles + $targetName)

      # Check if matched app is already running
      if([string]::IsNullOrWhiteSpace($workspaceArg)){
        $existingMatched = FindRunningAppWindow $verifyProcs $verifyTitles
        if($existingMatched){
          [NativeWindows]::ShowWindow($existingMatched.MainWindowHandle, 9) | Out-Null
          [NativeWindows]::SetForegroundWindow($existingMatched.MainWindowHandle) | Out-Null
          Out @{
            status='already_running';
            alreadyRunning=$true;
            verified=$true;
            app=$targetName;
            pid=$existingMatched.Id;
            processName=$existingMatched.ProcessName;
            windowTitle=$existingMatched.MainWindowTitle;
            actualState="$targetName is already running. Brought it to the front ($($existingMatched.MainWindowTitle)).";
            message="$targetName is already running. Bringing it forward."
          }
        }
      }

      $id = [string]$chosen.id
      if($id.EndsWith('.lnk')){
        $targetLaunch = $id
      } else {
        $targetLaunch = "shell:AppsFolder\$id"
      }
    }

    # Execute Launch (with safe quoting for paths containing spaces)
    try {
      if($targetLaunch.StartsWith('shell:AppsFolder\')){
        Start-Process -FilePath 'explorer.exe' -ArgumentList @($targetLaunch)
      } elseif(-not [string]::IsNullOrWhiteSpace($workspaceArg)){
        $resolvedWs = $workspaceArg.Trim('"')
        $safeWs = "`"$resolvedWs`""
        if($targetLaunch -like '*.cmd' -or $targetLaunch -like '*.bat'){
          Start-Process -FilePath 'cmd.exe' -ArgumentList @('/c', "`"$targetLaunch`" $safeWs") -WindowStyle Hidden
        } else {
          Start-Process -FilePath $targetLaunch -ArgumentList @($safeWs)
        }
      } else {
        if($targetLaunch -like '*.cmd' -or $targetLaunch -like '*.bat'){
          Start-Process -FilePath 'cmd.exe' -ArgumentList @('/c', "`"$targetLaunch`"") -WindowStyle Hidden
        } else {
          Start-Process -FilePath $targetLaunch
        }
      }
    } catch [System.UnauthorizedAccessException] {
      Out @{
        status='permission_denied';
        verified=$false;
        error=$_.Exception.Message;
        actualState="Permission denied when launching '$targetLaunch'";
        message="Permission denied starting ${targetName}: $($_.Exception.Message)"
      }
    } catch [System.ComponentModel.Win32Exception] {
      $errCode = $_.Exception.NativeErrorCode
      $errStatus = if($errCode -eq 5){'permission_denied'}elseif($errCode -eq 2 -or $errCode -eq 3){'not_installed'}else{'launch_failed'}
      Out @{
        status=$errStatus;
        verified=$false;
        error=$_.Exception.Message;
        actualState="Win32 launch error ($errStatus) for '$targetLaunch'";
        message="Failed to start ${targetName} ($errStatus): $($_.Exception.Message)"
      }
    } catch {
      Out @{
        status='launch_failed';
        verified=$false;
        error=$_.Exception.Message;
        actualState="Failed to spawn '$targetLaunch'";
        message="Failed to start ${targetName}: $($_.Exception.Message)"
      }
    }

    # Post-Verification Loop: Verify that the real target process/window initialized (including Electron handoff)
    $verified = $false
    $procInfo = $null
    for($i=0;$i -lt 28;$i++){
      Start-Sleep -Milliseconds 150
      $proc = FindRunningAppWindow $verifyProcs $verifyTitles
      if(-not $proc){
        try { $proc = TargetProcess @{name=$targetName} } catch {}
      }
      if($proc -and $proc.MainWindowHandle -ne 0){
        [NativeWindows]::ShowWindow($proc.MainWindowHandle, 9) | Out-Null
        [NativeWindows]::SetForegroundWindow($proc.MainWindowHandle) | Out-Null
        $verified = $true
        $procInfo = @{pid=$proc.Id; processName=$proc.ProcessName; windowTitle=$proc.MainWindowTitle}
        break
      }
    }

    # Secondary check: did process launch without a MainWindowHandle yet?
    if(-not $verified){
      foreach($pn in $verifyProcs){
        if([string]::IsNullOrWhiteSpace($pn)){ continue }
        $bgProc = Get-Process -ErrorAction SilentlyContinue | Where-Object { $_.ProcessName -ieq $pn -or $_.ProcessName -like ('*'+$pn+'*') } | Select-Object -First 1
        if($bgProc){
          $verified = $true
          $procInfo = @{pid=$bgProc.Id; processName=$bgProc.ProcessName; windowTitle=$bgProc.MainWindowTitle}
          break
        }
      }
    }

    Out @{
      status='opened';
      verified=$verified;
      alreadyRunning=$false;
      app=$targetName;
      pid=if($procInfo){$procInfo.pid}else{$null};
      processName=if($procInfo){$procInfo.processName}else{$null};
      windowTitle=if($procInfo){$procInfo.windowTitle}else{''};
      actualState=if($verified -and $procInfo.windowTitle){"Process $($procInfo.processName) (PID $($procInfo.pid)) active ($($procInfo.windowTitle))"}elseif($verified){"Process $($procInfo.processName) (PID $($procInfo.pid)) running"}else{'Process launched cleanly; window still initializing'};
      message=if($workspaceArg){"Opened $targetName with workspace $workspaceArg."}else{"Opened $targetName."}
    }
   }

   'list_running_apps' {
     $procs=@(Get-Process | Where-Object {$_.MainWindowHandle -ne 0} | Select-Object ProcessName,Id,MainWindowTitle)
     Out @{apps=$procs;count=$procs.Count;actualState="Enumerated $($procs.Count) visible desktop windows"}
   }

   'close_app' {
     $p=TargetProcess $a
     $pidNum=$p.Id
     $nameStr=$p.ProcessName
     $closed=$p.CloseMainWindow()
     if(-not $closed){try{$p.Kill();$closed=$true}catch{}}
     Start-Sleep -Milliseconds 250
     $stillRunning=(Get-Process -Id $pidNum -ErrorAction SilentlyContinue) -ne $null
     Out @{
       requested=$closed;
       closed=(-not $stillRunning);
       pid=$pidNum;
       processName=$nameStr;
       actualState=if(-not $stillRunning){"Process $nameStr (PID $pidNum) terminated"}else{"Process $nameStr still running"}
     }
   }

   'focus_app' {
     $p=TargetProcess $a
     WinApi
     $hwnd=$p.MainWindowHandle
     [NativeWindows]::ShowWindow($hwnd,9)|Out-Null
     $ok=[NativeWindows]::SetForegroundWindow($hwnd)
     $fg=[NativeWindows]::GetForegroundWindow()
     Out @{
       focused=($fg -eq $hwnd -or $ok);
       processName=$p.ProcessName;
       pid=$p.Id;
       title=$p.MainWindowTitle;
       actualState="Window $($p.MainWindowTitle) brought to foreground"
     }
   }

   'open_settings' {
     $p=if($a.page){[string]$a.page}else{''}
     $uri=if($p -and $p -notmatch '^ms-settings:'){'ms-settings:'+$p}elseif($p){$p}else{'ms-settings:'}
     Start-Process -FilePath $uri
     Out @{status='opened';settingsPage=$uri;actualState="Dispatched Windows settings protocol $uri"}
   }

   'window_control' {
     Add-Type -AssemblyName System.Windows.Forms -ErrorAction SilentlyContinue
     WinApi

     # Global shell window commands that do not target a specific process
     if($a.action -eq 'minimize_all'){
       $shell=New-Object -ComObject Shell.Application
       $shell.MinimizeAll()
       Out @{ok=$true;action='minimize_all';actualState='All desktop windows minimized to taskbar';message='Minimized all windows.'}
     }
     if($a.action -eq 'restore_all'){
       $shell=New-Object -ComObject Shell.Application
       $shell.UndoMinimizeALL()
       Out @{ok=$true;action='restore_all';actualState='All minimized windows restored';message='Restored all windows.'}
     }

     # Target specific window
     $p = $null
     try {
       $p = TargetProcess $a
     } catch {
       Out @{
         status='not_found';
         verified=$false;
         error=$_.Exception.Message;
         actualState="Window matching '$($a.name)' not found";
         message="Could not find an open window for '$($a.name)'."
       }
     }
     if($p.MainWindowHandle -eq 0){
       Out @{
         status='no_window';
         verified=$false;
         actualState="Process '$($p.ProcessName)' has no visible top-level window";
         message="Process '$($p.ProcessName)' is running in the background without a visible window."
       }
     }
     $hwnd=$p.MainWindowHandle

     switch($a.action){
      'minimize' {
        $ok=[NativeWindows]::ShowWindow($hwnd,6)
        Out @{ok=[bool]$ok;action='minimize';pid=$p.Id;processName=$p.ProcessName;actualState='Window minimized'}
      }
      'maximize' {
        [NativeWindows]::ShowWindow($hwnd,3)|Out-Null
        [NativeWindows]::SetForegroundWindow($hwnd)|Out-Null
        Start-Sleep -Milliseconds 100
        $isMax=[NativeWindows]::IsZoomed($hwnd)
        Out @{ok=$true;verified=$isMax;action='maximize';pid=$p.Id;processName=$p.ProcessName;windowTitle=$p.MainWindowTitle;actualState="Maximized $($p.ProcessName) ($($p.MainWindowTitle))"}
      }
      'restore' {
        [NativeWindows]::ShowWindow($hwnd,9)|Out-Null
        $ok=[NativeWindows]::SetForegroundWindow($hwnd)
        Out @{ok=[bool]$ok;action='restore';pid=$p.Id;processName=$p.ProcessName;actualState='Window restored'}
      }
      'close' {
        $ok=$p.CloseMainWindow()
        Start-Sleep -Milliseconds 200
        $stillAlive=(Get-Process -Id $p.Id -ErrorAction SilentlyContinue) -ne $null
        Out @{ok=[bool]$ok;action='close';pid=$p.Id;processName=$p.ProcessName;actualState=if(-not $stillAlive){'Window closed'}else{'Close signal dispatched'}}
      }
      'focus' {
        [NativeWindows]::ShowWindow($hwnd,9)|Out-Null
        $ok=[NativeWindows]::SetForegroundWindow($hwnd)
        $fg=[NativeWindows]::GetForegroundWindow()
        Out @{ok=[bool]$ok;action='focus';focused=($fg -eq $hwnd -or $ok);pid=$p.Id;processName=$p.ProcessName;windowTitle=$p.MainWindowTitle;actualState="Window $($p.MainWindowTitle) foregrounded"}
      }
      'left' {
        # Snap Left 50%
        $rect=[NativeWindows+RECT]::new()
        [NativeWindows]::GetWindowRect($hwnd,[ref]$rect)|Out-Null
        $screen=[System.Windows.Forms.Screen]::FromHandle($hwnd).WorkingArea
        $w=[int]($screen.Width / 2)
        [NativeWindows]::ShowWindow($hwnd, 9)|Out-Null # Restore before move
        $ok=[NativeWindows]::MoveWindow($hwnd, $screen.Left, $screen.Top, $w, $screen.Height, $true)
        [NativeWindows]::SetForegroundWindow($hwnd)|Out-Null
        Out @{ok=[bool]$ok;action='left';pid=$p.Id;processName=$p.ProcessName;actualState="Snapped to left 50% ($($screen.Left), $($screen.Top), $w x $($screen.Height))"}
      }
      'right' {
        # Snap Right 50%
        $rect=[NativeWindows+RECT]::new()
        [NativeWindows]::GetWindowRect($hwnd,[ref]$rect)|Out-Null
        $screen=[System.Windows.Forms.Screen]::FromHandle($hwnd).WorkingArea
        $w=[int]($screen.Width / 2)
        $x=$screen.Left + $w
        [NativeWindows]::ShowWindow($hwnd, 9)|Out-Null
        $ok=[NativeWindows]::MoveWindow($hwnd, $x, $screen.Top, $w, $screen.Height, $true)
        [NativeWindows]::SetForegroundWindow($hwnd)|Out-Null
        Out @{ok=[bool]$ok;action='right';pid=$p.Id;processName=$p.ProcessName;actualState="Snapped to right 50% ($x, $($screen.Top), $w x $($screen.Height))"}
      }
      'always_on_top' {
        # Check current topmost style: WS_EX_TOPMOST = 0x00000008
        $currentStyle=[NativeWindows]::GetWindowLong($hwnd, -20)
        $isTopmost=($currentStyle -band 0x00000008) -ne 0
        $setTop=if($a.alwaysOnTop -ne $null){[bool]$a.alwaysOnTop}else{-not $isTopmost}
        $insertAfter=if($setTop){[IntPtr](-1)}else{[IntPtr](-2)} # HWND_TOPMOST (-1) / HWND_NOTOPMOST (-2)
        $ok=[NativeWindows]::SetWindowPos($hwnd, $insertAfter, 0, 0, 0, 0, 3) # SWP_NOMOVE | SWP_NOSIZE
        $afterStyle=[NativeWindows]::GetWindowLong($hwnd, -20)
        $verifiedTop=($afterStyle -band 0x00000008) -ne 0
        Out @{ok=[bool]$ok;action='always_on_top';alwaysOnTop=$verifiedTop;pid=$p.Id;processName=$p.ProcessName;actualState=if($verifiedTop){"Window pinned always-on-top"}else{"Window unpinned from always-on-top"}}
      }
      'monitor_next' {
        $screens=[System.Windows.Forms.Screen]::AllScreens
        if($screens.Count -lt 2){
          Out @{ok=$false;action='monitor_next';actualState='Only one monitor detected on this system'}
        }
        $current=[System.Windows.Forms.Screen]::FromHandle($hwnd)
        $curIdx=[Array]::FindIndex($screens,[Predicate[System.Windows.Forms.Screen]]{param($s) $s.DeviceName -eq $current.DeviceName})
        $nextIdx=($curIdx + 1) % $screens.Count
        $targetArea=$screens[$nextIdx].WorkingArea
        $rect=[NativeWindows+RECT]::new()
        [NativeWindows]::GetWindowRect($hwnd,[ref]$rect)|Out-Null
        [NativeWindows]::ShowWindow($hwnd, 9)|Out-Null
        $w=[Math]::Min(($rect.right - $rect.left), $targetArea.Width)
        $h=[Math]::Min(($rect.bottom - $rect.top), $targetArea.Height)
        $ok=[NativeWindows]::MoveWindow($hwnd, $targetArea.Left, $targetArea.Top, $w, $h, $true)
        [NativeWindows]::SetForegroundWindow($hwnd)|Out-Null
        $newMon=[System.Windows.Forms.Screen]::FromHandle($hwnd)
        Out @{ok=[bool]$ok;action='monitor_next';targetMonitor=$nextIdx;deviceName=$newMon.DeviceName;pid=$p.Id;processName=$p.ProcessName;actualState="Moved to monitor $nextIdx ($($newMon.DeviceName))"}
      }
      'move_to_monitor' {
        $screens=[System.Windows.Forms.Screen]::AllScreens
        if($screens.Count -lt 2){
          Out @{ok=$false;action='move_to_monitor';actualState='Only one monitor detected on this system'}
        }
        $targetIdx=if($a.monitorIndex -ne $null){[int]$a.monitorIndex % $screens.Count}else{0}
        $targetArea=$screens[$targetIdx].WorkingArea
        $rect=[NativeWindows+RECT]::new()
        [NativeWindows]::GetWindowRect($hwnd,[ref]$rect)|Out-Null
        [NativeWindows]::ShowWindow($hwnd, 9)|Out-Null
        $w=[Math]::Min(($rect.right - $rect.left), $targetArea.Width)
        $h=[Math]::Min(($rect.bottom - $rect.top), $targetArea.Height)
        $ok=[NativeWindows]::MoveWindow($hwnd, $targetArea.Left, $targetArea.Top, $w, $h, $true)
        [NativeWindows]::SetForegroundWindow($hwnd)|Out-Null
        $newMon=[System.Windows.Forms.Screen]::FromHandle($hwnd)
        Out @{ok=[bool]$ok;action='move_to_monitor';targetMonitor=$targetIdx;deviceName=$newMon.DeviceName;pid=$p.Id;processName=$p.ProcessName;actualState="Moved to monitor $targetIdx ($($newMon.DeviceName))"}
      }
      default {throw "Unknown window_control action '$($a.action)'"}
     }
   }

   'media_control' {
     WinApi
     $act=([string]$a.action).ToLowerInvariant()
     # 179: VK_MEDIA_PLAY_PAUSE, 176: VK_MEDIA_NEXT_TRACK, 177: VK_MEDIA_PREV_TRACK, 178: VK_MEDIA_STOP
     $vk=switch($act){
       'play_pause' {179}
       'play' {179}
       'pause' {179}
       'next' {176}
       'next_track' {176}
       'previous' {177}
       'prev_track' {177}
       'stop' {178}
       default {179}
     }
     [NativeWindows]::keybd_event([byte]$vk, 0, 0, [UIntPtr]::Zero)
     Start-Sleep -Milliseconds 35
     [NativeWindows]::keybd_event([byte]$vk, 0, 2, [UIntPtr]::Zero)
     Out @{ok=$true;action=$act;keyCode=$vk;actualState="Dispatched media key $act to Windows audio subsystem"}
   }

   'system_volume' {
      WinApi
      $key=if($a.action -eq 'up'){175}elseif($a.action -eq 'down'){174}else{173}
      [NativeWindows]::keybd_event([byte]$key,0,0,[UIntPtr]::Zero)
      Start-Sleep -Milliseconds 35
      [NativeWindows]::keybd_event([byte]$key,0,2,[UIntPtr]::Zero)
      Out @{requested=$a.action;actualState="Adjusted system volume ($($a.action))"}
   }

   'mic_mute' {
      # Mute microphone via CoreAudio endpoint volume or Win+Alt+K shortcut
      WinApi
      try {
        Add-Type -TypeDefinition @'
using System;
using System.Runtime.InteropServices;
[ComImport]
[Guid("5CDF2C82-841E-4546-9722-0CF74078229A")]
[InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
interface IAudioEndpointVolume {
    int f(); int g(); int h(); int i();
    int SetMasterVolumeLevel(float fLevelDB, ref Guid pguidEventContext);
    int SetMasterVolumeLevelScalar(float fLevel, ref Guid pguidEventContext);
    int GetMasterVolumeLevel(out float pfLevelDB);
    int GetMasterVolumeLevelScalar(out float pfLevel);
    int SetMute([MarshalAs(UnmanagedType.Bool)] bool bMute, ref Guid pguidEventContext);
    int GetMute(out bool pbMute);
}
[ComImport]
[Guid("D666063F-1587-4E43-81F1-B948E807363F")]
[InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
interface IMMDevice {
    int Activate(ref Guid id, int clsCtx, int activationParams, [MarshalAs(UnmanagedType.IUnknown)] out object interfacePointer);
}
[ComImport]
[Guid("A95664D2-9614-4F35-A746-DE8DB63617E6")]
[InterfaceType(ComInterfaceType.InterfaceIsIUnknown)]
interface IMMDeviceEnumerator {
    int GetDefaultAudioEndpoint(int dataFlow, int role, out IMMDevice endpoint);
}
[ComImport]
[Guid("BCDE0395-E52F-467C-8E3D-C4579291692E")]
class MMDeviceEnumeratorComObject {}
public class MicHelper {
    public static bool SetMute(bool? targetMute) {
        var enumerator = (IMMDeviceEnumerator)(new MMDeviceEnumeratorComObject());
        IMMDevice dev;
        enumerator.GetDefaultAudioEndpoint(1, 1, out dev); // 1 = eCapture
        Guid IID_IAudioEndpointVolume = typeof(IAudioEndpointVolume).GUID;
        object epvObj;
        dev.Activate(ref IID_IAudioEndpointVolume, 23, 0, out epvObj);
        var epv = (IAudioEndpointVolume)epvObj;
        bool cur;
        epv.GetMute(out cur);
        bool n = targetMute.HasValue ? targetMute.Value : !cur;
        Guid ctx = Guid.Empty;
        epv.SetMute(n, ref ctx);
        return n;
    }
}
'@ -ErrorAction SilentlyContinue
        $target=if($a.mute -ne $null){[bool]$a.mute}else{$null}
        $isMuted=[MicHelper]::SetMute($target)
        Out @{ok=$true;muted=$isMuted;actualState=if($isMuted){'Microphone is MUTED'}else{'Microphone is ACTIVE/UNMUTED'}}
      } catch {
        # Fallback to Windows 11 Win+Alt+K shortcut
        [NativeWindows]::keybd_event(91,0,0,[UIntPtr]::Zero) # Win
        [NativeWindows]::keybd_event(18,0,0,[UIntPtr]::Zero) # Alt
        [NativeWindows]::keybd_event(75,0,0,[UIntPtr]::Zero) # K
        Start-Sleep -Milliseconds 30
        [NativeWindows]::keybd_event(75,0,2,[UIntPtr]::Zero)
        [NativeWindows]::keybd_event(18,0,2,[UIntPtr]::Zero)
        [NativeWindows]::keybd_event(91,0,2,[UIntPtr]::Zero)
        Out @{ok=$true;action='toggle';actualState='Dispatched microphone mute shortcut (Win+Alt+K)'}
      }
   }

   'lock_screen' {
     Start-Process -FilePath 'rundll32.exe' -ArgumentList @('user32.dll,LockWorkStation')
     Out @{ok=$true;requested=$true;actualState='Windows workstation session locked'}
   }

   'sleep_pc' {
     Start-Process -FilePath 'rundll32.exe' -ArgumentList @('powrprof.dll,SetSuspendState','0,1,0')
     Out @{ok=$true;requested=$true;actualState='System sleep (SetSuspendState) initiated'}
   }

   'shutdown_pc' {
     $secs=if($a.countdownSeconds){[Math]::Max(0,[int]$a.countdownSeconds)}else{30}
     $reason=if($a.reason){[string]$a.reason}else{'JARVIS Scheduled Shutdown'}
     Start-Process -FilePath 'shutdown.exe' -ArgumentList @('/s', "/t $secs", "/c `"$reason`"")
     Out @{
       ok=$true;
       action='shutdown';
       countdownSeconds=$secs;
       reason=$reason;
       actualState="System shutdown initiated with $secs second countdown (run abort_shutdown to cancel)"
     }
   }

   'restart_pc' {
     $secs=if($a.countdownSeconds){[Math]::Max(0,[int]$a.countdownSeconds)}else{30}
     $reason=if($a.reason){[string]$a.reason}else{'JARVIS Scheduled Restart'}
     Start-Process -FilePath 'shutdown.exe' -ArgumentList @('/r', "/t $secs", "/c `"$reason`"")
     Out @{
       ok=$true;
       action='restart';
       countdownSeconds=$secs;
       reason=$reason;
       actualState="System restart initiated with $secs second countdown (run abort_shutdown to cancel)"
     }
   }

   'abort_shutdown' {
     Start-Process -FilePath 'shutdown.exe' -ArgumentList @('/a')
     Out @{ok=$true;action='abort_shutdown';actualState='Pending system shutdown or restart cancelled successfully'}
   }

   'ui_click_button' {
     Add-Type -AssemblyName UIAutomationClient
     Add-Type -AssemblyName UIAutomationTypes
     $proc=TargetProcess $a
     if($proc.MainWindowHandle -eq 0){throw "Process $($proc.ProcessName) has no visible window"}
     $root=[System.Windows.Automation.AutomationElement]::FromHandle($proc.MainWindowHandle)
     if($null -eq $root){throw 'Window automation tree is inaccessible'}

     $buttonName=[string]$a.name
     # Search for Button with matching Name
     $nameCondition=New-Object System.Windows.Automation.PropertyCondition([System.Windows.Automation.AutomationElement]::NameProperty, $buttonName)
     $target=$root.FindFirst([System.Windows.Automation.TreeScope]::Descendants, $nameCondition)

     # Fallback: search case-insensitive substring
     if($null -eq $target){
       $allButtons=$root.FindAll([System.Windows.Automation.TreeScope]::Descendants, [System.Windows.Automation.Condition]::TrueCondition)
       foreach($el in $allButtons){
         if($el.Current.Name -like "*$buttonName*" -and ($el.Current.ControlType.ProgrammaticName -match 'Button|MenuItem|Hyperlink|ListItem')){
           $target=$el; break
         }
       }
     }

     if($null -eq $target){throw "Button or clickable element '$buttonName' not found in $($proc.ProcessName)"}

     $invPattern=$null
     if($target.TryGetCurrentPattern([System.Windows.Automation.InvokePattern]::Pattern, [ref]$invPattern)){
       $invPattern.Invoke()
       Out @{ok=$true;clicked=$true;buttonName=$buttonName;pid=$proc.Id;processName=$proc.ProcessName;actualState="Clicked button '$buttonName' via InvokePattern"}
     }
     $togPattern=$null
     if($target.TryGetCurrentPattern([System.Windows.Automation.TogglePattern]::Pattern, [ref]$togPattern)){
       $togPattern.Toggle()
       Out @{ok=$true;clicked=$true;buttonName=$buttonName;pid=$proc.Id;processName=$proc.ProcessName;actualState="Toggled control '$buttonName' via TogglePattern"}
     }
     throw "Control '$buttonName' exists but does not support Invoke or Toggle pattern"
   }

   'ui_type_text' {
     Add-Type -AssemblyName UIAutomationClient
     Add-Type -AssemblyName UIAutomationTypes
     Add-Type -AssemblyName System.Windows.Forms
     WinApi

     if($a.name -or $a.pid){
       $proc=TargetProcess $a
       if($proc.MainWindowHandle -ne 0){
         [NativeWindows]::ShowWindow($proc.MainWindowHandle, 9)|Out-Null
         [NativeWindows]::SetForegroundWindow($proc.MainWindowHandle)|Out-Null
         Start-Sleep -Milliseconds 150
       }
     }

     $text=[string]$a.text
     $focused=[System.Windows.Automation.AutomationElement]::FocusedElement
     $usedValuePattern=$false

     if($focused){
       $valPattern=$null
       if($focused.TryGetCurrentPattern([System.Windows.Automation.ValuePattern]::Pattern, [ref]$valPattern)){
         if(-not $valPattern.Current.IsReadOnly){
           $valPattern.SetValue($text)
           $usedValuePattern=$true
           Out @{ok=$true;typed=$true;method='ValuePattern';textLength=$text.Length;actualState="Entered $text.Length characters via ValuePattern"}
         }
       }
     }

     # Fallback: SendKeys
     [System.Windows.Forms.SendKeys]::SendWait($text)
     Out @{ok=$true;typed=$true;method='SendKeys';textLength=$text.Length;actualState="Dispatched $text.Length characters via SendKeys into focused element"}
   }

   'ui_read_window_text' {
     Add-Type -AssemblyName UIAutomationClient
     Add-Type -AssemblyName UIAutomationTypes
     $proc=TargetProcess $a
     if($proc.MainWindowHandle -eq 0){throw "Target process $($proc.ProcessName) has no visible window"}
     $root=[System.Windows.Automation.AutomationElement]::FromHandle($proc.MainWindowHandle)
     if($null -eq $root){throw 'Window automation tree is inaccessible'}

     $limit=if($a.limit){[int]$a.limit}else{100}
     $children=$root.FindAll([System.Windows.Automation.TreeScope]::Descendants, [System.Windows.Automation.Condition]::TrueCondition)
     $lines=@()
     foreach($c in $children){
       if($lines.Count -ge $limit){break}
       try{
         $n=[string]$c.Current.Name
         if($n.Trim().Length -gt 0 -and $lines -notcontains $n){
           $lines += $n.Trim()
         }
       }catch{}
     }
     $textBlock=$lines -join "`n"
     Out @{
       pid=$proc.Id;
       processName=$proc.ProcessName;
       windowTitle=$proc.MainWindowTitle;
       elementCount=$lines.Count;
       text=$textBlock;
       actualState="Extracted $($lines.Count) visible text elements from $($proc.MainWindowTitle)"
     }
   }

   'open_website' {
     Start-Process -FilePath ([string]$a.url)
     Out @{opened=$a.url;actualState="Opened URL $($a.url) in default browser"}
   }

   'youtube_search' {
     $u='https://www.youtube.com/results?search_query='+[uri]::EscapeDataString([string]$a.query)
     Start-Process $u
     Out @{opened=$u;query=$a.query;actualState="Opened YouTube search results for '$($a.query)'"}
   }

   'screen_brightness' {
     $m=Get-CimInstance -Namespace root/WMI -ClassName WmiMonitorBrightnessMethods -ErrorAction Stop|Select-Object -First 1
     if(-not $m){throw 'Brightness control not supported on this monitor'}
     $m|Invoke-CimMethod -MethodName WmiSetBrightness -Arguments @{Timeout=1;Brightness=[byte]$a.percent}|Out-Null
     Out @{brightness=$a.percent;actualState="Set internal display brightness to $($a.percent)%"}
   }

   'system_radio' {
     if($a.device -ne 'wifi'){
       $uri=if($a.device -eq 'bluetooth'){'ms-settings:bluetooth'}else{'ms-settings:network-airplanemode'}
       Start-Process -FilePath $uri
       Out @{status='manual_action_required';device=$a.device;requestedEnabled=$a.enabled;settingsOpened=$uri;actualState="Opened settings page $uri"}
     }
     $identity=[System.Security.Principal.WindowsIdentity]::GetCurrent()
     $principal=New-Object System.Security.Principal.WindowsPrincipal($identity)
     if(-not $principal.IsInRole([System.Security.Principal.WindowsBuiltInRole]::Administrator)){
       throw 'Wi-Fi adapter changes require Administrator rights. Jarvis will not elevate itself.'
     }
     $adapt=Get-NetAdapter -Physical|Where-Object {$_.InterfaceDescription -match 'Wi-Fi|Wireless|802.11'}|Select-Object -First 1
     if(-not $adapt){throw 'Wi-Fi adapter not found'}
     if($a.enabled){Enable-NetAdapter -Name $adapt.Name -Confirm:$false -ErrorAction Stop}else{Disable-NetAdapter -Name $adapt.Name -Confirm:$false -ErrorAction Stop}
     Out @{ok=$true;requiresAdmin=$true;actualState="Wi-Fi adapter $($adapt.Name) $(if($a.enabled){'enabled'}else{'disabled'})"}
   }

   'dark_mode' {
     $reg='HKCU:\Software\Microsoft\Windows\CurrentVersion\Themes\Personalize'
     Set-ItemProperty -Path $reg -Name AppsUseLightTheme -Value ([int](!$a.enabled))
     Set-ItemProperty -Path $reg -Name SystemUsesLightTheme -Value ([int](!$a.enabled))
     Out @{ok=$true;darkMode=[bool]$a.enabled;actualState=if($a.enabled){'Windows dark mode enabled'}else{'Windows light mode enabled'}}
   }

   'open_folder' {
     if(-not (Test-Path -LiteralPath ([string]$a.path) -PathType Container)){throw "Folder not found: $($a.path)"}
     Start-Process -FilePath 'explorer.exe' -ArgumentList @([string]$a.path)
     Out @{opened=$a.path;actualState="Opened Explorer in $($a.path)"}
   }

   'find_file' {
     $searchName = [string]$a.name
     $roots = if($a.root){
       if(-not(Test-Path -LiteralPath ([string]$a.root) -PathType Container)){throw "Search root missing: $($a.root)"}
       @([string]$a.root)
     } else {
       @(
         "$env:USERPROFILE\Downloads",
         "$env:USERPROFILE\Desktop",
         [Environment]::GetFolderPath('MyDocuments'),
         "$env:USERPROFILE\Projects",
         "$env:USERPROFILE\source"
       ) | Where-Object { $_ -and (Test-Path -LiteralPath $_ -PathType Container) }
     }
     $fileItems = New-Object 'System.Collections.Generic.List[string]'
     $dirItems = New-Object 'System.Collections.Generic.List[string]'
     foreach($r in $roots){
       if($dirItems.Count -lt 15){
         Get-ChildItem -LiteralPath $r -Directory -Depth 3 -ErrorAction SilentlyContinue |
           Where-Object { $_.Name -like ('*'+$searchName+'*') -and $_.FullName -notmatch '\\(?:node_modules|\.git|\.next|dist)\\' } |
           Select-Object -First 15 |
           ForEach-Object { if(-not $dirItems.Contains($_.FullName)){ [void]$dirItems.Add($_.FullName) } }
       }
       if($fileItems.Count -lt 30){
         Get-ChildItem -LiteralPath $r -File -Depth 4 -ErrorAction SilentlyContinue |
           Where-Object { $_.Name -like ('*'+$searchName+'*') -and $_.FullName -notmatch '\\(?:node_modules|\.git|\.next|dist)\\' } |
           Select-Object -First 30 |
           ForEach-Object { if(-not $fileItems.Contains($_.FullName)){ [void]$fileItems.Add($_.FullName) } }
       }
     }
     $allMatches = @($dirItems.ToArray() + $fileItems.ToArray())
     Out @{
       files=@($fileItems.ToArray());
       directories=@($dirItems.ToArray());
       matches=$allMatches;
       truncated=($fileItems.Count -ge 30 -or $dirItems.Count -ge 15);
       actualState="Found $($allMatches.Count) matching items ($($dirItems.Count) folders, $($fileItems.Count) files)"
     }
   }

   'open_file' {
     if(-not(Test-Path -LiteralPath ([string]$a.path) -PathType Leaf)){throw "File not found: $($a.path)"}
     Start-Process -FilePath ([string]$a.path)
     Out @{opened=$a.path;actualState="Launched file $($a.path)"}
   }

   'move_file' {
     if(-not(Test-Path -LiteralPath ([string]$a.source) -PathType Leaf)){throw "Source file missing: $($a.source)"}
     Move-Item -LiteralPath ([string]$a.source) -Destination ([string]$a.destination) -ErrorAction Stop
     $moved=(Test-Path -LiteralPath ([string]$a.destination) -PathType Leaf)
     Out @{moved=$moved;actualState="Moved $($a.source) to $($a.destination)"}
   }

   'delete_file' {
     Add-Type -AssemblyName Microsoft.VisualBasic
     [Microsoft.VisualBasic.FileIO.FileSystem]::DeleteFile([string]$a.path,'OnlyErrorDialogs','SendToRecycleBin')
     $gone=-not(Test-Path -LiteralPath ([string]$a.path))
     Out @{recycled=$gone;actualState="Moved $($a.path) to Windows Recycle Bin"}
   }

   'clipboard_read' {
     Add-Type -AssemblyName System.Windows.Forms
     $t=[System.Windows.Forms.Clipboard]::GetText()
     Out @{text=$t;length=$t.Length;actualState="Read $($t.Length) characters from clipboard"}
   }

   'clipboard_write' {
     Set-Clipboard -Value ([string]$a.text)
     Out @{written=$true;length=([string]$a.text).Length;actualState="Wrote $([string]$a.text).Length characters to clipboard"}
   }

   'screenshot' {
     Add-Type -AssemblyName System.Windows.Forms
     Add-Type -AssemblyName System.Drawing
     $rect=[System.Windows.Forms.SystemInformation]::VirtualScreen
     $bmp=New-Object System.Drawing.Bitmap($rect.Width,$rect.Height)
     $g=[System.Drawing.Graphics]::FromImage($bmp)
     $g.CopyFromScreen($rect.Left,$rect.Top,0,0,$bmp.Size)
     $file=Join-Path ([Environment]::GetFolderPath('MyPictures')) ('Jarvis-'+(Get-Date -Format 'yyyyMMdd-HHmmss')+'.png')
     $bmp.Save($file)
     $g.Dispose()
     $bmp.Dispose()
     Out @{path=$file;actualState="Saved screenshot to $file"}
   }

   'ui_inspect' {
      Add-Type -AssemblyName UIAutomationClient
      Add-Type -AssemblyName UIAutomationTypes
      $proc=TargetProcess $a
      if($proc.MainWindowHandle -eq 0){throw "Target process $($proc.ProcessName) has no accessible main window"}
      $root=[System.Windows.Automation.AutomationElement]::FromHandle($proc.MainWindowHandle)
      if($null -eq $root){throw 'Target window is inaccessible'}
      $limit=[Math]::Min(100,[Math]::Max(1,[int]$a.limit));if(-not $a.limit){$limit=60}
      $found=New-Object 'System.Collections.ArrayList'
      $queue=New-Object 'System.Collections.Queue'
      $queue.Enqueue(@{element=$root;depth=0})
      $scanned=0
      while($queue.Count -gt 0 -and $found.Count -lt $limit -and $scanned -lt 500){
        $next=$queue.Dequeue()
        $scanned++
        if($next.depth -ge 6){continue}
        try{$children=$next.element.FindAll([System.Windows.Automation.TreeScope]::Children,[System.Windows.Automation.Condition]::TrueCondition)}catch{continue}
        foreach($control in $children){
          if($found.Count -ge $limit){break}
          try{
            $cur=$control.Current
            $controlId=[string]$cur.AutomationId
            $display=[string]$cur.Name
            $ctype=[string]$cur.ControlType.ProgrammaticName
            if($controlId -or $display){
              [void]$found.Add(@{
                automationId=$controlId;
                name=$display.Substring(0,[Math]::Min(160,$display.Length));
                controlType=$ctype;
                enabled=[bool]$cur.IsEnabled
              })
            }
            if($next.depth -lt 5){$queue.Enqueue(@{element=$control;depth=$next.depth+1})}
          }catch{}
        }
      }
      Out @{
        pid=$proc.Id;
        processName=$proc.ProcessName;
        windowTitle=$proc.MainWindowTitle;
        controls=@($found.ToArray());
        truncated=($found.Count -ge $limit -or $queue.Count -gt 0);
        actualState="Inspected $($found.Count) controls in $($proc.MainWindowTitle)"
      }
   }

   'ui_automation' {
      Add-Type -AssemblyName UIAutomationClient
      Add-Type -AssemblyName UIAutomationTypes
      $proc=TargetProcess $a
      if($proc.MainWindowHandle -eq 0){throw "Target process $($proc.ProcessName) has no accessible main window"}
      $root=[System.Windows.Automation.AutomationElement]::FromHandle($proc.MainWindowHandle)
      if($null -eq $root){throw 'Target window is inaccessible'}
      $condition=New-Object System.Windows.Automation.PropertyCondition([System.Windows.Automation.AutomationElement]::AutomationIdProperty,[string]$a.automationId)
      $target=$root.FindFirst([System.Windows.Automation.TreeScope]::Descendants,$condition)
      if($null -eq $target){throw "AutomationId '$($a.automationId)' not found in selected window"}
      if($a.expectedName -and [string]$target.Current.Name -cne [string]$a.expectedName){throw 'Control name changed; inspect again before clicking'}
      $patternId=switch([string]$a.action){
        'invoke' {[System.Windows.Automation.InvokePattern]::Pattern}
        'toggle' {[System.Windows.Automation.TogglePattern]::Pattern}
        'set_value' {[System.Windows.Automation.ValuePattern]::Pattern}
      }
      $pattern=$null
      if(-not $target.TryGetCurrentPattern($patternId,[ref]$pattern)){throw 'Control does not expose requested UI Automation pattern'}
      switch([string]$a.action){
        'invoke' {$pattern.Invoke()}
        'toggle' {$pattern.Toggle()}
        'set_value' {if($pattern.Current.IsReadOnly){throw 'Control is read-only'};$pattern.SetValue([string]$a.value)}
      }
      Out @{ok=$true;pid=$proc.Id;automationId=$a.automationId;action=$a.action;actualState="Executed $($a.action) on automationId $($a.automationId)"}
   }

   default {throw "Unknown or blocked tool '$name'"}
  }
}catch{ @{error=$_.Exception.Message;actualState='Execution aborted due to error'}|ConvertTo-Json -Compress;exit 1}

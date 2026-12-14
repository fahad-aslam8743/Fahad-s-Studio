function Invoke-JarvisComputerInput {
  param(
    [Parameter(Mandatory=$true)][string]$Name,
    [Parameter(Mandatory=$true)][object]$InputArgs
  )

  if (-not ('JarvisComputerNative' -as [type])) {
    Add-Type -TypeDefinition @'
using System;
using System.Runtime.InteropServices;
public static class JarvisComputerNative {
  [DllImport("user32.dll", SetLastError=true)]
  public static extern bool SetCursorPos(int X, int Y);
  [DllImport("user32.dll")]
  public static extern void mouse_event(uint flags, uint dx, uint dy, int data, IntPtr extraInfo);
}
'@
  }

  switch ($Name) {
    'computer_mouse' {
      $action = [string]$InputArgs.action
      $x = if ($null -ne $InputArgs.x) { [int]$InputArgs.x } else { $null }
      $y = if ($null -ne $InputArgs.y) { [int]$InputArgs.y } else { $null }

      if ($action -ne 'scroll') {
        if ($null -eq $x -or $null -eq $y) {
          throw 'Mouse movement and clicks require both x and y screen coordinates.'
        }
        if (-not [JarvisComputerNative]::SetCursorPos($x, $y)) {
          throw "Windows could not move the pointer to ($x,$y)."
        }
      } elseif ($null -ne $x -and $null -ne $y) {
        if (-not [JarvisComputerNative]::SetCursorPos($x, $y)) {
          throw "Windows could not move the pointer to ($x,$y)."
        }
      }

      switch ($action) {
        'move' {
          return @{ok=$true;action='move';x=$x;y=$y;actualState="Moved pointer to ($x,$y)."}
        }
        'click' {
          [JarvisComputerNative]::mouse_event(0x0002,0,0,0,[IntPtr]::Zero)
          Start-Sleep -Milliseconds 45
          [JarvisComputerNative]::mouse_event(0x0004,0,0,0,[IntPtr]::Zero)
          return @{ok=$true;action='click';x=$x;y=$y;actualState="Clicked at ($x,$y)."}
        }
        'double_click' {
          for ($i=0; $i -lt 2; $i++) {
            [JarvisComputerNative]::mouse_event(0x0002,0,0,0,[IntPtr]::Zero)
            Start-Sleep -Milliseconds 35
            [JarvisComputerNative]::mouse_event(0x0004,0,0,0,[IntPtr]::Zero)
            if ($i -eq 0) { Start-Sleep -Milliseconds 80 }
          }
          return @{ok=$true;action='double_click';x=$x;y=$y;actualState="Double-clicked at ($x,$y)."}
        }
        'right_click' {
          [JarvisComputerNative]::mouse_event(0x0008,0,0,0,[IntPtr]::Zero)
          Start-Sleep -Milliseconds 45
          [JarvisComputerNative]::mouse_event(0x0010,0,0,0,[IntPtr]::Zero)
          return @{ok=$true;action='right_click';x=$x;y=$y;actualState="Right-clicked at ($x,$y)."}
        }
        'scroll' {
          $direction = if ($InputArgs.direction) { [string]$InputArgs.direction } else { 'down' }
          $amount = if ($InputArgs.amount) { [Math]::Max(100,[Math]::Min(1800,[int]$InputArgs.amount)) } else { 650 }
          $wheel = [int]([Math]::Max(1,[Math]::Round($amount / 120)) * 120)
          if ($direction -eq 'up') { $wheel = -$wheel }
          [JarvisComputerNative]::mouse_event(0x0800,0,0,$wheel,[IntPtr]::Zero)
          return @{ok=$true;action='scroll';direction=$direction;amount=$amount;actualState="Scrolled $direction by $amount."}
        }
        default { throw "Unsupported mouse action '$action'." }
      }
    }

    'computer_keyboard' {
      Add-Type -AssemblyName System.Windows.Forms
      $action = [string]$InputArgs.action
      $key = ([string]$InputArgs.key).Trim()
      if ([string]::IsNullOrWhiteSpace($key) -or $key.Length -gt 32) {
        throw 'Provide a supported key or shortcut.'
      }

      $send = ''
      if ($action -eq 'press') {
        $map = @{
          'enter'='{ENTER}'; 'return'='{ENTER}'; 'tab'='{TAB}'; 'escape'='{ESC}'; 'esc'='{ESC}';
          'backspace'='{BACKSPACE}'; 'delete'='{DELETE}'; 'space'=' '; 'up'='{UP}'; 'down'='{DOWN}';
          'left'='{LEFT}'; 'right'='{RIGHT}'; 'home'='{HOME}'; 'end'='{END}'; 'pageup'='{PGUP}';
          'pagedown'='{PGDN}'; 'insert'='{INSERT}'; 'printscreen'='{PRTSC}'
        }
        if ($map.ContainsKey($key.ToLowerInvariant())) {
          $send = $map[$key.ToLowerInvariant()]
        } elseif ($key -match '^F(?:[1-9]|1[0-2])$') {
          $send = '{' + $key.ToUpperInvariant() + '}'
        } elseif ($key -match '^[A-Za-z0-9]$') {
          $send = $key
        } else {
          throw "Unsupported key '$key'."
        }
      } elseif ($action -eq 'hotkey') {
        if ($key -notmatch '^(?:(?:CTRL|ALT|SHIFT)(?:\+(?:CTRL|ALT|SHIFT))*)\+[A-Z0-9]{1,2}$') {
          throw 'Supported shortcuts include CTRL+L, CTRL+SHIFT+T and ALT+F4.'
        }
        $parts = $key.ToUpperInvariant().Split('+')
        $mods = $parts[0..($parts.Length - 2)]
        $main = $parts[$parts.Length - 1]
        foreach ($mod in $mods) {
          switch ($mod) {
            'CTRL' {$send += '^'}
            'ALT' {$send += '%'}
            'SHIFT' {$send += '+'}
          }
        }
        if ($main -match '^F(?:[1-9]|1[0-2])$') {
          $send += '{' + $main + '}'
        } else {
          $send += $main
        }
      } else {
        throw "Unsupported keyboard action '$action'."
      }

      [System.Windows.Forms.SendKeys]::SendWait($send)
      return @{ok=$true;action=$action;key=$key;actualState="Sent keyboard input '$key' to the foreground window."}
    }

    'computer_screen' {
      Add-Type -AssemblyName System.Windows.Forms
      Add-Type -AssemblyName System.Drawing
      $rect = [System.Windows.Forms.SystemInformation]::VirtualScreen
      if ($rect.Width -le 0 -or $rect.Height -le 0) {
        throw 'Windows did not report a usable desktop screen.'
      }
      $scale = [Math]::Min(1.0,[Math]::Min(1280.0 / $rect.Width,900.0 / $rect.Height))
      $outW = [Math]::Max(1,[int][Math]::Round($rect.Width * $scale))
      $outH = [Math]::Max(1,[int][Math]::Round($rect.Height * $scale))
      $source = $null
      $graphics = $null
      $scaled = $null
      $scaledGraphics = $null
      $stream = $null
      $params = $null
      try {
        $source = New-Object System.Drawing.Bitmap($rect.Width,$rect.Height)
        $graphics = [System.Drawing.Graphics]::FromImage($source)
        $graphics.CopyFromScreen($rect.Left,$rect.Top,0,0,$source.Size)
        $scaled = New-Object System.Drawing.Bitmap($outW,$outH)
        $scaledGraphics = [System.Drawing.Graphics]::FromImage($scaled)
        $scaledGraphics.InterpolationMode = [System.Drawing.Drawing2D.InterpolationMode]::HighQualityBicubic
        $scaledGraphics.DrawImage($source,0,0,$outW,$outH)
        $stream = New-Object System.IO.MemoryStream
        $codec = [System.Drawing.Imaging.ImageCodecInfo]::GetImageEncoders() |
          Where-Object {$_.MimeType -eq 'image/jpeg'} | Select-Object -First 1
        if (-not $codec) { throw 'JPEG encoder is unavailable.' }
        $params = New-Object System.Drawing.Imaging.EncoderParameters(1)
        $params.Param[0] = New-Object System.Drawing.Imaging.EncoderParameter(
          [System.Drawing.Imaging.Encoder]::Quality,[long]58
        )
        $scaled.Save($stream,$codec,$params)
        $base64 = [Convert]::ToBase64String($stream.ToArray())
        if ($base64.Length -gt 900000) {
          throw 'Compressed desktop screenshot exceeded the safe transfer limit.'
        }
        $active = Get-Process -ErrorAction SilentlyContinue |
          Where-Object {$_.MainWindowHandle -ne 0} | Select-Object -First 1
        return @{
          ok=$true;
          mimeType='image/jpeg';
          imageBase64=$base64;
          screen=@{left=$rect.Left;top=$rect.Top;width=$rect.Width;height=$rect.Height;imageWidth=$outW;imageHeight=$outH};
          activeWindowTitle=if($active){$active.MainWindowTitle}else{''};
          actualState="Captured compressed desktop view ($outW x $outH)."
        }
      } finally {
        if ($params) {$params.Dispose()}
        if ($stream) {$stream.Dispose()}
        if ($scaledGraphics) {$scaledGraphics.Dispose()}
        if ($scaled) {$scaled.Dispose()}
        if ($graphics) {$graphics.Dispose()}
        if ($source) {$source.Dispose()}
      }
    }

    default {
      throw "Unknown computer input tool '$Name'."
    }
  }
}

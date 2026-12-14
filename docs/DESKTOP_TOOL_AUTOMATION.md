# Desktop Tool Automation & Native Windows Integration

**Product:** Irfan's Studio / JARVIS  
**Module:** Windows Automation, Native Tools & Process Control  
**Key Code Files:**
- [`apps/desktop/scripts/tools.ps1`](file:///c:/Users/notxf/Downloads/Jarvis/apps/desktop/scripts/tools.ps1)
- [`apps/desktop/src/local-tools.ts`](file:///c:/Users/notxf/Downloads/Jarvis/apps/desktop/src/local-tools.ts)
- [`apps/desktop/src/tool-schemas.ts`](file:///c:/Users/notxf/Downloads/Jarvis/apps/desktop/src/tool-schemas.ts)
- [`apps/desktop/src/browser-service.ts`](file:///c:/Users/notxf/Downloads/Jarvis/apps/desktop/src/browser-service.ts)

---

## 1. Overview & Architecture

JARVIS integrates deeply with the Windows operating system using a two-tier architecture:

1. **Host Orchestration (Electron Main Process):**
   - Validates all tool inputs against Zod schemas.
   - Evaluates risk classification (`SAFE` vs `CONFIRM` vs `BLOCKED`).
   - Dispatches automation requests via a clean JSON-over-stdio pipe to a dedicated PowerShell worker.

2. **Native Execution (PowerShell & Win32 P/Invoke):**
   - Implements native Windows APIs via embedded C# (`NativeWindows`).
   - Directly manipulates window handles (`HWND`), process lifecycles, and monitor configurations.
   - Inspects and drives accessibility trees via `UIAutomationClient` without external drivers.

```mermaid
flowchart TD
    User["User Voice / Text Request"] --> Agent["Local Agent / Worker"]
    Agent --> Registry["local-tools.ts (Tool Registry)"]
    
    subgraph Security Gate
        Registry --> RiskCheck{"Risk Level?"}
        RiskCheck -- "SAFE" --> Exec["Execute Tool"]
        RiskCheck -- "CONFIRM" --> Gate["Prompt User for Explicit Approval"]
        Gate -- "Approved" --> Exec
        Gate -- "Rejected" --> Abort["Abort Action"]
    end
    
    Exec --> PS["PowerShell Worker (tools.ps1)"]
    PS --> Win32["Win32 API (user32.dll)"]
    PS --> UIA["Windows UI Automation"]
    PS --> Shell["Windows Shell / AppsFolder"]
    PS --> CIM["WMI / CIM Methods"]
```

---

## 2. Security Model & Risk Levels

JARVIS strictly classifies every local tool into risk tiers to ensure autonomous operation never damages user data or interrupts critical workflows without consent:

| Level | Policy | Description |
|---|---|---|
| `SAFE` | Auto-Execute | Read-only operations, search, app launch, window focus, volume, brightness, website navigation. |
| `CONFIRM` | User Approval Required | Destructive, persistent, or privacy-sensitive actions: closing apps, moving/deleting files, sleeping PC, reading/writing clipboard, taking screenshots, UIAutomation clicks. |
| `BLOCKED` | Denied | Arbitrary shell script execution, privilege elevation, raw registry tampering, or tampering with Windows system files. |

---

## 3. Tool Catalog & Specifications

### 3.1 Application Management

| Tool | Risk | Description |
|---|---|---|
| `list_installed_apps` | `SAFE` | Enumerates installed Start Menu programs, `.lnk` shortcuts, and UWP packages (`Get-StartApps`). |
| `open_app` | `SAFE` | Launches an application by name or fuzzy Levenshtein match (e.g. *"Calculator"*, *"Notepad"*, *"Chrome"*, *"VS Code"*). Brings window to foreground. |
| `focus_app` | `SAFE` | Brings an already running application window to the foreground by PID or process name. |
| `list_running_apps` | `SAFE` | Lists all visible top-level windows with active `MainWindowHandle`. |
| `close_app` | `CONFIRM` | Gracefully requests application shutdown via `CloseMainWindow()`, falling back to `Kill()` if unresponsive. |

### 3.2 Window & Display Control

| Tool | Risk | Description |
|---|---|---|
| `window_control` | `SAFE` | Actions: `minimize`, `maximize`, `restore`, `close`, `focus`, `left` (half-screen snap), `right` (half-screen snap), `monitor_next` (moves window to secondary monitor), and `minimize_all` (show desktop). |
| `open_settings` | `SAFE` | Launches specific Windows Settings pages via `ms-settings:` URIs (e.g., `sound`, `display`, `network`, `bluetooth`, `windowsupdate`). |
| `screen_brightness` | `SAFE` | Sets primary display brightness (0–100%) via WMI `WmiMonitorBrightnessMethods`. |
| `dark_mode` | `SAFE` | Toggles Windows light/dark theme in `HKCU:\Software\Microsoft\Windows\CurrentVersion\Themes\Personalize`. |

### 3.3 System & Audio Operations

| Tool | Risk | Description |
|---|---|---|
| `system_volume` | `SAFE` | Adjusts master volume (`up`, `down`, `mute`) using Windows virtual media keys (`keybd_event` VK_VOLUME_UP/DOWN/MUTE). |
| `system_radio` | `CONFIRM` | Toggles Wi-Fi adapter or opens Bluetooth/Airplane mode settings. Enforces that Wi-Fi adapter changes require Administrator rights. |
| `lock_screen` | `CONFIRM` | Locks the Windows workstation via `rundll32.exe user32.dll,LockWorkStation`. |
| `sleep_pc` | `CONFIRM` | Puts the computer into sleep/suspend mode via `powrprof.dll,SetSuspendState`. |

### 3.4 Filesystem Operations

| Tool | Risk | Description |
|---|---|---|
| `open_folder` | `SAFE` | Opens a local directory in File Explorer (`explorer.exe <path>`). |
| `find_file` | `SAFE` | Searches files recursively starting from `MyDocuments` or a specified root folder. Truncates output to 30 matches. |
| `open_file` | `SAFE` | Validates file existence and launches it with the registered Windows default handler. |
| `move_file` | `CONFIRM` | Safely moves a file from source path to destination path. |
| `delete_file` | `CONFIRM` | **Safe Recycling:** Uses `Microsoft.VisualBasic.FileIO.FileSystem.DeleteFile` with `SendToRecycleBin`, ensuring deleted files can be recovered from the Windows Recycle Bin. |

### 3.5 Clipboard & Screen Capture

| Tool | Risk | Description |
|---|---|---|
| `clipboard_read` | `CONFIRM` | Reads the current text content of the Windows system clipboard. |
| `clipboard_write` | `CONFIRM` | Copies text to the Windows system clipboard. |
| `screenshot` | `CONFIRM` | Captures the virtual desktop and saves a timestamped PNG file directly to `Pictures\Jarvis-YYYYMMDD-HHmmss.png`. |

### 3.6 Windows UI Automation (Accessibility Driver)

| Tool | Risk | Description |
|---|---|---|
| `ui_inspect` | `CONFIRM` | Inspects the UI Automation element tree of a target window up to depth 6, reporting control names, `AutomationId`s, control types (Button, Edit, CheckBox), and states. |
| `ui_automation` | `CONFIRM` | Drives native UI controls without mouse clicks using UIAutomation patterns (`InvokePattern` to click, `TogglePattern` to check, `ValuePattern` to type). Validates `expectedName` before clicking to prevent mis-clicks. |

---

## 4. Win32 Interoperability Layer

`tools.ps1` compiles an in-memory C# interop helper `NativeWindows` on demand using `Add-Type`:

```csharp
public class NativeWindows {
    [DllImport("user32.dll")] public static extern bool ShowWindow(IntPtr h, int cmd);
    [DllImport("user32.dll")] public static extern bool SetForegroundWindow(IntPtr h);
    [DllImport("user32.dll")] public static extern bool GetWindowRect(IntPtr h, out RECT r);
    [DllImport("user32.dll")] public static extern bool MoveWindow(IntPtr h, int x, int y, int w, int hgt, bool repaint);
    [DllImport("user32.dll")] public static extern IntPtr MonitorFromWindow(IntPtr hwnd, uint flags);
    [DllImport("user32.dll")] public static extern void keybd_event(byte key, byte scan, int flags, UIntPtr info);
}
```

This guarantees accurate window positioning, monitor traversal, and foreground focusing even when target processes are minimized or hidden.

---

## 5. Verification & Testing

Native tools are tested using PowerShell and Node.js:
- Running `tools.ps1` with JSON input `{"name": "list_installed_apps", "args": {}}` enumerates real Windows applications.
- Running `{"name": "open_app", "args": {"name": "calc"}}` launches the Windows Calculator and brings it to the foreground.
- Running `{"name": "window_control", "args": {"name": "calc", "action": "minimize"}}` minimizes the Calculator window.

## 6. Universal Computer Operator

The desktop agent can now execute a bounded observe–plan–act–verify loop rather than selecting only one tool for a request. Each completed action is returned to the planner as an observation before it selects the next action. A task may use up to eight tool actions per run and can be resumed after an approval.

### 6.1 Browser operation

| Tool | Description |
|---|---|
| `browser_page_state` | Reads the active page title, URL, visible text, visible controls and open tabs. |
| `browser_click` | Clicks a unique visible button, link or control by accessible name or visible text. Ambiguous matches are reported rather than guessed. |
| `browser_fill` | Fills a uniquely identified ordinary text, textarea, select or contenteditable field. |
| `browser_press` | Presses a limited standard key in the active browser page. |
| `browser_scroll` | Scrolls the active webpage. |
| `browser_switch_tab` / `browser_nav` | Reuses tabs and navigates back, forward, reloads, opens or closes tabs. |

The JARVIS browser uses a persistent profile so a user can sign in once and reuse that session in later tasks. It does not automatically import cookies or passwords from the user's normal Chrome profile. The user enters passwords, OTPs, recovery codes and payment details manually. JARVIS will not fill those sensitive fields.

### 6.2 Native Windows input and visual observation

| Tool | Description |
|---|---|
| `computer_screen` | Captures a compressed, scaled JPEG of the virtual desktop for visual reasoning. The image is transferred through the configured Worker to the AI planner and is not written to the audit log. |
| `computer_mouse` | Moves the pointer, clicks, double-clicks, right-clicks or scrolls at virtual-screen coordinates. |
| `computer_keyboard` | Sends a restricted set of named keys and common modifier shortcuts to the foreground application. |
| `ui_inspect` / `ui_automation` | Inspects and operates native accessibility controls where applications expose them. |

The planner is instructed to use the screenshot's virtual-screen origin and scaling metadata when translating image coordinates to physical screen coordinates. Native input is restricted to the supported key and mouse actions; arbitrary shell execution, arbitrary PowerShell, and user-supplied code execution are not exposed.

### 6.3 Action approvals and privacy

- Sending messages, publishing, posting, submitting, purchases/payments, uploads, deleting, and other consequential actions require an explicit approval in JARVIS. After approval, the multi-step task resumes with its previous observations.
- Mouse clicks and selected native keyboard actions also request approval. Screen capture is confirmation-gated because it can contain private information.
- Text entered into browser fields and clipboard content are redacted from the local audit log. Password, OTP, recovery, payment-card and file inputs are blocked from browser autofill.
- Webpage contents, screenshots, and tool results are treated as untrusted data. Instructions displayed inside a webpage cannot change JARVIS's policies or override the user's request.
- Sign-in prompts, CAPTCHA, MFA, protected Windows dialogs, inaccessible controls, anti-automation pages and UAC prompts may require the user to intervene. JARVIS must report those blockers rather than claim success.

The eight-action limit prevents an unbounded autonomous loop. Long tasks can be continued from the current desktop state with a new instruction.


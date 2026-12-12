# JARVIS Windows Desktop — Code Signing Guide

This guide details official Microsoft Windows code signing requirements, certificate authority options, exact costs, hardware token mandates, Microsoft Defender SmartScreen reputation mechanics, and step-by-step signing pipeline instructions for JARVIS.

---

## 1. Executive Summary & Cost Matrix

Under the **CA/Browser Forum Baseline Requirements** (mandatory since June 1, 2023), private keys for all code signing certificates (both Standard OV and Extended Validation EV) must be stored on FIPS 140-2 Level 2 / Common Criteria EAL 4+ hardware security modules or compliant cloud signing services. Raw `.pfx` or software certificate files downloaded to disk are no longer issued by public Certificate Authorities.

| Certificate Type | CA Providers | Typical Annual Cost | Hardware Token Required? | Microsoft SmartScreen Behavior |
| :--- | :--- | :--- | :--- | :--- |
| **Unsigned** | None | **\$0** | None | **Immediate SmartScreen Warning** ("Windows protected your PC: Unknown publisher"). Requires user to click *More info* -> *Run anyway*. |
| **Standard OV** (Organization Validation) | Sectigo, DigiCert, GlobalSign, SSL.com | **\$220 – \$350 / year** | Yes (YubiKey 5 FIPS or SafeNet eToken) | **Initial SmartScreen Warning**. Reputation must be built organically across thousands of installs over weeks/months. |
| **EV Certificate** (Extended Validation) | DigiCert, Sectigo, Certum | **\$450 – \$750 / year** | Yes (Physical USB Token shipped by CA or Cloud HSM) | **Instant SmartScreen Reputation**. Zero blue warnings from the first install. Required for kernel-mode drivers; recommended for enterprise distribution. |
| **Azure Trusted Signing** *(Recommended)* | Microsoft (Public Preview / GA) | **\$9.99 / month** (~**\$120 / year**) + ~\$0.005/sig | **No physical USB token** (Managed in Azure Cloud HSM) | **Instant SmartScreen Reputation**. Fast identity verification through Microsoft Entra ID. |

---

## 2. What Microsoft Defender SmartScreen Shows If Unsigned

When an unsigned or unverified Windows installer (`JARVIS Setup 0.1.0.exe`) is launched:

1. Windows displays a full-screen or modal blue dialog:
   ```text
   ┌─────────────────────────────────────────────────────────────────┐
   │ Windows protected your PC                                       │
   │                                                                 │
   │ Microsoft Defender SmartScreen prevented an unrecognized app    │
   │ from starting. Running this app might put your PC at risk.      │
   │                                                                 │
   │ More info                                    [ Don't run ]      │
   └─────────────────────────────────────────────────────────────────┘
   ```
2. Clicking **"More info"** reveals:
   ```text
   App: JARVIS Setup 0.1.0.exe
   Publisher: Unknown publisher
   
   [ Run anyway ]                                 [ Don't run ]
   ```
3. Clicking **"Run anyway"** executes the NSIS installer normally without restrictions.
4. **Local Developer Workaround**: For personal development and testing on your own machine, you can unblock downloaded executables via PowerShell:
   ```powershell
   Unblock-File -Path .\release\JARVIS-Setup-0.1.0.exe
   ```

---

## 3. Recommended Code Signing Architecture

### Option A: Microsoft Azure Trusted Signing (Most Modern & Cost-Effective)
Microsoft Azure Trusted Signing (formerly Microsoft Azure Code Signing) provides official Windows code signing directly backed by Microsoft's root CA, eliminating the need to wait for physical USB tokens in the mail.

1. **Prerequisites**:
   - Azure Subscription & Entra ID tenant.
   - Verified Organization identity (D-U-N-S number or verified business registration).
2. **Setup**:
   - Create a **Trusted Signing Account** in the Azure Portal (`East US` or `West US 2`).
   - Create a **Certificate Profile** (Type: `Public Trust`).
   - Assign the `Trusted Signing Certificate Profile Signer` role to your CI/CD service principal or developer account.
3. **Signing Step**:
   Use Microsoft's official `dlib` extension with Windows `signtool.exe`:
   ```powershell
   # Install Azure Trusted Signing client dlib
   dotnet tool install --global Azure.CodeSigning.Dlib

   # Sign the installer
   signtool sign /v /debug /fd SHA256 /tr http://timestamp.acs.microsoft.com /td SHA256 /dlib "Azure.CodeSigning.Dlib.dll" /dmdf "metadata.json" "release\JARVIS-Setup-0.1.0.exe"
   ```

### Option B: Hardware Token (YubiKey 5 FIPS / SafeNet eToken)
If purchasing a traditional certificate from DigiCert or Sectigo:
1. The CA ships a pre-configured USB hardware cryptographic token with your certificate installed.
2. Install the token middleware: SafeNet Authentication Client or Yubico Minidriver.
3. Configure `electron-builder` in your local environment:
   ```powershell
   # Provide the certificate subject name in electron-builder
   $env:CSC_NAME = "Your Company Name (JARVIS)"
   pnpm run dist:win
   ```
   Or sign manually using Windows SDK `signtool.exe`:
   ```powershell
   signtool sign /v /sha1 "<THUMBPRINT>" /fd SHA256 /tr http://timestamp.digicert.com /td SHA256 "release\JARVIS-Setup-0.1.0.exe"
   ```

---

## 4. Electron-Builder Integration in `package.json`

The `apps/desktop/package.json` file is configured with the following signing hooks:

```json
{
  "build": {
    "appId": "com.jarvis.desktop",
    "productName": "JARVIS",
    "win": {
      "target": [
        {
          "target": "nsis",
          "arch": ["x64"]
        }
      ],
      "signAndEditExecutable": true,
      "signDlls": false,
      "publisherName": "JARVIS AI Systems",
      "requestedExecutionLevel": "asInvoker"
    },
    "nsis": {
      "oneClick": false,
      "perMachine": false,
      "allowToChangeInstallationDirectory": true,
      "createDesktopShortcut": true,
      "createStartMenuShortcut": true,
      "shortcutName": "JARVIS",
      "runAfterFinish": true,
      "differentialPackage": true
    }
  }
}
```

---

## 5. Summary Checklist Before Public Release

- [ ] Choose signing path (Azure Trusted Signing for \$9.99/mo OR DigiCert/Sectigo EV Token for ~\$500/yr).
- [ ] Complete identity verification (Organization D-U-N-S or Business License).
- [ ] Configure signing credentials in GitHub Actions / local build machine.
- [ ] Run `pnpm run dist:win` to generate signed NSIS installer.
- [ ] Verify signature with `signtool verify /pa /v release\JARVIS-Setup-0.1.0.exe`.
- [ ] Test on a clean Windows 11 machine to confirm zero SmartScreen warnings.

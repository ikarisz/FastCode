"""
Rebrand and configure the open-source MIT Code-OSS (VSCodium REH-Web) engine for FastCode:
- Installs built-in 'FastCode Rust Dark' & 'FastCode Rust Light' themes (Rust orange #F74C00)
- Rebrands product.json -> FastCode, removes Microsoft/Copilot login nudges, keeps Open VSX
- Sets FastCode Rust Dark/Light as built-in default color themes in workbench.js
- Replaces all favicons, letterpress watermarks, and app SVGs with vertically-flipped Rust-orange icons
- Patches fallback blue accents in workbench.css and prevents white flash in workbench.html
"""

from __future__ import annotations

import json
import shutil
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
ENGINE = ROOT / "engine"
ASSETS = ROOT / "assets"

# VS Code icon flipped & rotated 90° CCW (spine on top, tails downward) in Rust orange
FASTCODE_ICON_SVG = (
    '<svg width="256" height="256" viewBox="0 0 256 256" fill="none" xmlns="http://www.w3.org/2000/svg">'
    '<g transform="rotate(-90 128 128) translate(0 256) scale(1 -1)">'
    '<mask id="mask0" mask-type="alpha" maskUnits="userSpaceOnUse" x="0" y="0" width="256" height="256">'
    '<path fill-rule="evenodd" clip-rule="evenodd" d="M181.534 254.252a15.934 15.934 0 0 0 12.7-.488l52.706-25.361'
    'a16.002 16.002 0 0 0 9.06-14.42V42.018c0-6.15-3.522-11.754-9.06-14.42L194.234 2.238a15.939 15.939 0 0 0-18.185 3.097'
    'l-100.9 92.052-43.95-33.361a10.655 10.655 0 0 0-13.614.605L3.49 77.453c-4.648 4.227-4.653 11.54-.011 15.774L41.593 128 '
    '3.478 162.773c-4.642 4.235-4.637 11.547.011 15.775l14.097 12.822a10.655 10.655 0 0 0 13.613.606l43.95-33.362 100.9 92.053'
    'a15.915 15.915 0 0 0 5.485 3.585Zm10.505-184.367L115.479 128l76.56 58.115V69.885Z" fill="#fff"/></mask>'
    '<g mask="url(#mask0)">'
    '<path d="M246.94 27.638 194.193 2.241a15.947 15.947 0 0 0-18.194 3.092L3.324 162.773c-4.645 4.235-4.64 11.547.011 15.775'
    'L17.44 191.37a10.667 10.667 0 0 0 13.622.606l207.941-157.75c6.976-5.291 16.996-.316 16.996 8.44v-.612a16 16 0 0 0-9.059-14.416Z" fill="#A82900"/>'
    '<g filter="url(#filter0_d)">'
    '<path d="m246.94 228.362-52.747 25.397a15.95 15.95 0 0 1-18.194-3.092L3.324 93.227c-4.645-4.234-4.64-11.547.011-15.775'
    'L17.44 64.63a10.667 10.667 0 0 1 13.622-.605l207.941 157.748c6.976 5.292 16.996.317 16.996-8.44v.613a16.001 16.001 0 0 1-9.059 14.416Z" fill="#D93D00"/>'
    '</g>'
    '<g filter="url(#filter1_d)">'
    '<path d="M194.196 253.763A15.955 15.955 0 0 1 176 250.667c5.904 5.904 16 1.722 16-6.628V11.961c0-8.35-10.096-12.532-16-6.628'
    'a15.955 15.955 0 0 1 18.196-3.097L246.934 27.6A16 16 0 0 1 256 42.017v171.965a16 16 0 0 1-9.066 14.419l-52.738 25.361Z" fill="#F74C00"/>'
    '</g>'
    '<g style="mix-blend-mode:overlay" opacity=".22">'
    '<path fill-rule="evenodd" clip-rule="evenodd" d="M181.378 254.252a15.936 15.936 0 0 0 12.699-.488l52.706-25.362'
    'a16 16 0 0 0 9.061-14.419V42.018c0-6.15-3.522-11.754-9.06-14.42L194.077 2.238a15.939 15.939 0 0 0-18.185 3.096'
    'l-100.9 92.053-43.95-33.361a10.655 10.655 0 0 0-13.613.605L3.333 77.452c-4.648 4.228-4.653 11.54-.011 15.775L41.436 128 '
    '3.322 162.773c-4.642 4.235-4.637 11.547.011 15.775L17.43 191.37a10.655 10.655 0 0 0 13.614.606l43.95-33.362 100.899 92.053'
    'a15.919 15.919 0 0 0 5.486 3.585Zm10.505-184.367L115.323 128l76.56 58.115V69.885Z" fill="url(#paint0_linear)"/>'
    '</g></g></g>'
    '<defs>'
    '<filter id="filter0_d" x="-21.49" y="40.523" width="298.822" height="236.149" filterUnits="userSpaceOnUse" color-interpolation-filters="sRGB">'
    '<feFlood flood-opacity="0" result="BackgroundImageFix"/><feColorMatrix in="SourceAlpha" values="0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 127 0"/>'
    '<feOffset/><feGaussianBlur stdDeviation="10.667"/><feColorMatrix values="0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0.25 0"/>'
    '<feBlend mode="overlay" in2="BackgroundImageFix" result="effect1_dropShadow"/><feBlend in="SourceGraphic" in2="effect1_dropShadow" result="shape"/></filter>'
    '<filter id="filter1_d" x="154.667" y="-20.674" width="122.667" height="297.347" filterUnits="userSpaceOnUse" color-interpolation-filters="sRGB">'
    '<feFlood flood-opacity="0" result="BackgroundImageFix"/><feColorMatrix in="SourceAlpha" values="0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 127 0"/>'
    '<feOffset/><feGaussianBlur stdDeviation="10.667"/><feColorMatrix values="0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0.25 0"/>'
    '<feBlend mode="overlay" in2="BackgroundImageFix" result="effect1_dropShadow"/><feBlend in="SourceGraphic" in2="effect1_dropShadow" result="shape"/></filter>'
    '<linearGradient id="paint0_linear" x1="127.844" y1=".66" x2="127.844" y2="255.34" gradientUnits="userSpaceOnUse">'
    '<stop stop-color="#fff"/><stop offset="1" stop-color="#fff" stop-opacity="0"/></linearGradient>'
    '</defs></svg>'
)


def make_letterpress_svg(fill: str, opacity: str) -> str:
    return (
        f'<svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 40 40">'
        f'<g transform="rotate(-90 20 20) translate(0 40) scale(1 -1)" opacity="{opacity}">'
        f'<path fill="{fill}" fill-rule="evenodd" d="M30.235 39.884a2.491 2.491 0 0 1-1.781-.73L12.7 24.78'
        f'l-3.46 2.624-3.406 2.582a1.665 1.665 0 0 1-1.082.338 1.664 1.664 0 0 1-1.046-.431l-2.2-2'
        f'a1.666 1.666 0 0 1 0-2.463L7.458 20 4.67 17.453 1.507 14.57a1.665 1.665 0 0 1 0-2.463l2.2-2'
        f'a1.665 1.665 0 0 1 2.13-.097l6.863 5.209L28.452.844a2.488 2.488 0 0 1 1.841-.729'
        f'c.351.009.699.091 1.019.245l8.236 3.961a2.5 2.5 0 0 1 1.415 2.253v.099-.045V33.37v-.045.095'
        f'a2.501 2.501 0 0 1-1.416 2.257l-8.235 3.961a2.492 2.492 0 0 1-1.077.246Zm.716-28.947'
        f'-11.948 9.062 11.952 9.065-.004-18.127Z" clip-rule="evenodd"/></g></svg>'
    )


def install_rust_theme_extension() -> None:
    ext_dir = ENGINE / "extensions" / "theme-fastcode-rust"
    themes_dir = ext_dir / "themes"
    themes_dir.mkdir(parents=True, exist_ok=True)

    # Load base 2026-dark and 2026-light tokenColors & structure from built-in theme-defaults
    base_dark = json.loads(
        (ENGINE / "extensions" / "theme-defaults" / "themes" / "2026-dark.json").read_text("utf-8")
    )
    base_light = json.loads(
        (ENGINE / "extensions" / "theme-defaults" / "themes" / "2026-light.json").read_text("utf-8")
    )

    # Exact blue -> Rust orange mapping for dark theme
    dark_blue_map = {
        "#3994BC": "#F74C00",
        "#3994BCB3": "#F74C00B3",
        "#3994BC55": "#F74C004D",
        "#3994BC33": "#F74C0033",
        "#3994BC26": "#F74C0028",
        "#3994BC1A": "#F74C001E",
        "#3994BC00": "#F74C0000",
        "#297AA0": "#E04400",
        "#2B7DA3": "#F74C00",
        "#307E9F": "#E04400",
        "#48A0C7": "#FF7A3D",
        "#53A5CA": "#FF9561",
        "#3a94bc": "#FF7A3D",
        "#3a94bc99": "#F74C0099",
        "#1E3A47": "#3D1D10",
        "#276782dd": "#8F2F05CC",
        "#27678290": "#F74C0078",
        "#27678280": "#F74C0055",
        "#27678260": "#F74C0038",
        "#27678250": "#F74C0030",
        "#488FAE26": "#F74C0026",
        "#488FAE46": "#F74C0046",
    }

    dark_colors = dict(base_dark["colors"])
    for k, v in list(dark_colors.items()):
        if isinstance(v, str) and v in dark_blue_map:
            dark_colors[k] = dark_blue_map[v]

    # Explicit high-impact FastCode Rust Orange accents across all primary UI surfaces
    dark_colors.update({
        "focusBorder": "#F74C00B3",
        "activityBar.activeBorder": "#F74C00",
        "activityBar.activeFocusBorder": "#F74C00",
        "activityBarBadge.background": "#F74C00",
        "activityBarBadge.foreground": "#FFFFFF",
        "activityBarTop.activeBorder": "#F74C00",
        "badge.background": "#E04400",
        "badge.foreground": "#FFFFFF",
        "button.background": "#E04400",
        "button.hoverBackground": "#F74C00",
        "button.border": "#F74C0066",
        "button.foreground": "#FFFFFF",
        "extensionButton.prominentBackground": "#E04400",
        "extensionButton.prominentHoverBackground": "#F74C00",
        "extensionButton.prominentForeground": "#FFFFFF",
        "progressBar.background": "#F74C00",
        "tab.activeBorderTop": "#F74C00",
        "tab.selectedBorderTop": "#FF7A3D",
        "panelTitle.activeBorder": "#F74C00",
        "statusBar.debuggingBackground": "#F74C00",
        "statusBar.debuggingForeground": "#FFFFFF",
        "statusBarItem.remoteBackground": "#E04400",
        "statusBarItem.remoteForeground": "#FFFFFF",
        "statusBarItem.prominentBackground": "#E04400",
        "statusBarItem.prominentHoverBackground": "#F74C00",
        "quickInputList.focusBackground": "#C93B00",
        "quickInputList.focusForeground": "#FFFFFF",
        "textLink.foreground": "#FF7A3D",
        "textLink.activeForeground": "#FFA06B",
        "editorGutter.modifiedBackground": "#F74C00",
        "editorCursor.foreground": "#FF6E2E",
        "inputOption.activeBorder": "#F74C00",
        "inputOption.activeBackground": "#F74C0033",
        "checkbox.selectBackground": "#E04400",
        "checkbox.selectBorder": "#F74C00",
        "settings.modifiedItemIndicator": "#F74C00",
        "welcomePage.progress.foreground": "#F74C00",
        "terminal.tab.activeBorder": "#F74C00",
    })

    rust_dark_theme = {
        "$schema": "vscode://schemas/color-theme",
        "name": "FastCode Rust Dark",
        "type": "dark",
        "include": "../../theme-defaults/themes/dark_modern.json",
        "colors": dark_colors,
        "tokenColors": base_dark.get("tokenColors", []),
        "semanticHighlighting": True,
    }

    # Light theme with Rust Orange accents
    light_colors = dict(base_light["colors"])
    for k, v in list(light_colors.items()):
        if isinstance(v, str):
            low = v.lower()
            if low in ("#0069cc", "#005fb8", "#0258a8", "#0078d4", "#007acc"):
                light_colors[k] = "#D93E00"
            elif low.startswith("#0069cc") or low.startswith("#005fb8"):
                light_colors[k] = "#D93E00" + v[7:]

    light_colors.update({
        "focusBorder": "#D93E00",
        "activityBar.activeBorder": "#D93E00",
        "activityBarBadge.background": "#D93E00",
        "activityBarBadge.foreground": "#FFFFFF",
        "badge.background": "#D93E00",
        "badge.foreground": "#FFFFFF",
        "button.background": "#D93E00",
        "button.hoverBackground": "#F74C00",
        "button.foreground": "#FFFFFF",
        "extensionButton.prominentBackground": "#D93E00",
        "extensionButton.prominentHoverBackground": "#F74C00",
        "progressBar.background": "#D93E00",
        "tab.activeBorderTop": "#D93E00",
        "panelTitle.activeBorder": "#D93E00",
        "statusBarItem.remoteBackground": "#D93E00",
        "statusBarItem.remoteForeground": "#FFFFFF",
        "quickInputList.focusBackground": "#D93E00",
        "quickInputList.focusForeground": "#FFFFFF",
        "textLink.foreground": "#C93800",
        "textLink.activeForeground": "#F74C00",
        "editorGutter.modifiedBackground": "#D93E00",
        "editorCursor.foreground": "#D93E00",
        "terminalCursor.foreground": "#D93E00",
        "welcomePage.progress.foreground": "#D93E00",
    })

    rust_light_theme = {
        "$schema": "vscode://schemas/color-theme",
        "name": "FastCode Rust Light",
        "type": "light",
        "include": "../../theme-defaults/themes/light_modern.json",
        "colors": light_colors,
        "tokenColors": base_light.get("tokenColors", []),
        "semanticHighlighting": True,
    }

    (themes_dir / "fastcode-rust-dark.json").write_text(
        json.dumps(rust_dark_theme, indent=2), encoding="utf-8"
    )
    (themes_dir / "fastcode-rust-light.json").write_text(
        json.dumps(rust_light_theme, indent=2), encoding="utf-8"
    )

    pkg = {
        "name": "theme-fastcode-rust",
        "displayName": "FastCode Rust Themes",
        "description": "Official FastCode Rust-orange dark and light color themes",
        "categories": ["Themes"],
        "version": "1.0.0",
        "publisher": "fastcode",
        "license": "MIT",
        "engines": {"vscode": "*"},
        "contributes": {
            "themes": [
                {
                    "id": "FastCode Rust Dark",
                    "label": "FastCode Rust Dark",
                    "uiTheme": "vs-dark",
                    "path": "./themes/fastcode-rust-dark.json",
                },
                {
                    "id": "FastCode Rust Light",
                    "label": "FastCode Rust Light",
                    "uiTheme": "vs",
                    "path": "./themes/fastcode-rust-light.json",
                },
            ]
        },
    }
    (ext_dir / "package.json").write_text(json.dumps(pkg, indent=2), encoding="utf-8")
    print("[OK] Installed built-in theme-fastcode-rust extension")


def patch_product_json() -> None:
    p = ENGINE / "product.json"
    data = json.loads(p.read_text("utf-8"))

    data.update({
        "nameShort": "FastCode",
        "nameLong": "FastCode",
        "applicationName": "fastcode",
        "dataFolderName": ".fastcode",
        "sharedDataFolderName": ".fastcode-shared",
        "win32MutexName": "fastcode",
        "licenseName": "MIT",
        "serverApplicationName": "fastcode-server",
        "serverDataFolderName": ".fastcode-server",
        "tunnelApplicationName": "fastcode-tunnel",
        "win32DirName": "FastCode",
        "win32NameVersion": "FastCode",
        "win32RegValueName": "FastCode",
        "win32AppUserModelId": "FastCode.IDE",
        "win32ShellNameShort": "FastCode",
        "win32TunnelServiceMutex": "fastcode-tunnelservice",
        "win32TunnelMutex": "fastcode-tunnel",
        "darwinBundleIdentifier": "dev.fastcode.ide",
        "linuxDesktopName": "dev.fastcode.IDE",
        "linuxIconName": "fastcode",
        "urlProtocol": "fastcode",
        "webviewContentExternalBaseUrlTemplate": "http://127.0.0.1:45820/webview-pre/",
        "extensionsGallery": {
            "serviceUrl": "https://open-vsx.org/vscode/gallery",
            "itemUrl": "https://open-vsx.org/vscode/item",
            "latestUrlTemplate": "https://open-vsx.org/vscode/gallery/{publisher}/{name}/latest",
            "resourceUrlTemplate": "https://open-vsx.org/vscode/unpkg/{publisher}/{name}/{version}/{path}",
            "controlUrl": "https://raw.githubusercontent.com/EclipseFdn/publish-extensions/refs/heads/master/extension-control/extensions.json",
        },
        "onboardingThemes": [
            {
                "id": "fastcode-rust-dark",
                "label": "FastCode Rust Dark",
                "themeId": "FastCode Rust Dark",
                "type": "dark",
            },
            {
                "id": "fastcode-rust-light",
                "label": "FastCode Rust Light",
                "themeId": "FastCode Rust Light",
                "type": "light",
            },
            {
                "id": "dark-modern",
                "label": "Dark Modern",
                "themeId": "Dark Modern",
                "type": "dark",
            },
            {
                "id": "light-modern",
                "label": "Light Modern",
                "themeId": "Light Modern",
                "type": "light",
            },
            {
                "id": "hc-dark",
                "label": "Dark High Contrast",
                "themeId": "Default High Contrast",
                "type": "hcDark",
            },
        ],
    })

    # Disable proprietary auto-updates & Microsoft voice/update endpoints without breaking
    # VS Code 1.143's expected product.json schema invariants.
    data["builtInExtensionsEnabledWithAutoUpdates"] = []
    if not isinstance(data.get("defaultChatAgent"), dict):
        data["defaultChatAgent"] = {}
    data["defaultChatAgent"]["extensionId"] = ""
    data["defaultChatAgent"]["chatExtensionId"] = ""
    for key in (
        "voiceWsUrl",
        "updateUrl",
    ):
        data.pop(key, None)

    p.write_text(json.dumps(data, indent=2), encoding="utf-8")
    print("[OK] Patched engine/product.json (FastCode + Open VSX + zero login)")


def patch_workbench_files() -> None:
    # 1. workbench.js: switch default color themes to FastCode Rust Dark/Light & fallback product name
    wb_js = ENGINE / "out" / "vs" / "code" / "browser" / "workbench" / "workbench.js"
    js_text = wb_js.read_text("utf-8")

    old_theme = 'r.COLOR_THEME_DARK="Dark 2026",r.COLOR_THEME_LIGHT="Light 2026"'
    new_theme = 'r.COLOR_THEME_DARK="FastCode Rust Dark",r.COLOR_THEME_LIGHT="FastCode Rust Light"'
    if old_theme in js_text:
        js_text = js_text.replace(old_theme, new_theme, 1)
    elif new_theme not in js_text:
        raise RuntimeError("Could not find COLOR_THEME_DARK/LIGHT declaration in workbench.js")

    old_fallback = 'nameShort:"VSCodium",nameLong:"VSCodium",applicationName:"codium"'
    new_fallback = 'nameShort:"FastCode",nameLong:"FastCode",applicationName:"fastcode"'
    if old_fallback in js_text:
        js_text = js_text.replace(old_fallback, new_fallback)

    old_indicator = 'windowIndicator:e.windowIndicator??{label:"$(remote)",tooltip:`${Fo.nameShort} Web`}'
    new_indicator = 'windowIndicator:e.windowIndicator??{label:"$(zap) FastCode",tooltip:`${Fo.nameShort} (Rust Native)`}'
    if old_indicator in js_text:
        js_text = js_text.replace(old_indicator, new_indicator, 1)

    # Match VS Code Desktop behavior: default to FastCode Rust Dark (even inside web/WebView2 host)
    old_web_default = 'default:Ut?Cl.COLOR_THEME_LIGHT:Cl.COLOR_THEME_DARK'
    new_web_default = 'default:Cl.COLOR_THEME_DARK'
    if old_web_default in js_text:
        js_text = js_text.replace(old_web_default, new_web_default, 1)

    # Ensure Frame-0 unloaded theme defaults to dark (never flashes light on Windows Light Mode)
    old_frame0_scheme = 'this.settings.getPreferredColorScheme()??(Ut?"light":"dark")'
    new_frame0_scheme = 'this.settings.getPreferredColorScheme()??"dark"'
    if old_frame0_scheme in js_text:
        js_text = js_text.replace(old_frame0_scheme, new_frame0_scheme, 1)

    # Replace ALL Frame-0 inline color-registry & m9o/g9o VS Code blue defaults with Rust orange
    # so zero blue pixels ever render before theme-fastcode-rust finishes loading.
    frame0_blue_to_rust = [
        ("#007ACC", "#E04400"),
        ("#007acc", "#E04400"),
        ("#0078D4", "#F74C00"),
        ("#0078d4", "#F74C00"),
        ("#007FD4", "#F74C00"),
        ("#007fd4", "#F74C00"),
        ("#026EC1", "#FF631F"),
        ("#026ec1", "#FF631F"),
        ("#0E639C", "#E04400"),
        ("#0e639c", "#E04400"),
        ("#1177BB", "#F74C00"),
        ("#1177bb", "#F74C00"),
        ("#005FB8", "#D93E00"),
        ("#005fb8", "#D93E00"),
        ("#0258A8", "#F74C00"),
        ("#0258a8", "#F74C00"),
        ("#0090F1", "#F74C00"),
        ("#006BBD", "#D93E00"),
        ("#3794FF", "#FF7A3D"),
        ("#3794ff", "#FF7A3D"),
        ("#4daafc", "#FF7A3D"),
        ("#4DAAFC", "#FF7A3D"),
        ("#6caddf", "#FF7A3D"),
        ("#2489DB82", "#F74C004D"),
        ("#2488DB", "#F74C00"),
        ("#094771", "#5E230B"),
        ("#04395E", "#4D1D08"),
        ("#26477866", "#5E230B66"),
        ("#85B6FF", "#FFA06B"),
        ("#68217A", "#241914"),
    ]
    for old_hex, new_hex in frame0_blue_to_rust:
        js_text = js_text.replace(old_hex, new_hex)

    # Route all extension WebViews to FastCode's local Rust 127.0.0.1:45820 static server
    # (cross-origin port isolation from :45819, zero DNS/proxy issues, 100% offline Secure Context).
    import base64
    import hashlib
    import re
    cdn_re = re.compile(r'https?://(?:\{\{uuid\}\}\.(?:vscode-cdn\.net|localhost:\d+)|127\.0\.0\.1:\d+)/(?:[^"\']+/out/vs/workbench/contrib/webview/browser/pre/|webview-pre/)')
    js_text = cdn_re.sub('http://127.0.0.1:45820/webview-pre/', js_text)

    # Default local workspace trust to disabled (scope: APPLICATION) so local folders open
    # immediately with Git, Debugger, Tasks, and JSON Canvas active (users can re-enable in Settings).
    old_trust = '[XSt]:{type:"boolean",default:!0,'
    new_trust = '[XSt]:{type:"boolean",default:!1,'
    if old_trust in js_text:
        js_text = js_text.replace(old_trust, new_trust, 1)

    wb_js.write_text(js_text, encoding="utf-8")

    # Also update fallback webview endpoint & CSP inside server-main.js so local 127.0.0.1:45820 webview iframes load cleanly
    srv_js = ENGINE / "out" / "server-main.js"
    if srv_js.exists():
        srv_text = srv_js.read_text("utf-8")
        srv_text = cdn_re.sub('http://127.0.0.1:45820/webview-pre/', srv_text)
        srv_text = srv_text.replace(
            '"child-src \'self\';"',
            '"child-src \'self\' http://127.0.0.1:* http://localhost:*;"',
        )
        srv_text = srv_text.replace(
            '"frame-src \'self\' https://*.vscode-cdn.net data:;"',
            '"frame-src \'self\' http://127.0.0.1:* http://localhost:* https://*.vscode-cdn.net data:;"',
        )
        srv_text = srv_text.replace(
            '"connect-src \'self\' ws: wss: https:;"',
            '"connect-src \'self\' http://127.0.0.1:* http://localhost:* ws: wss: https:;"',
        )
        srv_js.write_text(srv_text, encoding="utf-8")

    # Patch local webview pre/index.html to permit loopback 127.0.0.1 parentOrigin <-> 127.0.0.1:45820
    # and recompute its exact CSP sha256 script hash so inline bootstrap executes cleanly.
    wv_index = ENGINE / "out" / "vs" / "workbench" / "contrib" / "webview" / "browser" / "pre" / "index.html"
    if wv_index.exists():
        raw_bytes = wv_index.read_bytes()
        idx_text = raw_bytes.decode("utf-8")
        old_chk = "if (hostname === parentOriginHash || hostname.startsWith(parentOriginHash + '.')) {"
        new_chk = (
            "if (hostname === parentOriginHash || hostname.startsWith(parentOriginHash + '.') "
            "|| ((hostname === '127.0.0.1' || hostname === 'localhost') && parentOrigin "
            "&& (parentOrigin.startsWith('http://127.0.0.1:') || parentOrigin.startsWith('http://localhost:')))) {"
        )
        if old_chk in idx_text:
            idx_text = idx_text.replace(old_chk, new_chk, 1)
        m_script = re.search(r'<script async type="module">([\s\S]*?)</script>', idx_text)
        if not m_script:
            raise RuntimeError("Could not locate inline module script in webview pre/index.html")
        # Browser computes CSP hash over script content with LF-normalized line endings
        script_norm = m_script.group(1).replace("\r\n", "\n")
        new_sha = base64.b64encode(hashlib.sha256(script_norm.encode("utf-8")).digest()).decode("ascii")
        idx_text = re.sub(r"script-src 'sha256-[^']+'", f"script-src 'sha256-{new_sha}'", idx_text, count=1)
        wv_index.write_bytes(idx_text.replace("\r\n", "\n").encode("utf-8"))
        print(f"[OK] Patched webview pre/index.html for loopback 127.0.0.1 (CSP sha256-{new_sha[:12]}...)")
    print("[OK] Patched workbench.js default themes + Frame-0 color registry -> Rust Orange (zero blue flash)")

    # Clean leftover VSCodium UI text in NLS message bundles
    for nls_name in ("nls.messages.js", "nls.messages.json"):
        nls_path = ENGINE / "out" / nls_name
        if nls_path.exists():
            nls_text = nls_path.read_text("utf-8")
            nls_text = (
                nls_text.replace("Get Started with VSCodium for the Web", "Get Started with FastCode")
                .replace("Setup VSCodium Web", "Setup FastCode")
                .replace("VSCodium Announcements", "FastCode Highlights")
                .replace("VSCodium", "FastCode")
            )
            nls_path.write_text(nls_text, encoding="utf-8")
    print("[OK] Rebranded NLS UI strings -> FastCode")

    # 2. workbench.css: replace fallback VS Code blues with Rust orange
    wb_css = ENGINE / "out" / "vs" / "code" / "browser" / "workbench" / "workbench.css"
    css_text = wb_css.read_text("utf-8")
    css_text = css_text.replace("#007acc", "#F74C00").replace("#007ACC", "#F74C00")
    css_text = css_text.replace("#3794ff", "#FF7A3D").replace("#3794FF", "#FF7A3D")
    wb_css.write_text(css_text, encoding="utf-8")
    print("[OK] Patched workbench.css fallback blue accents -> Rust orange")

    # 3. workbench.html: dark boot background (zero white flash), FastCode title
    wb_html = ENGINE / "out" / "vs" / "code" / "browser" / "workbench" / "workbench.html"
    html_text = wb_html.read_text("utf-8")
    html_text = html_text.replace(
        '<meta name="apple-mobile-web-app-title" content="Code">',
        '<meta name="apple-mobile-web-app-title" content="FastCode">\n\t\t<title>FastCode</title>',
    )
    html_text = html_text.replace(
        "<body aria-label=\"\">",
        "<body aria-label=\"\" style=\"background-color:#121314;\">",
    )
    wb_html.write_text(html_text, encoding="utf-8")
    print("[OK] Patched workbench.html title & instant dark boot surface")


def patch_icons_and_media() -> None:
    # Save master SVG to assets/ as well
    (ASSETS / "fastcode.svg").write_text(FASTCODE_ICON_SVG, encoding="utf-8")

    # Replace server icons
    srv_res = ENGINE / "resources" / "server"
    shutil.copy2(ASSETS / "fastcode.ico", srv_res / "favicon.ico")
    shutil.copy2(ASSETS / "fastcode-192.png", srv_res / "code-192.png")
    shutil.copy2(ASSETS / "fastcode-512.png", srv_res / "code-512.png")

    manifest = {
        "name": "FastCode",
        "short_name": "FastCode",
        "start_url": "/",
        "lang": "en-US",
        "display": "standalone",
        "display_override": ["window-controls-overlay"],
        "theme_color": "#F74C00",
        "background_color": "#121314",
        "icons": [
            {"src": "code-192.png", "type": "image/png", "sizes": "192x192"},
            {"src": "code-512.png", "type": "image/png", "sizes": "512x512"},
        ],
    }
    (srv_res / "manifest.json").write_text(json.dumps(manifest, indent=2), encoding="utf-8")

    # Replace workbench media SVGs (window icon + empty editor letterpress watermark)
    media = ENGINE / "out" / "media"
    (media / "code-icon.svg").write_text(FASTCODE_ICON_SVG, encoding="utf-8")
    (media / "letterpress-dark.svg").write_text(make_letterpress_svg("#F74C00", ".14"), encoding="utf-8")
    (media / "letterpress-hcDark.svg").write_text(make_letterpress_svg("#F74C00", ".25"), encoding="utf-8")
    (media / "letterpress-light.svg").write_text(make_letterpress_svg("#D93E00", ".12"), encoding="utf-8")
    (media / "letterpress-hcLight.svg").write_text(make_letterpress_svg("#D93E00", ".22"), encoding="utf-8")

    # Provide fastcode-server.cmd alias
    src_cmd = ENGINE / "bin" / "codium-server.cmd"
    dst_cmd = ENGINE / "bin" / "fastcode-server.cmd"
    if src_cmd.exists():
        shutil.copy2(src_cmd, dst_cmd)

    print("[OK] Replaced all icons, manifest, letterpress SVGs, and server CLI alias")


def install_powerpack_extension() -> None:
    src = ROOT / "extensions" / "fastcode-powerpack"
    dst = ENGINE / "extensions" / "fastcode-powerpack"
    if not src.exists():
        raise FileNotFoundError(f"fastcode-powerpack source missing at {src}")
    if dst.exists():
        shutil.rmtree(dst)
    shutil.copytree(src, dst)
    reg_src = ROOT / "registry"
    if reg_src.exists():
        shutil.copytree(reg_src, dst / "registry")

    # Ensure vscode.git-base runs in the same Node workspace extension host as vscode.git / vscode.github
    # to eliminate "Cannot activate 'Git' because 'Git Base' is not loaded" errors on trust transitions.
    git_base_pkg = ENGINE / "extensions" / "git-base" / "package.json"
    if git_base_pkg.exists():
        gb = json.loads(git_base_pkg.read_text("utf-8"))
        gb["extensionKind"] = ["workspace"]
        git_base_pkg.write_text(json.dumps(gb), encoding="utf-8")

    print("[OK] Installed built-in fastcode-powerpack extension + offline registry snapshot + git-base host fix")


def main() -> None:
    if not (ENGINE / "product.json").exists():
        raise FileNotFoundError(f"Engine not extracted at {ENGINE}")
    install_rust_theme_extension()
    install_powerpack_extension()
    patch_product_json()
    patch_workbench_files()
    patch_icons_and_media()
    print("\n=== FastCode Engine Rebrand Complete ===")


if __name__ == "__main__":
    main()

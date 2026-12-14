'use strict';

const vscode = require('vscode');

const ACTIONS = [
  {
    id: 'fastcode.quickSwitchProject',
    title: 'Switch Project',
    sub: 'Jump repo',
    group: 'Workspace & Code',
    codicon: '$(folder-opened)',
    svg: '<path d="M3 6a2 2 0 0 1 2-2h4l2 2h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V6z"/>',
  },
  {
    id: 'fastcode.runActive',
    title: 'Run File',
    sub: 'Active tab',
    group: 'Workspace & Code',
    codicon: '$(play)',
    svg: '<polygon points="6 4 20 12 6 20 6 4"/>',
  },
  {
    id: 'fastcode.newScratchpad',
    title: 'Scratchpad',
    sub: 'Quick test',
    group: 'Workspace & Code',
    codicon: '$(file-code)',
    svg: '<path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/><line x1="9" y1="15" x2="15" y2="15"/>',
  },
  {
    id: 'fastcode.runProjectCommand',
    title: 'Project Cmd',
    sub: 'Cargo / npm',
    group: 'Workspace & Code',
    codicon: '$(terminal)',
    svg: '<polyline points="4 17 10 11 4 5"/><line x1="12" y1="19" x2="20" y2="19"/>',
  },
  {
    id: 'fastcode.createSnapshot',
    title: 'Snapshot',
    sub: 'Safe backup',
    group: 'Workspace & Code',
    codicon: '$(history)',
    svg: '<path d="M3 12a9 9 0 1 0 3-6.7L3 8"/><polyline points="3 3 3 8 8 8"/><polyline points="12 7 12 12 15 14"/>',
  },
  {
    id: 'fastcode.killPortPrompt',
    title: 'Dev Ports',
    sub: 'Open / Kill',
    group: 'System & AI',
    codicon: '$(radio-tower)',
    svg: '<circle cx="12" cy="12" r="2"/><path d="M16.2 7.8a6 6 0 0 1 0 8.4"/><path d="M7.8 16.2a6 6 0 0 1 0-8.4"/><path d="M19.1 4.9a10 10 0 0 1 0 14.2"/><path d="M4.9 19.1a10 10 0 0 1 0-14.2"/>',
  },
  {
    id: 'fastcode.openKnowledgeGraph',
    title: 'Graph View',
    sub: 'Code + Notes',
    group: 'Knowledge & Notes',
    codicon: '$(type-hierarchy)',
    svg: '<circle cx="6" cy="6" r="2.5"/><circle cx="18" cy="7" r="2.5"/><circle cx="12" cy="18" r="2.5"/><line x1="8.2" y1="7.2" x2="15.5" y2="7"/><line x1="7.5" y1="8.2" x2="10.8" y2="15.8"/><line x1="16.8" y1="9.2" x2="13.2" y2="15.8"/>',
  },
  {
    id: 'fastcode.newCanvas',
    title: 'New Canvas',
    sub: 'Whiteboard',
    group: 'Knowledge & Notes',
    codicon: '$(layout)',
    svg: '<rect x="3" y="3" width="8" height="7" rx="1.5"/><rect x="13" y="14" width="8" height="7" rx="1.5"/><path d="M11 6.5h4a2 2 0 0 1 2 2V14"/>',
  },
  {
    id: 'fastcode.openDailyJournal',
    title: 'Dev Journal',
    sub: 'Today + Git',
    group: 'Knowledge & Notes',
    codicon: '$(calendar)',
    svg: '<rect x="3" y="4" width="18" height="17" rx="2"/><line x1="16" y1="2" x2="16" y2="6"/><line x1="8" y1="2" x2="8" y2="6"/><line x1="3" y1="10" x2="21" y2="10"/>',
  },
  {
    id: 'fastcode.openObsidianVault',
    title: 'Open Vault',
    sub: 'Obsidian dir',
    group: 'Knowledge & Notes',
    codicon: '$(book)',
    svg: '<path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20"/><path d="M6.5 2H20v20H6.5A2.5 2.5 0 0 1 4 19.5v-15A2.5 2.5 0 0 1 6.5 2z"/>',
  },
  {
    id: 'fastcode.aiInlineEdit',
    title: 'AI Edit',
    sub: 'Refactor sel',
    group: 'System & AI',
    codicon: '$(sparkle)',
    svg: '<path d="M12 3l2.2 5.8L20 11l-5.8 2.2L12 19l-2.2-5.8L4 11l5.8-2.2z"/>',
  },
  {
    id: 'fastcode.browseRegistry',
    title: 'Registry',
    sub: 'Plugins/Themes',
    group: 'System & AI',
    codicon: '$(cloud-download)',
    svg: '<path d="M12 3v12"/><polyline points="7 10 12 15 17 10"/><path d="M4 19h16"/>',
  },
];

function buildQuickActionsHtml() {
  const buttonsHtml = ACTIONS.map(
    (a) =>
      '<button class="tile" data-cmd="' +
      a.id +
      '" title="' +
      a.title +
      ' — ' +
      a.sub +
      '">' +
      '<svg class="ic" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round">' +
      a.svg +
      '</svg>' +
      '<span class="meta"><span class="t">' +
      a.title +
      '</span><span class="s">' +
      a.sub +
      '</span></span>' +
      '</button>'
  ).join('');

  return [
    '<!DOCTYPE html>',
    '<html lang="en">',
    '<head>',
    '<meta charset="utf-8" />',
    '<style>',
    '  * { box-sizing: border-box; margin: 0; padding: 0; }',
    '  body { background: transparent; color: #E4E4E7; font-family: var(--vscode-font-family, "Segoe UI", sans-serif); padding: 8px; }',
    '  .grid { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 6px; }',
    '  .tile { display: flex; align-items: center; gap: 8px; width: 100%; text-align: left; padding: 7px 8px; border-radius: 6px; background: #1E2024; border: 1px solid #2C2F36; color: #E4E4E7; cursor: pointer; transition: border-color 0.12s, background 0.12s; }',
    '  .tile:hover { background: rgba(247, 76, 0, 0.14); border-color: #F74C00; color: #FFFFFF; }',
    '  .tile:active { transform: translateY(1px); }',
    '  .ic { width: 16px; height: 16px; flex-shrink: 0; color: #FF7A3D; }',
    '  .meta { display: flex; flex-direction: column; min-width: 0; }',
    '  .t { font-size: 11.5px; font-weight: 600; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }',
    '  .s { font-size: 10px; color: #8C8C96; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }',
    '</style>',
    '</head>',
    '<body>',
    '  <div class="grid">' + buttonsHtml + '</div>',
    '<script>',
    '  const vscode = acquireVsCodeApi();',
    '  document.querySelectorAll(".tile").forEach((btn) => {',
    '    btn.addEventListener("click", () => {',
    '      vscode.postMessage({ cmd: btn.dataset.cmd });',
    '    });',
    '  });',
    '</script>',
    '</body>',
    '</html>',
  ].join('\n');
}

function registerQuickHub(context) {
  // 1. Sidebar 1-Click Control Center WebView
  const viewProvider = {
    resolveWebviewView(webviewView) {
      webviewView.webview.options = { enableScripts: true };
      webviewView.webview.html = buildQuickActionsHtml();
      webviewView.webview.onDidReceiveMessage((msg) => {
        if (msg && typeof msg.cmd === 'string' && msg.cmd.startsWith('fastcode.')) {
          vscode.commands.executeCommand(msg.cmd);
        }
      });
    },
  };

  // 2. Always-visible Status Bar 1-Click Strip (zero memorizing commands!)
  const makeStatusBtn = (text, command, tooltip, priority) => {
    const item = vscode.window.createStatusBarItem(vscode.StatusBarAlignment.Left, priority);
    item.text = text;
    item.command = command;
    item.tooltip = tooltip;
    item.show();
    return item;
  };

  const sbTools = makeStatusBtn(
    '$(zap) Tools',
    'fastcode.openControlMenu',
    'FastCode 1-Click Control Menu — Access all 10 built-in features without typing commands',
    50
  );
  const sbRun = makeStatusBtn(
    '$(play) Run',
    'fastcode.runActive',
    'Run active file or scratchpad (Rust/Python/JS/TS/PS1/Go)',
    49
  );
  const sbSnap = makeStatusBtn(
    '$(history) Snap',
    'fastcode.createSnapshot',
    'Create 1-click Safe Git Snapshot (never pollutes commit history)',
    48
  );
  const sbGraph = makeStatusBtn(
    '$(type-hierarchy) Graph',
    'fastcode.openKnowledgeGraph',
    'Open Code + Notes Knowledge Graph',
    47
  );
  const sbCanvas = makeStatusBtn(
    '$(layout) Canvas',
    'fastcode.newCanvas',
    'Create / open JSON Canvas 1.0 Architecture Whiteboard (.canvas)',
    46
  );
  const sbJournal = makeStatusBtn(
    '$(calendar) Journal',
    'fastcode.openDailyJournal',
    'Open today\'s Daily Dev Journal (auto-filled with Git commits & snapshots)',
    45
  );

  context.subscriptions.push(
    vscode.window.registerWebviewViewProvider('fastcode.quickActions', viewProvider, {
      webviewOptions: { retainContextWhenHidden: true },
    }),
    sbTools,
    sbRun,
    sbSnap,
    sbGraph,
    sbCanvas,
    sbJournal,

    vscode.commands.registerCommand('fastcode.openControlMenu', async () => {
      const items = [];
      let lastGroup = '';
      for (const a of ACTIONS) {
        if (a.group !== lastGroup) {
          items.push({ label: a.group, kind: vscode.QuickPickItemKind.Separator });
          lastGroup = a.group;
        }
        items.push({
          label: `${a.codicon}  ${a.title}`,
          description: a.sub,
          cmd: a.id,
        });
      }
      const picked = await vscode.window.showQuickPick(items, {
        placeHolder: 'FastCode 1-Click Tools — Click any feature to launch immediately',
      });
      if (picked && picked.cmd) {
        await vscode.commands.executeCommand(picked.cmd);
      }
    })
  );
}

module.exports = { registerQuickHub, ACTIONS };

'use strict';

const fs = require('fs');
const os = require('os');
const path = require('path');
const vscode = require('vscode');

const DEFAULT_REGISTRY_BASE = 'https://raw.githubusercontent.com/ikarisz/FastCode/main/registry';

async function loadRegistryList(extensionPath, filename) {
  const cfgBase = (
    vscode.workspace.getConfiguration('fastcode.registry').get('baseUrl', '') || ''
  ).trim().replace(/\/+$/, '');
  const base = cfgBase || DEFAULT_REGISTRY_BASE;

  try {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 3500);
    const res = await fetch(`${base}/${filename}`, {
      headers: { 'User-Agent': 'FastCode-Registry' },
      signal: ctrl.signal,
    });
    clearTimeout(timer);
    if (res.ok) {
      const json = await res.json();
      if (Array.isArray(json)) return { source: 'github', items: json };
    }
  } catch {
    // Fallback cleanly to bundled snapshot when offline
  }

  const localPath = path.join(extensionPath, 'registry', filename);
  if (fs.existsSync(localPath)) {
    const json = JSON.parse(fs.readFileSync(localPath, 'utf8'));
    if (Array.isArray(json)) return { source: 'bundled', items: json };
  }
  return { source: 'empty', items: [] };
}

async function tryDownloadGithubReleaseVsix(repo) {
  const res = await fetch(`https://api.github.com/repos/${repo}/releases/latest`, {
    headers: { 'User-Agent': 'FastCode-Registry', Accept: 'application/vnd.github+json' },
  });
  if (!res.ok) return null;
  const rel = await res.json();
  const vsixAsset = (rel.assets || []).find((a) => String(a.name).toLowerCase().endsWith('.vsix'));
  if (!vsixAsset) return null;

  const dl = await fetch(vsixAsset.browser_download_url, {
    headers: { 'User-Agent': 'FastCode-Registry' },
  });
  if (!dl.ok) return null;
  const buf = Buffer.from(await dl.arrayBuffer());
  const outPath = path.join(os.tmpdir(), `fastcode_reg_${vsixAsset.name}`);
  fs.writeFileSync(outPath, buf);
  return outPath;
}

class RegistryItem extends vscode.TreeItem {
  constructor(entry, category) {
    super(entry.name, vscode.TreeItemCollapsibleState.None);
    this.entry = entry;
    this.category = category;
    this.contextValue = 'registryItem';
    this.description = `${entry.author} · ${category}`;
    this.tooltip = `${entry.name} (${entry.repo})\n${entry.description}\n\nClick to install (no login required).`;
    this.iconPath = new vscode.ThemeIcon(
      category === 'theme' ? 'symbol-color' : 'extensions',
      new vscode.ThemeColor('charts.orange')
    );
    this.command = {
      command: 'fastcode.installRegistryEntry',
      title: 'Install Community Extension',
      arguments: [this],
    };
  }
}

class CommunityRegistryProvider {
  constructor(extensionPath) {
    this.extensionPath = extensionPath;
    this._onDidChangeTreeData = new vscode.EventEmitter();
    this.onDidChangeTreeData = this._onDidChangeTreeData.event;
    this.entries = [];
    this.source = 'loading';
  }

  async refresh() {
    const [plugins, themes] = await Promise.all([
      loadRegistryList(this.extensionPath, 'community-plugins.json'),
      loadRegistryList(this.extensionPath, 'community-themes.json'),
    ]);
    this.source = plugins.source;
    this.entries = [
      ...plugins.items.map((e) => ({ entry: e, category: 'plugin' })),
      ...themes.items.map((e) => ({ entry: e, category: 'theme' })),
    ];
    this._onDidChangeTreeData.fire();
    return this.entries;
  }

  getTreeItem(el) {
    return el;
  }

  async getChildren() {
    if (!this.entries.length) await this.refresh();
    return this.entries.map((x) => new RegistryItem(x.entry, x.category));
  }
}

async function installEntry(entry) {
  await vscode.window.withProgress(
    {
      location: vscode.ProgressLocation.Notification,
      title: `FastCode Registry: Installing ${entry.name}...`,
      cancellable: false,
    },
    async () => {
      // 1. Try direct GitHub Releases .vsix first (Obsidian-releases zero-server pattern)
      try {
        const vsixPath = await tryDownloadGithubReleaseVsix(entry.repo);
        if (vsixPath) {
          await vscode.commands.executeCommand(
            'workbench.extensions.installExtension',
            vscode.Uri.file(vsixPath)
          );
          vscode.window.showInformationMessage(`Installed ${entry.name} from GitHub Releases (${entry.repo}).`);
          return;
        }
      } catch {
        // Fall through cleanly to Open VSX ID
      }

      // 2. Fallback to Open VSX extension ID (open-source, zero login)
      const extId = entry.openVsxId || entry.id;
      if (extId) {
        await vscode.commands.executeCommand('workbench.extensions.installExtension', extId);
        vscode.window.showInformationMessage(`Installed ${entry.name} (${extId}) via Open VSX.`);
      } else {
        await vscode.env.openExternal(vscode.Uri.parse(`https://github.com/${entry.repo}`));
      }
    }
  );
}

function registerCommunityRegistry(context) {
  const provider = new CommunityRegistryProvider(context.extensionPath);
  const view = vscode.window.createTreeView('fastcode.communityRegistry', {
    treeDataProvider: provider,
  });

  context.subscriptions.push(
    view,
    vscode.commands.registerCommand('fastcode.refreshRegistry', () => provider.refresh()),
    vscode.commands.registerCommand('fastcode.installRegistryEntry', async (item) => {
      const entry = item && item.entry ? item.entry : item;
      if (!entry) return;
      try {
        await installEntry(entry);
      } catch (err) {
        vscode.window.showErrorMessage(`Install failed for ${entry.name}: ${err.message}`);
      }
    }),
    vscode.commands.registerCommand('fastcode.browseRegistry', async () => {
      const list = await provider.refresh();
      const picked = await vscode.window.showQuickPick(
        list.map((x) => ({
          label: `${x.category === 'theme' ? '$(symbol-color)' : '$(extensions)'} ${x.entry.name}`,
          description: `${x.entry.author} · ${x.entry.repo}`,
          detail: x.entry.description,
          entry: x.entry,
        })),
        {
          placeHolder: `FastCode Community Registry (${provider.source}) — Select plugin or theme to install`,
          matchOnDescription: true,
          matchOnDetail: true,
        }
      );
      if (picked) {
        await vscode.commands.executeCommand('fastcode.installRegistryEntry', picked.entry);
      }
    })
  );
}

module.exports = { registerCommunityRegistry, loadRegistryList };

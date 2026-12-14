'use strict';

const vscode = require('vscode');
const nativeApi = require('./nativeApi');

class PortItem extends vscode.TreeItem {
  constructor(portInfo) {
    const label = `:${portInfo.port}  ${portInfo.process_name}`;
    super(label, vscode.TreeItemCollapsibleState.None);
    this.portInfo = portInfo;
    this.contextValue = 'portItem';
    this.description = `PID ${portInfo.pid}${portInfo.is_dev_port ? ' · dev' : ''}`;
    this.tooltip = new vscode.MarkdownString(
      `**${portInfo.process_name}** listening on \`${portInfo.address}:${portInfo.port}\`\n\n` +
      `- PID: \`${portInfo.pid}\`\n` +
      `- URL: ${portInfo.url}\n` +
      `- Use inline icons to Open, Copy URL, or Kill process.`
    );
    this.iconPath = new vscode.ThemeIcon(
      portInfo.is_dev_port ? 'radio-tower' : 'plug',
      portInfo.is_dev_port ? new vscode.ThemeColor('charts.orange') : undefined
    );
    this.command = {
      command: 'fastcode.openPort',
      title: 'Open Port in Browser',
      arguments: [this],
    };
  }
}

class InfoItem extends vscode.TreeItem {
  constructor(label, description) {
    super(label, vscode.TreeItemCollapsibleState.None);
    this.description = description;
    this.iconPath = new vscode.ThemeIcon('info');
  }
}

class PortRadarProvider {
  constructor() {
    this._onDidChangeTreeData = new vscode.EventEmitter();
    this.onDidChangeTreeData = this._onDidChangeTreeData.event;
    this.ports = [];
    this.lastError = null;
  }

  async refresh() {
    if (!nativeApi.isAvailable()) {
      this.ports = [];
      this.lastError = 'Rust Native API offline';
      this._onDidChangeTreeData.fire();
      return [];
    }
    try {
      this.ports = await nativeApi.getPorts();
      this.lastError = null;
    } catch (err) {
      this.lastError = err.message;
      this.ports = [];
    }
    this._onDidChangeTreeData.fire();
    return this.ports;
  }

  getTreeItem(element) {
    return element;
  }

  getChildren() {
    if (this.lastError) {
      return [new InfoItem('Port Radar Error', this.lastError)];
    }
    if (!this.ports.length) {
      return [new InfoItem('No active dev ports detected', 'Start a server to see it here')];
    }
    return this.ports.map((p) => new PortItem(p));
  }
}

function registerPortRadarAndHud(context) {
  const provider = new PortRadarProvider();
  const treeView = vscode.window.createTreeView('fastcode.portRadar', {
    treeDataProvider: provider,
    showCollapseAll: false,
  });

  const hudMetrics = vscode.window.createStatusBarItem(vscode.StatusBarAlignment.Right, 95);
  hudMetrics.command = 'fastcode.showMetricsDetail';
  hudMetrics.tooltip = 'FastCode Native System Telemetry (click for details)';

  const hudPorts = vscode.window.createStatusBarItem(vscode.StatusBarAlignment.Right, 96);
  hudPorts.command = 'fastcode.killPortPrompt';
  hudPorts.tooltip = 'FastCode Dev Port Radar (click to open or kill a listening dev port)';

  let lastMetrics = null;

  async function poll() {
    const cfg = vscode.workspace.getConfiguration('fastcode.hud');
    const enabled = cfg.get('enabled', true);

    if (!nativeApi.isAvailable()) {
      hudMetrics.hide();
      hudPorts.hide();
      return;
    }

    try {
      const [metrics, ports] = await Promise.all([
        nativeApi.getMetrics(),
        provider.refresh(),
      ]);
      lastMetrics = metrics;

      if (enabled) {
        const devCount = ports.filter((p) => p.is_dev_port).length;
        hudPorts.text = `$(radio-tower) ${devCount} ${devCount === 1 ? 'Port' : 'Ports'}`;
        hudPorts.show();

        hudMetrics.text = `$(pulse) CPU ${metrics.cpu_percent.toFixed(0)}% · RAM ${metrics.ram_used_gb.toFixed(1)}/${metrics.ram_total_gb.toFixed(1)} GB`;
        hudMetrics.show();
      } else {
        hudMetrics.hide();
        hudPorts.hide();
      }
    } catch {
      hudMetrics.hide();
    }
  }

  const intervalMs = Math.max(
    1000,
    vscode.workspace.getConfiguration('fastcode.hud').get('intervalMs', 2500)
  );
  const timer = setInterval(poll, intervalMs);
  poll();

  context.subscriptions.push(
    treeView,
    hudMetrics,
    hudPorts,
    { dispose: () => clearInterval(timer) },

    vscode.commands.registerCommand('fastcode.refreshPorts', async () => {
      await poll();
    }),

    vscode.commands.registerCommand('fastcode.openPort', async (item) => {
      const info = item && item.portInfo ? item.portInfo : item;
      if (!info || !info.url) return;
      await vscode.env.openExternal(vscode.Uri.parse(info.url));
    }),

    vscode.commands.registerCommand('fastcode.copyPortUrl', async (item) => {
      const info = item && item.portInfo ? item.portInfo : item;
      if (!info || !info.url) return;
      await vscode.env.clipboard.writeText(info.url);
      vscode.window.showInformationMessage(`Copied ${info.url}`);
    }),

    vscode.commands.registerCommand('fastcode.killPort', async (item) => {
      const info = item && item.portInfo ? item.portInfo : item;
      if (!info || !info.pid) return;
      try {
        await nativeApi.killPort(info.pid);
        vscode.window.showInformationMessage(
          `Terminated ${info.process_name} (PID ${info.pid}) on port :${info.port}`
        );
        await poll();
      } catch (err) {
        vscode.window.showErrorMessage(`Failed killing PID ${info.pid}: ${err.message}`);
      }
    }),

    vscode.commands.registerCommand('fastcode.killPortPrompt', async () => {
      const ports = await provider.refresh();
      if (!ports.length) {
        vscode.window.showInformationMessage('No active user listening ports found.');
        return;
      }
      const picked = await vscode.window.showQuickPick(
        ports.map((p) => ({
          label: `:${p.port}  ${p.process_name}`,
          description: `PID ${p.pid} · ${p.url}`,
          detail: p.is_dev_port ? 'Detected Dev Server' : 'Listening Socket',
          portInfo: p,
        })),
        { placeHolder: 'Select a listening port to Open or Kill' }
      );
      if (!picked) return;

      const action = await vscode.window.showQuickPick(
        [
          { label: '$(globe) Open in Browser', id: 'open' },
          { label: '$(copy) Copy URL', id: 'copy' },
          { label: '$(close) Kill Process', id: 'kill' },
        ],
        { placeHolder: `Action for :${picked.portInfo.port} (${picked.portInfo.process_name})` }
      );
      if (!action) return;
      if (action.id === 'open') {
        await vscode.commands.executeCommand('fastcode.openPort', picked.portInfo);
      } else if (action.id === 'copy') {
        await vscode.commands.executeCommand('fastcode.copyPortUrl', picked.portInfo);
      } else if (action.id === 'kill') {
        await vscode.commands.executeCommand('fastcode.killPort', picked.portInfo);
      }
    }),

    vscode.commands.registerCommand('fastcode.showMetricsDetail', async () => {
      await poll();
      if (!lastMetrics) {
        vscode.window.showWarningMessage('FastCode Native Telemetry is unavailable.');
        return;
      }
      vscode.window.showInformationMessage(
        `FastCode Native HUD — CPU: ${lastMetrics.cpu_percent.toFixed(1)}% | System RAM: ${lastMetrics.ram_used_gb.toFixed(1)}/${lastMetrics.ram_total_gb.toFixed(1)} GB (${lastMetrics.ram_percent}%) | Rust Shell: ${lastMetrics.fastcode_shell_mb.toFixed(1)} MB`
      );
    })
  );
}

module.exports = { registerPortRadarAndHud };

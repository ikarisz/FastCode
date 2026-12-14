'use strict';

const fs = require('fs');
const path = require('path');
const vscode = require('vscode');

class GroupItem extends vscode.TreeItem {
  constructor(source, commands) {
    super(source, vscode.TreeItemCollapsibleState.Expanded);
    this.commands = commands;
    this.description = `${commands.length}`;
    this.iconPath = new vscode.ThemeIcon('file-code');
  }
}

class CommandItem extends vscode.TreeItem {
  constructor(spec) {
    super(spec.name, vscode.TreeItemCollapsibleState.None);
    this.spec = spec;
    this.contextValue = 'commandItem';
    this.description = spec.cmd;
    this.tooltip = `${spec.source}: ${spec.cmd}\nCWD: ${spec.cwd}`;
    this.iconPath = new vscode.ThemeIcon('terminal', new vscode.ThemeColor('charts.orange'));
    this.command = {
      command: 'fastcode.runCommandItem',
      title: 'Run Command',
      arguments: [this],
    };
  }
}

function detectNodePackageManager(dir) {
  if (fs.existsSync(path.join(dir, 'pnpm-lock.yaml'))) return 'pnpm';
  if (fs.existsSync(path.join(dir, 'yarn.lock'))) return 'yarn';
  if (fs.existsSync(path.join(dir, 'bun.lockb')) || fs.existsSync(path.join(dir, 'bun.lock'))) return 'bun';
  return 'npm';
}

function scanWorkspaceCommands(rootDir) {
  const groups = [];

  // 1. Cargo.toml
  const cargoPath = path.join(rootDir, 'Cargo.toml');
  if (fs.existsSync(cargoPath)) {
    const cargoText = fs.readFileSync(cargoPath, 'utf8');
    const cmds = [
      { source: 'Cargo.toml', name: 'run', cmd: 'cargo run', cwd: rootDir },
      { source: 'Cargo.toml', name: 'check', cmd: 'cargo check', cwd: rootDir },
      { source: 'Cargo.toml', name: 'test', cmd: 'cargo test', cwd: rootDir },
      { source: 'Cargo.toml', name: 'build (release)', cmd: 'cargo build --release', cwd: rootDir },
      { source: 'Cargo.toml', name: 'clippy', cmd: 'cargo clippy', cwd: rootDir },
      { source: 'Cargo.toml', name: 'fmt', cmd: 'cargo fmt', cwd: rootDir },
    ];
    const binRegex = /\[\[bin\]\][\s\S]*?name\s*=\s*"([^"]+)"/g;
    let m;
    while ((m = binRegex.exec(cargoText)) !== null) {
      cmds.push({
        source: 'Cargo.toml',
        name: `run --bin ${m[1]}`,
        cmd: `cargo run --bin ${m[1]}`,
        cwd: rootDir,
      });
    }
    groups.push({ source: 'Cargo.toml', cmds });
  }

  // 2. package.json
  const pkgPath = path.join(rootDir, 'package.json');
  if (fs.existsSync(pkgPath)) {
    try {
      const pkg = JSON.parse(fs.readFileSync(pkgPath, 'utf8'));
      const pm = detectNodePackageManager(rootDir);
      const scripts = pkg.scripts || {};
      const cmds = Object.entries(scripts).map(([k, v]) => ({
        source: `package.json (${pm})`,
        name: k,
        cmd: pm === 'npm' ? `npm run ${k}` : `${pm} ${k}`,
        detail: String(v),
        cwd: rootDir,
      }));
      if (cmds.length) {
        groups.push({ source: `package.json (${pm})`, cmds });
      }
    } catch {
      // Malformed package.json ignored gracefully
    }
  }

  // 3. pyproject.toml
  const pyPath = path.join(rootDir, 'pyproject.toml');
  if (fs.existsSync(pyPath)) {
    const text = fs.readFileSync(pyPath, 'utf8');
    const hasUv = fs.existsSync(path.join(rootDir, 'uv.lock'));
    const prefix = hasUv ? 'uv run ' : '';
    const cmds = [];
    if (/pytest/i.test(text) || fs.existsSync(path.join(rootDir, 'tests'))) {
      cmds.push({ source: 'pyproject.toml', name: 'pytest', cmd: `${prefix}pytest`, cwd: rootDir });
    }
    if (/ruff/i.test(text)) {
      cmds.push({ source: 'pyproject.toml', name: 'ruff check', cmd: `${prefix}ruff check .`, cwd: rootDir });
    }
    const scriptSection = text.match(/\[(?:project\.scripts|tool\.poetry\.scripts)\]([\s\S]*?)(?:\n\[|$)/);
    if (scriptSection) {
      for (const line of scriptSection[1].split(/\r?\n/)) {
        const kv = line.match(/^\s*([a-zA-Z0-9_-]+)\s*=/);
        if (kv) {
          cmds.push({
            source: 'pyproject.toml',
            name: kv[1],
            cmd: `${prefix}${kv[1]}`,
            cwd: rootDir,
          });
        }
      }
    }
    if (cmds.length) {
      groups.push({ source: 'pyproject.toml', cmds });
    }
  }

  // 4. Makefile
  const makePath = path.join(rootDir, 'Makefile');
  if (fs.existsSync(makePath)) {
    const text = fs.readFileSync(makePath, 'utf8');
    const cmds = [];
    const seen = new Set();
    for (const line of text.split(/\r?\n/)) {
      const m = line.match(/^([a-zA-Z0-9][a-zA-Z0-9_.-]*)\s*:(?!=)/);
      if (m && !m[1].startsWith('.') && !seen.has(m[1])) {
        seen.add(m[1]);
        cmds.push({ source: 'Makefile', name: m[1], cmd: `make ${m[1]}`, cwd: rootDir });
      }
    }
    if (cmds.length) {
      groups.push({ source: 'Makefile', cmds });
    }
  }

  // 5. Docker Compose
  for (const fname of ['docker-compose.yml', 'docker-compose.yaml', 'compose.yml', 'compose.yaml']) {
    if (fs.existsSync(path.join(rootDir, fname))) {
      groups.push({
        source: fname,
        cmds: [
          { source: fname, name: 'up -d', cmd: 'docker compose up -d', cwd: rootDir },
          { source: fname, name: 'logs -f', cmd: 'docker compose logs -f', cwd: rootDir },
          { source: fname, name: 'ps', cmd: 'docker compose ps', cwd: rootDir },
          { source: fname, name: 'down', cmd: 'docker compose down', cwd: rootDir },
        ],
      });
      break;
    }
  }

  return groups;
}

class ProjectCommandsProvider {
  constructor() {
    this._onDidChangeTreeData = new vscode.EventEmitter();
    this.onDidChangeTreeData = this._onDidChangeTreeData.event;
    this.groups = [];
  }

  refresh() {
    const folders = vscode.workspace.workspaceFolders || [];
    const all = [];
    for (const f of folders) {
      if (f.uri.scheme === 'file' || f.uri.scheme === 'vscode-remote') {
        const fsPath = f.uri.fsPath;
        if (fs.existsSync(fsPath)) {
          all.push(...scanWorkspaceCommands(fsPath));
        }
      }
    }
    this.groups = all;
    this._onDidChangeTreeData.fire();
    return all;
  }

  getAllCommands() {
    if (!this.groups.length) this.refresh();
    return this.groups.flatMap((g) => g.cmds);
  }

  getTreeItem(element) {
    return element;
  }

  getChildren(element) {
    if (element instanceof GroupItem) {
      return element.commands.map((c) => new CommandItem(c));
    }
    if (!this.groups.length) {
      this.refresh();
    }
    if (!this.groups.length) {
      const empty = new vscode.TreeItem('No Cargo / package.json / Makefile found');
      empty.iconPath = new vscode.ThemeIcon('info');
      return [empty];
    }
    return this.groups.map((g) => new GroupItem(g.source, g.cmds));
  }
}

function executeInFastCodeTerminal(spec) {
  const termName = `FastCode: ${spec.name}`;
  let term = vscode.window.terminals.find((t) => t.name === termName);
  if (!term) {
    term = vscode.window.createTerminal({ name: termName, cwd: spec.cwd });
  }
  term.show(true);
  term.sendText(spec.cmd, true);
}

function registerProjectCommands(context) {
  const provider = new ProjectCommandsProvider();
  const view = vscode.window.createTreeView('fastcode.commands', {
    treeDataProvider: provider,
    showCollapseAll: true,
  });

  const watcher = vscode.workspace.createFileSystemWatcher(
    '**/{Cargo.toml,package.json,pyproject.toml,Makefile,docker-compose.yml,compose.yml}'
  );
  watcher.onDidChange(() => provider.refresh());
  watcher.onDidCreate(() => provider.refresh());
  watcher.onDidDelete(() => provider.refresh());

  context.subscriptions.push(
    view,
    watcher,
    vscode.commands.registerCommand('fastcode.refreshCommands', () => {
      provider.refresh();
    }),
    vscode.commands.registerCommand('fastcode.runCommandItem', (item) => {
      const spec = item && item.spec ? item.spec : item;
      if (!spec || !spec.cmd) return;
      executeInFastCodeTerminal(spec);
    }),
    vscode.commands.registerCommand('fastcode.runProjectCommand', async () => {
      provider.refresh();
      const cmds = provider.getAllCommands();
      if (!cmds.length) {
        vscode.window.showInformationMessage('No project commands detected in this workspace.');
        return;
      }
      const picked = await vscode.window.showQuickPick(
        cmds.map((c) => ({
          label: `$(terminal) ${c.name}`,
          description: c.cmd,
          detail: c.source,
          spec: c,
        })),
        { placeHolder: 'Select project command to run' }
      );
      if (picked) {
        executeInFastCodeTerminal(picked.spec);
      }
    })
  );
}

module.exports = { registerProjectCommands, scanWorkspaceCommands };

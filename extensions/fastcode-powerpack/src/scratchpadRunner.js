'use strict';

const fs = require('fs');
const os = require('os');
const path = require('path');
const cp = require('child_process');
const vscode = require('vscode');

const LANGUAGES = [
  {
    id: 'rust',
    label: 'Rust',
    ext: '.rs',
    template: 'fn main() {\n    println!("Hello from FastCode Rust Scratchpad!");\n}\n',
  },
  {
    id: 'python',
    label: 'Python',
    ext: '.py',
    template: 'print("Hello from FastCode Python Scratchpad!")\n',
  },
  {
    id: 'javascript',
    label: 'JavaScript (Node.js)',
    ext: '.js',
    template: 'console.log("Hello from FastCode Node Scratchpad!");\n',
  },
  {
    id: 'typescript',
    label: 'TypeScript',
    ext: '.ts',
    template: 'const msg: string = "Hello from FastCode TypeScript Scratchpad!";\nconsole.log(msg);\n',
  },
  {
    id: 'powershell',
    label: 'PowerShell',
    ext: '.ps1',
    template: 'Write-Output "Hello from FastCode PowerShell Scratchpad!"\n',
  },
  {
    id: 'go',
    label: 'Go',
    ext: '.go',
    template: 'package main\n\nimport "fmt"\n\nfunc main() {\n\tfmt.Println("Hello from FastCode Go Scratchpad!")\n}\n',
  },
];

function getScratchDir() {
  const base = process.env.LOCALAPPDATA || os.tmpdir();
  const dir = path.join(base, 'FastCode', 'scratchpads');
  fs.mkdirSync(dir, { recursive: true });
  return dir;
}

function findEnclosingCargoToml(filePath) {
  let dir = path.dirname(filePath);
  for (let i = 0; i < 6; i++) {
    if (fs.existsSync(path.join(dir, 'Cargo.toml'))) {
      return dir;
    }
    const parent = path.dirname(dir);
    if (parent === dir) break;
    dir = parent;
  }
  return null;
}

class ScratchItem extends vscode.TreeItem {
  constructor(filePath, mtimeMs) {
    super(path.basename(filePath), vscode.TreeItemCollapsibleState.None);
    this.filePath = filePath;
    this.contextValue = 'scratchItem';
    this.description = new Date(mtimeMs).toLocaleTimeString();
    this.tooltip = filePath;
    this.iconPath = new vscode.ThemeIcon('file-code');
    this.command = {
      command: 'fastcode.openScratchpad',
      title: 'Open Scratchpad',
      arguments: [this],
    };
  }
}

class ScratchpadProvider {
  constructor() {
    this._onDidChangeTreeData = new vscode.EventEmitter();
    this.onDidChangeTreeData = this._onDidChangeTreeData.event;
  }

  refresh() {
    this._onDidChangeTreeData.fire();
  }

  getTreeItem(el) {
    return el;
  }

  getChildren() {
    const dir = getScratchDir();
    const files = fs
      .readdirSync(dir)
      .map((name) => {
        const full = path.join(dir, name);
        try {
          const st = fs.statSync(full);
          if (!st.isFile() || name.endsWith('.exe') || name.endsWith('.pdb')) return null;
          return { full, mtimeMs: st.mtimeMs };
        } catch {
          return null;
        }
      })
      .filter(Boolean)
      .sort((a, b) => b.mtimeMs - a.mtimeMs);

    if (!files.length) {
      const tip = new vscode.TreeItem('Click + or press Ctrl+Alt+N to create a scratchpad');
      tip.iconPath = new vscode.ThemeIcon('sparkle');
      return [tip];
    }
    return files.map((f) => new ScratchItem(f.full, f.mtimeMs));
  }
}

function buildRunSpec(filePath) {
  const ext = path.extname(filePath).toLowerCase();
  const dir = path.dirname(filePath);

  if (ext === '.rs') {
    const cargoDir = findEnclosingCargoToml(filePath);
    if (cargoDir) {
      return { cmd: 'cargo', args: ['run'], cwd: cargoDir, label: 'cargo run' };
    }
    const outExe = path.join(os.tmpdir(), `fastcode_scratch_${path.basename(filePath, '.rs')}.exe`);
    return {
      preCompile: { cmd: 'rustc', args: ['-O', filePath, '-o', outExe], cwd: dir },
      cmd: outExe,
      args: [],
      cwd: dir,
      label: `rustc -O && ${path.basename(outExe)}`,
    };
  }
  if (ext === '.py') {
    return { cmd: 'python', args: [filePath], cwd: dir, label: 'python' };
  }
  if (ext === '.js' || ext === '.mjs' || ext === '.cjs') {
    return { cmd: 'node', args: [filePath], cwd: dir, label: 'node' };
  }
  if (ext === '.ts') {
    return {
      cmd: 'node',
      args: ['--experimental-strip-types', filePath],
      cwd: dir,
      label: 'node --experimental-strip-types',
    };
  }
  if (ext === '.ps1') {
    return {
      cmd: 'powershell',
      args: ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', filePath],
      cwd: dir,
      label: 'powershell',
    };
  }
  if (ext === '.bat' || ext === '.cmd') {
    return { cmd: 'cmd', args: ['/c', filePath], cwd: dir, label: 'cmd' };
  }
  if (ext === '.go') {
    return { cmd: 'go', args: ['run', filePath], cwd: dir, label: 'go run' };
  }
  return null;
}

function registerScratchpadAndRunner(context) {
  const provider = new ScratchpadProvider();
  const treeView = vscode.window.createTreeView('fastcode.scratchpads', {
    treeDataProvider: provider,
  });

  const output = vscode.window.createOutputChannel('FastCode Runner');
  let activeChild = null;

  function runProcess(cmd, args, cwd, onChunk) {
    return new Promise((resolve, reject) => {
      const child = cp.spawn(cmd, args, { cwd, windowsHide: true });
      activeChild = child;
      child.stdout.on('data', (d) => onChunk(d.toString('utf8')));
      child.stderr.on('data', (d) => onChunk(d.toString('utf8')));
      child.on('error', (err) => {
        if (activeChild === child) activeChild = null;
        reject(err);
      });
      child.on('close', (code) => {
        if (activeChild === child) activeChild = null;
        resolve(code ?? 1);
      });
    });
  }

  context.subscriptions.push(
    treeView,
    output,

    vscode.commands.registerCommand('fastcode.newScratchpad', async () => {
      const picked = await vscode.window.showQuickPick(
        LANGUAGES.map((l) => ({ label: l.label, description: l.ext, lang: l })),
        { placeHolder: 'Select language for instant scratchpad' }
      );
      if (!picked) return;

      const stamp = new Date().toISOString().replace(/[:.]/g, '-').slice(11, 19);
      const file = path.join(getScratchDir(), `scratch-${picked.lang.id}-${stamp}${picked.lang.ext}`);
      fs.writeFileSync(file, picked.lang.template, 'utf8');
      provider.refresh();

      const doc = await vscode.workspace.openTextDocument(vscode.Uri.file(file));
      await vscode.window.showTextDocument(doc, { preview: false });
    }),

    vscode.commands.registerCommand('fastcode.openScratchpad', async (item) => {
      const target = item && item.filePath ? item.filePath : item;
      if (!target || !fs.existsSync(target)) return;
      const doc = await vscode.workspace.openTextDocument(vscode.Uri.file(target));
      await vscode.window.showTextDocument(doc, { preview: false });
    }),

    vscode.commands.registerCommand('fastcode.deleteScratchpad', async (item) => {
      const target = item && item.filePath ? item.filePath : item;
      if (!target || !fs.existsSync(target)) return;
      fs.unlinkSync(target);
      provider.refresh();
    }),

    vscode.commands.registerCommand('fastcode.stopRunner', () => {
      if (activeChild) {
        activeChild.kill();
        activeChild = null;
        output.appendLine('\n[FastCode Runner] Process stopped by user.');
      }
    }),

    vscode.commands.registerCommand('fastcode.runActive', async () => {
      const editor = vscode.window.activeTextEditor;
      if (!editor) {
        vscode.window.showWarningMessage('Open a file or create a scratchpad (Ctrl+Alt+N) first.');
        return;
      }
      if (editor.document.isDirty) {
        await editor.document.save();
      }
      const filePath = editor.document.uri.fsPath;
      const spec = buildRunSpec(filePath);
      if (!spec) {
        vscode.window.showWarningMessage(
          `Unsupported file type for direct run: ${path.extname(filePath) || '(no extension)'}`
        );
        return;
      }

      if (activeChild) {
        activeChild.kill();
        activeChild = null;
      }

      output.clear();
      output.show(true);
      output.appendLine(`[FastCode Runner] ${spec.label} — ${path.basename(filePath)}`);
      output.appendLine('─'.repeat(60));

      const t0 = Date.now();
      try {
        if (spec.preCompile) {
          const c0 = Date.now();
          const rc = await runProcess(
            spec.preCompile.cmd,
            spec.preCompile.args,
            spec.preCompile.cwd,
            (txt) => output.append(txt)
          );
          if (rc !== 0) {
            output.appendLine(`\n[FastCode Runner] Compile failed in ${Date.now() - c0} ms (exit ${rc})`);
            return;
          }
        }

        const exitCode = await runProcess(spec.cmd, spec.args, spec.cwd, (txt) =>
          output.append(txt)
        );
        const elapsed = Date.now() - t0;
        output.appendLine('─'.repeat(60));
        output.appendLine(`[FastCode Runner] Finished in ${elapsed} ms (exit code ${exitCode})`);
      } catch (err) {
        output.appendLine(`\n[FastCode Runner] Execution error: ${err.message}`);
      }
    })
  );
}

module.exports = { registerScratchpadAndRunner, buildRunSpec };

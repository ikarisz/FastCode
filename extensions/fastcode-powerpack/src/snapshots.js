'use strict';

const fs = require('fs');
const os = require('os');
const path = require('path');
const cp = require('child_process');
const vscode = require('vscode');

const SNAPSHOT_PREFIX = 'refs/fastcode/snapshots/';
const SNAPSHOT_SCHEME = 'fastcode-snapshot';

function execGit(cwd, args, envExtra = {}) {
  return new Promise((resolve, reject) => {
    cp.execFile(
      'git',
      args,
      {
        cwd,
        env: { ...process.env, ...envExtra },
        maxBuffer: 16 * 1024 * 1024,
        windowsHide: true,
      },
      (err, stdout, stderr) => {
        if (err) {
          reject(new Error((stderr || err.message).trim()));
        } else {
          resolve(stdout);
        }
      }
    );
  });
}

function getWorkspaceRoot() {
  const folders = vscode.workspace.workspaceFolders;
  if (!folders || !folders.length) return null;
  return folders[0].uri.fsPath;
}

async function createShadowSnapshot(repoRoot, label) {
  const gitDirRaw = (await execGit(repoRoot, ['rev-parse', '--git-dir'])).trim();
  const gitDir = path.isAbsolute(gitDirRaw) ? gitDirRaw : path.join(repoRoot, gitDirRaw);

  const tmpIndex = path.join(
    os.tmpdir(),
    `fastcode_idx_${process.pid}_${Date.now()}_${Math.random().toString(16).slice(2, 8)}`
  );
  const realIndex = path.join(gitDir, 'index');
  if (fs.existsSync(realIndex)) {
    fs.copyFileSync(realIndex, tmpIndex);
  }

  try {
    const env = { GIT_INDEX_FILE: tmpIndex };
    await execGit(repoRoot, ['add', '-A'], env);
    const treeHash = (await execGit(repoRoot, ['write-tree'], env)).trim();

    let parentArgs = [];
    try {
      const head = (await execGit(repoRoot, ['rev-parse', '--verify', 'HEAD'])).trim();
      if (head) parentArgs = ['-p', head];
    } catch {
      // Unborn HEAD is valid
    }

    const cleanLabel = (label || 'snapshot').trim();
    const commitHash = (
      await execGit(repoRoot, ['commit-tree', treeHash, ...parentArgs, '-m', cleanLabel])
    ).trim();

    const slug = cleanLabel
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-|-$/g, '')
      .slice(0, 32) || 'snap';
    const refName = `${SNAPSHOT_PREFIX}${Date.now()}-${slug}`;
    await execGit(repoRoot, ['update-ref', refName, commitHash]);
    return { refName, commitHash, label: cleanLabel };
  } finally {
    if (fs.existsSync(tmpIndex)) {
      try {
        fs.unlinkSync(tmpIndex);
      } catch {}
    }
  }
}

async function listShadowSnapshots(repoRoot) {
  try {
    const out = await execGit(repoRoot, [
      'for-each-ref',
      '--sort=-creatordate',
      '--format=%(refname)%09%(objectname:short)%09%(creatordate:relative)%09%(subject)',
      SNAPSHOT_PREFIX,
    ]);
    return out
      .split(/\r?\n/)
      .filter(Boolean)
      .map((line) => {
        const [refName, shortHash, relTime, ...subj] = line.split('\t');
        return {
          refName,
          shortHash,
          relTime,
          label: subj.join('\t') || 'Snapshot',
          repoRoot,
        };
      });
  } catch {
    return [];
  }
}

class SnapshotItem extends vscode.TreeItem {
  constructor(snap) {
    super(snap.label, vscode.TreeItemCollapsibleState.None);
    this.snap = snap;
    this.contextValue = 'snapshotItem';
    this.description = `${snap.relTime} · ${snap.shortHash}`;
    this.tooltip = `Ref: ${snap.refName}\nCommit: ${snap.shortHash}\nCreated: ${snap.relTime}\n\nClick to inspect changed files vs current workspace.`;
    this.iconPath = new vscode.ThemeIcon('history', new vscode.ThemeColor('charts.orange'));
    this.command = {
      command: 'fastcode.diffSnapshot',
      title: 'Inspect Snapshot Diff',
      arguments: [this],
    };
  }
}

class SnapshotProvider {
  constructor() {
    this._onDidChangeTreeData = new vscode.EventEmitter();
    this.onDidChangeTreeData = this._onDidChangeTreeData.event;
    this.snapshots = [];
    this.isGitRepo = false;
  }

  async refresh() {
    const root = getWorkspaceRoot();
    if (!root) {
      this.snapshots = [];
      this.isGitRepo = false;
      this._onDidChangeTreeData.fire();
      return;
    }
    try {
      await execGit(root, ['rev-parse', '--is-inside-work-tree']);
      this.isGitRepo = true;
      this.snapshots = await listShadowSnapshots(root);
    } catch {
      this.isGitRepo = false;
      this.snapshots = [];
    }
    this._onDidChangeTreeData.fire();
  }

  getTreeItem(el) {
    return el;
  }

  async getChildren() {
    const root = getWorkspaceRoot();
    if (!root) {
      return [new vscode.TreeItem('Open a folder to use Safe Snapshots')];
    }
    if (!this.isGitRepo) {
      await this.refresh();
    }
    if (!this.isGitRepo) {
      const tip = new vscode.TreeItem('Workspace is not a Git repository');
      tip.iconPath = new vscode.ThemeIcon('info');
      return [tip];
    }
    if (!this.snapshots.length) {
      const tip = new vscode.TreeItem('No snapshots yet — press Ctrl+Alt+S to save one');
      tip.iconPath = new vscode.ThemeIcon('history');
      return [tip];
    }
    return this.snapshots.map((s) => new SnapshotItem(s));
  }
}

function registerSafeSnapshots(context) {
  const provider = new SnapshotProvider();
  const view = vscode.window.createTreeView('fastcode.snapshots', {
    treeDataProvider: provider,
  });

  // Virtual document provider for side-by-side Snapshot <-> Working Tree diffs
  const docProvider = {
    async provideTextDocumentContent(uri) {
      const params = new URLSearchParams(uri.query);
      const repoRoot = params.get('repo');
      const refName = params.get('ref');
      const relPath = params.get('file');
      if (!repoRoot || !refName || !relPath) return '';
      try {
        return await execGit(repoRoot, ['show', `${refName}:${relPath}`]);
      } catch {
        return '';
      }
    },
  };

  provider.refresh();

  context.subscriptions.push(
    view,
    vscode.workspace.registerTextDocumentContentProvider(SNAPSHOT_SCHEME, docProvider),

    vscode.commands.registerCommand('fastcode.refreshSnapshots', () => provider.refresh()),

    vscode.commands.registerCommand('fastcode.createSnapshot', async () => {
      const root = getWorkspaceRoot();
      if (!root) {
        vscode.window.showWarningMessage('Open a Git workspace folder first.');
        return;
      }
      const label = await vscode.window.showInputBox({
        prompt: 'Snapshot label (saved outside Git commit history)',
        placeHolder: 'e.g. before-auth-refactor',
        value: `snapshot-${new Date().toTimeString().slice(0, 8)}`,
      });
      if (label === undefined) return;

      try {
        const t0 = Date.now();
        const res = await createShadowSnapshot(root, label);
        await provider.refresh();
        vscode.window.showInformationMessage(
          `Safe Snapshot "${res.label}" saved in ${Date.now() - t0} ms (${res.commitHash.slice(0, 7)})`
        );
      } catch (err) {
        vscode.window.showErrorMessage(`Snapshot failed: ${err.message}`);
      }
    }),

    vscode.commands.registerCommand('fastcode.diffSnapshot', async (item) => {
      const snap = item && item.snap ? item.snap : item;
      if (!snap) return;
      try {
        const diffOut = await execGit(snap.repoRoot, ['diff', '--name-status', snap.refName]);
        const changed = diffOut
          .split(/\r?\n/)
          .filter(Boolean)
          .map((line) => {
            const [status, ...rest] = line.split('\t');
            return { status, file: rest.join('\t') };
          });

        if (!changed.length) {
          vscode.window.showInformationMessage(
            `Working tree matches snapshot "${snap.label}" identically (0 differences).`
          );
          return;
        }

        const picked = await vscode.window.showQuickPick(
          changed.map((c) => ({
            label: `${c.status}  ${c.file}`,
            file: c.file,
          })),
          { placeHolder: `${changed.length} changed file(s) since "${snap.label}" — pick to diff` }
        );
        if (!picked) return;

        const leftUri = vscode.Uri.parse(
          `${SNAPSHOT_SCHEME}:/${picked.file}?repo=${encodeURIComponent(snap.repoRoot)}&ref=${encodeURIComponent(snap.refName)}&file=${encodeURIComponent(picked.file)}`
        );
        const rightUri = vscode.Uri.file(path.join(snap.repoRoot, picked.file));
        await vscode.commands.executeCommand(
          'vscode.diff',
          leftUri,
          rightUri,
          `${path.basename(picked.file)} (Snapshot: ${snap.label} ↔ Working Tree)`
        );
      } catch (err) {
        vscode.window.showErrorMessage(`Snapshot diff failed: ${err.message}`);
      }
    }),

    vscode.commands.registerCommand('fastcode.restoreSnapshot', async (item) => {
      const snap = item && item.snap ? item.snap : item;
      if (!snap) return;

      const confirm = await vscode.window.showWarningMessage(
        `Restore workspace files to snapshot "${snap.label}"? A pre-restore safety backup will be created automatically first.`,
        { modal: true },
        'Restore'
      );
      if (confirm !== 'Restore') return;

      try {
        await createShadowSnapshot(snap.repoRoot, `auto-backup-before-${snap.label}`);
        await execGit(snap.repoRoot, ['checkout', snap.refName, '--', '.']);
        await provider.refresh();
        vscode.window.showInformationMessage(
          `Restored snapshot "${snap.label}" (auto-backup created in Safe Snapshots).`
        );
      } catch (err) {
        vscode.window.showErrorMessage(`Restore failed: ${err.message}`);
      }
    }),

    vscode.commands.registerCommand('fastcode.deleteSnapshot', async (item) => {
      const snap = item && item.snap ? item.snap : item;
      if (!snap) return;
      try {
        await execGit(snap.repoRoot, ['update-ref', '-d', snap.refName]);
        await provider.refresh();
      } catch (err) {
        vscode.window.showErrorMessage(`Delete snapshot failed: ${err.message}`);
      }
    })
  );
}

module.exports = { registerSafeSnapshots, createShadowSnapshot, listShadowSnapshots };

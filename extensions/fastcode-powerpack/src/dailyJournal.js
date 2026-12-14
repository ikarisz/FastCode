'use strict';

const fs = require('fs');
const os = require('os');
const path = require('path');
const cp = require('child_process');
const vscode = require('vscode');
const nativeApi = require('./nativeApi');
const { listShadowSnapshots } = require('./snapshots');

function todayDateStr() {
  const d = new Date();
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

function runGitSafe(cwd, args) {
  try {
    return cp.execFileSync('git', args, { cwd, windowsHide: true, encoding: 'utf8' }).trim();
  } catch {
    return '';
  }
}

async function buildGitActivityMarkdown(repoRoot) {
  if (!repoRoot) return '_No Git workspace open._\n';
  const branch = runGitSafe(repoRoot, ['rev-parse', '--abbrev-ref', 'HEAD']);
  if (!branch) return '_Workspace is not a Git repository._\n';

  const commits = runGitSafe(repoRoot, ['log', '--since=00:00:00', '--pretty=format:- `%h` %s (%cr)']);
  const status = runGitSafe(repoRoot, ['status', '--short']);
  const snaps = await listShadowSnapshots(repoRoot);

  const lines = [
    `- **Branch:** \`${branch}\``,
    '',
    '### Commits Today',
    commits || '_No commits recorded yet today._',
    '',
    '### FastCode Safe Snapshots',
    snaps.length
      ? snaps.slice(0, 6).map((s) => `- \`${s.shortHash}\` **${s.label}** (${s.relTime})`).join('\n')
      : '_No snapshots saved yet (press `Ctrl+Alt+S`)._',
  ];

  if (status) {
    const changedFiles = status
      .split(/\r?\n/)
      .slice(0, 12)
      .map((l) => {
        const rel = l.slice(3).trim();
        return `- \`${l.slice(0, 2).trim()}\` [[${rel}]]`;
      });
    lines.push('', '### Active Working Files', ...changedFiles);
  }

  return lines.join('\n') + '\n';
}

function resolveJournalFile() {
  const folders = vscode.workspace.workspaceFolders;
  const dateStr = todayDateStr();
  if (folders && folders.length) {
    const root = folders[0].uri.fsPath;
    // If opened workspace is an Obsidian Vault (has .obsidian), place inside Daily/ or root
    const isVault = fs.existsSync(path.join(root, '.obsidian'));
    const dir = isVault ? path.join(root, 'Daily') : path.join(root, 'notes');
    fs.mkdirSync(dir, { recursive: true });
    return { filePath: path.join(dir, `${dateStr}.md`), repoRoot: root, dateStr };
  }
  const base = process.env.LOCALAPPDATA || os.tmpdir();
  const dir = path.join(base, 'FastCode', 'vault', 'daily');
  fs.mkdirSync(dir, { recursive: true });
  return { filePath: path.join(dir, `${dateStr}.md`), repoRoot: null, dateStr };
}

function registerDailyJournalAndVault(context) {
  context.subscriptions.push(
    vscode.commands.registerCommand('fastcode.openDailyJournal', async () => {
      const { filePath, repoRoot, dateStr } = resolveJournalFile();
      if (!fs.existsSync(filePath)) {
        const gitSummary = await buildGitActivityMarkdown(repoRoot);
        const content = [
          `# Dev Journal — ${dateStr}`,
          '',
          '## Focus & Tasks',
          '- [ ] ',
          '',
          '## Engineering Notes & Decisions',
          '- Link files or notes with `[[README.md]]` or `[[src/main.rs#run_gui]]`.',
          '',
          '## Git & Snapshot Summary',
          '<!-- fastcode:git-summary:start -->',
          gitSummary.trimEnd(),
          '<!-- fastcode:git-summary:end -->',
          '',
        ].join('\n');
        fs.writeFileSync(filePath, content, 'utf8');
      }
      const doc = await vscode.workspace.openTextDocument(vscode.Uri.file(filePath));
      await vscode.window.showTextDocument(doc, { preview: false });
    }),

    vscode.commands.registerCommand('fastcode.refreshJournalGit', async () => {
      const editor = vscode.window.activeTextEditor;
      if (!editor || editor.document.languageId !== 'markdown') {
        vscode.window.showWarningMessage('Open a Markdown Dev Journal file first.');
        return;
      }
      const folders = vscode.workspace.workspaceFolders;
      const repoRoot = folders && folders.length ? folders[0].uri.fsPath : null;
      const summary = (await buildGitActivityMarkdown(repoRoot)).trimEnd();
      const text = editor.document.getText();
      const startTag = '<!-- fastcode:git-summary:start -->';
      const endTag = '<!-- fastcode:git-summary:end -->';
      const sIdx = text.indexOf(startTag);
      const eIdx = text.indexOf(endTag);

      const edit = new vscode.WorkspaceEdit();
      if (sIdx !== -1 && eIdx !== -1 && eIdx > sIdx) {
        const range = new vscode.Range(
          editor.document.positionAt(sIdx),
          editor.document.positionAt(eIdx + endTag.length)
        );
        edit.replace(editor.document.uri, range, `${startTag}\n${summary}\n${endTag}`);
      } else {
        const endPos = editor.document.positionAt(text.length);
        edit.insert(editor.document.uri, endPos, `\n\n## Git & Snapshot Summary\n${startTag}\n${summary}\n${endTag}\n`);
      }
      await vscode.workspace.applyEdit(edit);
      vscode.window.showInformationMessage('Updated Dev Journal Git & Snapshot summary.');
    }),

    vscode.commands.registerCommand('fastcode.openObsidianVault', async () => {
      const picked = await vscode.window.showOpenDialog({
        canSelectFiles: false,
        canSelectFolders: true,
        canSelectMany: false,
        openLabel: 'Open Obsidian Vault in FastCode',
      });
      if (!picked || !picked.length) return;
      const vaultPath = picked[0].fsPath;
      const hasObsidian = fs.existsSync(path.join(vaultPath, '.obsidian'));
      if (nativeApi.isAvailable()) {
        await nativeApi.openProject(vaultPath);
      } else {
        await vscode.commands.executeCommand('vscode.openFolder', picked[0], true);
      }
      vscode.window.showInformationMessage(
        hasObsidian
          ? `Opened Obsidian Vault "${path.basename(vaultPath)}" — Wiki-Links, Backlinks, Graph & .canvas ready.`
          : `Opened notes folder "${path.basename(vaultPath)}" in FastCode Vault Mode.`
      );
    })
  );
}

module.exports = { registerDailyJournalAndVault, buildGitActivityMarkdown };

'use strict';

const vscode = require('vscode');
const nativeApi = require('./nativeApi');
const { registerPortRadarAndHud } = require('./portRadar');
const { registerProjectCommands } = require('./projectCommands');
const { registerScratchpadAndRunner } = require('./scratchpadRunner');
const { registerSafeSnapshots } = require('./snapshots');
const { registerLocalAi } = require('./localAi');
const { registerKnowledgeGraph } = require('./knowledgeGraph');
const { registerCanvasEditor } = require('./canvasEditor');
const { registerCommunityRegistry } = require('./communityRegistry');
const { registerDailyJournalAndVault } = require('./dailyJournal');
const { registerQuickHub } = require('./quickHub');

function registerQuickProjectSwitcher(context) {
  context.subscriptions.push(
    vscode.commands.registerCommand('fastcode.quickSwitchProject', async () => {
      if (!nativeApi.isAvailable()) {
        vscode.window.showWarningMessage('FastCode Native Project Scanner is unavailable.');
        return;
      }
      try {
        const projects = await nativeApi.getProjects('');
        if (!projects.length) {
          vscode.window.showInformationMessage('No projects found in default user folders.');
          return;
        }
        const picked = await vscode.window.showQuickPick(
          projects.map((p) => ({
            label: `$(folder) ${p.name}`,
            description: `${p.kind}${p.branch ? ` · ${p.branch}` : ''}`,
            detail: p.path,
            project: p,
          })),
          {
            placeHolder: 'Quick Switch Project (Tip: press Alt+Shift+Space anywhere in Windows)',
            matchOnDescription: true,
            matchOnDetail: true,
          }
        );
        if (!picked) return;
        await nativeApi.openProject(picked.project.path);
      } catch (err) {
        vscode.window.showErrorMessage(`Quick Switch Project failed: ${err.message}`);
      }
    })
  );
}

function activate(context) {
  registerPortRadarAndHud(context);
  registerProjectCommands(context);
  registerScratchpadAndRunner(context);
  registerSafeSnapshots(context);
  registerLocalAi(context);
  registerQuickProjectSwitcher(context);
  registerKnowledgeGraph(context);
  registerCanvasEditor(context);
  registerCommunityRegistry(context);
  registerDailyJournalAndVault(context);
  registerQuickHub(context);
}

function deactivate() {}

module.exports = { activate, deactivate };

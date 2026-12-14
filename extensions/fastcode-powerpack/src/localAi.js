'use strict';

const path = require('path');
const vscode = require('vscode');

const AI_DIFF_SCHEME = 'fastcode-ai-proposed';

function getAiSettings() {
  const cfg = vscode.workspace.getConfiguration('fastcode.ai');
  return {
    provider: cfg.get('provider', 'auto'),
    baseUrl: (cfg.get('baseUrl', '') || '').trim().replace(/\/+$/, ''),
    model: (cfg.get('model', '') || '').trim(),
    apiKey: (cfg.get('apiKey', '') || '').trim(),
  };
}

async function fetchWithTimeout(url, init = {}, timeoutMs = 2500) {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    return await fetch(url, { ...init, signal: ctrl.signal });
  } finally {
    clearTimeout(t);
  }
}

/**
 * Probe local Ollama (11434), LM Studio (1234), or user-configured OpenAI-compatible endpoint.
 * Never fabricates fake models or fake status.
 */
async function discoverBackend() {
  const s = getAiSettings();

  if (s.baseUrl) {
    const isOllama = s.provider === 'ollama' || s.baseUrl.includes(':11434');
    if (isOllama) {
      const res = await fetchWithTimeout(`${s.baseUrl}/api/tags`);
      if (!res.ok) throw new Error(`Ollama returned HTTP ${res.status}`);
      const data = await res.json();
      const models = (data.models || []).map((m) => m.name);
      return {
        kind: 'ollama',
        baseUrl: s.baseUrl,
        models,
        activeModel: s.model || models[0] || '',
        apiKey: s.apiKey,
      };
    }
    const headers = s.apiKey ? { Authorization: `Bearer ${s.apiKey}` } : {};
    const res = await fetchWithTimeout(`${s.baseUrl}/models`, { headers }, 4000);
    if (!res.ok) throw new Error(`Endpoint returned HTTP ${res.status}`);
    const data = await res.json();
    const models = (data.data || []).map((m) => m.id);
    return {
      kind: 'openai',
      baseUrl: s.baseUrl,
      models,
      activeModel: s.model || models[0] || '',
      apiKey: s.apiKey,
    };
  }

  // Auto-probe Ollama first
  if (s.provider === 'auto' || s.provider === 'ollama') {
    try {
      const res = await fetchWithTimeout('http://127.0.0.1:11434/api/tags', {}, 1200);
      if (res.ok) {
        const data = await res.json();
        const models = (data.models || []).map((m) => m.name);
        return {
          kind: 'ollama',
          baseUrl: 'http://127.0.0.1:11434',
          models,
          activeModel: s.model || models[0] || '',
          apiKey: '',
        };
      }
    } catch {}
  }

  // Auto-probe LM Studio / local OpenAI-compatible server
  if (s.provider === 'auto' || s.provider === 'openai-compatible') {
    try {
      const res = await fetchWithTimeout('http://127.0.0.1:1234/v1/models', {}, 1200);
      if (res.ok) {
        const data = await res.json();
        const models = (data.data || []).map((m) => m.id);
        return {
          kind: 'openai',
          baseUrl: 'http://127.0.0.1:1234/v1',
          models,
          activeModel: s.model || models[0] || '',
          apiKey: s.apiKey,
        };
      }
    } catch {}
  }

  return null;
}

async function streamChat(backend, model, messages, onToken, signal) {
  if (backend.kind === 'ollama') {
    const res = await fetch(`${backend.baseUrl}/api/chat`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ model, messages, stream: true }),
      signal,
    });
    if (!res.ok) {
      throw new Error(`Ollama error HTTP ${res.status}: ${await res.text()}`);
    }
    const reader = res.body.getReader();
    const decoder = new TextDecoder();
    let buf = '';
    let full = '';
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      buf += decoder.decode(value, { stream: true });
      const lines = buf.split('\n');
      buf = lines.pop() || '';
      for (const line of lines) {
        if (!line.trim()) continue;
        try {
          const obj = JSON.parse(line);
          const tok = obj.message && obj.message.content ? obj.message.content : '';
          if (tok) {
            full += tok;
            onToken(tok);
          }
        } catch {}
      }
    }
    return full;
  }

  // OpenAI-compatible SSE streaming (LM Studio, vLLM, OpenAI, Groq, OpenRouter, DeepSeek)
  const headers = { 'Content-Type': 'application/json' };
  if (backend.apiKey) headers.Authorization = `Bearer ${backend.apiKey}`;
  const res = await fetch(`${backend.baseUrl}/chat/completions`, {
    method: 'POST',
    headers,
    body: JSON.stringify({ model, messages, stream: true }),
    signal,
  });
  if (!res.ok) {
    throw new Error(`AI API HTTP ${res.status}: ${await res.text()}`);
  }
  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buf = '';
  let full = '';
  while (true) {
    const { value, done } = await reader.read();
    if (done) break;
    buf += decoder.decode(value, { stream: true });
    const lines = buf.split('\n');
    buf = lines.pop() || '';
    for (const raw of lines) {
      const line = raw.trim();
      if (!line.startsWith('data:')) continue;
      const payload = line.slice(5).trim();
      if (payload === '[DONE]') continue;
      try {
        const obj = JSON.parse(payload);
        const tok = obj.choices?.[0]?.delta?.content || '';
        if (tok) {
          full += tok;
          onToken(tok);
        }
      } catch {}
    }
  }
  return full;
}

function stripMarkdownFence(text) {
  const m = text.trim().match(/^```[a-zA-Z0-9_-]*\r?\n([\s\S]*?)\r?\n```$/);
  return m ? m[1] : text.trim();
}

function getSidebarHtml() {
  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8" />
<style>
  * { box-sizing: border-box; margin: 0; padding: 0; }
  html, body {
    height: 100%;
    background: #141517;
    color: #D4D4D8;
    font-family: var(--vscode-font-family, "Segoe UI", sans-serif);
    font-size: 12.5px;
    display: flex;
    flex-direction: column;
  }
  .top {
    padding: 8px 10px;
    border-bottom: 1px solid #26282C;
    background: #191A1D;
    display: flex;
    flex-direction: column;
    gap: 6px;
  }
  .status-row {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 6px;
  }
  .pill {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    font-size: 11px;
    font-weight: 600;
  }
  .dot {
    width: 8px;
    height: 8px;
    border-radius: 50%;
    background: #71717A;
  }
  .dot.ok { background: #22C55E; }
  .dot.off { background: #F59E0B; }
  .ctrl-row {
    display: flex;
    gap: 6px;
  }
  select, button {
    background: #23252A;
    color: #E4E4E7;
    border: 1px solid #33363E;
    border-radius: 4px;
    padding: 4px 7px;
    font-size: 11.5px;
    cursor: pointer;
  }
  select { flex: 1; min-width: 0; }
  button:hover { border-color: #F74C00; }
  button.primary {
    background: #E04400;
    border-color: #F74C00;
    color: #FFF;
    font-weight: 600;
  }
  button.primary:hover { background: #F74C00; }
  .chat {
    flex: 1;
    overflow-y: auto;
    padding: 10px;
    display: flex;
    flex-direction: column;
    gap: 10px;
  }
  .msg {
    padding: 8px 10px;
    border-radius: 6px;
    line-height: 1.48;
    white-space: pre-wrap;
    word-break: break-word;
  }
  .msg.user {
    background: rgba(247, 76, 0, 0.14);
    border: 1px solid rgba(247, 76, 0, 0.35);
    align-self: flex-end;
    max-width: 94%;
  }
  .msg.assistant {
    background: #1C1E22;
    border: 1px solid #2A2D34;
    align-self: stretch;
  }
  .msg.sys {
    background: #1A1B1E;
    border: 1px dashed #34373F;
    color: #A1A1AA;
    font-size: 11.5px;
  }
  .msg pre {
    background: #101113;
    border: 1px solid #2A2D34;
    border-radius: 4px;
    padding: 8px;
    margin: 6px 0;
    overflow-x: auto;
    font-family: var(--vscode-editor-font-family, Consolas, monospace);
    font-size: 11.5px;
  }
  .code-actions {
    display: flex;
    gap: 6px;
    margin-top: 4px;
  }
  .composer {
    padding: 8px 10px;
    border-top: 1px solid #26282C;
    background: #191A1D;
    display: flex;
    flex-direction: column;
    gap: 6px;
  }
  .chips {
    display: flex;
    gap: 6px;
    flex-wrap: wrap;
  }
  textarea {
    width: 100%;
    min-height: 58px;
    max-height: 140px;
    resize: vertical;
    background: #121315;
    color: #F4F4F5;
    border: 1px solid #33363E;
    border-radius: 5px;
    padding: 7px 8px;
    font-family: inherit;
    font-size: 12.5px;
    outline: none;
  }
  textarea:focus { border-color: #F74C00; }
  .send-row {
    display: flex;
    justify-content: space-between;
    align-items: center;
  }
</style>
</head>
<body>
  <div class="top">
    <div class="status-row">
      <span class="pill"><span id="dot" class="dot"></span><span id="statusText">Probing local AI...</span></span>
      <div>
        <button id="btnProbe" title="Re-scan Ollama / LM Studio">Refresh</button>
        <button id="btnCfg" title="Configure custom URL or BYOK API key">Config</button>
      </div>
    </div>
    <div class="ctrl-row">
      <select id="modelSel"><option value="">No model detected</option></select>
      <button id="btnClear">Clear</button>
    </div>
  </div>
  <div id="chat" class="chat"></div>
  <div class="composer">
    <div class="chips">
      <button id="btnCtxSel">+ Selection</button>
      <button id="btnCtxFile">+ Active File</button>
      <span id="ctxNote" style="font-size:11px;color:#FF824D;align-self:center;"></span>
    </div>
    <textarea id="input" placeholder="Ask local AI about your code (Enter to send, Shift+Enter newline)..."></textarea>
    <div class="send-row">
      <span style="font-size:11px;color:#71717A;">Zero login · Ollama / LM Studio / BYOK</span>
      <div style="display:flex;gap:6px;">
        <button id="btnStop" style="display:none;">Stop</button>
        <button id="btnSend" class="primary">Send</button>
      </div>
    </div>
  </div>
<script>
  const vscode = acquireVsCodeApi();
  const chatEl = document.getElementById('chat');
  const dotEl = document.getElementById('dot');
  const statusEl = document.getElementById('statusText');
  const modelSel = document.getElementById('modelSel');
  const inputEl = document.getElementById('input');
  const ctxNoteEl = document.getElementById('ctxNote');
  const btnSend = document.getElementById('btnSend');
  const btnStop = document.getElementById('btnStop');

  let pendingContext = '';
  let currentAssistantEl = null;
  let currentRaw = '';

  function appendMsg(role, text) {
    const div = document.createElement('div');
    div.className = 'msg ' + role;
    div.textContent = text;
    chatEl.appendChild(div);
    chatEl.scrollTop = chatEl.scrollHeight;
    return div;
  }

  function renderRichMarkdown(el, raw) {
    el.innerHTML = '';
    const parts = raw.split(/(\`\`\`[\s\S]*?\`\`\`)/g);
    for (const part of parts) {
      if (part.startsWith('\`\`\`') && part.endsWith('\`\`\`')) {
        const inner = part.slice(3, -3).replace(/^[a-zA-Z0-9_-]*\r?\n/, '');
        const pre = document.createElement('pre');
        pre.textContent = inner;
        el.appendChild(pre);
        const actions = document.createElement('div');
        actions.className = 'code-actions';
        const copyBtn = document.createElement('button');
        copyBtn.textContent = 'Copy';
        copyBtn.onclick = () => vscode.postMessage({ type: 'copy', text: inner });
        const insBtn = document.createElement('button');
        insBtn.textContent = 'Insert at Cursor';
        insBtn.onclick = () => vscode.postMessage({ type: 'insert', text: inner });
        actions.appendChild(copyBtn);
        actions.appendChild(insBtn);
        el.appendChild(actions);
      } else if (part) {
        const span = document.createElement('span');
        span.textContent = part;
        el.appendChild(span);
      }
    }
    chatEl.scrollTop = chatEl.scrollHeight;
  }

  function send() {
    const text = inputEl.value.trim();
    if (!text) return;
    const model = modelSel.value;
    appendMsg('user', text);
    inputEl.value = '';
    currentRaw = '';
    currentAssistantEl = appendMsg('assistant', '...');
    btnStop.style.display = 'inline-block';
    vscode.postMessage({ type: 'chat', text, model, context: pendingContext });
    pendingContext = '';
    ctxNoteEl.textContent = '';
  }

  btnSend.onclick = send;
  btnStop.onclick = () => vscode.postMessage({ type: 'stop' });
  document.getElementById('btnProbe').onclick = () => vscode.postMessage({ type: 'probe' });
  document.getElementById('btnCfg').onclick = () => vscode.postMessage({ type: 'configure' });
  document.getElementById('btnClear').onclick = () => {
    chatEl.innerHTML = '';
    vscode.postMessage({ type: 'clear' });
  };
  document.getElementById('btnCtxSel').onclick = () => vscode.postMessage({ type: 'attachSelection' });
  document.getElementById('btnCtxFile').onclick = () => vscode.postMessage({ type: 'attachFile' });

  inputEl.addEventListener('keydown', (e) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      send();
    }
  });

  window.addEventListener('message', (ev) => {
    const msg = ev.data;
    if (msg.type === 'status') {
      if (msg.connected) {
        dotEl.className = 'dot ok';
        statusEl.textContent = msg.label;
        modelSel.innerHTML = (msg.models || []).map(
          (m) => '<option value="' + m.replace(/"/g, '&quot;') + '"' + (m === msg.activeModel ? ' selected' : '') + '>' + m + '</option>'
        ).join('') || '<option value="">No models loaded</option>';
      } else {
        dotEl.className = 'dot off';
        statusEl.textContent = 'Offline (Start Ollama/LM Studio or Config BYOK)';
        modelSel.innerHTML = '<option value="">No local AI backend running</option>';
        if (!chatEl.children.length) {
          appendMsg(
            'sys',
            'No local AI server detected on :11434 (Ollama) or :1234 (LM Studio).\n\nStart Ollama (ollama serve), LM Studio Local Server, or click Config to set a custom OpenAI-compatible URL & API key.'
          );
        }
      }
    } else if (msg.type === 'attached') {
      pendingContext = msg.content;
      ctxNoteEl.textContent = 'Attached: ' + msg.label;
    } else if (msg.type === 'token') {
      if (currentAssistantEl) {
        currentRaw += msg.token;
        currentAssistantEl.textContent = currentRaw;
        chatEl.scrollTop = chatEl.scrollHeight;
      }
    } else if (msg.type === 'done') {
      btnStop.style.display = 'none';
      if (currentAssistantEl) {
        renderRichMarkdown(currentAssistantEl, currentRaw || '(empty response)');
        currentAssistantEl = null;
      }
    } else if (msg.type === 'error') {
      btnStop.style.display = 'none';
      if (currentAssistantEl) {
        currentAssistantEl.textContent = 'Error: ' + msg.error;
        currentAssistantEl = null;
      } else {
        appendMsg('sys', 'Error: ' + msg.error);
      }
    }
  });

  vscode.postMessage({ type: 'probe' });
</script>
</body>
</html>`;
}

function registerLocalAi(context) {
  let cachedBackend = null;
  let chatHistory = [];
  let activeAbort = null;
  let proposedContent = '';

  const diffContentProvider = {
    provideTextDocumentContent() {
      return proposedContent;
    },
  };

  const webviewProvider = {
    resolveWebviewView(webviewView) {
      webviewView.webview.options = { enableScripts: true };
      webviewView.webview.html = getSidebarHtml();

      async function probeAndNotify() {
        try {
          cachedBackend = await discoverBackend();
        } catch {
          cachedBackend = null;
        }
        if (cachedBackend) {
          webviewView.webview.postMessage({
            type: 'status',
            connected: true,
            label: `${cachedBackend.kind === 'ollama' ? 'Ollama' : 'OpenAI API'} · ${cachedBackend.baseUrl}`,
            models: cachedBackend.models,
            activeModel: cachedBackend.activeModel,
          });
        } else {
          webviewView.webview.postMessage({ type: 'status', connected: false });
        }
      }

      webviewView.webview.onDidReceiveMessage(async (msg) => {
        if (msg.type === 'probe') {
          await probeAndNotify();
        } else if (msg.type === 'configure') {
          await vscode.commands.executeCommand('fastcode.aiConfigure');
          await probeAndNotify();
        } else if (msg.type === 'clear') {
          chatHistory = [];
        } else if (msg.type === 'stop') {
          if (activeAbort) {
            activeAbort.abort();
            activeAbort = null;
          }
        } else if (msg.type === 'copy') {
          await vscode.env.clipboard.writeText(msg.text || '');
          vscode.window.showInformationMessage('Copied code block to clipboard.');
        } else if (msg.type === 'insert') {
          const ed = vscode.window.activeTextEditor;
          if (ed) {
            await ed.edit((eb) => eb.replace(ed.selection, msg.text || ''));
          }
        } else if (msg.type === 'attachSelection') {
          const ed = vscode.window.activeTextEditor;
          if (!ed || ed.selection.isEmpty) {
            vscode.window.showWarningMessage('Select code in the active editor first.');
            return;
          }
          const selText = ed.document.getText(ed.selection);
          const fname = path.basename(ed.document.fileName);
          webviewView.webview.postMessage({
            type: 'attached',
            label: `${fname} (${selText.split(/\r?\n/).length} lines)`,
            content: `File: ${fname}\n\`\`\`${ed.document.languageId}\n${selText}\n\`\`\``,
          });
        } else if (msg.type === 'attachFile') {
          const ed = vscode.window.activeTextEditor;
          if (!ed) {
            vscode.window.showWarningMessage('No active editor file.');
            return;
          }
          const text = ed.document.getText().slice(0, 24000);
          const fname = path.basename(ed.document.fileName);
          webviewView.webview.postMessage({
            type: 'attached',
            label: fname,
            content: `File: ${fname}\n\`\`\`${ed.document.languageId}\n${text}\n\`\`\``,
          });
        } else if (msg.type === 'chat') {
          if (!cachedBackend) {
            await probeAndNotify();
          }
          if (!cachedBackend) {
            webviewView.webview.postMessage({
              type: 'error',
              error: 'No AI backend reachable. Start Ollama/LM Studio or configure a BYOK endpoint.',
            });
            return;
          }
          const model = msg.model || cachedBackend.activeModel;
          if (!model) {
            webviewView.webview.postMessage({
              type: 'error',
              error: 'No model selected or installed in backend (e.g. run `ollama pull qwen2.5-coder`).',
            });
            return;
          }

          const userPrompt = msg.context ? `${msg.context}\n\n${msg.text}` : msg.text;
          chatHistory.push({ role: 'user', content: userPrompt });
          const messages = [
            {
              role: 'system',
              content:
                'You are FastCode Local AI, a concise, accurate coding assistant. Return clean, production-ready code without fluff.',
            },
            ...chatHistory.slice(-12),
          ];

          activeAbort = new AbortController();
          try {
            const reply = await streamChat(
              cachedBackend,
              model,
              messages,
              (tok) => webviewView.webview.postMessage({ type: 'token', token: tok }),
              activeAbort.signal
            );
            chatHistory.push({ role: 'assistant', content: reply });
            webviewView.webview.postMessage({ type: 'done' });
          } catch (err) {
            webviewView.webview.postMessage({ type: 'error', error: err.message });
          } finally {
            activeAbort = null;
          }
        }
      });
    },
  };

  context.subscriptions.push(
    vscode.workspace.registerTextDocumentContentProvider(AI_DIFF_SCHEME, diffContentProvider),
    vscode.window.registerWebviewViewProvider('fastcode.localAi', webviewProvider, {
      webviewOptions: { retainContextWhenHidden: true },
    }),

    vscode.commands.registerCommand('fastcode.aiConfigure', async () => {
      const cfg = vscode.workspace.getConfiguration('fastcode.ai');
      const url = await vscode.window.showInputBox({
        prompt: 'Local AI / OpenAI-compatible Base URL (leave empty for auto-detect Ollama/LM Studio)',
        placeHolder: 'http://127.0.0.1:11434 or https://api.openai.com/v1',
        value: cfg.get('baseUrl', ''),
      });
      if (url === undefined) return;
      await cfg.update('baseUrl', url.trim(), vscode.ConfigurationTarget.Global);

      const model = await vscode.window.showInputBox({
        prompt: 'Model name (leave empty to auto-select first model)',
        placeHolder: 'qwen2.5-coder:7b / llama3.2 / gpt-4o-mini',
        value: cfg.get('model', ''),
      });
      if (model !== undefined) {
        await cfg.update('model', model.trim(), vscode.ConfigurationTarget.Global);
      }

      const key = await vscode.window.showInputBox({
        prompt: 'Optional BYOK API Key (leave empty for Ollama / LM Studio)',
        password: true,
        value: cfg.get('apiKey', ''),
      });
      if (key !== undefined) {
        await cfg.update('apiKey', key.trim(), vscode.ConfigurationTarget.Global);
      }

      vscode.window.showInformationMessage('FastCode AI configuration saved.');
    }),

    vscode.commands.registerCommand('fastcode.aiInlineEdit', async () => {
      const editor = vscode.window.activeTextEditor;
      if (!editor || editor.selection.isEmpty) {
        vscode.window.showWarningMessage('Select code to refactor with FastCode AI (Ctrl+Alt+I).');
        return;
      }

      let backend;
      try {
        backend = await discoverBackend();
      } catch (err) {
        vscode.window.showErrorMessage(`Local AI connection failed: ${err.message}`);
        return;
      }
      if (!backend || !backend.activeModel) {
        const pick = await vscode.window.showWarningMessage(
          'No local AI server (Ollama/LM Studio) or BYOK endpoint detected.',
          'Configure AI Endpoint'
        );
        if (pick) await vscode.commands.executeCommand('fastcode.aiConfigure');
        return;
      }

      const instruction = await vscode.window.showInputBox({
        prompt: `FastCode AI (${backend.activeModel}) — How should this selection be edited?`,
        placeHolder: 'e.g. add error handling, optimize loop, convert to async/await',
      });
      if (!instruction) return;

      const selectedText = editor.document.getText(editor.selection);
      const lang = editor.document.languageId;

      await vscode.window.withProgress(
        {
          location: vscode.ProgressLocation.Notification,
          title: `FastCode AI (${backend.activeModel}): Generating edit...`,
          cancellable: true,
        },
        async (_progress, token) => {
          const abort = new AbortController();
          token.onCancellationRequested(() => abort.abort());

          const result = await streamChat(
            backend,
            backend.activeModel,
            [
              {
                role: 'system',
                content:
                  'You are a precise code refactoring engine. Return ONLY the replacement code for the given selection with no explanations or surrounding prose.',
              },
              {
                role: 'user',
                content: `Language: ${lang}\nInstruction: ${instruction}\n\nSelected code:\n\`\`\`${lang}\n${selectedText}\n\`\`\``,
              },
            ],
            () => {},
            abort.signal
          );

          const replacement = stripMarkdownFence(result);
          const fullDocText = editor.document.getText();
          const startOff = editor.document.offsetAt(editor.selection.start);
          const endOff = editor.document.offsetAt(editor.selection.end);
          proposedContent = fullDocText.slice(0, startOff) + replacement + fullDocText.slice(endOff);

          const proposedUri = vscode.Uri.parse(
            `${AI_DIFF_SCHEME}:/${path.basename(editor.document.fileName)}?t=${Date.now()}`
          );
          await vscode.commands.executeCommand(
            'vscode.diff',
            editor.document.uri,
            proposedUri,
            `${path.basename(editor.document.fileName)} (Original ↔ FastCode AI Proposed)`
          );

          const choice = await vscode.window.showInformationMessage(
            'Apply FastCode AI proposed edit?',
            'Apply Edit',
            'Discard'
          );
          if (choice === 'Apply Edit') {
            const we = new vscode.WorkspaceEdit();
            we.replace(editor.document.uri, editor.selection, replacement);
            await vscode.workspace.applyEdit(we);
          }
        }
      );
    })
  );
}

module.exports = { registerLocalAi, discoverBackend };

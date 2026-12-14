'use strict';

const fs = require('fs');
const path = require('path');
const vscode = require('vscode');

function parseCanvasJson(text) {
  try {
    const obj = JSON.parse(text || '{}');
    return {
      nodes: Array.isArray(obj.nodes) ? obj.nodes : [],
      edges: Array.isArray(obj.edges) ? obj.edges : [],
    };
  } catch {
    return { nodes: [], edges: [] };
  }
}

function getCanvasWebviewHtml() {
  return [
    '<!DOCTYPE html>',
    '<html lang="en">',
    '<head>',
    '<meta charset="utf-8" />',
    '<title>FastCode JSON Canvas</title>',
    '<style>',
    '  * { box-sizing: border-box; margin: 0; padding: 0; }',
    '  html, body { width: 100%; height: 100%; overflow: hidden; background: #121314; color: #E4E4E7; font-family: "Segoe UI", system-ui, sans-serif; user-select: none; }',
    '  .bar { position: fixed; top: 10px; left: 10px; right: 10px; z-index: 30; display: flex; align-items: center; gap: 6px; padding: 7px 10px; background: rgba(24,25,28,0.94); border: 1px solid #2A2C32; border-radius: 8px; }',
    '  .brand { font-size: 12.5px; font-weight: 700; color: #F74C00; margin-right: 6px; }',
    '  button { background: #23252A; color: #E4E4E7; border: 1px solid #353841; border-radius: 5px; padding: 4px 9px; font-size: 12px; cursor: pointer; }',
    '  button:hover, button.active { border-color: #F74C00; color: #FFF; }',
    '  button.active { background: rgba(247,76,0,0.25); }',
    '  button.primary { background: #E04400; border-color: #F74C00; color: #FFF; font-weight: 600; }',
    '  .meta { margin-left: auto; font-size: 11px; color: #8C8C96; }',
    '  #stage { position: fixed; inset: 0; overflow: hidden; background-image: radial-gradient(#26282E 1px, transparent 1px); background-size: 24px 24px; }',
    '  #world { position: absolute; top: 0; left: 0; transform-origin: 0 0; }',
    '  #edgesSvg { position: absolute; top: 0; left: 0; width: 4000px; height: 4000px; overflow: visible; pointer-events: none; }',
    '  .card { position: absolute; border-radius: 8px; background: #1A1C20; border: 1.5px solid #333741; box-shadow: 0 8px 20px rgba(0,0,0,0.35); display: flex; flex-direction: column; overflow: hidden; }',
    '  .card.selected { border-color: #F74C00; box-shadow: 0 0 0 2px rgba(247,76,0,0.35); }',
    '  .card.c-1 { border-top: 3px solid #EF4444; }',
    '  .card.c-2 { border-top: 3px solid #F74C00; }',
    '  .card.c-3 { border-top: 3px solid #EAB308; }',
    '  .card.c-4 { border-top: 3px solid #22C55E; }',
    '  .card.c-5 { border-top: 3px solid #06B6D4; }',
    '  .card.c-6 { border-top: 3px solid #A855F7; }',
    '  .card-head { display: flex; align-items: center; justify-content: space-between; padding: 6px 8px; background: #212329; cursor: move; font-size: 11px; color: #A1A1AA; border-bottom: 1px solid #2C2F37; }',
    '  .card-head .tag { font-weight: 600; color: #F4F4F5; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }',
    '  .card-body { flex: 1; padding: 8px 10px; overflow: hidden; display: flex; flex-direction: column; }',
    '  .card textarea { width: 100%; height: 100%; background: transparent; border: none; outline: none; resize: none; color: #E4E4E7; font-family: inherit; font-size: 12.5px; line-height: 1.48; user-select: text; overflow-y: auto; }',
    '  .card textarea::-webkit-scrollbar { width: 5px; }',
    '  .card textarea::-webkit-scrollbar-track { background: transparent; }',
    '  .card textarea::-webkit-scrollbar-thumb { background: #353842; border-radius: 3px; }',
    '  .file-path { font-family: Consolas, monospace; font-size: 12px; color: #FF824D; word-break: break-all; margin-bottom: 6px; }',
    '  .hint-bar { position: fixed; bottom: 10px; left: 10px; z-index: 25; background: rgba(24,25,28,0.9); border: 1px solid #2A2C32; border-radius: 6px; padding: 5px 10px; font-size: 11px; color: #9CA3AF; pointer-events: none; }',
    '  .resize { position: absolute; right: 2px; bottom: 2px; width: 12px; height: 12px; cursor: nwse-resize; border-right: 2px solid #525663; border-bottom: 2px solid #525663; }',
    '</style>',
    '</head>',
    '<body>',
    '  <div class="bar">',
    '    <span class="brand">JSON Canvas 1.0</span>',
    '    <button id="btnAddText" class="primary">+ Note Card</button>',
    '    <button id="btnAddFile">+ File Card</button>',
    '    <button id="btnConnect">Connect Nodes</button>',
    '    <button id="btnColor">Color</button>',
    '    <button id="btnDelete">Delete</button>',
    '    <button id="btnUndo" title="Undo (Ctrl+Z)">Undo</button>',
    '    <button id="btnZoomOut" title="Zoom Out">-</button>',
    '    <button id="btnZoomIn" title="Zoom In">+</button>',
    '    <button id="btnFit">Fit</button>',
    '    <span id="meta" class="meta">0 nodes · 0 edges</span>',
    '  </div>',
    '  <div class="hint-bar">Double-click canvas: + Note · Double-click file card: Open · Drag header: Move · Scroll: Zoom · Del: Delete · Ctrl+Z: Undo</div>',
    '  <div id="stage">',
    '    <div id="world">',
    '      <svg id="edgesSvg"></svg>',
    '      <div id="nodesLayer"></div>',
    '    </div>',
    '  </div>',
    '<script>',
    '  const vscode = acquireVsCodeApi();',
    '  let data = { nodes: [], edges: [] };',
    '  let cam = { x: 60, y: 80, zoom: 1 };',
    '  let selectedId = null;',
    '  let connectMode = false;',
    '  let connectSource = null;',
    '  let dragState = null;',
    '  let panState = null;',
    '  let undoStack = [];',
    '  let didInitialFit = false;',
    '',
    '  const stage = document.getElementById("stage");',
    '  const world = document.getElementById("world");',
    '  const edgesSvg = document.getElementById("edgesSvg");',
    '  const nodesLayer = document.getElementById("nodesLayer");',
    '  const metaEl = document.getElementById("meta");',
    '  const btnConnect = document.getElementById("btnConnect");',
    '',
    '  function genId(prefix) { return prefix + "-" + Math.random().toString(16).slice(2, 10); }',
    '  function snapshotUndo() {',
    '    undoStack.push(JSON.stringify(data));',
    '    if (undoStack.length > 40) undoStack.shift();',
    '  }',
    '  function doUndo() {',
    '    if (!undoStack.length) return;',
    '    data = JSON.parse(undoStack.pop());',
    '    selectedId = null;',
    '    vscode.postMessage({ type: "update", data });',
    '    render();',
    '  }',
    '  function pushSave() { vscode.postMessage({ type: "update", data }); }',
    '  function applyTransform() {',
    '    world.style.transform = "translate(" + cam.x + "px," + cam.y + "px) scale(" + cam.zoom + ")";',
    '  }',
    '  function fitToView() {',
    '    if (!data.nodes.length) { cam = { x: 60, y: 80, zoom: 1 }; applyTransform(); return; }',
    '    let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;',
    '    for (const n of data.nodes) {',
    '      minX = Math.min(minX, n.x); minY = Math.min(minY, n.y);',
    '      maxX = Math.max(maxX, n.x + (n.width || 240)); maxY = Math.max(maxY, n.y + (n.height || 120));',
    '    }',
    '    const bw = Math.max(200, maxX - minX);',
    '    const bh = Math.max(150, maxY - minY);',
    '    const vw = window.innerWidth - 80;',
    '    const vh = window.innerHeight - 140;',
    '    const zoom = Math.max(0.4, Math.min(1.15, Math.min(vw / bw, vh / bh)));',
    '    cam.zoom = zoom;',
    '    cam.x = Math.round((window.innerWidth - bw * zoom) / 2 - minX * zoom);',
    '    cam.y = Math.round(72 + (vh - bh * zoom) / 2 - minY * zoom);',
    '    applyTransform();',
    '  }',
    '',
    '  function anchorOf(n, side) {',
    '    if (side === "left") return { x: n.x, y: n.y + n.height / 2 };',
    '    if (side === "right") return { x: n.x + n.width, y: n.y + n.height / 2 };',
    '    if (side === "top") return { x: n.x + n.width / 2, y: n.y };',
    '    if (side === "bottom") return { x: n.x + n.width / 2, y: n.y + n.height };',
    '    return { x: n.x + n.width / 2, y: n.y + n.height / 2 };',
    '  }',
    '',
    '  function autoSides(a, b) {',
    '    const dx = (b.x + b.width / 2) - (a.x + a.width / 2);',
    '    const dy = (b.y + b.height / 2) - (a.y + a.height / 2);',
    '    if (Math.abs(dx) >= Math.abs(dy)) return dx >= 0 ? ["right", "left"] : ["left", "right"];',
    '    return dy >= 0 ? ["bottom", "top"] : ["top", "bottom"];',
    '  }',
    '',
    '  function renderEdges() {',
    '    const byId = new Map(data.nodes.map((n) => [n.id, n]));',
    '    let parts = [\'<defs><marker id="arr" markerWidth="10" markerHeight="7" refX="9" refY="3.5" orient="auto"><polygon points="0 0, 10 3.5, 0 7" fill="#F74C00" /></marker></defs>\'];',
    '    for (const e of data.edges) {',
    '      const a = byId.get(e.fromNode), b = byId.get(e.toNode);',
    '      if (!a || !b) continue;',
    '      const sides = autoSides(a, b);',
    '      const p1 = anchorOf(a, e.fromSide || sides[0]);',
    '      const p2 = anchorOf(b, e.toSide || sides[1]);',
    '      const mx = (p1.x + p2.x) / 2, my = (p1.y + p2.y) / 2;',
    '      const path = "M " + p1.x + " " + p1.y + " C " + mx + " " + p1.y + ", " + mx + " " + p2.y + ", " + p2.x + " " + p2.y;',
    '      parts.push(\'<path d="\' + path + \'" stroke="#F74C00" stroke-width="2" fill="none" marker-end="url(#arr)" opacity="0.85" />\');',
    '      if (e.label) {',
    '        const esc = e.label.replace(/</g, "&lt;");',
    '        const tw = Math.max(38, e.label.length * 6.8 + 14);',
    '        parts.push(\'<rect x="\' + (mx - tw / 2) + \'" y="\' + (my - 17) + \'" width="\' + tw + \'" height="18" rx="4" fill="#181A1F" stroke="#353841" stroke-width="1" />\');',
    '        parts.push(\'<text x="\' + mx + \'" y="\' + (my - 5) + \'" fill="#F4F4F5" font-size="10.5" font-weight="600" text-anchor="middle">\' + esc + "</text>");',
    '      }',
    '    }',
    '    edgesSvg.innerHTML = parts.join("");',
    '  }',
    '',
    '  function render() {',
    '    metaEl.textContent = data.nodes.length + " nodes · " + data.edges.length + " edges" + (connectMode ? (connectSource ? " · Click target node..." : " · Click source node...") : "");',
    '    nodesLayer.innerHTML = "";',
    '    for (const n of data.nodes) {',
    '      const card = document.createElement("div");',
    '      card.className = "card" + (n.color ? " c-" + n.color : " c-2") + (selectedId === n.id ? " selected" : "");',
    '      card.style.left = n.x + "px";',
    '      card.style.top = n.y + "px";',
    '      card.style.width = (n.width || 240) + "px";',
    '      card.style.height = (n.height || 120) + "px";',
    '',
    '      const head = document.createElement("div");',
    '      head.className = "card-head";',
    '      const tag = document.createElement("span");',
    '      tag.className = "tag";',
    '      tag.textContent = n.type === "file" ? ("FILE · " + (n.file || "")) : "NOTE";',
    '      head.appendChild(tag);',
    '      if (n.type === "file" && n.file) {',
    '        const openBtn = document.createElement("button");',
    '        openBtn.textContent = "Open";',
    '        openBtn.style.padding = "1px 6px";',
    '        openBtn.style.fontSize = "10.5px";',
    '        openBtn.onclick = (ev) => { ev.stopPropagation(); vscode.postMessage({ type: "openFile", file: n.file }); };',
    '        head.appendChild(openBtn);',
    '      }',
    '      card.appendChild(head);',
    '',
    '      const body = document.createElement("div");',
    '      body.className = "card-body";',
    '      if (n.type === "file") {',
    '        const fp = document.createElement("div");',
    '        fp.className = "file-path";',
    '        fp.textContent = n.file || "";',
    '        body.appendChild(fp);',
    '        const hint = document.createElement("div");',
    '        hint.style.fontSize = "11px"; hint.style.color = "#8C8C96";',
    '        hint.textContent = "Double-click or press Open to jump to code";',
    '        body.appendChild(hint);',
    '        card.ondblclick = (ev) => { ev.stopPropagation(); if (n.file) vscode.postMessage({ type: "openFile", file: n.file }); };',
    '      } else {',
    '        const ta = document.createElement("textarea");',
    '        ta.value = n.text || "";',
    '        ta.placeholder = "Write Markdown notes...";',
    '        ta.onmousedown = (ev) => ev.stopPropagation();',
    '        ta.oninput = () => { n.text = ta.value; };',
    '        ta.onchange = () => pushSave();',
    '        body.appendChild(ta);',
    '      }',
    '      card.appendChild(body);',
    '',
    '      const rz = document.createElement("div");',
    '      rz.className = "resize";',
    '      rz.onmousedown = (ev) => {',
    '        ev.stopPropagation();',
    '        selectedId = n.id;',
    '        dragState = { mode: "resize", node: n, sx: ev.clientX, sy: ev.clientY, ow: n.width, oh: n.height };',
    '      };',
    '      card.appendChild(rz);',
    '',
    '      card.onmousedown = (ev) => {',
    '        ev.stopPropagation();',
    '        if (connectMode) {',
    '          if (!connectSource) {',
    '            connectSource = n.id;',
    '            selectedId = n.id;',
    '            render();',
    '            return;',
    '          }',
    '          if (connectSource !== n.id) {',
    '            snapshotUndo();',
    '            data.edges.push({ id: genId("e"), fromNode: connectSource, toNode: n.id });',
    '            connectSource = null;',
    '            connectMode = false;',
    '            btnConnect.classList.remove("active");',
    '            pushSave();',
    '            render();',
    '            return;',
    '          }',
    '        }',
    '        selectedId = n.id;',
    '        dragState = { mode: "move", node: n, sx: ev.clientX, sy: ev.clientY, ox: n.x, oy: n.y, moved: false };',
    '        render();',
    '      };',
    '      nodesLayer.appendChild(card);',
    '    }',
    '    renderEdges();',
    '    applyTransform();',
    '  }',
    '',
    '  stage.addEventListener("dblclick", (e) => {',
    '    if (e.target === stage || e.target === world) {',
    '      snapshotUndo();',
    '      const id = genId("n");',
    '      const wx = Math.round((e.clientX - cam.x) / cam.zoom) - 120;',
    '      const wy = Math.round((e.clientY - cam.y) / cam.zoom) - 60;',
    '      data.nodes.push({ id, type: "text", text: "## New Note\\n- ", x: wx, y: wy, width: 250, height: 140, color: "2" });',
    '      selectedId = id; pushSave(); render();',
    '    }',
    '  });',
    '  stage.addEventListener("mousedown", (e) => {',
    '    if (e.target === stage || e.target === world) {',
    '      selectedId = null;',
    '      panState = { sx: e.clientX - cam.x, sy: e.clientY - cam.y };',
    '      render();',
    '    }',
    '  });',
    '  window.addEventListener("mousemove", (e) => {',
    '    if (dragState) {',
    '      if (!dragState.moved) { snapshotUndo(); dragState.moved = true; }',
    '      const dx = (e.clientX - dragState.sx) / cam.zoom;',
    '      const dy = (e.clientY - dragState.sy) / cam.zoom;',
    '      if (dragState.mode === "move") {',
    '        dragState.node.x = Math.round(dragState.ox + dx);',
    '        dragState.node.y = Math.round(dragState.oy + dy);',
    '      } else {',
    '        dragState.node.width = Math.max(160, Math.round(dragState.ow + dx));',
    '        dragState.node.height = Math.max(80, Math.round(dragState.oh + dy));',
    '      }',
    '      render();',
    '    } else if (panState) {',
    '      cam.x = e.clientX - panState.sx;',
    '      cam.y = e.clientY - panState.sy;',
    '      applyTransform();',
    '    }',
    '  });',
    '  window.addEventListener("mouseup", () => {',
    '    if (dragState) { const didMove = dragState.moved; dragState = null; if (didMove) pushSave(); }',
    '    panState = null;',
    '  });',
    '  window.addEventListener("keydown", (e) => {',
    '    const inEdit = e.target && (e.target.tagName === "TEXTAREA" || e.target.tagName === "INPUT");',
    '    if (e.key === "Escape") {',
    '      connectMode = false; connectSource = null; selectedId = null;',
    '      btnConnect.classList.remove("active"); render();',
    '    } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "z" && !inEdit) {',
    '      e.preventDefault(); doUndo();',
    '    } else if ((e.key === "Delete" || e.key === "Backspace") && selectedId && !inEdit) {',
    '      e.preventDefault(); snapshotUndo();',
    '      data.nodes = data.nodes.filter((x) => x.id !== selectedId);',
    '      data.edges = data.edges.filter((ed) => ed.fromNode !== selectedId && ed.toNode !== selectedId);',
    '      selectedId = null; pushSave(); render();',
    '    }',
    '  });',
    '  stage.addEventListener("wheel", (e) => {',
    '    e.preventDefault();',
    '    const factor = e.deltaY < 0 ? 1.1 : 0.91;',
    '    cam.zoom = Math.max(0.3, Math.min(2.5, cam.zoom * factor));',
    '    applyTransform();',
    '  }, { passive: false });',
    '',
    '  document.getElementById("btnAddText").onclick = () => {',
    '    snapshotUndo();',
    '    const id = genId("n");',
    '    data.nodes.push({ id, type: "text", text: "## New Card\\n- Detail", x: Math.round((240 - cam.x) / cam.zoom), y: Math.round((160 - cam.y) / cam.zoom), width: 250, height: 140, color: "2" });',
    '    selectedId = id; pushSave(); render();',
    '  };',
    '  document.getElementById("btnAddFile").onclick = () => vscode.postMessage({ type: "pickFile" });',
    '  btnConnect.onclick = () => {',
    '    connectMode = !connectMode; connectSource = null;',
    '    btnConnect.classList.toggle("active", connectMode);',
    '    render();',
    '  };',
    '  document.getElementById("btnColor").onclick = () => {',
    '    const n = data.nodes.find((x) => x.id === selectedId);',
    '    if (!n) return;',
    '    snapshotUndo();',
    '    const cur = parseInt(n.color || "2", 10);',
    '    n.color = String((cur % 6) + 1);',
    '    pushSave(); render();',
    '  };',
    '  document.getElementById("btnDelete").onclick = () => {',
    '    if (!selectedId) return;',
    '    snapshotUndo();',
    '    data.nodes = data.nodes.filter((x) => x.id !== selectedId);',
    '    data.edges = data.edges.filter((e) => e.fromNode !== selectedId && e.toNode !== selectedId);',
    '    selectedId = null; pushSave(); render();',
    '  };',
    '  document.getElementById("btnUndo").onclick = () => doUndo();',
    '  document.getElementById("btnZoomIn").onclick = () => { cam.zoom = Math.min(2.5, cam.zoom * 1.15); applyTransform(); };',
    '  document.getElementById("btnZoomOut").onclick = () => { cam.zoom = Math.max(0.3, cam.zoom * 0.87); applyTransform(); };',
    '  document.getElementById("btnFit").onclick = () => fitToView();',
    '',
    '  window.addEventListener("message", (ev) => {',
    '    const msg = ev.data;',
    '    if (msg.type === "load") {',
    '      data = msg.data; render();',
    '      if (!didInitialFit) { didInitialFit = true; fitToView(); }',
    '    } else if (msg.type === "addFileNode") {',
    '      snapshotUndo();',
    '      const id = genId("f");',
    '      data.nodes.push({ id, type: "file", file: msg.file, x: Math.round((280 - cam.x) / cam.zoom), y: Math.round((180 - cam.y) / cam.zoom), width: 260, height: 110, color: "5" });',
    '      selectedId = id; pushSave(); render();',
    '    }',
    '  });',
    '  vscode.postMessage({ type: "ready" });',
    '</script>',
    '</body>',
    '</html>',
  ].join('\n');
}

function registerCanvasEditor(context) {
  const provider = {
    async resolveCustomTextEditor(document, webviewPanel) {
      webviewPanel.webview.options = { enableScripts: true };
      webviewPanel.webview.html = getCanvasWebviewHtml();

      let ignoreNextDocChange = false;
      function sendDocToWebview() {
        webviewPanel.webview.postMessage({
          type: 'load',
          data: parseCanvasJson(document.getText()),
        });
      }

      const sub = vscode.workspace.onDidChangeTextDocument((e) => {
        if (e.document.uri.toString() === document.uri.toString()) {
          if (ignoreNextDocChange) {
            ignoreNextDocChange = false;
            return;
          }
          sendDocToWebview();
        }
      });
      webviewPanel.onDidDispose(() => sub.dispose());

      webviewPanel.webview.onDidReceiveMessage(async (msg) => {
        if (msg.type === 'ready') {
          sendDocToWebview();
        } else if (msg.type === 'update' && msg.data) {
          const formatted = JSON.stringify(msg.data, null, 2) + '\n';
          const edit = new vscode.WorkspaceEdit();
          const fullRange = new vscode.Range(
            document.positionAt(0),
            document.positionAt(document.getText().length)
          );
          edit.replace(document.uri, fullRange, formatted);
          ignoreNextDocChange = true;
          await vscode.workspace.applyEdit(edit);
        } else if (msg.type === 'openFile' && msg.file) {
          const folders = vscode.workspace.workspaceFolders;
          const root = folders && folders.length ? folders[0].uri.fsPath : path.dirname(document.uri.fsPath);
          const abs = path.isAbsolute(msg.file) ? msg.file : path.join(root, msg.file);
          if (fs.existsSync(abs)) {
            const doc = await vscode.workspace.openTextDocument(vscode.Uri.file(abs));
            await vscode.window.showTextDocument(doc, vscode.ViewColumn.Beside);
          } else {
            vscode.window.showWarningMessage(`File not found: ${msg.file}`);
          }
        } else if (msg.type === 'pickFile') {
          const uris = await vscode.workspace.findFiles(
            '**/*.{rs,ts,tsx,js,jsx,py,go,md,toml,json}',
            '{**/node_modules/**,**/target/**,**/engine/**,**/.git/**}',
            200
          );
          const folders = vscode.workspace.workspaceFolders;
          const root = folders && folders.length ? folders[0].uri.fsPath : path.dirname(document.uri.fsPath);
          const picked = await vscode.window.showQuickPick(
            uris.map((u) => {
              const rel = path.relative(root, u.fsPath).replace(/\\/g, '/');
              return { label: path.basename(rel), description: rel, rel };
            }),
            { placeHolder: 'Select workspace file to pin on Architecture Canvas' }
          );
          if (picked) {
            webviewPanel.webview.postMessage({ type: 'addFileNode', file: picked.rel });
          }
        }
      });
    },
  };

  context.subscriptions.push(
    vscode.window.registerCustomEditorProvider('fastcode.jsonCanvas', provider, {
      webviewOptions: { retainContextWhenHidden: true },
    }),

    vscode.commands.registerCommand('fastcode.openAsCanvas', async (uri) => {
      const target =
        uri || (vscode.window.activeTextEditor && vscode.window.activeTextEditor.document.uri);
      if (!target) return;
      await vscode.commands.executeCommand('vscode.openWith', target, 'fastcode.jsonCanvas');
    }),

    vscode.commands.registerCommand('fastcode.newCanvas', async () => {
      const folders = vscode.workspace.workspaceFolders;
      if (!folders || !folders.length) {
        vscode.window.showWarningMessage('Open a workspace folder first to use the Architecture Canvas.');
        return;
      }
      const root = folders[0].uri.fsPath;
      const existing = await vscode.workspace.findFiles(
        '**/*.canvas',
        '{**/node_modules/**,**/target/**,**/engine/**,**/.git/**}',
        20
      );

      let targetPath = null;
      if (existing.length === 1) {
        targetPath = existing[0].fsPath;
      } else if (existing.length > 1) {
        const items = [
          ...existing.map((u) => ({
            label: `$(layout) ${path.basename(u.fsPath)}`,
            description: path.relative(root, u.fsPath).replace(/\\/g, '/'),
            fsPath: u.fsPath,
          })),
          { label: '$(add) Create New Canvas Board...', description: 'docs/board.canvas', createNew: true },
        ];
        const picked = await vscode.window.showQuickPick(items, {
          placeHolder: 'Open existing Architecture Canvas or create a new board',
        });
        if (!picked) return;
        if (!picked.createNew) {
          targetPath = picked.fsPath;
        }
      }

      if (!targetPath) {
        // Instant zero-typing auto-named board with starter nodes linked to project files
        let idx = 1;
        let candidate = path.join(root, 'docs', 'board.canvas');
        while (fs.existsSync(candidate)) {
          idx += 1;
          candidate = path.join(root, 'docs', `board-${idx}.canvas`);
        }
        targetPath = candidate;
        fs.mkdirSync(path.dirname(targetPath), { recursive: true });
        const nodes = [
          {
            id: 'welcome-card',
            type: 'text',
            text: '# Architecture Whiteboard\n\n- Double-click anywhere to add a Note card\n- Click + File Card to pin code files\n- Click Connect Nodes to link cards\n- Ctrl+S saves JSON Canvas 1.0 (Obsidian compatible)',
            x: 60,
            y: 80,
            width: 340,
            height: 185,
            color: '2',
          },
        ];
        const edges = [];
        for (const marker of ['README.md', 'Cargo.toml', 'package.json']) {
          if (fs.existsSync(path.join(root, marker))) {
            nodes.push({
              id: 'file-entry',
              type: 'file',
              file: marker,
              x: 470,
              y: 110,
              width: 260,
              height: 115,
              color: '5',
            });
            edges.push({
              id: 'e-start',
              fromNode: 'welcome-card',
              fromSide: 'right',
              toNode: 'file-entry',
              toSide: 'left',
              label: 'Entry',
            });
            break;
          }
        }
        fs.writeFileSync(targetPath, JSON.stringify({ nodes, edges }, null, 2) + '\n', 'utf8');
      }

      await vscode.commands.executeCommand('vscode.openWith', vscode.Uri.file(targetPath), 'fastcode.jsonCanvas');
    })
  );
}

module.exports = { registerCanvasEditor, parseCanvasJson };

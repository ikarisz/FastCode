'use strict';

const fs = require('fs');
const path = require('path');
const vscode = require('vscode');
const nativeApi = require('./nativeApi');

function getWorkspaceRoot() {
  const folders = vscode.workspace.workspaceFolders;
  return folders && folders.length ? folders[0].uri.fsPath : null;
}

function toRelUnix(root, fullPath) {
  return path.relative(root, fullPath).replace(/\\/g, '/');
}

function findSymbolLine(filePath, symbol) {
  if (!symbol || !fs.existsSync(filePath)) return 0;
  const lines = fs.readFileSync(filePath, 'utf8').split(/\r?\n/);
  const lower = symbol.trim().toLowerCase();
  const slug = lower.replace(/[^a-z0-9]+/g, '-');
  for (let i = 0; i < lines.length; i++) {
    const l = lines[i];
    const lt = l.trim().toLowerCase();
    // Markdown heading match (# Heading)
    if (lt.startsWith('#')) {
      const heading = lt.replace(/^#+\s*/, '');
      if (heading === lower || heading.replace(/[^a-z0-9]+/g, '-') === slug) {
        return i;
      }
    }
    // Code symbol match (fn, struct, class, def, function, const)
    const symRe = new RegExp(`\\b(fn|struct|enum|trait|class|function|def|const|let|var|type|interface)\\s+${symbol.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`);
    if (symRe.test(l)) {
      return i;
    }
  }
  return 0;
}

function resolveWikiTarget(root, targetRaw, nodes) {
  const clean = targetRaw.split('|')[0].trim();
  const [filePart, symbolPart] = clean.split('#');
  const norm = (filePart || '').trim().replace(/\\/g, '/').replace(/^\.\//, '');
  if (!norm) return null;

  const lower = norm.toLowerCase();
  let match = nodes.find((n) => n.id.toLowerCase() === lower);
  if (!match) {
    match = nodes.find(
      (n) =>
        n.label.toLowerCase() === lower ||
        path.basename(n.id, path.extname(n.id)).toLowerCase() === lower
    );
  }
  if (!match) {
    const abs = path.join(root, norm);
    if (fs.existsSync(abs) && fs.statSync(abs).isFile()) {
      return { fullPath: abs, symbol: symbolPart || '' };
    }
    if (fs.existsSync(abs + '.md')) {
      return { fullPath: abs + '.md', symbol: symbolPart || '' };
    }
    return null;
  }
  return { fullPath: match.path, symbol: symbolPart || '' };
}

class BacklinkItem extends vscode.TreeItem {
  constructor(ref) {
    super(ref.source, vscode.TreeItemCollapsibleState.None);
    this.description = `L${ref.line}`;
    this.tooltip = `${ref.source}:${ref.line}\n${ref.snippet}`;
    this.iconPath = new vscode.ThemeIcon('references', new vscode.ThemeColor('charts.orange'));
    this.command = {
      command: 'fastcode.openFileAtLine',
      title: 'Open Backlink',
      arguments: [ref.source_path, Math.max(0, (ref.line || 1) - 1)],
    };
  }
}

class BacklinksProvider {
  constructor() {
    this._onDidChangeTreeData = new vscode.EventEmitter();
    this.onDidChangeTreeData = this._onDidChangeTreeData.event;
    this.graph = null;
  }

  async refreshGraph() {
    const root = getWorkspaceRoot();
    if (!root || !nativeApi.isAvailable()) {
      this.graph = null;
      this._onDidChangeTreeData.fire();
      return null;
    }
    try {
      this.graph = await nativeApi.getGraph(root);
    } catch {
      this.graph = null;
    }
    this._onDidChangeTreeData.fire();
    return this.graph;
  }

  notifyActiveChanged() {
    this._onDidChangeTreeData.fire();
  }

  getTreeItem(el) {
    return el;
  }

  getChildren() {
    const root = getWorkspaceRoot();
    const editor = vscode.window.activeTextEditor;
    if (!root || !editor) {
      const tip = new vscode.TreeItem('Open a file to inspect Backlinks');
      tip.iconPath = new vscode.ThemeIcon('info');
      return [tip];
    }
    if (!this.graph) {
      const tip = new vscode.TreeItem('Indexing workspace graph...');
      tip.iconPath = new vscode.ThemeIcon('sync');
      return [tip];
    }
    const rel = toRelUnix(root, editor.document.uri.fsPath);
    const refs = (this.graph.backlinks && this.graph.backlinks[rel]) || [];
    if (!refs.length) {
      const none = new vscode.TreeItem(`No backlinks to ${path.basename(rel)}`);
      none.description = 'Use [[filename]] in .md notes';
      none.iconPath = new vscode.ThemeIcon('link');
      return [none];
    }
    return refs.map((r) => new BacklinkItem(r));
  }
}

function buildGraphWebviewHtml(graphData) {
  const safeJson = JSON.stringify(graphData).replace(/</g, '\\u003c');
  return [
    '<!DOCTYPE html>',
    '<html lang="en">',
    '<head>',
    '<meta charset="utf-8" />',
    '<title>FastCode Knowledge Graph</title>',
    '<style>',
    '  * { box-sizing: border-box; margin: 0; padding: 0; }',
    '  html, body { width: 100%; height: 100%; overflow: hidden; background: #121314; color: #E4E4E7; font-family: "Segoe UI", system-ui, sans-serif; }',
    '  .toolbar { position: fixed; top: 12px; left: 12px; right: 12px; z-index: 10; display: flex; align-items: center; gap: 8px; background: rgba(24,25,28,0.92); border: 1px solid #2A2C32; border-radius: 8px; padding: 8px 12px; backdrop-filter: blur(8px); }',
    '  .brand { font-weight: 700; font-size: 13px; color: #F74C00; margin-right: 4px; }',
    '  input[type="text"] { flex: 1; max-width: 280px; background: #141518; color: #FFF; border: 1px solid #33363E; border-radius: 5px; padding: 5px 9px; font-size: 12px; outline: none; }',
    '  input:focus { border-color: #F74C00; }',
    '  button { background: #23252A; color: #E4E4E7; border: 1px solid #33363E; border-radius: 5px; padding: 5px 10px; font-size: 12px; cursor: pointer; }',
    '  button:hover, button.active { border-color: #F74C00; color: #FFF; }',
    '  button.active { background: rgba(247,76,0,0.22); }',
    '  .stats { margin-left: auto; font-size: 11.5px; color: #A1A1AA; }',
    '  .legend { position: fixed; bottom: 12px; left: 12px; z-index: 10; display: flex; gap: 12px; background: rgba(24,25,28,0.88); border: 1px solid #2A2C32; border-radius: 6px; padding: 6px 10px; font-size: 11px; color: #A1A1AA; }',
    '  .lg { display: inline-flex; align-items: center; gap: 5px; }',
    '  .dot { width: 9px; height: 9px; border-radius: 50%; display: inline-block; }',
    '  #tip { position: fixed; pointer-events: none; display: none; z-index: 20; background: #1B1D21; border: 1px solid #F74C00; border-radius: 6px; padding: 6px 10px; font-size: 11.5px; color: #F4F4F5; box-shadow: 0 8px 24px rgba(0,0,0,0.45); }',
    '  #inspector { position: fixed; bottom: 12px; right: 12px; z-index: 15; display: none; align-items: center; gap: 10px; background: rgba(24,25,28,0.95); border: 1px solid #F74C00; border-radius: 8px; padding: 8px 12px; font-size: 12px; }',
    '  #inspector button { background: #E04400; border-color: #F74C00; color: #FFF; font-weight: 600; }',
    '  canvas { display: block; width: 100%; height: 100%; cursor: grab; }',
    '  canvas:active { cursor: grabbing; }',
    '</style>',
    '</head>',
    '<body>',
    '  <div class="toolbar">',
    '    <span class="brand">FastCode Graph</span>',
    '    <input id="search" type="text" placeholder="Filter nodes by filename or path..." />',
    '    <button class="filter active" data-mode="all">All</button>',
    '    <button class="filter" data-mode="notes">Notes &amp; Canvas</button>',
    '    <button class="filter" data-mode="code">Code</button>',
    '    <button id="btnZoomOut" title="Zoom Out">-</button>',
    '    <button id="btnZoomIn" title="Zoom In">+</button>',
    '    <button id="btnReset">Fit</button>',
    '    <button id="btnRefresh">Rescan</button>',
    '    <span id="stats" class="stats"></span>',
    '  </div>',
    '  <div class="legend">',
    '    <span class="lg"><span class="dot" style="background:#F74C00"></span>Markdown Note</span>',
    '    <span class="lg"><span class="dot" style="background:#F59E0B"></span>Canvas</span>',
    '    <span class="lg"><span class="dot" style="background:#FB923C"></span>Rust</span>',
    '    <span class="lg"><span class="dot" style="background:#38BDF8"></span>JS/TS</span>',
    '    <span class="lg"><span class="dot" style="background:#4ADE80"></span>Python</span>',
    '    <span class="lg">Click: Focus &amp; Inspect · Double-click: Open</span>',
    '  </div>',
    '  <div id="tip"></div>',
    '  <div id="inspector"><span id="inspText"></span><button id="btnInspOpen">Open File</button><button id="btnInspClear" style="background:#23252A;border-color:#353841;font-weight:400;">Close</button></div>',
    '  <canvas id="cv"></canvas>',
    '<script>',
    '  const vscode = acquireVsCodeApi();',
    '  let GRAPH = ' + safeJson + ';',
    '  const cv = document.getElementById("cv");',
    '  const ctx = cv.getContext("2d");',
    '  const tipEl = document.getElementById("tip");',
    '  const statsEl = document.getElementById("stats");',
    '  const searchEl = document.getElementById("search");',
    '',
    '  let width = window.innerWidth, height = window.innerHeight;',
    '  let cam = { x: 0, y: 0, zoom: 1 };',
    '  let filterMode = "all";',
    '  let query = "";',
    '  let simNodes = [], simEdges = [], nodeById = new Map();',
    '  let dragging = null, panning = false, panStart = { x: 0, y: 0 }, hovered = null, selected = null;',
    '  const inspEl = document.getElementById("inspector");',
    '  const inspTextEl = document.getElementById("inspText");',
    '  document.getElementById("btnInspOpen").onclick = () => { if (selected) vscode.postMessage({ type: "open", path: selected.path }); };',
    '  document.getElementById("btnInspClear").onclick = () => { selected = null; inspEl.style.display = "none"; };',
    '',
    '  function colorFor(kind) {',
    '    if (kind === "note") return "#F74C00";',
    '    if (kind === "canvas") return "#F59E0B";',
    '    if (kind === "rust") return "#FB923C";',
    '    if (kind === "js") return "#38BDF8";',
    '    if (kind === "python") return "#4ADE80";',
    '    if (kind === "go") return "#2DD4BF";',
    '    return "#94A3B8";',
    '  }',
    '',
    '  function resize() {',
    '    const dpr = window.devicePixelRatio || 1;',
    '    width = window.innerWidth; height = window.innerHeight;',
    '    cv.width = width * dpr; cv.height = height * dpr;',
    '    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);',
    '  }',
    '  window.addEventListener("resize", resize);',
    '  resize();',
    '',
    '  function rebuildSim() {',
    '    const rawNodes = (GRAPH.nodes || []).filter((n) => {',
    '      if (filterMode === "notes") return n.kind === "note" || n.kind === "canvas";',
    '      if (filterMode === "code") return n.kind !== "note" && n.kind !== "canvas";',
    '      return true;',
    '    });',
    '    const allowed = new Set(rawNodes.map((n) => n.id));',
    '    simNodes = rawNodes.map((n, i) => {',
    '      const angle = (i / Math.max(1, rawNodes.length)) * Math.PI * 2;',
    '      const r = 120 + (i % 7) * 38;',
    '      return { ...n, x: Math.cos(angle) * r, y: Math.sin(angle) * r, vx: 0, vy: 0, rad: Math.min(18, 6 + Math.sqrt((n.inbound + n.outbound) * 2.5)) };',
    '    });',
    '    nodeById = new Map(simNodes.map((n) => [n.id, n]));',
    '    simEdges = (GRAPH.edges || []).filter((e) => allowed.has(e.source) && allowed.has(e.target));',
    '    statsEl.textContent = simNodes.length + " nodes · " + simEdges.length + " links · Rust scan " + (GRAPH.scan_ms || 0) + " ms";',
    '    cam = { x: width / 2, y: height / 2, zoom: 1 };',
    '  }',
    '',
    '  function stepPhysics() {',
    '    const N = simNodes.length;',
    '    for (let i = 0; i < N; i++) {',
    '      const a = simNodes[i];',
    '      a.vx += -a.x * 0.0018;',
    '      a.vy += -a.y * 0.0018;',
    '      for (let j = i + 1; j < N; j++) {',
    '        const b = simNodes[j];',
    '        let dx = a.x - b.x, dy = a.y - b.y;',
    '        let d2 = dx * dx + dy * dy + 1;',
    '        let f = 1450 / d2;',
    '        let dist = Math.sqrt(d2);',
    '        let fx = (dx / dist) * f, fy = (dy / dist) * f;',
    '        a.vx += fx; a.vy += fy; b.vx -= fx; b.vy -= fy;',
    '      }',
    '    }',
    '    for (const e of simEdges) {',
    '      const a = nodeById.get(e.source), b = nodeById.get(e.target);',
    '      if (!a || !b) continue;',
    '      const dx = b.x - a.x, dy = b.y - a.y;',
    '      const dist = Math.sqrt(dx * dx + dy * dy) || 1;',
    '      const f = (dist - 105) * 0.015;',
    '      const fx = (dx / dist) * f, fy = (dy / dist) * f;',
    '      a.vx += fx; a.vy += fy; b.vx -= fx; b.vy -= fy;',
    '    }',
    '    for (const n of simNodes) {',
    '      if (dragging === n) continue;',
    '      n.vx *= 0.84; n.vy *= 0.84;',
    '      n.x += n.vx; n.y += n.vy;',
    '    }',
    '  }',
    '',
    '  function worldToScreen(wx, wy) { return { x: wx * cam.zoom + cam.x, y: wy * cam.zoom + cam.y }; }',
    '  function screenToWorld(sx, sy) { return { x: (sx - cam.x) / cam.zoom, y: (sy - cam.y) / cam.zoom }; }',
    '',
    '  function draw() {',
    '    stepPhysics();',
    '    ctx.clearRect(0, 0, width, height);',
    '    const q = query.trim().toLowerCase();',
    '',
    '    ctx.save();',
    '    ctx.translate(cam.x, cam.y);',
    '    ctx.scale(cam.zoom, cam.zoom);',
    '',
    '    const focusNode = hovered || selected;',
    '    const neighbors = new Set();',
    '    if (focusNode) {',
    '      neighbors.add(focusNode.id);',
    '      for (const e of simEdges) {',
    '        if (e.source === focusNode.id) neighbors.add(e.target);',
    '        if (e.target === focusNode.id) neighbors.add(e.source);',
    '      }',
    '    }',
    '',
    '    for (const e of simEdges) {',
    '      const a = nodeById.get(e.source), b = nodeById.get(e.target);',
    '      if (!a || !b) continue;',
    '      const hot = focusNode && (focusNode.id === a.id || focusNode.id === b.id);',
    '      ctx.strokeStyle = hot ? "#F74C00" : (focusNode ? "rgba(148,163,184,0.08)" : (e.kind === "wiki" ? "rgba(247,76,0,0.45)" : "rgba(148,163,184,0.28)"));',
    '      ctx.lineWidth = hot ? 2 / cam.zoom : 1.1 / cam.zoom;',
    '      ctx.beginPath(); ctx.moveTo(a.x, a.y); ctx.lineTo(b.x, b.y); ctx.stroke();',
    '    }',
    '',
    '    for (const n of simNodes) {',
    '      const match = !q || n.id.toLowerCase().includes(q) || n.label.toLowerCase().includes(q);',
    '      const isFocus = focusNode && focusNode.id === n.id;',
    '      const isNear = !focusNode || neighbors.has(n.id);',
    '      ctx.globalAlpha = match ? (isNear ? 1 : 0.2) : 0.14;',
    '      ctx.beginPath();',
    '      ctx.arc(n.x, n.y, n.rad, 0, Math.PI * 2);',
    '      ctx.fillStyle = colorFor(n.kind);',
    '      ctx.fill();',
    '      if (isFocus) {',
    '        ctx.strokeStyle = "#FFFFFF";',
    '        ctx.lineWidth = 2.2 / cam.zoom;',
    '        ctx.stroke();',
    '      }',
    '      if (cam.zoom > 0.6 || isFocus || (focusNode && isNear) || (q && match) || n.inbound + n.outbound >= 2) {',
    '        ctx.font = (isFocus ? "600 " : "") + (11 / cam.zoom) + "px Segoe UI, sans-serif";',
    '        ctx.fillStyle = isFocus ? "#FFFFFF" : "#D4D4D8";',
    '        ctx.fillText(n.label, n.x + n.rad + 4 / cam.zoom, n.y + 4 / cam.zoom);',
    '      }',
    '    }',
    '    ctx.globalAlpha = 1;',
    '    ctx.restore();',
    '    requestAnimationFrame(draw);',
    '  }',
    '',
    '  function pickNode(sx, sy) {',
    '    const w = screenToWorld(sx, sy);',
    '    for (let i = simNodes.length - 1; i >= 0; i--) {',
    '      const n = simNodes[i];',
    '      const dx = w.x - n.x, dy = w.y - n.y;',
    '      if (dx * dx + dy * dy <= (n.rad + 5) * (n.rad + 5)) return n;',
    '    }',
    '    return null;',
    '  }',
    '',
    '  cv.addEventListener("mousedown", (e) => {',
    '    const hit = pickNode(e.clientX, e.clientY);',
    '    if (hit) {',
    '      dragging = hit; selected = hit;',
    '      inspEl.style.display = "flex";',
    '      inspTextEl.textContent = hit.id + " (" + hit.kind + " · In " + hit.inbound + " / Out " + hit.outbound + ")";',
    '    } else { selected = null; inspEl.style.display = "none"; panning = true; panStart = { x: e.clientX - cam.x, y: e.clientY - cam.y }; }',
    '  });',
    '  window.addEventListener("mousemove", (e) => {',
    '    if (dragging) {',
    '      const w = screenToWorld(e.clientX, e.clientY);',
    '      dragging.x = w.x; dragging.y = w.y; dragging.vx = 0; dragging.vy = 0;',
    '      return;',
    '    }',
    '    if (panning) { cam.x = e.clientX - panStart.x; cam.y = e.clientY - panStart.y; return; }',
    '    const hit = pickNode(e.clientX, e.clientY);',
    '    hovered = hit;',
    '    if (hit) {',
    '      tipEl.style.display = "block";',
    '      tipEl.style.left = (e.clientX + 14) + "px";',
    '      tipEl.style.top = (e.clientY + 14) + "px";',
    '      tipEl.innerHTML = "<strong>" + hit.id + "</strong><br/>Type: " + hit.kind + " · In: " + hit.inbound + " · Out: " + hit.outbound;',
    '    } else {',
    '      tipEl.style.display = "none";',
    '    }',
    '  });',
    '  window.addEventListener("mouseup", () => { dragging = null; panning = false; });',
    '  cv.addEventListener("dblclick", (e) => {',
    '    const hit = pickNode(e.clientX, e.clientY);',
    '    if (hit) vscode.postMessage({ type: "open", path: hit.path });',
    '  });',
    '  cv.addEventListener("wheel", (e) => {',
    '    e.preventDefault();',
    '    const factor = e.deltaY < 0 ? 1.12 : 0.89;',
    '    const next = Math.max(0.25, Math.min(3.5, cam.zoom * factor));',
    '    const wx = (e.clientX - cam.x) / cam.zoom;',
    '    const wy = (e.clientY - cam.y) / cam.zoom;',
    '    cam.zoom = next;',
    '    cam.x = e.clientX - wx * cam.zoom;',
    '    cam.y = e.clientY - wy * cam.zoom;',
    '  }, { passive: false });',
    '',
    '  searchEl.addEventListener("input", () => { query = searchEl.value; });',
    '  document.querySelectorAll("button.filter").forEach((btn) => {',
    '    btn.onclick = () => {',
    '      document.querySelectorAll("button.filter").forEach((b) => b.classList.remove("active"));',
    '      btn.classList.add("active");',
    '      filterMode = btn.dataset.mode;',
    '      rebuildSim();',
    '    };',
    '  });',
    '  document.getElementById("btnZoomIn").onclick = () => { cam.zoom = Math.min(3.5, cam.zoom * 1.2); };',
    '  document.getElementById("btnZoomOut").onclick = () => { cam.zoom = Math.max(0.25, cam.zoom * 0.83); };',
    '  document.getElementById("btnReset").onclick = () => { cam = { x: width / 2, y: height / 2, zoom: 1 }; };',
    '  document.getElementById("btnRefresh").onclick = () => vscode.postMessage({ type: "refresh" });',
    '  window.addEventListener("message", (ev) => {',
    '    if (ev.data && ev.data.type === "graph") { GRAPH = ev.data.graph; rebuildSim(); }',
    '  });',
    '',
    '  rebuildSim();',
    '  requestAnimationFrame(draw);',
    '</script>',
    '</body>',
    '</html>',
  ].join('\n');
}

function registerKnowledgeGraph(context) {
  const backlinksProvider = new BacklinksProvider();
  const backlinksView = vscode.window.createTreeView('fastcode.backlinks', {
    treeDataProvider: backlinksProvider,
  });

  backlinksProvider.refreshGraph();

  // Markdown [[wiki-link]] autocomplete (notes + source files)
  const completionProvider = vscode.languages.registerCompletionItemProvider(
    { language: 'markdown' },
    {
      async provideCompletionItems(document, position) {
        const linePrefix = document.lineAt(position).text.slice(0, position.character);
        const match = linePrefix.match(/\[\[([^\]]*)$/);
        if (!match) return undefined;
        if (!backlinksProvider.graph) await backlinksProvider.refreshGraph();
        const nodes = (backlinksProvider.graph && backlinksProvider.graph.nodes) || [];
        return nodes.map((n) => {
          const item = new vscode.CompletionItem(
            n.id,
            n.kind === 'note' ? vscode.CompletionItemKind.File : vscode.CompletionItemKind.Module
          );
          item.detail = `${n.kind} · ${n.label}`;
          item.insertText = n.id + ']]';
          return item;
        });
      },
    },
    '['
  );

  // Markdown [[wiki-link]] Ctrl+Click DocumentLinks + F12 Definition
  const linkProvider = vscode.languages.registerDocumentLinkProvider(
    { language: 'markdown' },
    {
      async provideDocumentLinks(document) {
        const root = getWorkspaceRoot();
        if (!root) return [];
        if (!backlinksProvider.graph) await backlinksProvider.refreshGraph();
        const nodes = (backlinksProvider.graph && backlinksProvider.graph.nodes) || [];
        const links = [];
        const text = document.getText();
        const re = /\[\[([^\]]+)\]\]/g;
        let m;
        while ((m = re.exec(text)) !== null) {
          const resolved = resolveWikiTarget(root, m[1], nodes);
          if (!resolved) continue;
          const start = document.positionAt(m.index + 2);
          const end = document.positionAt(m.index + 2 + m[1].length);
          const line = findSymbolLine(resolved.fullPath, resolved.symbol);
          const uri = vscode.Uri.file(resolved.fullPath).with({
            fragment: line > 0 ? `L${line + 1}` : '',
          });
          const dl = new vscode.DocumentLink(new vscode.Range(start, end), uri);
          dl.tooltip = `Open ${path.basename(resolved.fullPath)}${resolved.symbol ? '#' + resolved.symbol : ''}`;
          links.push(dl);
        }
        return links;
      },
    }
  );

  const defProvider = vscode.languages.registerDefinitionProvider(
    { language: 'markdown' },
    {
      async provideDefinition(document, position) {
        const root = getWorkspaceRoot();
        if (!root) return null;
        const lineText = document.lineAt(position.line).text;
        const re = /\[\[([^\]]+)\]\]/g;
        let m;
        while ((m = re.exec(lineText)) !== null) {
          if (position.character >= m.index && position.character <= m.index + m[0].length) {
            if (!backlinksProvider.graph) await backlinksProvider.refreshGraph();
            const nodes = (backlinksProvider.graph && backlinksProvider.graph.nodes) || [];
            const resolved = resolveWikiTarget(root, m[1], nodes);
            if (!resolved) return null;
            const line = findSymbolLine(resolved.fullPath, resolved.symbol);
            return new vscode.Location(vscode.Uri.file(resolved.fullPath), new vscode.Position(line, 0));
          }
        }
        return null;
      },
    }
  );

  context.subscriptions.push(
    backlinksView,
    completionProvider,
    linkProvider,
    defProvider,

    vscode.window.onDidChangeActiveTextEditor(() => backlinksProvider.notifyActiveChanged()),
    vscode.workspace.onDidSaveTextDocument(() => backlinksProvider.refreshGraph()),

    vscode.commands.registerCommand('fastcode.refreshGraph', () => backlinksProvider.refreshGraph()),

    vscode.commands.registerCommand('fastcode.openFileAtLine', async (filePath, lineIdx) => {
      if (!filePath || !fs.existsSync(filePath)) return;
      const doc = await vscode.workspace.openTextDocument(vscode.Uri.file(filePath));
      const ed = await vscode.window.showTextDocument(doc, { preview: false });
      const pos = new vscode.Position(Math.max(0, lineIdx || 0), 0);
      ed.selection = new vscode.Selection(pos, pos);
      ed.revealRange(new vscode.Range(pos, pos), vscode.TextEditorRevealType.InCenter);
    }),

    vscode.commands.registerCommand('fastcode.openKnowledgeGraph', async () => {
      const root = getWorkspaceRoot();
      if (!root) {
        vscode.window.showWarningMessage('Open a workspace folder to view the Knowledge Graph.');
        return;
      }
      const graphData = await backlinksProvider.refreshGraph();
      if (!graphData) {
        vscode.window.showErrorMessage('FastCode Native Graph API is unavailable.');
        return;
      }

      const panel = vscode.window.createWebviewPanel(
        'fastcode.knowledgeGraph',
        `Knowledge Graph — ${path.basename(root)}`,
        vscode.ViewColumn.Active,
        { enableScripts: true, retainContextWhenHidden: true }
      );
      panel.webview.html = buildGraphWebviewHtml(graphData);
      panel.webview.onDidReceiveMessage(async (msg) => {
        if (msg.type === 'open' && msg.path) {
          await vscode.commands.executeCommand('fastcode.openFileAtLine', msg.path, 0);
        } else if (msg.type === 'refresh') {
          const fresh = await backlinksProvider.refreshGraph();
          if (fresh) panel.webview.postMessage({ type: 'graph', graph: fresh });
        }
      });
    })
  );
}

module.exports = { registerKnowledgeGraph, resolveWikiTarget, findSymbolLine };

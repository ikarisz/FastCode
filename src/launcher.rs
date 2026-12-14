/// Native floating borderless Quick Project Switcher HTML rendered inside WebView2
/// triggered anywhere on Windows via `Alt+Shift+Space`.
/// Communicates directly with the Rust shell via `window.ipc.postMessage`.
pub fn launcher_html(initial_projects_json: &str) -> String {
    let svg = include_str!("../assets/fastcode.svg");
    format!(
        r##"<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8" />
<title>FastCode Quick Switcher</title>
<style>
  * {{ box-sizing: border-box; margin: 0; padding: 0; }}
  html, body {{
    width: 100%;
    height: 100%;
    background: #141517;
    color: #E4E4E7;
    font-family: "Segoe UI", system-ui, -apple-system, sans-serif;
    overflow: hidden;
    user-select: none;
    border: 1px solid #F74C00;
  }}
  .shell {{
    display: flex;
    flex-direction: column;
    height: 100%;
  }}
  .header {{
    display: flex;
    align-items: center;
    gap: 10px;
    padding: 12px 14px;
    border-bottom: 1px solid #26282C;
    background: #191A1D;
  }}
  .logo {{
    width: 22px;
    height: 22px;
    flex-shrink: 0;
  }}
  .logo svg {{ width: 100%; height: 100%; display: block; }}
  #query {{
    flex: 1;
    background: transparent;
    border: none;
    outline: none;
    color: #FFFFFF;
    font-size: 15px;
    font-weight: 500;
  }}
  #query::placeholder {{ color: #71717A; }}
  .kbd {{
    font-size: 11px;
    color: #A1A1AA;
    background: #27272A;
    border: 1px solid #3F3F46;
    border-radius: 4px;
    padding: 2px 6px;
  }}
  .list {{
    flex: 1;
    overflow-y: auto;
    padding: 6px;
  }}
  .list::-webkit-scrollbar {{ width: 6px; }}
  .list::-webkit-scrollbar-thumb {{ background: #33363C; border-radius: 3px; }}
  .item {{
    display: flex;
    align-items: center;
    justify-content: space-between;
    padding: 9px 12px;
    border-radius: 6px;
    cursor: pointer;
    border: 1px solid transparent;
    gap: 12px;
  }}
  .item:hover {{ background: #1E2024; }}
  .item.active {{
    background: rgba(247, 76, 0, 0.16);
    border-color: rgba(247, 76, 0, 0.55);
  }}
  .item-left {{
    min-width: 0;
    display: flex;
    flex-direction: column;
    gap: 2px;
  }}
  .item-name {{
    font-size: 13.5px;
    font-weight: 600;
    color: #F4F4F5;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }}
  .item-path {{
    font-size: 11.5px;
    color: #8C8C96;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
  }}
  .badges {{
    display: flex;
    align-items: center;
    gap: 6px;
    flex-shrink: 0;
  }}
  .badge {{
    font-size: 11px;
    font-weight: 600;
    padding: 2px 7px;
    border-radius: 4px;
    background: #26282D;
    color: #D4D4D8;
  }}
  .badge.kind-Rust {{ background: rgba(247, 76, 0, 0.22); color: #FF824D; }}
  .badge.kind-Node {{ background: rgba(46, 160, 67, 0.2); color: #7EE787; }}
  .badge.kind-Python {{ background: rgba(234, 179, 8, 0.2); color: #FDE047; }}
  .badge.branch {{ background: #202226; color: #A1A1AA; font-weight: 500; }}
  .empty {{
    padding: 36px 16px;
    text-align: center;
    color: #71717A;
    font-size: 13px;
  }}
  .footer {{
    display: flex;
    align-items: center;
    justify-content: space-between;
    padding: 7px 14px;
    border-top: 1px solid #26282C;
    background: #18191C;
    font-size: 11px;
    color: #8C8C96;
  }}
  .footer strong {{ color: #F74C00; }}
</style>
</head>
<body>
<div class="shell">
  <div class="header">
    <div class="logo">{svg}</div>
    <input id="query" type="text" placeholder="Jump to project, git repo, or stack (Rust, Node, Python)..." autofocus />
    <span class="kbd">ESC</span>
  </div>
  <div id="list" class="list"></div>
  <div class="footer">
    <span><strong>FastCode</strong> Quick Switcher · <span id="count">0</span> projects</span>
    <span>Enter Open · Up/Down Navigate · Esc Close</span>
  </div>
</div>
<script>
  const ALL = {initial_projects_json};
  let filtered = ALL;
  let active = 0;

  const qEl = document.getElementById('query');
  const listEl = document.getElementById('list');
  const countEl = document.getElementById('count');

  function kindClass(k) {{
    if (k === 'Rust') return 'kind-Rust';
    if (k.startsWith('Node')) return 'kind-Node';
    if (k === 'Python') return 'kind-Python';
    return '';
  }}

  function esc(s) {{
    return String(s).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;');
  }}

  function fuzzyMatch(q, item) {{
    const hay = (item.name + ' ' + item.kind + ' ' + item.path).toLowerCase();
    if (hay.includes(q)) return true;
    let qi = 0;
    const n = item.name.toLowerCase();
    for (let i = 0; i < n.length && qi < q.length; i++) {{
      if (n[i] === q[qi]) qi++;
    }}
    return qi === q.length;
  }}

  function render() {{
    countEl.textContent = filtered.length;
    if (!filtered.length) {{
      listEl.innerHTML = '<div class="empty">No matching projects found</div>';
      return;
    }}
    if (active >= filtered.length) active = 0;
    listEl.innerHTML = filtered.slice(0, 40).map((p, idx) => `
      <div class="item ${{idx === active ? 'active' : ''}}" data-idx="${{idx}}">
        <div class="item-left">
          <div class="item-name">${{esc(p.name)}}</div>
          <div class="item-path">${{esc(p.path)}}</div>
        </div>
        <div class="badges">
          ${{p.branch ? `<span class="badge branch">${{esc(p.branch)}}</span>` : ''}}
          <span class="badge ${{kindClass(p.kind)}}">${{esc(p.kind)}}</span>
        </div>
      </div>
    `).join('');
    const cur = listEl.querySelector('.item.active');
    if (cur) cur.scrollIntoView({{ block: 'nearest' }});
  }}

  function openSelected() {{
    const item = filtered[active];
    if (!item) return;
    window.ipc.postMessage(JSON.stringify({{ type: 'open', path: item.path }}));
  }}

  qEl.addEventListener('input', () => {{
    const q = qEl.value.trim().toLowerCase();
    filtered = q ? ALL.filter(p => fuzzyMatch(q, p)) : ALL;
    active = 0;
    render();
  }});

  listEl.addEventListener('click', (e) => {{
    const row = e.target.closest('.item');
    if (!row) return;
    active = Number(row.dataset.idx);
    openSelected();
  }});

  window.addEventListener('keydown', (e) => {{
    if (e.key === 'Escape') {{
      e.preventDefault();
      window.ipc.postMessage(JSON.stringify({{ type: 'close' }}));
    }} else if (e.key === 'ArrowDown') {{
      e.preventDefault();
      if (filtered.length) {{ active = (active + 1) % Math.min(filtered.length, 40); render(); }}
    }} else if (e.key === 'ArrowUp') {{
      e.preventDefault();
      if (filtered.length) {{ active = (active - 1 + Math.min(filtered.length, 40)) % Math.min(filtered.length, 40); render(); }}
    }} else if (e.key === 'Enter') {{
      e.preventDefault();
      openSelected();
    }}
  }});

  render();
  qEl.focus();
</script>
</body>
</html>"##
    )
}

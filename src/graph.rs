use serde::Serialize;
use std::collections::{HashMap, HashSet};
use std::path::{Path, PathBuf};
use std::time::Instant;

#[derive(Debug, Clone, Serialize)]
pub struct GraphNode {
    pub id: String,
    pub label: String,
    pub path: String,
    pub kind: String,
    pub ext: String,
    pub inbound: usize,
    pub outbound: usize,
}

#[derive(Debug, Clone, Serialize)]
pub struct GraphEdge {
    pub source: String,
    pub target: String,
    pub kind: String,
    pub line: usize,
}

#[derive(Debug, Clone, Serialize)]
pub struct BacklinkRef {
    pub source: String,
    pub source_path: String,
    pub line: usize,
    pub snippet: String,
}

#[derive(Debug, Clone, Serialize)]
pub struct WorkspaceGraph {
    pub root: String,
    pub scan_ms: u128,
    pub nodes: Vec<GraphNode>,
    pub edges: Vec<GraphEdge>,
    pub backlinks: HashMap<String, Vec<BacklinkRef>>,
}

const SKIP_DIRS: &[&str] = &[
    ".git",
    "node_modules",
    "target",
    "dist",
    "build",
    "out",
    "engine",
    "downloads",
    ".venv",
    "venv",
    "__pycache__",
    ".next",
    ".nuxt",
    ".cache",
    ".obsidian",
];

fn classify_ext(ext: &str) -> Option<&'static str> {
    match ext {
        "md" | "mdx" => Some("note"),
        "canvas" => Some("canvas"),
        "rs" => Some("rust"),
        "ts" | "tsx" | "js" | "jsx" | "mjs" | "cjs" => Some("js"),
        "py" => Some("python"),
        "go" => Some("go"),
        "json" | "toml" | "yaml" | "yml" => Some("config"),
        _ => None,
    }
}

fn collect_files(root: &Path, dir: &Path, depth: usize, out: &mut Vec<PathBuf>, limit: usize) {
    if depth > 6 || out.len() >= limit {
        return;
    }
    let Ok(entries) = std::fs::read_dir(dir) else {
        return;
    };
    for entry in entries.flatten() {
        if out.len() >= limit {
            break;
        }
        let Ok(ft) = entry.file_type() else {
            continue;
        };
        if ft.is_symlink() {
            continue;
        }
        let name = entry.file_name();
        let name_s = name.to_string_lossy();
        if ft.is_dir() {
            if name_s.starts_with('.') || SKIP_DIRS.iter().any(|s| s.eq_ignore_ascii_case(&name_s))
            {
                continue;
            }
            collect_files(root, &entry.path(), depth + 1, out, limit);
        } else if ft.is_file() {
            let ext = entry
                .path()
                .extension()
                .and_then(|s| s.to_str())
                .map(|s| s.to_ascii_lowercase())
                .unwrap_or_default();
            if classify_ext(&ext).is_some() {
                out.push(entry.path());
            }
        }
    }
}

fn rel_unix(root: &Path, full: &Path) -> String {
    full.strip_prefix(root)
        .unwrap_or(full)
        .to_string_lossy()
        .replace('\\', "/")
}

/// Extract `[[target]]`, `[[target|alias]]`, `[[target#symbol]]`, and `[label](rel.md)` links.
fn extract_markdown_targets(content: &str) -> Vec<(String, usize, String)> {
    let mut results = Vec::new();
    for (idx, line) in content.lines().enumerate() {
        let line_no = idx + 1;
        let bytes = line.as_bytes();
        let mut i = 0;
        while i + 3 < bytes.len() {
            if bytes[i] == b'[' && bytes[i + 1] == b'[' {
                if let Some(end_rel) = line[i + 2..].find("]]") {
                    let raw = line[i + 2..i + 2 + end_rel].trim();
                    if !raw.is_empty() {
                        let without_alias = raw.split('|').next().unwrap_or(raw).trim();
                        let without_anchor =
                            without_alias.split('#').next().unwrap_or(without_alias).trim();
                        if !without_anchor.is_empty() {
                            results.push((
                                without_anchor.to_string(),
                                line_no,
                                line.trim().chars().take(120).collect(),
                            ));
                        }
                    }
                    i = i + 2 + end_rel + 2;
                    continue;
                }
            }
            i += 1;
        }

        // Also capture standard relative markdown links: [text](path/to/file.md)
        let mut rest = line;
        while let Some(open) = rest.find("](") {
            let after = &rest[open + 2..];
            if let Some(close) = after.find(')') {
                let raw_link = after[..close].trim();
                let clean = raw_link.split('#').next().unwrap_or(raw_link).trim();
                if !clean.is_empty()
                    && !clean.starts_with("http://")
                    && !clean.starts_with("https://")
                    && !clean.starts_with("mailto:")
                    && !clean.starts_with('#')
                {
                    results.push((
                        clean.to_string(),
                        line_no,
                        line.trim().chars().take(120).collect(),
                    ));
                }
                rest = &after[close + 1..];
            } else {
                break;
            }
        }
    }
    results
}

/// Extract lightweight static code imports for Rust, JS/TS, Python, and JSON Canvas file nodes.
fn extract_code_imports(ext: &str, content: &str) -> Vec<(String, usize, String)> {
    let mut out = Vec::new();
    if ext == "canvas" {
        if let Ok(val) = serde_json::from_str::<serde_json::Value>(content) {
            if let Some(nodes) = val.get("nodes").and_then(|v| v.as_array()) {
                for n in nodes {
                    if let Some(f) = n.get("file").and_then(|v| v.as_str()) {
                        out.push((f.to_string(), 1, format!("canvas file card: {f}")));
                    }
                }
            }
        }
        return out;
    }

    for (idx, line) in content.lines().enumerate() {
        let line_no = idx + 1;
        let trimmed = line.trim();
        let snippet: String = trimmed.chars().take(120).collect();

        match ext {
            "rs" => {
                if let Some(rest) = trimmed
                    .strip_prefix("mod ")
                    .or_else(|| trimmed.strip_prefix("pub mod "))
                {
                    let name = rest.trim_end_matches(';').trim();
                    if !name.is_empty() && !name.contains(' ') && !name.contains('{') {
                        out.push((format!("{name}.rs"), line_no, snippet.clone()));
                    }
                }
                if let Some(rest) = trimmed
                    .strip_prefix("use crate::")
                    .or_else(|| trimmed.strip_prefix("pub use crate::"))
                {
                    let seg = rest.split("::").next().unwrap_or("").trim();
                    if !seg.is_empty() && seg.chars().all(|c| c.is_ascii_alphanumeric() || c == '_')
                    {
                        out.push((format!("{seg}.rs"), line_no, snippet));
                    }
                }
            }
            "js" | "jsx" | "ts" | "tsx" | "mjs" | "cjs" => {
                for marker in ["require('", "require(\"", "from '", "from \""] {
                    if let Some(pos) = trimmed.find(marker) {
                        let quote = marker.as_bytes()[marker.len() - 1] as char;
                        let after = &trimmed[pos + marker.len()..];
                        if let Some(end) = after.find(quote) {
                            let spec = &after[..end];
                            if spec.starts_with('.') {
                                out.push((spec.to_string(), line_no, snippet.clone()));
                            }
                        }
                    }
                }
            }
            "py" => {
                if let Some(rest) = trimmed.strip_prefix("from ") {
                    if let Some((mod_part, _)) = rest.split_once(" import ") {
                        let clean = mod_part.trim().trim_start_matches('.');
                        if !clean.is_empty() {
                            let path_guess = clean.replace('.', "/") + ".py";
                            out.push((path_guess, line_no, snippet));
                        }
                    }
                }
            }
            _ => {}
        }
    }
    out
}

fn resolve_target(
    raw: &str,
    source_rel: &str,
    all_rels: &HashSet<String>,
    by_stem: &HashMap<String, Vec<String>>,
    by_basename: &HashMap<String, Vec<String>>,
) -> Option<String> {
    let norm = raw.replace('\\', "/").trim_start_matches("./").to_string();
    if all_rels.contains(&norm) {
        return Some(norm);
    }

    // Relative to source file directory
    if let Some(parent) = Path::new(source_rel).parent() {
        let joined = normalize_rel_path(&parent.join(&norm));
        if all_rels.contains(&joined) {
            return Some(joined);
        }
        for ext in [".md", ".js", ".ts", ".tsx", ".jsx", ".rs", ".py", ".canvas"] {
            let candidate = format!("{joined}{ext}");
            if all_rels.contains(&candidate) {
                return Some(candidate);
            }
        }
    }

    // Exact basename or stem lookup (Obsidian [[Note Name]] style)
    let lower_norm = norm.to_ascii_lowercase();
    if let Some(matches) = by_basename.get(&lower_norm) {
        if let Some(first) = matches.first() {
            return Some(first.clone());
        }
    }
    let stem_key = Path::new(&norm)
        .file_stem()
        .and_then(|s| s.to_str())
        .unwrap_or(&norm)
        .to_ascii_lowercase();
    if let Some(matches) = by_stem.get(&stem_key) {
        // Prefer markdown note on ambiguous stem match, else first file
        if let Some(note) = matches.iter().find(|m| m.ends_with(".md")) {
            return Some(note.clone());
        }
        if let Some(first) = matches.first() {
            return Some(first.clone());
        }
    }

    None
}

fn normalize_rel_path(path: &Path) -> String {
    let mut parts: Vec<String> = Vec::new();
    for comp in path.components() {
        match comp {
            std::path::Component::Normal(os) => parts.push(os.to_string_lossy().into_owned()),
            std::path::Component::ParentDir => {
                parts.pop();
            }
            _ => {}
        }
    }
    parts.join("/")
}

/// Build a full workspace knowledge + dependency graph in Rust (<15 ms on typical repos).
pub fn build_workspace_graph(root: &Path) -> WorkspaceGraph {
    let t0 = Instant::now();
    let canonical_root = crate::cli::strip_verbatim_prefix(
        &std::fs::canonicalize(root).unwrap_or_else(|_| root.to_path_buf()),
    );

    let mut files = Vec::new();
    collect_files(&canonical_root, &canonical_root, 0, &mut files, 400);

    let mut all_rels = HashSet::new();
    let mut by_stem: HashMap<String, Vec<String>> = HashMap::new();
    let mut by_basename: HashMap<String, Vec<String>> = HashMap::new();
    let mut node_map: HashMap<String, GraphNode> = HashMap::new();
    let mut file_records: Vec<(String, PathBuf, String)> = Vec::new();

    for full in files {
        let rel = rel_unix(&canonical_root, &full);
        let ext = full
            .extension()
            .and_then(|s| s.to_str())
            .map(|s| s.to_ascii_lowercase())
            .unwrap_or_default();
        let kind = classify_ext(&ext).unwrap_or("other").to_string();
        let label = full
            .file_name()
            .map(|s| s.to_string_lossy().into_owned())
            .unwrap_or_else(|| rel.clone());

        all_rels.insert(rel.clone());
        by_basename
            .entry(label.to_ascii_lowercase())
            .or_default()
            .push(rel.clone());
        if let Some(stem) = full.file_stem().and_then(|s| s.to_str()) {
            by_stem
                .entry(stem.to_ascii_lowercase())
                .or_default()
                .push(rel.clone());
        }

        node_map.insert(
            rel.clone(),
            GraphNode {
                id: rel.clone(),
                label,
                path: full.to_string_lossy().into_owned(),
                kind,
                ext: ext.clone(),
                inbound: 0,
                outbound: 0,
            },
        );
        file_records.push((rel, full, ext));
    }

    let mut edges = Vec::new();
    let mut seen_edges: HashSet<(String, String)> = HashSet::new();
    let mut backlinks: HashMap<String, Vec<BacklinkRef>> = HashMap::new();

    for (rel, full, ext) in &file_records {
        // Guard against huge generated files (>256 KB)
        if std::fs::metadata(full).map(|m| m.len()).unwrap_or(0) > 256 * 1024 {
            continue;
        }
        let Ok(content) = std::fs::read_to_string(full) else {
            continue;
        };

        let raw_links = if ext == "md" || ext == "mdx" {
            extract_markdown_targets(&content)
        } else {
            extract_code_imports(ext, &content)
        };

        let edge_kind = if ext == "md" || ext == "mdx" {
            "wiki"
        } else if ext == "canvas" {
            "canvas"
        } else {
            "import"
        };

        for (target_raw, line_no, snippet) in raw_links {
            if let Some(target_rel) =
                resolve_target(&target_raw, rel, &all_rels, &by_stem, &by_basename)
            {
                if target_rel == *rel {
                    continue;
                }
                if seen_edges.insert((rel.clone(), target_rel.clone())) {
                    edges.push(GraphEdge {
                        source: rel.clone(),
                        target: target_rel.clone(),
                        kind: edge_kind.to_string(),
                        line: line_no,
                    });
                    if let Some(n) = node_map.get_mut(rel) {
                        n.outbound += 1;
                    }
                    if let Some(n) = node_map.get_mut(&target_rel) {
                        n.inbound += 1;
                    }
                }
                backlinks.entry(target_rel).or_default().push(BacklinkRef {
                    source: rel.clone(),
                    source_path: full.to_string_lossy().into_owned(),
                    line: line_no,
                    snippet,
                });
            }
        }
    }

    let mut nodes: Vec<GraphNode> = node_map.into_values().collect();
    nodes.sort_by(|a, b| {
        (b.inbound + b.outbound)
            .cmp(&(a.inbound + a.outbound))
            .then_with(|| a.id.cmp(&b.id))
    });

    WorkspaceGraph {
        root: canonical_root.to_string_lossy().into_owned(),
        scan_ms: t0.elapsed().as_millis(),
        nodes,
        edges,
        backlinks,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn extracts_wikilinks_and_markdown_links() {
        let md = "See [[architecture|Arch]] and [[src/main.rs#run_gui]] plus [doc](README.md).";
        let links = extract_markdown_targets(md);
        let targets: Vec<&str> = links.iter().map(|(t, _, _)| t.as_str()).collect();
        assert_eq!(targets, vec!["architecture", "src/main.rs", "README.md"]);
    }

    #[test]
    fn indexes_fastcode_workspace_graph() {
        let cwd = std::env::current_dir().unwrap();
        let g = build_workspace_graph(&cwd);
        assert!(g.nodes.iter().any(|n| n.id == "src/main.rs"));
        assert!(g.edges.iter().any(|e| e.source == "src/main.rs" && e.target == "src/engine.rs"));
    }
}

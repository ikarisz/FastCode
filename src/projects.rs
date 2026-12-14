use serde::Serialize;
use std::collections::HashSet;
use std::path::{Path, PathBuf};
use std::time::{SystemTime, UNIX_EPOCH};

#[derive(Debug, Clone, Serialize)]
pub struct ProjectEntry {
    pub name: String,
    pub path: String,
    pub kind: String,
    pub branch: Option<String>,
    pub modified_epoch: u64,
}

const SKIP_DIRS: &[&str] = &[
    "node_modules",
    "target",
    ".git",
    ".svn",
    ".hg",
    ".venv",
    "venv",
    "__pycache__",
    "dist",
    "build",
    "out",
    "bin",
    "obj",
    "engine",
    "AppData",
    ".cargo",
    ".rustup",
    ".vscode",
    ".vscode-oss",
    ".fastcode",
    "Downloads",
];

pub fn default_scan_roots() -> Vec<PathBuf> {
    let mut roots = Vec::new();
    if let Some(profile) = std::env::var_os("USERPROFILE").map(PathBuf::from) {
        for sub in [
            "Desktop",
            "Projects",
            "Documents",
            "source",
            "dev",
            "workspace",
            "repos",
            "code",
        ] {
            let p = profile.join(sub);
            if p.is_dir() {
                roots.push(p);
            }
        }
    }
    if let Ok(cwd) = std::env::current_dir() {
        if !roots.contains(&cwd) {
            roots.push(cwd);
        }
    }
    roots
}

/// Detect project type from marker files without spawning external tools.
fn detect_project_kind(dir: &Path) -> Option<&'static str> {
    if dir.join("Cargo.toml").is_file() {
        return Some("Rust");
    }
    if dir.join("package.json").is_file() {
        return Some("Node/TS");
    }
    if dir.join("pyproject.toml").is_file() || dir.join("requirements.txt").is_file() {
        return Some("Python");
    }
    if dir.join("go.mod").is_file() {
        return Some("Go");
    }
    if dir.join("CMakeLists.txt").is_file() {
        return Some("C/C++");
    }
    if dir.join(".git").exists() {
        return Some("Git");
    }
    None
}

/// Read current Git branch directly from `.git/HEAD` in <0.05 ms (zero subprocess).
fn read_git_branch(dir: &Path) -> Option<String> {
    let head = std::fs::read_to_string(dir.join(".git").join("HEAD")).ok()?;
    let trimmed = head.trim();
    if let Some(rest) = trimmed.strip_prefix("ref: refs/heads/") {
        Some(rest.to_string())
    } else if trimmed.len() >= 7 {
        Some(trimmed[..7].to_string())
    } else {
        None
    }
}

fn dir_modified_epoch(dir: &Path) -> u64 {
    std::fs::metadata(dir)
        .and_then(|m| m.modified())
        .ok()
        .and_then(|t| t.duration_since(UNIX_EPOCH).ok())
        .map(|d| d.as_secs())
        .unwrap_or(0)
}

fn walk_dir(
    dir: &Path,
    depth: usize,
    max_depth: usize,
    seen: &mut HashSet<PathBuf>,
    out: &mut Vec<ProjectEntry>,
    limit: usize,
) {
    if out.len() >= limit || depth > max_depth {
        return;
    }

    if let Some(kind) = detect_project_kind(dir) {
        let canonical = crate::cli::strip_verbatim_prefix(
            &std::fs::canonicalize(dir).unwrap_or_else(|_| dir.to_path_buf()),
        );
        if seen.insert(canonical.clone()) {
            let name = canonical
                .file_name()
                .map(|s| s.to_string_lossy().into_owned())
                .unwrap_or_else(|| canonical.to_string_lossy().into_owned());
            out.push(ProjectEntry {
                name,
                path: canonical.to_string_lossy().into_owned(),
                kind: kind.to_string(),
                branch: read_git_branch(&canonical),
                modified_epoch: dir_modified_epoch(&canonical),
            });
        }
        // Do not descend into sub-packages inside a detected repo to keep scanning ultra-fast
        return;
    }

    if depth == max_depth {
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
        if !ft.is_dir() || ft.is_symlink() {
            continue;
        }
        let name = entry.file_name();
        let name_str = name.to_string_lossy();
        if name_str.starts_with('.') || SKIP_DIRS.iter().any(|s| s.eq_ignore_ascii_case(&name_str)) {
            continue;
        }
        walk_dir(&entry.path(), depth + 1, max_depth, seen, out, limit);
    }
}

/// Scan user project roots and return ranked projects sorted by fuzzy score & recency.
pub fn scan_projects(query: &str, extra_roots: &[PathBuf]) -> Vec<ProjectEntry> {
    let mut roots = default_scan_roots();
    for r in extra_roots {
        if r.is_dir() && !roots.contains(r) {
            roots.push(r.clone());
        }
    }

    let mut seen = HashSet::new();
    let mut found = Vec::new();
    for root in &roots {
        walk_dir(root, 0, 3, &mut seen, &mut found, 120);
    }

    let q = query.trim().to_ascii_lowercase();
    if q.is_empty() {
        found.sort_by(|a, b| b.modified_epoch.cmp(&a.modified_epoch));
        return found;
    }

    let mut scored: Vec<(i32, ProjectEntry)> = found
        .into_iter()
        .filter_map(|p| {
            let score = fuzzy_score(&q, &p.name, &p.path, &p.kind)?;
            Some((score, p))
        })
        .collect();
    scored.sort_by(|a, b| {
        b.0.cmp(&a.0)
            .then_with(|| b.1.modified_epoch.cmp(&a.1.modified_epoch))
    });
    scored.into_iter().map(|(_, p)| p).collect()
}

/// Lightweight subsequence + prefix fuzzy scorer.
pub fn fuzzy_score(query_lower: &str, name: &str, path: &str, kind: &str) -> Option<i32> {
    let name_l = name.to_ascii_lowercase();
    let path_l = path.to_ascii_lowercase();
    let kind_l = kind.to_ascii_lowercase();

    if name_l == query_lower {
        return Some(1000);
    }
    if name_l.starts_with(query_lower) {
        return Some(800 - name_l.len() as i32);
    }
    if let Some(pos) = name_l.find(query_lower) {
        return Some(600 - (pos as i32) * 4);
    }
    if kind_l.contains(query_lower) {
        return Some(450);
    }
    if path_l.contains(query_lower) {
        return Some(350);
    }

    // Subsequence match on name
    let mut qi = query_lower.chars().peekable();
    let mut bonus = 0;
    for ch in name_l.chars() {
        if qi.peek() == Some(&ch) {
            qi.next();
            bonus += 15;
        }
    }
    if qi.peek().is_none() {
        return Some(200 + bonus);
    }
    None
}

pub fn now_epoch_secs() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_secs())
        .unwrap_or(0)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn fuzzy_ranks_exact_and_prefix_first() {
        let exact = fuzzy_score("fastcode", "FastCode", r"C:\Dev\FastCode", "Rust").unwrap();
        let sub = fuzzy_score("fc", "FastCode", r"C:\Dev\FastCode", "Rust").unwrap();
        assert!(exact > sub);
        assert!(fuzzy_score("zzzzz", "FastCode", r"C:\Dev\FastCode", "Rust").is_none());
    }

    #[test]
    fn detects_current_workspace_as_rust_project() {
        let cwd = std::env::current_dir().unwrap();
        let list = scan_projects("fastcode", &[cwd]);
        assert!(list.iter().any(|p| p.kind == "Rust" && p.name.eq_ignore_ascii_case("FastCode")));
    }
}

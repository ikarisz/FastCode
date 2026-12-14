use std::path::{Path, PathBuf};

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Command {
    /// Open GUI desktop window(s) for zero or more targets.
    LaunchGui(LaunchOptions),
    /// Delegate extension management commands directly to the Code-OSS CLI.
    ExtensionCli(Vec<String>, Option<PathBuf>, Option<PathBuf>, Option<PathBuf>),
    /// Print FastCode version and Rust/Engine info.
    Version(Option<PathBuf>),
    /// Print CLI help.
    Help,
    /// Headless smoke verification: boot local engine, verify HTTP + branding + theme, exit cleanly.
    SmokeTest {
        engine_dir: Option<PathBuf>,
        user_data_dir: Option<PathBuf>,
    },
}

#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub struct LaunchOptions {
    pub targets: Vec<PathBuf>,
    pub new_window: bool,
    pub reuse_window: bool,
    pub open_launcher: bool,
    pub engine_dir: Option<PathBuf>,
    pub user_data_dir: Option<PathBuf>,
    pub extensions_dir: Option<PathBuf>,
}

pub fn parse_args<I, S>(iter: I) -> Result<Command, String>
where
    I: IntoIterator<Item = S>,
    S: Into<String>,
{
    let args: Vec<String> = iter.into_iter().map(Into::into).collect();
    let mut opts = LaunchOptions::default();
    let mut ext_args: Vec<String> = Vec::new();
    let mut is_extension_cli = false;
    let mut is_smoke_test = false;
    let mut is_version = false;

    let mut i = 0;
    while i < args.len() {
        let arg = args[i].as_str();
        match arg {
            "-h" | "--help" => return Ok(Command::Help),
            "-v" | "--version" => is_version = true,
            "-n" | "--new-window" => opts.new_window = true,
            "-r" | "--reuse-window" => opts.reuse_window = true,
            "--launcher" => opts.open_launcher = true,
            "--smoke-test" => is_smoke_test = true,
            "--engine-dir" => {
                i += 1;
                let val = args
                    .get(i)
                    .ok_or_else(|| "Missing value for --engine-dir".to_string())?;
                opts.engine_dir = Some(PathBuf::from(val));
            }
            "--user-data-dir" => {
                i += 1;
                let val = args
                    .get(i)
                    .ok_or_else(|| "Missing value for --user-data-dir".to_string())?;
                opts.user_data_dir = Some(PathBuf::from(val));
            }
            "--extensions-dir" => {
                i += 1;
                let val = args
                    .get(i)
                    .ok_or_else(|| "Missing value for --extensions-dir".to_string())?;
                opts.extensions_dir = Some(PathBuf::from(val));
            }
            "--install-extension" | "--uninstall-extension" | "--category" => {
                is_extension_cli = true;
                ext_args.push(arg.to_string());
                i += 1;
                let val = args
                    .get(i)
                    .ok_or_else(|| format!("Missing value for {arg}"))?;
                ext_args.push(val.clone());
            }
            "--list-extensions"
            | "--update-extensions"
            | "--show-versions"
            | "--force"
            | "--pre-release" => {
                is_extension_cli = true;
                ext_args.push(arg.to_string());
            }
            other if other.starts_with('-') => {
                return Err(format!("Unknown option: {other}. Run `fastcode --help`."));
            }
            path_str => {
                opts.targets.push(normalize_user_path(Path::new(path_str)));
            }
        }
        i += 1;
    }

    if is_version {
        return Ok(Command::Version(opts.engine_dir));
    }
    if is_smoke_test {
        return Ok(Command::SmokeTest {
            engine_dir: opts.engine_dir,
            user_data_dir: opts.user_data_dir,
        });
    }
    if is_extension_cli {
        return Ok(Command::ExtensionCli(
            ext_args,
            opts.engine_dir,
            opts.user_data_dir,
            opts.extensions_dir,
        ));
    }

    Ok(Command::LaunchGui(opts))
}

/// Convert relative paths to clean absolute paths without Windows `\\?\` verbatim prefixes.
pub fn normalize_user_path(path: &Path) -> PathBuf {
    let abs = if path.is_absolute() {
        path.to_path_buf()
    } else {
        std::env::current_dir()
            .map(|cwd| cwd.join(path))
            .unwrap_or_else(|_| path.to_path_buf())
    };
    let canonical = std::fs::canonicalize(&abs).unwrap_or(abs);
    strip_verbatim_prefix(&canonical)
}

pub fn strip_verbatim_prefix(path: &Path) -> PathBuf {
    let raw = path.to_string_lossy();
    if let Some(stripped) = raw.strip_prefix(r"\\?\UNC\") {
        PathBuf::from(format!(r"\\{stripped}"))
    } else if let Some(stripped) = raw.strip_prefix(r"\\?\") {
        PathBuf::from(stripped)
    } else {
        path.to_path_buf()
    }
}

pub fn help_text() -> &'static str {
    concat!(
        "FastCode ", env!("CARGO_PKG_VERSION"), " — Rust-Accelerated Code-OSS IDE (MIT Open Source)\n",
        "\n",
        "USAGE:\n",
        "  fastcode [OPTIONS] [PATHS...]\n",
        "\n",
        "OPTIONS:\n",
        "  -n, --new-window                 Force opening a new FastCode window\n",
        "  -r, --reuse-window               Reuse the active window\n",
        "  --launcher                       Open the Rust Quick Project Switcher overlay\n",
        "  --user-data-dir <dir>            Custom user settings/state directory\n",
        "  --extensions-dir <dir>           Custom extensions directory\n",
        "  --engine-dir <dir>               Explicit Code-OSS engine directory\n",
        "  -v, --version                    Print FastCode and engine versions\n",
        "  -h, --help                       Print this help message\n",
        "\n",
        "EXTENSIONS (Open VSX & .vsix — No Login Required):\n",
        "  --install-extension <id|vsix>    Install or update an extension from Open VSX or local .vsix\n",
        "  --uninstall-extension <id>       Uninstall an extension\n",
        "  --list-extensions                List installed extensions\n",
        "  --show-versions                  Show extension versions with --list-extensions\n",
        "  --update-extensions              Update all installed extensions\n",
        "  --force                          Force install/update\n",
        "  --pre-release                    Install pre-release version\n",
    )
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_help_and_version() {
        assert_eq!(parse_args(["--help"]).unwrap(), Command::Help);
        assert_eq!(parse_args(["-v"]).unwrap(), Command::Version(None));
    }

    #[test]
    fn parses_extension_flags() {
        let cmd = parse_args(["--install-extension", "rust-lang.rust-analyzer", "--force"]).unwrap();
        match cmd {
            Command::ExtensionCli(args, _, _, _) => {
                assert_eq!(
                    args,
                    vec!["--install-extension", "rust-lang.rust-analyzer", "--force"]
                );
            }
            other => panic!("unexpected command: {other:?}"),
        }
    }

    #[test]
    fn parses_gui_targets_and_new_window() {
        let cmd = parse_args(["-n", "."]).unwrap();
        match cmd {
            Command::LaunchGui(opts) => {
                assert!(opts.new_window);
                assert_eq!(opts.targets.len(), 1);
                assert!(opts.targets[0].is_absolute());
            }
            other => panic!("unexpected command: {other:?}"),
        }
    }

    #[test]
    fn strips_windows_verbatim_prefix() {
        assert_eq!(
            strip_verbatim_prefix(Path::new(r"\\?\C:\Users\Demo\Code")),
            PathBuf::from(r"C:\Users\Demo\Code")
        );
        assert_eq!(
            strip_verbatim_prefix(Path::new(r"\\?\UNC\server\share\dir")),
            PathBuf::from(r"\\server\share\dir")
        );
    }

    #[test]
    fn rejects_unknown_flag() {
        assert!(parse_args(["--does-not-exist"]).is_err());
    }
}

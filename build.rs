fn main() {
    println!("cargo:rerun-if-changed=assets/fastcode.ico");
    println!("cargo:rerun-if-changed=assets/fastcode-32.rgba");
    println!("cargo:rerun-if-changed=assets/fastcode.svg");

    #[cfg(windows)]
    {
        let mut res = tauri_winres::WindowsResource::new();
        res.set_icon("assets/fastcode.ico");
        res.set("ProductName", "FastCode");
        res.set("FileDescription", "FastCode — Rust-Accelerated Code-OSS IDE");
        res.set("OriginalFilename", "fastcode.exe");
        res.set("InternalName", "fastcode");
        res.set("LegalCopyright", "MIT License — Open Source");
        res.set_manifest(
            r#"
<assembly xmlns="urn:schemas-microsoft-com:asm.v1" manifestVersion="1.0" xmlns:asmv3="urn:schemas-microsoft-com:asm.v3">
  <assemblyIdentity version="1.0.0.0" processorArchitecture="*" name="FastCode.IDE" type="win32"/>
  <description>FastCode — Rust-Accelerated Code-OSS IDE</description>
  <compatibility xmlns="urn:schemas-microsoft-com:compatibility.v1">
    <application>
      <supportedOS Id="{8e0f7a12-bfb3-4fe8-b9a5-48fd50a15a9a}"/>
    </application>
  </compatibility>
  <asmv3:application>
    <asmv3:windowsSettings>
      <dpiAware xmlns="http://schemas.microsoft.com/SMI/2005/WindowsSettings">true/pm</dpiAware>
      <dpiAwareness xmlns="http://schemas.microsoft.com/SMI/2016/WindowsSettings">PerMonitorV2, PerMonitor</dpiAwareness>
    </asmv3:windowsSettings>
  </asmv3:application>
</assembly>
"#,
        );
        if let Err(err) = res.compile() {
            panic!("Failed to compile Windows PE resources: {err}");
        }
    }
}

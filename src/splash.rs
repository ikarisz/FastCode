/// Instant dark splash screen rendered inside WebView2 in <25ms while the local Code-OSS
/// backend warms up. Uses the vertically-flipped Rust-orange vector SVG (zero emojis).
pub fn splash_html() -> String {
    let svg = include_str!("../assets/fastcode.svg");
    format!(
        r#"<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8" />
<title>FastCode</title>
<style>
  * {{ box-sizing: border-box; margin: 0; padding: 0; }}
  html, body {{
    width: 100%;
    height: 100%;
    background: #121314;
    color: #D4D4D4;
    font-family: "Segoe UI", system-ui, -apple-system, sans-serif;
    display: flex;
    align-items: center;
    justify-content: center;
    overflow: hidden;
    user-select: none;
  }}
  .wrap {{
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 18px;
  }}
  .logo {{
    width: 84px;
    height: 84px;
    filter: drop-shadow(0 8px 24px rgba(247, 76, 0, 0.28));
  }}
  .logo svg {{
    width: 100%;
    height: 100%;
    display: block;
  }}
  .title {{
    font-size: 20px;
    font-weight: 600;
    letter-spacing: 0.4px;
    color: #F3F3F3;
  }}
  .title span {{
    color: #F74C00;
  }}
  .bar-track {{
    width: 220px;
    height: 3px;
    border-radius: 2px;
    background: #26282A;
    overflow: hidden;
    position: relative;
  }}
  .bar-fill {{
    position: absolute;
    inset: 0 auto 0 0;
    width: 42%;
    background: linear-gradient(90deg, #A82900, #F74C00, #FF7A3D);
    border-radius: 2px;
    animation: slide 1.15s cubic-bezier(0.4, 0, 0.2, 1) infinite;
  }}
  .sub {{
    font-size: 12px;
    color: #8C8C8C;
    letter-spacing: 0.2px;
  }}
  @keyframes slide {{
    0%   {{ transform: translateX(-110%); }}
    100% {{ transform: translateX(350%); }}
  }}
</style>
</head>
<body>
  <div class="wrap">
    <div class="logo">{svg}</div>
    <div class="title"><span>Fast</span>Code</div>
    <div class="bar-track"><div class="bar-fill"></div></div>
    <div class="sub">Starting Rust-accelerated Code-OSS engine...</div>
  </div>
</body>
</html>"#
    )
}

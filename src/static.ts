// The one stylesheet, served by the Worker (no CDN, no inline styles: CSP style-src 'self').
// Bump the version in the path when the CSS changes, so the year-long cache never serves old CSS.

export const STYLESHEET_PATH = "/static/app.v2.css";

export const STYLESHEET = `
:root{--bg:#faf8f4;--fg:#1f1d1a;--muted:#5f5a52;--accent:#2f5d50;--accent-fg:#fff;--line:#ddd6ca;--warn-bg:#fff4e0;--warn-line:#e3b866;--focus:#1f1d1a;color-scheme:light dark}
@media (prefers-color-scheme:dark){:root{--bg:#17161a;--fg:#ece8e1;--muted:#aaa39a;--accent:#7cc4ad;--accent-fg:#10201b;--line:#34313a;--warn-bg:#2d2416;--warn-line:#8a6a2c;--focus:#e3b866}}
*{box-sizing:border-box}
html{font-size:100%}
body{margin:0;background:var(--bg);color:var(--fg);font:1rem/1.6 system-ui,-apple-system,"Segoe UI",Roboto,sans-serif}
a{color:var(--accent)}
.skip{position:absolute;left:-999px;top:0}
.skip:focus{left:16px;top:8px;z-index:10;background:var(--bg);padding:4px 8px}
.top,.bottom,main{max-width:44rem;margin:0 auto;padding:16px}
.top{display:flex;flex-wrap:wrap;gap:12px;justify-content:space-between;align-items:center;border-bottom:1px solid var(--line)}
.brand{font-weight:700;text-decoration:none;color:var(--fg)}
.langs{display:flex;gap:12px}
.langs strong{font-weight:700}
h1{font-size:1.75rem;line-height:1.25;margin:16px 0 8px}
h2{font-size:1.2rem;margin:0 0 8px}
.lead{font-size:1.1rem;color:var(--muted)}
.button{display:inline-block;background:var(--accent);color:var(--accent-fg);padding:10px 18px;border-radius:8px;text-decoration:none;font-weight:600;border:0;font:inherit;cursor:pointer}
.button:focus-visible,a:focus-visible{outline:3px solid var(--focus);outline-offset:2px}
.note{color:var(--muted);font-size:.9rem}
.crisis{margin:32px 0 0;padding:16px;border:1px solid var(--warn-line);background:var(--warn-bg);border-radius:8px}
.crisis p{margin:0 0 8px}
.bottom{display:flex;flex-wrap:wrap;gap:16px;color:var(--muted);font-size:.9rem;border-top:1px solid var(--line);margin-top:32px}
`;

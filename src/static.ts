// The one stylesheet, served by the Worker (no CDN, no inline styles: CSP style-src 'self').
// Bump the version in the path when the CSS changes, so the year-long cache never serves old CSS.

export const STYLESHEET_PATH = "/static/app.v16.css";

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
.button.secondary{background:transparent;color:var(--accent);border:1px solid var(--accent)}
.buttons{display:flex;flex-wrap:wrap;gap:12px}
.link{background:none;border:0;padding:0;margin:0;font:inherit;line-height:inherit;vertical-align:baseline;color:var(--accent);text-decoration:underline;cursor:pointer}
.link:focus-visible,select:focus-visible,input:focus-visible{outline:3px solid var(--focus);outline-offset:2px}
.inline{display:inline}
.account{display:flex;gap:12px;align-items:baseline}
.account form{margin:0}
.check{display:flex;gap:10px;align-items:flex-start}
.check input{margin-top:.35rem;width:1.1rem;height:1.1rem;flex:none}
select{font:inherit;padding:6px 8px;max-width:100%;background:var(--bg);color:var(--fg);border:1px solid var(--line);border-radius:6px}
.error{color:#a3261b;font-weight:600}
.ok{color:var(--accent);font-weight:600}
@media (prefers-color-scheme:dark){.error{color:#ff8a7a}}
.stack p{margin:0 0 16px}
input[type=text],textarea{font:inherit;width:100%;padding:8px 10px;background:var(--bg);color:var(--fg);border:1px solid var(--line);border-radius:6px}
textarea{resize:vertical}
.entries{list-style:none;padding:0;margin:0}
.days{display:flex;flex-wrap:wrap;gap:8px 16px;align-items:center;margin:0 0 16px}
.days input[type=date]{font:inherit;padding:4px 6px;background:var(--bg);color:var(--fg);border:1px solid var(--line);border-radius:6px}
.button.small{padding:4px 10px;font-size:.9rem}
.sr-only{position:absolute;width:1px;height:1px;padding:0;margin:-1px;overflow:hidden;clip:rect(0,0,0,0);white-space:nowrap;border:0}
.journal-entry{margin:0 0 12px;padding:8px 12px;border:1px solid var(--line);border-radius:6px}
.journal-entry ul{margin:4px 0}
.column{border:1px solid var(--line);border-radius:8px;padding:8px 16px 12px;margin:0 0 16px}
.column legend{font-weight:600;padding:0 4px}
.column .num{color:var(--muted);font-weight:400}
.column .note{margin:0 0 8px}
.days-choice{display:flex;flex-wrap:wrap;gap:8px 20px}
.days-choice label{display:flex;align-items:center;gap:6px;min-height:44px}
.days-choice input{width:1.1rem;height:1.1rem}
.moods{display:grid;gap:8px}
.mood{display:grid;grid-template-columns:auto 1fr auto 5rem;gap:6px 10px;align-items:center}
.mood input[type=number]{font:inherit;width:100%;padding:8px 10px;background:var(--bg);color:var(--fg);border:1px solid var(--line);border-radius:6px}
@media (max-width:560px){.mood{grid-template-columns:auto 1fr}}
.trend{font-weight:600}
.today-task{margin:16px 0;padding:12px 16px;border-left:3px solid var(--accent);background:color-mix(in srgb,var(--accent) 8%,transparent);border-radius:4px}
.today-task h3{margin:0 0 6px}
.today-task p{margin:0 0 8px}
.tasks{padding-left:0;list-style:none;margin:0 0 16px}
.task{padding:8px 0;border-bottom:1px solid var(--line)}
.task .day{font-weight:600;color:var(--muted);margin-right:4px}
.task.today{font-weight:600}
.task.later{color:var(--muted)}
details{margin:0 0 12px}
details summary{cursor:pointer;font-weight:600}
.thought-print{margin:4px 0 0;display:grid;grid-template-columns:max-content 1fr;gap:2px 12px}
.thought-print dt{font-weight:600}
.thought-print dd{margin:0}
.entries li{padding:6px 0;border-bottom:1px solid var(--line)}
.button.danger{background:#a3261b;color:#fff}
.button:hover{filter:brightness(1.1)}
@media (prefers-color-scheme:dark){.button.danger{background:#ff8a7a;color:#2a0b07}}
.record{border-collapse:collapse;margin:0 0 16px;width:100%;font-size:.9rem}
.record th,.record td{border:1px solid var(--line);padding:4px 8px;text-align:left;vertical-align:top;overflow-wrap:anywhere}
.record th{width:30%;font-weight:600}
.notice{padding:12px 16px;border-left:4px solid var(--warn-line);background:var(--warn-bg);border-radius:4px}
progress{width:100%;height:8px;accent-color:var(--accent)}
.item{border:1px solid var(--line);border-radius:8px;padding:12px 16px;margin:0 0 16px}
.item.missing{border-color:#a3261b;border-width:2px}
.item .error{margin:4px 0 0;font-size:.9rem}
@media (prefers-color-scheme:dark){.item.missing{border-color:#ff8a7a}}
.item legend{font-weight:600;padding:0 4px}
.item .num{color:var(--muted);font-weight:400}
.scale{display:grid;grid-template-columns:repeat(5,1fr);gap:8px;margin-top:8px}
.scale label{display:flex;flex-direction:column;align-items:center;gap:4px;text-align:center;font-size:.85rem;padding:6px 2px;border-radius:6px;cursor:pointer}
.scale label:hover{background:var(--warn-bg)}
.scale input{width:1.2rem;height:1.2rem;margin:0;accent-color:var(--accent)}
@media (max-width:560px){.scale{grid-template-columns:1fr}.scale label{flex-direction:row;text-align:left;justify-content:flex-start;gap:10px}}
.trait{margin:24px 0}
.trait h2{margin-bottom:2px}
.trait p{margin:0 0 6px}
meter{width:100%;height:20px}
.score{font-weight:600}
.suggestion{margin:8px 0 0;padding:12px 16px;border-left:3px solid var(--accent);background:color-mix(in srgb,var(--accent) 6%,transparent);border-radius:4px}
.suggestion p{margin:0 0 8px}
.suggestion dl{margin:0;display:grid;grid-template-columns:max-content 1fr;gap:4px 12px}
.suggestion dt{font-weight:600}
.suggestion dd{margin:0}
@media (max-width:560px){.suggestion dl{grid-template-columns:1fr}.suggestion dd{margin:0 0 6px}}
.scroll{overflow-x:auto;margin:0 0 16px}
.history{border-collapse:collapse;width:100%;font-size:.9rem}
.history th,.history td{border-bottom:1px solid var(--line);padding:6px 8px;text-align:left}
.history td{text-align:right}
.history td.lang{text-align:left}
.history tbody th{white-space:nowrap}
@media print{.top,.bottom,.skip,.crisis{display:none}body{background:#fff;color:#000}}
.crisis{margin:32px 0 0;padding:16px;border:1px solid var(--warn-line);background:var(--warn-bg);border-radius:8px}
.crisis p{margin:0 0 8px}
.bottom{display:flex;flex-wrap:wrap;gap:16px;color:var(--muted);font-size:.9rem;border-top:1px solid var(--line);margin-top:32px}
`;

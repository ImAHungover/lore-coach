// The one stylesheet, served by the Worker (no CDN, no inline styles: CSP style-src 'self').
// Bump the version in the path when the CSS changes, so the year-long cache never serves old CSS.

export const STYLESHEET_PATH = "/static/app.v47.css";

/** Closes an open menu (Tools, New, account) on a click outside it or Esc. The menus work without it. */
export const MENU_SCRIPT_PATH = "/static/menu.v1.js";
export const MENU_SCRIPT = `(()=>{const openMenus=()=>document.querySelectorAll("details.menu[open]");
document.addEventListener("click",(e)=>{for(const d of openMenus())if(!d.contains(e.target))d.removeAttribute("open")});
document.addEventListener("keydown",(e)=>{if(e.key!=="Escape")return;for(const d of openMenus()){d.removeAttribute("open");d.querySelector("summary")?.focus()}});
})();
`;

/** Bar widths 0–100% as classes (the CSP allows no inline styles). */
const WIDTHS = Array.from({ length: 101 }, (_, i) => `.w${i}{width:${i}%}`).join("");

export const STYLESHEET = WIDTHS + `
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
.button{display:inline-block;background:var(--accent);color:var(--accent-fg);padding:10px 18px;border-radius:8px;text-decoration:none;font-weight:600;border:1px solid transparent;font:inherit;cursor:pointer}
.button:focus-visible,a:focus-visible{outline:3px solid var(--focus);outline-offset:2px}
.note{color:var(--muted);font-size:.9rem}
.button.secondary{background:transparent;color:var(--accent);border:1px solid var(--accent)}
/* Buttons in a row share its height, so a label that wraps (HU/DE on a phone) doesn't leave a taller button. */
.buttons{display:flex;flex-wrap:wrap;gap:12px;align-items:stretch}
.buttons .button{display:inline-flex;align-items:center;justify-content:center}
/* A plain link in the row keeps its text level with the button labels instead of stretching. */
.buttons>:not(.button):not(form){align-self:center}
/* A form in a row of buttons: no line box around its button, so it lines up with the links next to it. */
.buttons>form{display:flex;margin:0}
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
input[type=text],input[type=email],input[type=search],textarea{font:inherit;width:100%;padding:8px 10px;background:var(--bg);color:var(--fg);border:1px solid var(--line);border-radius:6px}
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
.place{display:block;width:calc(100% - 16px);margin:0 8px;overflow:visible}
.place line{stroke:var(--muted);stroke-width:2;stroke-linecap:round}
.place rect{fill:color-mix(in srgb,var(--muted) 45%,var(--bg))}
.place circle{fill:var(--accent);stroke:var(--bg);stroke-width:2}
.ends{display:flex;justify-content:space-between;gap:24px;font-size:.9rem;line-height:1.35}
.ends span{max-width:48%}
.ends span+span{text-align:right}
.others{margin:8px 0}
.others h3{font-size:1rem;margin:12px 0 0}
.others h3::first-letter{text-transform:uppercase}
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
/* C10a: navigation, Today, Calendar, History, entry views */
:root{--surface:#fff;--accent-soft:#e6efeb;--k-journal:#9a5a07;--k-thought:#2d5f9e;--k-test:#7a4a9e;--k-programme:#2f5d50;--k-values:#8a3b5c;--k-goals:#9c3d1e;--k-reminder:#5f5a52}
@media (prefers-color-scheme:dark){:root{--surface:#211f25;--accent-soft:#1f3530;--k-journal:#e7b06a;--k-thought:#8db7ec;--k-test:#c9a3e8;--k-programme:#7cc4ad;--k-values:#e89bb9;--k-goals:#f0a283;--k-reminder:#aaa39a}}
.top{max-width:none;padding:10px 24px;gap:16px;background:var(--surface);flex-wrap:nowrap}
.primary{display:flex;gap:4px;align-items:center;margin:0 auto}
.primary>a,.primary summary{padding:6px 14px;border-radius:8px;color:var(--fg);text-decoration:none;font-weight:500;cursor:pointer;list-style:none}
.primary summary::-webkit-details-marker{display:none}
.primary summary::after{content:" ▾";font-size:.8em}
.primary>a:hover,.primary summary:hover{background:var(--accent-soft)}
.primary [aria-current],.primary summary.current{background:var(--accent-soft);color:var(--accent);font-weight:600}
.right{display:flex;gap:16px;align-items:center;margin-left:auto}
.langs{font-size:.85rem;gap:8px}
.menu{position:relative}
.menu summary{list-style:none;cursor:pointer}
.menu summary::-webkit-details-marker{display:none}
.menu summary:focus-visible{outline:3px solid var(--focus);outline-offset:2px}
.menu>.menu-list{position:absolute;right:0;top:calc(100% + 6px);z-index:20;min-width:240px;background:var(--surface);border:1px solid var(--line);border-radius:12px;padding:6px;box-shadow:0 8px 24px rgb(0 0 0/.12);margin:0}
.primary .menu>.menu-list{left:0;right:auto}
.menu-list{list-style:none;padding:0;margin:0}
.menu-list a,.menu-list .link{display:flex;gap:10px;align-items:center;padding:10px 12px;border-radius:8px;color:var(--fg);text-decoration:none;min-height:44px;width:100%;text-align:left}
.menu-list a:hover,.menu-list .link:hover{background:var(--accent-soft)}
.menu-list .tool{display:flex;flex-direction:column;gap:1px}
.menu-list .hint{font-size:.8rem;color:var(--muted);font-weight:400;line-height:1.3}
.menu>.menu-list.grouped{min-width:290px}
.purpose{display:inline-block;margin:0 0 8px;padding:4px 12px;border-radius:999px;background:var(--accent-soft);color:var(--fg);font-size:.9rem}
.menu-list .note{margin:0;padding:6px 12px}
.menu-list ul{list-style:none;padding:0;margin:0}.menu-list .all{border-top:1px solid var(--line);margin-top:4px;padding-top:4px}
.menu-list .sub a{padding-left:28px;min-height:36px}.menu-list .sub a::before{content:"↳" / "";color:var(--muted);margin-left:-16px}
.menu-list .group-h{display:block;font-size:.75rem;font-weight:600;letter-spacing:.06em;text-transform:uppercase;color:var(--muted);padding:10px 12px 2px}
.menu-list.grouped>li+li{border-top:1px solid var(--line);margin-top:6px;padding-top:6px}
.menu-list .sep{border-top:1px solid var(--line);margin-top:4px;padding-top:4px}
.menu-list form{margin:0}
.avatar{width:36px;height:36px;border-radius:50%;background:var(--accent-soft);color:var(--accent);display:grid;place-items:center;font-weight:700}
.new-menu summary.button{padding:6px 14px}
main.wide,.bottom.wide{max-width:76rem;padding-left:24px;padding-right:24px}
.page-head{display:flex;justify-content:space-between;align-items:center;gap:16px;flex-wrap:wrap;margin:8px 0 20px}
.page-head h1{margin:0 0 2px}
.page-head .note{margin:0}
.card{background:var(--surface);border:1px solid var(--line);border-radius:12px;padding:20px;margin:0 0 20px}
.card h2{font-size:1.1rem;margin:0}
.card h3{font-size:.85rem;color:var(--muted);margin:14px 0 4px;text-transform:uppercase;letter-spacing:.04em}
.card-head{display:flex;justify-content:space-between;align-items:baseline;gap:12px;margin:0 0 10px}
.programmes{list-style:none;padding:0;margin:0}
.programmes h2{margin:0;font-size:1.1rem}
.programmes .note{margin:0}
.card-head a,.card-head .note{font-size:.9rem;font-weight:500}
.card.flush{padding:4px 20px}
.grid-2{display:grid;grid-template-columns:minmax(0,1fr) 22rem;gap:0 20px}
.side{display:flex;flex-direction:column}
.start{display:flex;flex-direction:column;gap:10px}
.start .button{text-align:center}
.start .note{margin:0}
.todo,.rows,.plan-list{list-style:none;margin:0;padding:0}
.todo li{display:flex;gap:12px;align-items:center;padding:10px 0;border-bottom:1px solid var(--line)}
.todo li:last-child,.rows li:last-child{border-bottom:0}
.tick{flex:none;width:22px;height:22px;border-radius:50%;border:2px solid var(--muted);display:grid;place-items:center;font-size:.8rem;font-weight:700}
.done .tick{background:var(--accent);border-color:var(--accent);color:var(--accent-fg)}
.row-text{display:flex;flex-direction:column;min-width:0;flex:1}
.row-title{color:var(--fg);text-decoration:none;font-weight:500}
a.row-title:hover{text-decoration:underline}
.row-meta{color:var(--muted);font-size:.875rem}
.done .row-title{color:var(--muted)}
.rows li{border-bottom:1px solid var(--line)}
.row{display:flex;gap:12px;align-items:center;padding:10px 4px;color:var(--fg);text-decoration:none;border-radius:6px}
.row:hover{background:var(--accent-soft)}
.row-title{overflow-wrap:anywhere}
.row-when{color:var(--muted);font-size:.875rem;white-space:nowrap}
.chev{color:var(--muted);font-size:1.3rem;line-height:1}
.tag{flex:none;display:inline-flex;align-items:center;gap:5px;font-size:.75rem;font-weight:600;padding:2px 9px;border-radius:999px;border:1px solid currentColor;color:var(--kc);white-space:nowrap}
.tag::before{content:"";width:7px;height:7px;border-radius:50%;background:currentColor}
.k-journal{--kc:var(--k-journal)}.k-thought{--kc:var(--k-thought)}.k-test{--kc:var(--k-test)}.k-programme{--kc:var(--k-programme)}.k-values{--kc:var(--k-values)}.k-goals{--kc:var(--k-goals)}.k-reminder{--kc:var(--k-reminder)}
.dot{display:inline-block;width:8px;height:8px;border-radius:50%;background:var(--kc);flex:none}
.dot.ring{background:transparent;border:1.5px solid var(--kc)}
.dots{display:flex;gap:3px;justify-content:center;min-height:8px}
.legend{display:flex;flex-wrap:wrap;gap:6px 16px;margin:10px 0 0;font-size:.8rem}
.legend span{display:inline-flex;gap:6px;align-items:center}
.week-strip{list-style:none;margin:0;padding:0;display:grid;grid-template-columns:repeat(7,1fr);gap:6px}
.week-strip a{display:flex;flex-direction:column;align-items:center;gap:4px;padding:8px 0;border-radius:10px;text-decoration:none;color:var(--fg)}
.week-strip a:hover{background:var(--accent-soft)}
.week-strip .wd{font-size:.8rem;color:var(--muted)}
.week-strip .num{width:34px;height:34px;display:grid;place-items:center;border-radius:50%;font-weight:600}
.week-strip .today a{background:var(--accent-soft)}
.week-strip .today .num{background:var(--accent);color:var(--accent-fg)}
.week-strip .future .num{color:var(--muted);font-weight:400}
.plan-list li{display:flex;gap:12px;align-items:flex-start;padding:8px 0}
.plan-list .dot{margin-top:8px;width:10px;height:10px}
.bars{display:grid;grid-template-columns:1fr;gap:2px;margin:0}
.bars dt{font-size:.85rem}
.bars dd{margin:0 0 6px}
.bars meter{height:10px}
.month-nav{display:flex;align-items:center;gap:10px}
.month-nav h1{margin:0 8px 0 0}
.icon-btn{width:36px;height:36px;display:grid;place-items:center;border:1px solid var(--line);border-radius:8px;background:var(--surface);text-decoration:none;color:var(--fg);font-size:1.3rem}
.head-actions{display:flex;gap:12px;align-items:center;flex-wrap:wrap}
.switch{display:flex;gap:2px;padding:3px;background:var(--line);border-radius:10px}
.switch a{padding:5px 14px;border-radius:8px;color:var(--muted);text-decoration:none;font-weight:500;font-size:.9rem}
.switch [aria-current]{background:var(--surface);color:var(--fg);font-weight:600}
.cal-layout{display:grid;grid-template-columns:minmax(0,1fr) 22rem;gap:20px;margin-top:12px;align-items:start}
.month{width:100%;border-collapse:separate;border-spacing:0;table-layout:fixed;background:var(--surface);border:1px solid var(--line);border-radius:12px;overflow:hidden}
.month th{font-size:.8rem;color:var(--muted);font-weight:500;padding:8px 0}
.month td{border-top:1px solid var(--line);border-left:1px solid var(--line);height:96px;vertical-align:top;padding:0}
.month td:first-child{border-left:0}
.month td a{display:flex;flex-direction:column;gap:3px;height:100%;min-height:96px;padding:6px;text-decoration:none;color:var(--fg)}
.month td a:hover{background:var(--accent-soft)}
.month .num{width:26px;height:26px;display:grid;place-items:center;border-radius:50%;font-size:.85rem;font-weight:600}
.month .out .num,.month .future .num{color:var(--muted);font-weight:400}
.month .out a{opacity:.55}
.month .today .num{background:var(--accent);color:var(--accent-fg);font-weight:700}
.month .sel a{background:var(--accent-soft);box-shadow:inset 0 0 0 2px var(--accent)}
.pills{display:flex;flex-direction:column;gap:2px;min-width:0}
.pill{display:flex;gap:4px;align-items:center;font-size:.7rem;font-weight:500;padding:1px 5px;border-radius:4px;background:color-mix(in srgb,var(--kc) 12%,transparent);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.pill.plan{background:none;color:var(--muted)}
.pill .dot{width:6px;height:6px}
.month .dots{display:none}
.day-panel h2{font-size:1.15rem}
.day-panel .accent{color:var(--accent);margin:2px 0 0;font-weight:600}
.stack-buttons{display:flex;flex-direction:column;gap:8px;margin:14px 0 8px}
.stack-buttons .button{text-align:center}
.hist-layout{display:grid;grid-template-columns:15rem minmax(0,1fr);gap:32px;align-items:start}
.filters ul{list-style:none;margin:0 0 20px;padding:0}
.filter-h{font-size:.8rem;color:var(--muted);text-transform:uppercase;letter-spacing:.04em;margin:0 0 6px}
.filters a{display:flex;justify-content:space-between;padding:8px 12px;border-radius:8px;color:var(--fg);text-decoration:none}
.filters a:hover{background:var(--accent-soft)}
.filters [aria-current]{background:var(--accent-soft);color:var(--accent);font-weight:600}
.count{color:var(--muted);font-size:.85rem;font-weight:400}
.timeline h2{font-size:1.2rem;margin:0 0 10px}
.day-h{font-size:.8rem;color:var(--muted);margin:14px 0 0;font-weight:600}
.center{text-align:center}
.entry-nav{display:flex;justify-content:space-between;align-items:center;gap:12px;flex-wrap:wrap;margin:4px 0 16px}
.crumbs ol{list-style:none;display:flex;flex-wrap:wrap;gap:8px;margin:0;padding:0;font-size:.9rem}
.crumbs li+li::before{content:"›";color:var(--muted);margin-right:8px}
.crumbs [aria-current]{color:var(--muted)}
.prev-next{display:flex;gap:8px;align-items:center}
.pn{padding:6px 12px;border:1px solid var(--line);border-radius:8px;background:var(--surface);color:var(--fg);text-decoration:none;font-size:.9rem;font-weight:500}
.pn.off{color:var(--muted);opacity:.5}
.entry-layout{display:grid;grid-template-columns:minmax(0,1fr) 20rem;gap:32px;align-items:start}
.entry h1{font-size:2rem;margin:8px 0 2px}
.entry>.note{margin:0 0 16px}
.entry .card{margin-bottom:14px}
.col h2{display:flex;gap:10px;align-items:center;font-size:1rem;margin-bottom:6px}
.col-n{width:24px;height:24px;border-radius:50%;background:var(--accent-soft);color:var(--accent);display:grid;place-items:center;font-size:.75rem;font-weight:700}
.pre{white-space:pre-wrap;margin:0}
.mood-bars{margin:10px 0 0}
.mood-bars dt{display:flex;justify-content:space-between;font-weight:500}
.mood-bars .change{color:var(--accent);font-weight:700}
.mood-bars dd{position:relative;height:8px;margin:4px 0 12px;background:var(--line);border-radius:4px}
.mood-bars .bar{position:absolute;left:0;top:0;height:8px;border-radius:4px}
.mood-bars .before{background:var(--muted);opacity:.4}
.mood-bars .after{background:var(--accent)}
.side .crisis{margin-top:0}
.sheet{background:var(--surface);border:1px solid var(--line);border-radius:12px;padding:6px;margin:0 0 20px}
.day-panel .row,.side .row{flex-wrap:wrap;gap:4px 10px}.day-panel .row .row-text,.side .row .row-text{order:3;flex-basis:100%}.day-panel .row .row-when,.side .row .row-when{margin-left:auto}.day-panel .chev,.side .chev{display:none}
.todo .row-title{display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden}
/* Header menus take no page margin (details{margin-bottom} would lift Tools 6px off the links' line), and an open <details> must not grow (Firefox lays its content out as a row of its own): the summary is the only
   row with height, so Tools stays level with the links beside it and the list hangs below it. */
.top .menu{display:grid;grid-template-rows:auto 0;margin:0}.top .menu>summary:not(.avatar){display:block}.primary>a{display:block}
.read-nav{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:12px;margin:24px 0;overflow-wrap:anywhere}@media (max-width:480px){.read-nav{-webkit-hyphens:auto;hyphens:auto}}.read-nav a{display:flex;flex-direction:column;gap:2px;padding:12px 14px;border:1px solid var(--line);border-radius:10px;background:var(--surface);text-decoration:none}.read-nav .next{text-align:right}
.more-langs{display:flex;gap:16px;padding:10px 12px}
.tabs{display:none}
@media (max-width:1000px){.grid-2,.cal-layout,.entry-layout{grid-template-columns:1fr}.hist-layout{grid-template-columns:1fr;gap:8px}}
@media (max-width:1000px){
.primary,.top .new-menu,.signed-in .right>.langs{display:none}
.top{padding:10px 16px}
main.wide,.bottom.wide{padding-left:16px;padding-right:16px}
body{padding-bottom:76px}
.tabs{display:grid;grid-template-columns:repeat(5,minmax(0,1fr));position:fixed;bottom:0;left:0;right:0;z-index:30;background:var(--surface);border-top:1px solid var(--line);padding:6px 4px calc(6px + env(safe-area-inset-bottom))}
.tabs a{display:flex;flex-direction:column;align-items:center;gap:2px;font-size:.7rem;min-width:0;color:var(--muted);text-decoration:none;padding:4px 0;min-height:44px}
.tabs .lbl{display:block;max-width:100%;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.tabs .ic{font-size:1.2rem;line-height:1.2}
.tabs [aria-current]{color:var(--accent);font-weight:700}
.tabs .plus .ic{width:44px;height:44px;margin-top:-18px;border-radius:50%;background:var(--accent);color:var(--accent-fg);display:grid;place-items:center;font-size:1.6rem;box-shadow:0 2px 8px rgb(0 0 0/.2)}
.page-head .button{display:none}
.month td,.month td a{height:auto;min-height:52px}
.month td a{align-items:center;padding:4px 0}
.month .pills{display:none}.month .dots{display:flex}
.month .num{width:30px;height:30px}
.filters{display:flex;gap:8px;overflow-x:auto}
.filters ul{display:flex;gap:6px;margin:0}
.filter-h{display:none}
.filters{flex-direction:column;gap:6px}
.filters a{border:1px solid var(--line);border-radius:999px;padding:5px 12px;white-space:nowrap;gap:6px;background:var(--surface)}
.filters [aria-current]{background:var(--accent);color:var(--accent-fg)}.filters [aria-current] .count{color:var(--accent-fg)}
.row-when{font-size:.8rem}
.row{flex-wrap:wrap;gap:4px 10px}
.row .row-text{order:3;flex-basis:100%}
.row .row-when{margin-left:auto}
.row .chev{display:none}
.entry h1{font-size:1.5rem}
.prev-next{width:100%;justify-content:space-between}
}
.value-options{list-style:none;padding:0;margin:0 0 12px;display:flex;flex-wrap:wrap;gap:8px}
.value-options label{display:inline-flex;align-items:center;padding:6px 14px;border:1px solid var(--muted);border-radius:999px;cursor:pointer;font-weight:600}
.value-options input{position:absolute;opacity:0;width:1px;height:1px;margin:0}
.value-options label:has(input:checked){background:var(--accent);color:var(--accent-fg);border-color:var(--accent)}
.value-options label:has(input:checked) .value-word::before{content:"✓ ";content:"✓ " / ""}
.value-options label:has(input:focus-visible){outline:3px solid var(--focus);outline-offset:2px}
/* Without :has() the pills can't show their state: show the checkboxes instead. */
@supports not selector(:has(*)){.value-options input{position:static;opacity:1;width:auto;height:auto;margin:0 6px 0 0}}
.value-meanings dl{margin:8px 0 0}
.value-meanings dt{font-weight:600;margin-top:8px}
.value-meanings dd{margin:0;color:var(--muted)}
.value-card{border:1px solid var(--line);border-radius:10px;padding:10px 14px;margin:0 0 12px;background:var(--surface)}
.value-head{display:flex;justify-content:space-between;align-items:baseline;gap:12px;flex-wrap:wrap}
.value-head h3{margin:0}
.inline-field{margin:0}
.value-card textarea{width:100%}
fieldset.scale{border:0;padding:0;margin:0 0 10px;display:flex;flex-wrap:wrap;gap:4px 14px;align-items:center}
fieldset.scale legend{font-weight:600;padding:0;margin-bottom:4px;width:100%}
fieldset.scale label{display:inline-flex;align-items:center;gap:4px;min-height:32px}
.trend{display:flex;gap:3px;align-items:flex-end;height:28px;list-style:none;padding:0;margin:8px 0 0}
.trend li{width:14px;border-radius:2px;background:var(--k-values)}
.trend .s1{height:20%}.trend .s2{height:40%}.trend .s3{height:60%}.trend .s4{height:80%}.trend .s5{height:100%}
.trend .none{height:2px;background:var(--line)}
.trend-label{margin:2px 0 0;font-size:.8rem}
.goal-card{border:1px solid var(--line);border-left:4px solid var(--k-goals);border-radius:10px;padding:10px 14px;margin:0 0 12px;background:var(--surface)}
.goal-card h2,.goal-card h3{margin:0 0 6px}
.goal-card textarea{width:100%}
.goal-progress{display:flex;flex-wrap:wrap;align-items:center;gap:6px 10px}
.goal-progress meter{flex:1 1 140px;width:auto;accent-color:var(--k-goals)}
fieldset.goal-check{border:1px solid var(--line);border-radius:10px;padding:8px 14px;margin:0 0 10px}
fieldset.goal-check legend{font-weight:600;padding:0 4px}
fieldset.goal-check input[type=text]{width:100%}
.shield-svg{display:block;width:100%;height:auto;color:var(--fg)}
.shield-wrap{display:grid;grid-template-columns:minmax(220px,300px) 1fr;gap:28px;align-items:start;margin:8px 0 20px}
.shield-fig{margin:0}.shield-fig figcaption{text-align:center;margin-top:8px}
.shield-parts{display:grid;grid-template-columns:1fr 1fr;gap:14px}
.shield-part{margin:0;padding:14px 16px}
.shield-part-head{display:flex;align-items:center;gap:10px;margin:0 0 8px}
.shield-chip{display:inline-flex;flex:none;width:24px;height:24px;vertical-align:middle}
.shield-chip.blank{border:2px dashed var(--line);border-radius:5px;width:20px;height:20px}
.shield-list{margin:0;padding-left:1.1rem;overflow-wrap:anywhere}.shield-list li{margin:0 0 4px}.shield-list.small{font-size:.92rem}
.shield-actions{align-items:center;margin:0 0 8px}.shield-actions .button{line-height:1.4}
.shield-past{list-style:none;padding:0;margin:8px 0 0;display:flex;gap:16px;flex-wrap:wrap}
.shield-past a{display:flex;flex-direction:column;align-items:center;gap:6px;width:104px;font-size:.9rem;text-align:center}
.shield-past svg{width:72px}
.shield-edit{border:1px solid var(--line);border-radius:12px;padding:12px 16px 16px;margin:0 0 18px;background:var(--surface);min-width:0}
.shield-edit>legend{font-weight:700;font-size:1.1rem;padding:0 6px}
.shield-edit label[for],label[for=motto]{display:block;margin-bottom:4px;font-weight:500}
.small-legend{font-weight:600;font-size:.9rem;color:var(--muted);padding:0}
.shield-choose fieldset{border:0;padding:0;margin:12px 0 0;min-width:0}
.sym-grid{display:flex;flex-wrap:wrap;gap:6px}
.sym-tile{position:relative;display:inline-flex;align-items:center;justify-content:center;width:44px;height:44px;border:1px solid var(--line);border-radius:8px;cursor:pointer;color:var(--fg)}
.sym-tile input,.tint-tile input{position:absolute;opacity:0;width:1px;height:1px;margin:0}
.sym-tile:has(input:checked){border:2px solid var(--accent);background:var(--accent-soft)}
.sym-tile:has(input:focus-visible),.tint-tile:has(input:focus-visible){outline:3px solid var(--focus);outline-offset:2px}
.tint-row{display:flex;flex-wrap:wrap;gap:6px}
.tint-tile{position:relative;display:inline-flex;align-items:center;gap:6px;min-height:36px;padding:4px 12px 4px 6px;border:1px solid var(--line);border-radius:999px;cursor:pointer;font-size:.92rem}
.tint-tile:has(input:checked){border:2px solid var(--accent);background:var(--accent-soft);font-weight:600}
.tint-swatch{display:inline-flex;color:var(--fg)}.tint-swatch svg{display:block}
.shield-pick{margin:4px 0 0}.shield-pick summary{cursor:pointer;color:var(--accent);font-weight:500}
.shield-picks{list-style:none;padding:0;margin:0}.shield-picks li{margin:0 0 6px}.shield-pick-item{display:flex;gap:8px;align-items:flex-start}.shield-pick-item input{margin-top:5px}
.shield-print-fig{max-width:300px;margin:0 auto 20px}
.shield-print-parts{display:grid;grid-template-columns:1fr 1fr;gap:8px 24px}
.shield-print-parts h2{font-size:1.05rem;display:flex;align-items:center;gap:8px}
.reading-list{list-style:none;padding:0;margin:8px 0 20px}
.toc-topic{margin:28px 0 36px}.toc-topic h2{margin-bottom:4px}
.toc{list-style:none;counter-reset:toc;padding:0;margin:12px 0 10px;border-top:1px solid var(--line)}
.toc li{counter-increment:toc;border-bottom:1px solid var(--line)}
.toc a{display:flex;align-items:baseline;gap:10px;padding:11px 6px;text-decoration:none;color:var(--fg)}
.toc a::before{content:counter(toc);content:counter(toc) / "";color:var(--muted);min-width:1.4em;text-align:right;font-variant-numeric:tabular-nums}
.toc a:hover,.toc a:focus-visible{background:color-mix(in srgb,var(--accent) 10%,transparent)}
.toc a:hover .toc-t{text-decoration:underline}
.toc-t{color:var(--accent)}
.toc-lead{flex:1;min-width:12px;border-bottom:1px dotted var(--muted);opacity:.5;transform:translateY(-4px)}
.toc-min{color:var(--muted);font-size:.875rem;white-space:nowrap;font-variant-numeric:tabular-nums}
.reading-list li{padding:10px 0;border-bottom:1px solid var(--line)}
.reading-list .note{margin-left:6px}
.search{margin:8px 0 24px}
.search label{display:block;margin-bottom:6px}
.search-row{display:flex;gap:8px;align-items:stretch}
.search-row input{flex:1;min-width:0}
.reading h2{font-size:1.15rem;margin-top:1.6em}
.reading p,.reading li{line-height:1.6}
.based-on{margin-top:2em;padding-top:8px;border-top:1px solid var(--line);font-size:.92rem;color:var(--muted)}
.reading-fig{margin:20px 0;padding:14px;background:var(--surface);border:1px solid var(--line);border-radius:10px}
.reading-fig figcaption{font-size:.92rem;color:var(--muted);margin-top:8px}
.fig-svg{display:block;width:100%;max-width:420px;height:auto;margin:0 auto}
.fig-bg{fill:color-mix(in srgb,var(--accent) 9%,var(--surface))}
.fig-hill{fill:color-mix(in srgb,var(--accent) 22%,var(--surface))}
.fig-grass{fill:color-mix(in srgb,var(--accent) 45%,var(--surface))}
.fig-grass-deep{fill:color-mix(in srgb,var(--accent) 80%,var(--surface))}
.fig-blade{fill:none;stroke:color-mix(in srgb,var(--accent) 80%,var(--surface));stroke-width:2;stroke-linecap:round}
.fig-water{fill:color-mix(in srgb,var(--k-thought) 26%,var(--surface))}
.fig-ripple{fill:none;stroke:color-mix(in srgb,var(--k-thought) 60%,var(--surface));stroke-width:2;stroke-linecap:round}
.fig-mat{fill:color-mix(in srgb,var(--k-thought) 55%,var(--surface))}
.fig-sun{fill:color-mix(in srgb,var(--k-journal) 45%,var(--surface))}
.fig-sand{fill:none;stroke:color-mix(in srgb,var(--k-journal) 45%,var(--surface));stroke-width:2.5;stroke-dasharray:1 5;stroke-linecap:round}
.fig-glow{fill:var(--k-journal);fill-opacity:.28;stroke:var(--k-journal);stroke-width:2}
.fig-skin{fill:color-mix(in srgb,var(--k-journal) 55%,var(--surface))}
.fig-legs{fill:color-mix(in srgb,var(--accent) 60%,var(--fg))}
.fig-limb{fill:none;stroke:var(--accent);stroke-width:7;stroke-linecap:round}
.fig-limb-dark{fill:none;stroke:color-mix(in srgb,var(--accent) 60%,var(--fg));stroke-width:7;stroke-linecap:round}
.fig-warm{fill:var(--k-journal)}
.fig-rust{fill:var(--k-goals)}
.fig-rose{fill:var(--k-values)}
.fig-muted-fill{fill:var(--muted)}
.fig-edge{stroke:var(--surface);stroke-width:3;stroke-linejoin:round;paint-order:stroke}
.fig-ring{fill:var(--accent);opacity:.13}
.fig-dot{fill:var(--surface);stroke:var(--muted);stroke-width:2}
.fig-glass{fill:var(--surface);stroke:var(--muted);stroke-width:2}
.fig-badge{fill:var(--surface);stroke:var(--line);stroke-width:1.5}
.fig-line-accent{fill:none;stroke:var(--accent);stroke-width:3;stroke-linecap:round}
.fig-line-muted{fill:none;stroke:var(--muted);stroke-width:2;stroke-linecap:round}
.fig-dashed{stroke-dasharray:6 6}
.fig-dotted{stroke-dasharray:1 5}
.fig-accent-fill{fill:var(--accent)}
.fig-cloud{fill:var(--surface);stroke:var(--muted);stroke-width:2}
.fig-vein{fill:none;stroke:var(--surface);stroke-width:1.5;stroke-linecap:round}
.fig-venn{fill-opacity:.22;stroke-width:2}
.fig-venn-a{fill:var(--accent);stroke:var(--accent)}
.fig-venn-b{fill:var(--k-thought);stroke:var(--k-thought)}
.fig-venn-c{fill:var(--k-values);stroke:var(--k-values)}
.fig-num{fill:var(--fg);font:600 14px system-ui,sans-serif}
.fig-num-on-accent{fill:var(--accent-fg)}
@media (max-width:760px){.shield-wrap{grid-template-columns:1fr}.shield-fig{max-width:260px;margin:0 auto;width:100%}.shield-parts,.shield-print-parts{grid-template-columns:1fr}}
@media print{.no-print{display:none}.shield-svg{color:#000}.shield-print-parts{grid-template-columns:1fr 1fr}}
`;

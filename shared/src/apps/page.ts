// The page an app runs in: one HTML document with the widgets, shown in a frame
// that has no internet access and can't reach the rest of Thingkin. Data goes in and
// out as messages, which the store checks. Saved as a file, the same page keeps its
// data in the browser instead.
import { widgetTitle, type MiniApp } from "./spec";
import type { AppData, AppRequest, MiniAppStore } from "./store";

export interface PageColors {
  bg: string;
  panel: string;
  panel2: string;
  border: string;
  text: string;
  muted: string;
  accent: string;
  accentFill: string;
  onAccent: string;
  danger: string;
}

const LIGHT: PageColors = { bg: "#ffffff", panel: "#ffffff", panel2: "#f0f0f0", border: "#cccccc", text: "#000000", muted: "#565656", accent: "#000000", accentFill: "#000000", onAccent: "#ffffff", danger: "#c81e1e" };

/** Text that can stand inside a script element. */
const json = (v: unknown) => JSON.stringify(v).replace(/</g, "\\u003c").replace(/\u2028|\u2029/g, " ");
const escape = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/"/g, "&quot;");

/** `standalone`: a file of its own, for any browser. */
export function appPage(app: MiniApp, data: AppData, options: { colors?: PageColors; dark?: boolean; standalone?: boolean } = {}): string {
  const c = options.colors ?? LIGHT;
  const { previous: _p, ...spec } = app;
  const custom = app.widgets.flatMap((w) => (w.kind === "page" ? [w.html] : []));
  const boot = {
    app: { ...spec, widgets: spec.widgets.map((w) => ({ ...(w.kind === "page" ? { kind: "page" } : w), title: widgetTitle(w) })) },
    data,
    standalone: !!options.standalone,
  };
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data: blob:; media-src data: blob:; font-src data:; form-action 'none'; base-uri 'none'">
<meta name="viewport" content="width=device-width, initial-scale=1, viewport-fit=cover">
<title>${escape(app.name)}</title>
<style>:root{--bg:${c.bg};--panel:${c.panel};--panel-2:${c.panel2};--border:${c.border};--text:${c.text};--muted:${c.muted};--accent:${c.accent};--accent-fill:${c.accentFill};--on-accent:${c.onAccent};--danger:${c.danger};color-scheme:${options.dark ? "dark" : "light"}}
${CSS}</style>
</head>
<body>
<script>window.__app=${json(boot)};
${RUNTIME}</script>
${options.standalone ? `<h1 class="cb-name">${escape(app.icon)} ${escape(app.name)}</h1>\n` : ""}<div id="cb-app"></div>
${custom.join("\n")}
<script>window.__start()</script>
</body>
</html>`;
}

const CSS = String.raw`*{box-sizing:border-box}
html{-webkit-text-size-adjust:100%}
body{margin:0;background:var(--bg);color:var(--text);font:15px/1.5 system-ui,-apple-system,"Segoe UI",Roboto,sans-serif;padding:12px 16px calc(24px + env(safe-area-inset-bottom));max-width:760px;margin-inline:auto}
#cb-app{display:flex;flex-direction:column;gap:14px}
#cb-app:empty{display:none}
.cb-name{font-size:1.35rem;margin:8px 0 16px}
.cb-row{display:grid;grid-template-columns:repeat(auto-fit,minmax(140px,1fr));gap:10px}
.cb-card{background:var(--panel);border:1px solid var(--border);border-radius:14px;padding:16px}
.cb-card h2{font-size:1rem;font-weight:600;margin:0 0 12px}
.cb-head{display:flex;align-items:center;justify-content:space-between;margin-bottom:6px}.cb-head h2{margin:0}
.cb-label{color:var(--muted);font-size:.87rem}
.cb-big{font-size:1.65rem;font-weight:600;letter-spacing:-.02em;overflow-wrap:anywhere;line-height:1.3}
.cb-btn{font:inherit;font-weight:500;border:0;border-radius:10px;padding:10px 16px;background:var(--panel-2);color:var(--text);cursor:pointer;transition:background-color .12s,transform .12s}
.cb-btn:active{transform:scale(.98)}
.cb-btn.main{background:var(--accent-fill);color:var(--on-accent)}
.cb-btn.bad{background:none;color:var(--danger)}
.cb-btn.small{padding:7px 13px}
.cb-fields{display:grid;gap:12px}
.cb-fields label{display:grid;gap:5px;color:var(--muted);font-size:.87rem}
.cb-fields label.check{display:flex;align-items:center;gap:10px;color:var(--text);font-size:1rem}
.cb-in{font:inherit;font-size:16px;color:var(--text);background:var(--panel-2);border:1px solid transparent;border-radius:10px;padding:10px 12px;width:100%;min-width:0}
.cb-in:focus{outline:none;border-color:var(--accent)}
.cb-err{color:var(--danger);font-size:.9rem;min-height:0}
.cb-actions{display:flex;gap:8px;margin-top:14px}
.cb-item{display:flex;align-items:center;gap:12px;width:100%;border-top:1px solid var(--border);padding:10px 0;min-height:52px}
.cb-item:first-child{border-top:0}
.cb-open{flex:1;min-width:0;display:flex;align-items:center;gap:12px;font:inherit;color:inherit;text-align:left;background:none;border:0;padding:0;cursor:pointer}
.cb-main{flex:1;min-width:0;overflow-wrap:anywhere}
.cb-sub{color:var(--muted);font-size:.87rem}
.cb-done{color:var(--muted);text-decoration:line-through}
.cb-val{font-variant-numeric:tabular-nums;font-weight:500;white-space:nowrap}
input[type=checkbox]{width:22px;height:22px;accent-color:var(--accent-fill);flex-shrink:0;margin:0}
.cb-empty{color:var(--muted);padding:8px 0}
.cb-bars{display:grid;grid-template-columns:minmax(60px,max-content) 1fr max-content;gap:8px 12px;align-items:center;font-size:.9rem}
.cb-bars span:first-child{overflow-wrap:anywhere}
.cb-bar{height:14px;border-radius:0 4px 4px 0;background:var(--accent-fill);min-width:2px}
.cb-tip{color:var(--muted);font-size:.87rem;min-height:1.4em;margin-bottom:4px;font-variant-numeric:tabular-nums}
.cb-plot{display:block;width:100%;height:140px;touch-action:pan-y}
.cb-axis{display:flex;justify-content:space-between;color:var(--muted);font-size:.8rem;margin-top:4px}
.cb-late{color:var(--danger)}
.cb-toast{position:fixed;left:16px;right:16px;bottom:calc(20px + env(safe-area-inset-bottom));margin:auto;width:fit-content;max-width:calc(100% - 32px);padding:12px 18px;border-radius:12px;background:var(--text);color:var(--bg);z-index:10;animation:cb-up .2s}
.cb-sheet{position:fixed;inset:0;background:rgb(0 0 0/.45);display:flex;align-items:flex-end;justify-content:center;z-index:9;animation:cb-fade .18s}
.cb-sheet>form{background:var(--panel);border-radius:18px 18px 0 0;padding:20px 0 calc(16px + env(safe-area-inset-bottom));width:100%;max-width:560px;max-height:calc(100% - 12px);display:flex;flex-direction:column;animation:cb-up .22s cubic-bezier(.2,0,0,1)}
/* Only the fields scroll: the title and the buttons stay in view above the keyboard. */
.cb-sheet>form>*{flex-shrink:0;margin-inline:16px}
.cb-sheet .cb-fields{flex:1 1 auto;min-height:0;overflow:auto;overscroll-behavior:contain;margin-inline:0;padding:2px 16px}
.cb-sheet h2{font-size:1.1rem;font-weight:600;margin-block:0 12px}
.cb-tools{display:flex;gap:8px}
.cb-btn.on{background:var(--accent-fill);color:var(--on-accent)}
.cb-filter:not([hidden]){display:grid}
.cb-filter{gap:12px;background:var(--panel-2);border-radius:12px;padding:14px;margin:8px 0}
.cb-filter .cb-in,.cb-filter .cb-btn{background:var(--panel)}
.cb-filter .cb-btn.on{background:var(--accent-fill)}
.cb-filter label,.cb-group{display:grid;gap:5px;color:var(--muted);font-size:.87rem;min-width:0}
.cb-pair{display:grid;grid-template-columns:1fr 1fr;gap:8px}
.cb-options{display:flex;flex-wrap:wrap;gap:6px}
.cb-found{display:flex;align-items:center;justify-content:space-between;gap:8px;color:var(--muted);font-size:.9rem;padding:4px 0}
:focus-visible{outline:2px solid var(--accent);outline-offset:2px}
@keyframes cb-fade{from{opacity:0}}@keyframes cb-up{from{transform:translateY(24px);opacity:0}}
@media (prefers-reduced-motion:reduce){*{animation:none!important;transition:none!important}}`;

const RUNTIME = String.raw`(function(){
"use strict";
var B=window.__app, app=B.app, rows=B.data.rows||{}, kept=B.data.kept||{};
var listeners=[], waiting={}, n=0, updates=[];
var shell=window.ReactNativeWebView||null, framed=!B.standalone;
function post(m){ if(shell) shell.postMessage(JSON.stringify(m)); else parent.postMessage(m,"*"); }
var disk=null; if(B.standalone){ try{ disk=window.localStorage; var had=disk.getItem("crewbit-app-"+app.id); if(had){ had=JSON.parse(had); rows=had.rows||{}; kept=had.kept||{}; } }catch(e){ disk=null; } }
function newId(){ return "row_"+Date.now().toString(36)+Math.random().toString(36).slice(2,8); }
function tableOf(name){ name=String(name).toLowerCase(); for(var i=0;i<app.tables.length;i++) if(app.tables[i].name===name) return app.tables[i]; return null; }
function own(req){
  if(req.op==="keep"){ if(req.value===null) delete kept[req.key]; else kept[req.key]=req.value; }
  else {
    var list=(rows[req.table]||[]).slice();
    if(req.op==="add"){ var row=Object.assign({},req.values,{id:newId(),at:Date.now()}); list.push(row); }
    else list=req.op==="remove"?list.filter(function(r){return r.id!==req.row}):list.map(function(r){return r.id===req.row?Object.assign({},r,req.values):r});
    rows=Object.assign({},rows); rows[req.table]=list;
  }
  if(disk) disk.setItem("crewbit-app-"+app.id,JSON.stringify({rows:rows,kept:kept}));
  changed(); return Promise.resolve(row||null);
}
function ask(req){
  if(!framed) return own(req);
  var id=++n; return new Promise(function(ok,no){ waiting[id]={ok:ok,no:no}; post({crewbit:1,id:id,req:req}); });
}
function changed(){ updates.concat(listeners).forEach(function(f){ try{f()}catch(e){ problem(e&&e.message||e) } }); }
window.__receive=function(m){
  if(m.type==="data"){ rows=m.data.rows||{}; kept=m.data.kept||{}; changed(); }
  else if(m.type==="add"){ var first=app.widgets.filter(function(w){return w.kind==="list"||w.kind==="form"})[0]; if(first&&!document.querySelector(".cb-sheet")) sheet(tableOf(first.table)); }
  else if(m.type==="done"&&waiting[m.id]){ var w=waiting[m.id]; delete waiting[m.id]; if(m.error) w.no(new Error(m.error)); else w.ok(m.row||null); }
};
if(framed&&!shell) window.addEventListener("message",function(e){ if(e.source===parent&&e.data&&e.data.crewbit) window.__receive(e.data); });
/* Pop-ups would block the whole of Thingkin, for ever if a page keeps opening them. */
var tipEl; window.alert=function(t){ if(!tipEl){ tipEl=h("div",{className:"cb-toast",role:"status"}); document.body.appendChild(tipEl); } tipEl.textContent=String(t); tipEl.style.display=""; clearTimeout(tipEl.t); tipEl.t=setTimeout(function(){ tipEl.style.display="none"; },3500); };
window.confirm=function(){ return true; }; window.prompt=function(q,d){ return d===undefined?"":d; };
var told={}; function problem(text){ text=String(text).slice(0,300); if(told[text]||!framed) return; told[text]=1; post({crewbit:1,problem:text}); }
window.addEventListener("error",function(e){ problem(e.message+(e.lineno?" (line "+e.lineno+")":"")); });
window.addEventListener("unhandledrejection",function(e){ problem(e.reason&&e.reason.message||e.reason); });
document.addEventListener("securitypolicyviolation",function(e){ problem("It tries to load something from the internet, which apps can't do: "+(e.blockedURI||e.violatedDirective)); });

/* For custom pages. */
window.crewbit={
  tables:app.tables,
  table:function(name){
    if(!tableOf(name)) throw new Error("There is no table called "+name);
    name=String(name).toLowerCase();
    return { all:function(){ return (rows[name]||[]).map(function(r){return Object.assign({},r)}); },
      add:function(v){ return ask({op:"add",table:name,values:v}); },
      update:function(id,v){ return ask({op:"update",table:name,row:id,values:v}); },
      remove:function(id){ return ask({op:"remove",table:name,row:id}); } };
  },
  onChange:function(f){ listeners.push(f); }
};
/* Pages often use localStorage; here it is kept with the app's data. */
if(framed||disk){ try{ Object.defineProperty(window,"localStorage",{configurable:true,value:{
  getItem:function(k){ k=String(k); return Object.prototype.hasOwnProperty.call(kept,k)?kept[k]:null; },
  setItem:function(k,v){ kept[String(k)]=String(v); ask({op:"keep",key:String(k),value:String(v)}).catch(function(e){problem(e.message)}); },
  removeItem:function(k){ delete kept[String(k)]; ask({op:"keep",key:String(k),value:null}).catch(function(){}); },
  clear:function(){ Object.keys(kept).forEach(this.removeItem); },
  key:function(i){ var k=Object.keys(kept)[i]; return k===undefined?null:k; }, get length(){ return Object.keys(kept).length; }
}}); }catch(e){} }

function h(tag,props){ var el=document.createElement(tag); for(var k in props||{}){ var v=props[k]; if(k==="on") for(var ev in v) el.addEventListener(ev,v[ev]); else if(k==="text") el.textContent=v; else if(k in el&&k!=="list") el[k]=v; else el.setAttribute(k,v); } for(var i=2;i<arguments.length;i++) if(arguments[i]) el.appendChild(arguments[i]); return el; }
function cap(s){ return s.charAt(0).toUpperCase()+s.slice(1); }
function pad(x){ return (x<10?"0":"")+x; }
function iso(d){ return d.getFullYear()+"-"+pad(d.getMonth()+1)+"-"+pad(d.getDate()); }
function dateOf(s){ var m=/^(\d{4})-(\d{2})-(\d{2})/.exec(s||""); return m?new Date(+m[1],m[2]-1,+m[3]):null; }
function field(t,name){ return t.fields.filter(function(f){return f.name===name})[0]; }
function isNum(f){ return f&&(f.type==="number"||f.type==="money"); }
function num(v,f){ if(v===null||v===undefined||!isFinite(v)) return "–"; var money=f&&f.type==="money"; var s=Math.abs(v).toLocaleString(undefined,money?{minimumFractionDigits:/[¥₩]/.test(app.currency||"")?0:2,maximumFractionDigits:2}:{maximumFractionDigits:2}); return (v<0?"−":"")+(money&&app.currency?app.currency:"")+s; }
function show(f,v){ if(v===null||v===undefined||v==="") return ""; if(isNum(f)) return num(v,f); if(f.type==="time"){ var c=/^(\d{2}):(\d{2})$/.exec(v); return c?new Date(2024,0,1,+c[1],+c[2]).toLocaleTimeString(undefined,{hour:"numeric",minute:"2-digit"}):""; } if(f.type==="yesno") return v?cap(f.name):""; if(f.type==="date"){ var d=dateOf(v); if(!d) return ""; if(v===iso(new Date())) return "Today"; return d.toLocaleDateString(undefined,{month:"short",day:"numeric",year:d.getFullYear()===1904||d.getFullYear()===new Date().getFullYear()?undefined:"numeric"}); } return String(v); }
/* As in todo.ts: what makes a list one of things to do, and their order. */
/*turn*/function todoOf(t){ var tick=t.fields.filter(function(f){return f.type==="yesno"})[0], due=t.fields.filter(function(f){return f.type==="date"})[0];
  if(!tick||!due||!(/\b(done|complete\w*|finish\w*|tick\w*|check\w*|handled)\b/.test(tick.name)||/\b(due|deadline|by|when|remind\w*)\b/.test(due.name))) return null;
  return {tick:tick.name,due:due.name,time:t.fields.filter(function(f){return f.type==="time"})[0],priority:t.fields.filter(function(f){return f.type==="choice"&&/\b(priority|importance|urgency)\b/.test(f.name)})[0]}; }
function inTurn(o,list){
  function day(r){ var v=r[o.due]; return typeof v==="string"&&/^\d{4}-\d{2}-\d{2}/.test(v)?v.slice(0,10):""; }
  function by(a,b){ return a<b?-1:a>b?1:0; }
  function time(r){ return o.time&&r[o.time.name]||"99"; }
  function rank(r){ var i=o.priority?o.priority.options.indexOf(r[o.priority.name]):-1; return i<0?99:i; }
  return list.slice().sort(function(a,b){ var d=!!a[o.tick]-!!b[o.tick]; if(d) return d; if(a[o.tick]) return by(day(b),day(a))||b.at-a.at; return by(day(a)||"9999",day(b)||"9999")||by(time(a),time(b))||rank(a)-rank(b)||b.at-a.at; });
}/*end turn*/
function late(o,r){ var v=r[o.due]; return !!o&&!r[o.tick]&&!!v&&v.slice(0,10)<iso(new Date()); }
function dayOf(t,r){ var f=t.fields.filter(function(x){return x.type==="date"})[0]; return f?dateOf(r[f.name]):new Date(r.at); }
function weekStart(d){ var x=new Date(d.getFullYear(),d.getMonth(),d.getDate()); x.setDate(x.getDate()-(x.getDay()+6)%7); return x; }
function during(t,when){ var now=new Date(); return (rows[t.name]||[]).filter(function(r){ if(when==="all") return true; if(when==="late") return late(todoOf(t),r); var d=dayOf(t,r); if(!d) return false; if(when==="today") return iso(d)===iso(now); if(when==="week") return iso(weekStart(d))===iso(weekStart(now)); return d.getFullYear()===now.getFullYear()&&d.getMonth()===now.getMonth(); }); }
/* As in people.ts: whoever has their birthday next comes first. */
function birthOf(t){ return t.fields.filter(function(f){return f.type==="date"&&/\b(birthday|birth|born)\b/.test(f.name)})[0]; }
function untilBirthday(v){ var b=dateOf(v); if(!b) return 999; var n=new Date(), a=new Date(n.getFullYear(),n.getMonth(),n.getDate()), d=new Date(a.getFullYear(),b.getMonth(),b.getDate()); if(d<a) d=new Date(a.getFullYear()+1,b.getMonth(),b.getDate()); return Math.round((d-a)/864e5); }
function newest(t){ var born=birthOf(t); if(born) return (rows[t.name]||[]).slice().sort(function(a,b){ return untilBirthday(a[born.name])-untilBirthday(b[born.name]); }); return (rows[t.name]||[]).slice().sort(function(a,b){ var x=dayOf(t,a),y=dayOf(t,b); return (y?+y:0)-(x?+x:0)||b.at-a.at; }); }
function resultOf(t){ return t.fields.filter(function(f){ return f.type==="choice"&&f.options.indexOf("Deposit")>=0&&f.options.indexOf("Withdrawal")>=0; })[0]; }
function net(list,w){ return Math.round(list.reduce(function(a,r){ return a+(+r[w.field]||0)-(+r[w.less]||0); },0)*100)/100; }
function measure(list,how,name){ if(how==="count") return list.length; var v=list.map(function(r){return r[name]}).filter(function(x){return typeof x==="number"}); if(!v.length) return how==="sum"?0:null; var s=v.reduce(function(a,b){return a+b},0); return how==="average"?s/v.length:Math.round(s*1e6)/1e6; }

/* As fits() in filter.ts. */
/*fit*/function fit(t,r,F,now){
  function at(n){ var d=new Date(now.getFullYear(),now.getMonth(),now.getDate()+n); return d.getFullYear()+"-"+("0"+(d.getMonth()+1)).slice(-2)+"-"+("0"+d.getDate()).slice(-2); }
  var tick=t.fields.filter(function(f){return f.type==="yesno"})[0];
  return t.fields.every(function(f){ var x=F[f.name], v=r[f.name]; if(!x) return true;
    if(f.type==="choice") return x.options.indexOf(v)>=0;
    if(f.type==="yesno") return !!v===x.yes;
    if(f.type==="number"||f.type==="money") return typeof v==="number"&&(x.min===undefined||v>=x.min)&&(x.max===undefined||v<=x.max);
    if(f.type!=="date") return String(v===null||v===undefined?"":v).toLowerCase().indexOf(x.text.toLowerCase())>=0;
    var m=-((now.getDay()+6)%7); if(x.when==="none"||!v) return x.when==="none"&&!v;
    return x.when==="overdue"?v<at(0)&&!(tick&&r[tick.name]):x.when==="today"?v===at(0):x.when==="tomorrow"?v===at(1):x.when==="yesterday"?v===at(-1):x.when==="week"?v>=at(m)&&v<=at(m+6):v.slice(0,7)===at(0).slice(0,7); });
}/*end*/
/* The panel that sets what a list shows; F is changed in place. */
function filterPanel(t,F,done){
  var box=h("div",{className:"cb-filter"});
  function set(name,x){ if(x) F[name]=x; else delete F[name]; done(); }
  function choose(f,pairs,read){ var el=h("select",{className:"cb-in",on:{change:function(){ set(f.name,el.value?read(el.value):null); }}}); [["","Any"]].concat(pairs).forEach(function(p){ el.appendChild(h("option",{value:p[0],text:p[1]})); }); return h("label",{text:cap(f.name)},el); }
  t.fields.forEach(function(f){
    if(f.type==="time") return;
    if(f.type==="choice"){ var row=h("div",{className:"cb-options"}); f.options.forEach(function(o){ var b=h("button",{type:"button",className:"cb-btn small",text:o,"aria-pressed":"false",on:{click:function(){ var had=F[f.name]?F[f.name].options:[], now=f.options.filter(function(y){return (y===o)!==(had.indexOf(y)>=0)}); b.classList.toggle("on"); b.setAttribute("aria-pressed",String(now.indexOf(o)>=0)); set(f.name,now.length?{options:now}:null); }}}); row.appendChild(b); }); var g=h("div",{className:"cb-group",role:"group",text:cap(f.name)},row); g.setAttribute("aria-label",cap(f.name)); box.appendChild(g); }
    else if(f.type==="yesno") box.appendChild(choose(f,[["yes","Yes"],["no","No"]],function(v){return {yes:v==="yes"}}));
    else if(f.type==="date") box.appendChild(choose(f,[["overdue","Overdue"],["today","Today"],["tomorrow","Tomorrow"],["yesterday","Yesterday"],["week","This week"],["month","This month"],["none","No date"]],function(v){return {when:v}}));
    else if(isNum(f)){ var ends=["min","max"].map(function(k){ var el=h("input",{className:"cb-in",type:"text",autocomplete:"off",placeholder:k==="min"?"At least":"At most",on:{input:function(){ var x=Object.assign({},F[f.name]), n=parseFloat(el.value.replace(",",".")); if(isNaN(n)) delete x[k]; else x[k]=n; set(f.name,Object.keys(x).length?x:null); }}}); el.setAttribute("inputmode","decimal"); el.setAttribute("aria-label",cap(f.name)+(k==="min"?": at least":": at most")); return el; }); box.appendChild(h("div",{className:"cb-group",text:cap(f.name)},h("div",{className:"cb-pair"},ends[0],ends[1]))); }
    else { var el=h("input",{className:"cb-in",type:"text",autocomplete:"off",placeholder:"Contains…",on:{input:function(){ var s=el.value.trim(); set(f.name,s?{text:s}:null); }}}); box.appendChild(h("label",{text:cap(f.name)},el)); }
  });
  return box;
}

/* A set of inputs for a table's fields. */
function inputs(t,row){
  var els={}, box=h("div",{className:"cb-fields"});
  t.fields.forEach(function(f){
    var v=row?row[f.name]:(f.type==="date"&&!birthOf(t)?iso(new Date()):null), el;
    if(f.type==="choice"){ el=h("select",{className:"cb-in"}); [""].concat(f.options).forEach(function(o){ el.appendChild(h("option",{value:o,text:o||"Choose…"})); }); el.value=v||""; }
    else if(f.type==="long") { el=h("textarea",{className:"cb-in",rows:3}); el.value=v||""; }
    else if(f.type==="yesno") { el=h("input",{type:"checkbox"}); el.checked=!!v; }
    else { el=h("input",{className:"cb-in",type:f.type==="date"||f.type==="time"?f.type:"text",autocomplete:"off"}); if(isNum(f)) el.setAttribute("inputmode","decimal"); el.value=v===null||v===undefined?"":v; }
    els[f.name]=el;
    box.appendChild(f.type==="yesno"?h("label",{className:"check"},el,document.createTextNode(cap(f.name))):h("label",{text:cap(f.name)},el));
  });
  return { box:box, read:function(){ var o={}; t.fields.forEach(function(f){ var el=els[f.name]; if(f.type==="yesno") o[f.name]=el.checked; else if(isNum(f)){ var s=el.value.replace(/\s/g,""); if(/^-?\d+,\d{1,2}$/.test(s)) s=s.replace(",","."); s=s.replace(/,/g,"").replace(/^[^\d.-]+/,""); if(el.value.trim()&&(!s||isNaN(+s))) throw new Error(cap(f.name)+" has to be a number."); o[f.name]=s?+s:null; } else o[f.name]=el.value.trim()||null; }); return o; },
    clear:function(){ t.fields.forEach(function(f){ if(f.type==="yesno") els[f.name].checked=false; else if(f.type!=="date") els[f.name].value=""; }); }, first:function(){ return box.querySelector("input,select,textarea"); } };
}
function sheet(t,row){
  var f=inputs(t,row), err=h("div",{className:"cb-err",role:"alert"});
  function close(){ bg.remove(); if(back&&back.isConnected) back.focus(); }
  var back=document.activeElement;
  var form=h("form",{on:{submit:function(e){ e.preventDefault(); err.textContent=""; var v; try{ v=f.read(); if(!row&&Object.keys(v).every(function(k){return v[k]===null||v[k]===false||(field(t,k).type==="date")})&&t.fields.some(function(x){return x.type!=="date"})) throw new Error("Fill in something first."); }catch(x){ err.textContent=x.message; return; } ask(row?{op:"update",table:t.name,row:row.id,values:v}:{op:"add",table:t.name,values:v}).then(close,function(x){ err.textContent=x.message; }); }}},
    h("h2",{text:row?"Change entry":"Add to "+t.name}),f.box,err,
    h("div",{className:"cb-actions"},h("button",{className:"cb-btn main",text:row?"Save":"Add"}),h("button",{type:"button",className:"cb-btn",text:"Cancel",on:{click:close}}),
      row&&h("button",{type:"button",className:"cb-btn bad",text:"Delete",on:{click:function(e){ var b=e.currentTarget; if(b.dataset.sure){ ask({op:"remove",table:t.name,row:row.id}).then(close,function(x){err.textContent=x.message}); } else { b.dataset.sure=1; b.textContent="Really delete?"; } }}})));
  var bg=h("div",{className:"cb-sheet",on:{click:function(e){ if(e.target===bg) close(); },keydown:function(e){ if(e.key==="Escape") close(); }}},form);
  form.setAttribute("role","dialog"); form.setAttribute("aria-modal","true"); document.body.appendChild(bg);
  var a=f.first(); if(a&&!row) a.focus();
}

var make={
  total:function(w){ var t=tableOf(w.table), f=w.field&&field(t,w.field), big=h("div",{className:"cb-big"});
    updates.push(function(){ var v; if(w.how==="latest"){ var r=newest(t).filter(function(x){return typeof x[w.field]==="number"})[0]; v=r?r[w.field]:null; } else if(w.less){ var list=during(t,w.when); if(w.when!=="all") list=list.filter(function(r){ return !/^(Open|Deposit|Withdrawal)$/.test(r[resultOf(t).name]||"Open"); }); v=net(list,w); } else v=measure(during(t,w.when),w.how,w.field); big.textContent=num(v,f); });
    return h("div",{className:"cb-card"},h("div",{className:"cb-label",text:w.title}),big); },
  form:function(w){ var t=tableOf(w.table), f=inputs(t), err=h("div",{className:"cb-err",role:"alert"});
    return h("form",{className:"cb-card",on:{submit:function(e){ e.preventDefault(); err.textContent=""; try{ var v=f.read(); }catch(x){ err.textContent=x.message; return; } ask({op:"add",table:t.name,values:v}).then(function(){ f.clear(); },function(x){ err.textContent=x.message; }); }}},h("h2",{text:w.title}),f.box,err,h("div",{className:"cb-actions"},h("button",{className:"cb-btn main",text:"Add"}))); },
  list:function(w){ var t=tableOf(w.table), max=30, query="", F={}, panel=null, slot=h("div"), found=h("div",{className:"cb-found"});
    var tick=t.fields.filter(function(f){return f.type==="yesno"})[0], name=t.fields.filter(function(f){return f.type==="text"})[0]||t.fields.filter(function(f){return f.type==="choice"||f.type==="long"})[0]||t.fields[0];
    var amount=t.fields.filter(function(f){return isNum(f)&&f!==name}).sort(function(a,b){return (b.type==="money")-(a.type==="money")})[0];
    var both=app.widgets.filter(function(x){ return x.table===w.table&&x.less; })[0];
    var box=h("div"), search=h("input",{className:"cb-in",type:"search",placeholder:"Search",on:{input:function(){ query=search.value.toLowerCase(); draw(); }}}); search.setAttribute("aria-label","Search "+t.name);
    var by=h("button",{type:"button",className:"cb-btn small",text:"Filter",on:{click:function(){ if(!panel) slot.appendChild(panel=filterPanel(t,F,draw)); else panel.hidden=!panel.hidden; by.setAttribute("aria-expanded",String(!panel.hidden)); }}}); by.setAttribute("aria-expanded","false");
    var clear=h("button",{type:"button",className:"cb-btn small",text:"Clear",on:{click:function(){ F={}; if(panel){ var shut=panel.hidden; panel.remove(); slot.appendChild(panel=filterPanel(t,F,draw)); panel.hidden=shut; } draw(); }}});
    function draw(){ var o=todoOf(t), all=o?inTurn(o,rows[t.name]||[]):newest(t), set=Object.keys(F).length>0; if(tick&&!o) all.sort(function(a,b){return !!a[tick.name]-!!b[tick.name]}); search.style.display=all.length>8?"":"none"; by.style.display=all.length||set?"":"none"; by.className="cb-btn small"+(set?" on":"");
      if(set){ var today=new Date(); all=all.filter(function(r){ return fit(t,r,F,today); }); }
      found.textContent=""; found.style.display=set?"":"none"; if(set){ found.appendChild(h("span",{text:[all.length+" found"].concat(t.fields.filter(isNum).map(function(f){return cap(f.name)+" "+num(measure(all,"sum",f.name),f)})).join(" · ")})); found.appendChild(clear); }
      if(query) all=all.filter(function(r){ return t.fields.some(function(f){ return show(f,r[f.name]).toLowerCase().indexOf(query)>=0; }); });
      box.textContent=""; if(!all.length) box.appendChild(h("div",{className:"cb-empty",text:set?"Nothing fits the filter.":query?"Nothing found.":"Nothing here yet. Tap Add to start."}));
      all.slice(0,max).forEach(function(r){
        var done=tick&&r[tick.name], sub=t.fields.filter(function(f){return f!==name&&f!==amount&&f!==tick&&!(both&&f.name===both.field)}).map(function(f){ var s=show(f,r[f.name]); return birthOf(t)&&s?(f.type==="choice"&&s==="No"?"":f.type==="date"&&f!==birthOf(t)?cap(f.name)+" "+s.replace(/^(To|Yester)day$/,function(x){return x.toLowerCase()}):s):s; }).filter(Boolean).join(" · "), title=show(name,r[name.name])||"(no "+name.name+")";
        var check=tick&&h("input",{type:"checkbox",checked:!!done,on:{change:function(e){ var v={}; v[tick.name]=e.currentTarget.checked; ask({op:"update",table:t.name,row:r.id,values:v}).catch(function(x){problem(x.message)}); }}}); if(check) check.setAttribute("aria-label",cap(tick.name)+": "+title);
        box.appendChild(h("div",{className:"cb-item"},check,h("button",{className:"cb-open",on:{click:function(){ sheet(t,r); }}},h("div",{className:"cb-main"},h("div",{className:done?"cb-done":"",text:title}),sub&&h("div",{className:o&&late(o,r)?"cb-sub cb-late":"cb-sub",text:sub})),amount&&h("div",{className:"cb-val",text:both?(r[resultOf(t).name]!=="Open"&&net([r],both)>0?"+":"")+num(net([r],both),amount):show(amount,r[amount.name])}))));
      });
      if(all.length>max) box.appendChild(h("button",{className:"cb-btn small",text:"Show more",on:{click:function(){ max+=50; draw(); }}}));
    }
    updates.push(draw);
    return h("div",{className:"cb-card"},h("div",{className:"cb-head"},h("h2",{text:w.title}),h("div",{className:"cb-tools"},by,h("button",{className:"cb-btn small",text:"Add",on:{click:function(){ sheet(t); }}}))),slot,found,search,box); },
  chart:function(w){ var t=tableOf(w.table), f=w.field&&field(t,w.field), box=h("div");
    updates.push(function(){ box.textContent=""; var list=rows[t.name]||[];
      if(!list.length){ box.appendChild(h("div",{className:"cb-empty",text:"The chart fills in as you add entries."})); return; }
      if(["day","week","month"].indexOf(w.by)<0){
        var by=field(t,w.by), groups={}; list.forEach(function(r){ var k=show(by,r[w.by])||"None"; (groups[k]=groups[k]||[]).push(r); });
        var bars=Object.keys(groups).map(function(k){return [k,measure(groups[k],w.how,w.field)||0]}).sort(function(a,b){return b[1]-a[1]}); if(bars.length>10){ var rest=bars.slice(9).reduce(function(a,b){return a+b[1]},0); bars=bars.slice(0,9); if(w.how!=="average") bars.push(["Others",rest]); }
        var top=Math.max.apply(null,bars.map(function(b){return Math.abs(b[1])}))||1, grid=h("div",{className:"cb-bars"});
        bars.forEach(function(b){ grid.appendChild(h("span",{text:b[0]})); var bar=h("div",{className:"cb-bar"}); bar.style.width=Math.abs(b[1])/top*100+"%"; grid.appendChild(bar); grid.appendChild(h("span",{className:"cb-val",text:num(b[1],f)})); });
        box.appendChild(grid); return; }
      var start=w.by==="day"?function(d){return new Date(d.getFullYear(),d.getMonth(),d.getDate())}:w.by==="week"?weekStart:function(d){return new Date(d.getFullYear(),d.getMonth(),1)};
      var step=function(d,k){ return w.by==="month"?new Date(d.getFullYear(),d.getMonth()+k,1):new Date(d.getFullYear(),d.getMonth(),d.getDate()+k*(w.by==="week"?7:1)); };
      var cells={}, last=start(new Date()), first=last; list.forEach(function(r){ var d=dayOf(t,r); if(!d) return; d=start(d); if(d>last) last=d; if(d<first) first=d; (cells[iso(d)]=cells[iso(d)]||[]).push(r); });
      var most=w.by==="day"?30:12, few=w.by==="day"?7:6, pts=[], d=last; while(pts.length<most&&(d>=first||pts.length<few)){ pts.unshift([d,w.less?net(list.filter(function(r){ var x=dayOf(t,r); return !x||start(x)<=d; }),w):cells[iso(d)]?measure(cells[iso(d)],w.how,w.field):(w.how==="average"?null:0)]); d=step(d,-1); }
      plot(box,pts,f,w); });
    return h("div",{className:"cb-card"},h("h2",{text:w.title}),box); },
  /* The state is kept with the data, as in live.ts, so the home-screen widget and the agents work the same timer. */
  timer:function(w){ var t=tableOf(w.table), key="timer:"+w.table+"/"+w.field, tickId=0, clock=h("div",{className:"cb-big",text:"0:00"}), go=h("button",{type:"button",className:"cb-btn main",text:"Start"}), save=h("button",{type:"button",className:"cb-btn",text:"Save"});
    clock.setAttribute("role","timer");
    function state(){ try{ var s=JSON.parse(kept[key]||"{}"); return {since:+s.since||0,before:+s.before||0}; }catch(e){ return {since:0,before:0}; } }
    function set(s){ if(framed){ if(s) kept[key]=JSON.stringify(s); else delete kept[key]; } var done=ask({op:"keep",key:key,value:s?JSON.stringify(s):null}); draw(); return done.catch(function(x){problem(x.message)}); }
    function ms(){ var s=state(); return s.before+(s.since?Date.now()-s.since:0); }
    function draw(){ var on=state().since>0, all=ms(), s=Math.floor(all/1000),m=Math.floor(s/60); clock.textContent=(m>=60?Math.floor(m/60)+":"+pad(m%60):m)+":"+pad(s%60); save.style.display=all>=1000?"":"none"; go.textContent=on?"Pause":all>=1000?"Continue":"Start"; if(on&&!tickId) tickId=setInterval(draw,250); if(!on&&tickId){ clearInterval(tickId); tickId=0; } }
    go.onclick=function(){ set(state().since?{since:0,before:ms()}:{since:Date.now(),before:state().before}); };
    save.onclick=function(){ var v=Math.max(0.1,Math.round(ms()/6000)/10); set(null); var r={}; r[w.field]=/hour/.test(w.field)?Math.round(v/60*100)/100:v; t.fields.forEach(function(f){ if(f.type==="date") r[f.name]=iso(new Date()); }); ask({op:"add",table:t.name,values:r}).then(function(row){ if(row) sheet(t,row); },function(x){problem(x.message)}); };
    updates.push(draw); draw(); return h("div",{className:"cb-card"},h("div",{className:"cb-label",text:w.title}),clock,h("div",{className:"cb-actions"},go,save)); },
  calc:function(w){ var vals={}, out={}, box=h("div",{className:"cb-fields"}), res=h("div",{className:"cb-row"});
    function run(){ var env=Object.assign({},vals); w.results.forEach(function(r){ var v=calc(r.tree,env); env[r.name]=v; out[r.name].textContent=isFinite(v)?num(Math.round(v*1e6)/1e6):"–"; }); }
    w.inputs.forEach(function(x){ var key="calc:"+x.name, had=kept[key]; vals[x.name]=had!==undefined?+had:x.value; var el=h("input",{className:"cb-in",type:"text",autocomplete:"off",value:vals[x.name],on:{input:function(){ vals[x.name]=parseFloat(el.value.replace(",","."))||0; run(); },change:function(){ kept[key]=String(vals[x.name]); ask({op:"keep",key:key,value:kept[key]}).catch(function(){}); }}}); el.setAttribute("inputmode","decimal"); updates.push(function(){ if(kept[key]===undefined||document.activeElement===el||+kept[key]===vals[x.name]) return; vals[x.name]=+kept[key]||0; el.value=vals[x.name]; run(); }); box.appendChild(h("label",{text:cap(x.name)},el)); });
    w.results.forEach(function(r){ out[r.name]=h("div",{className:"cb-big"}); res.appendChild(h("div",{},h("div",{className:"cb-label",text:cap(r.name)}),out[r.name])); });
    run(); res.style.marginTop="18px"; res.setAttribute("aria-live","polite"); return h("div",{className:"cb-card"},box,res); }
};
function calc(e,env){ switch(e[0]){ case "n":return e[1]; case "v":return env[e[1]]; case "+":return calc(e[1],env)+calc(e[2],env); case "-":return calc(e[1],env)-calc(e[2],env); case "*":return calc(e[1],env)*calc(e[2],env); case "/":return calc(e[1],env)/calc(e[2],env); case "^":return Math.pow(calc(e[1],env),calc(e[2],env)); case "f":{ var a=e.slice(2).map(function(x){return calc(x,env)}); if(e[1]==="round"&&a.length>1){ var p=Math.pow(10,a[1]); return Math.round(a[0]*p)/p; } return Math[e[1]].apply(Math,a); } } }

/* Change over time: columns for totals, a line for averages. One series, so one colour and no legend. */
function plot(box,pts,f,w){
  var W=600,H=140,line=w.how==="average"||!!w.less,v=pts.map(function(p){return p[1]}).filter(function(x){return x!==null}); if(!v.length){ box.appendChild(h("div",{className:"cb-empty",text:"Nothing in this period."})); return; }
  var hi=Math.max.apply(null,v), lo=line?Math.min.apply(null,v):Math.min(0,Math.min.apply(null,v)); if(line){ var g=(hi-lo)*0.15||Math.abs(hi)*0.05||1; hi+=g; lo-=g; } if(hi===lo) hi=lo+1;
  var NS="http://www.w3.org/2000/svg"; function s(tag,a){ var el=document.createElementNS(NS,tag); for(var k in a) el.setAttribute(k,a[k]); return el; }
  var px=box.clientWidth||320; W=px; var y=function(x){return H-4-(x-lo)/(hi-lo)*(H-12)}, slot=W/pts.length;
  var svg=s("svg",{viewBox:"0 0 "+W+" "+H,"class":"cb-plot",role:"img","aria-label":w.title}), tip=h("div",{className:"cb-tip"}), marks=[];
  function when(p){ return w.by==="month"?p[0].toLocaleDateString(undefined,{month:"short",year:"numeric"}):(w.by==="week"?"Week of ":"")+p[0].toLocaleDateString(undefined,{month:"short",day:"numeric"}); }
  svg.appendChild(s("line",{x1:0,x2:W,y1:line?H-1:y(0),y2:line?H-1:y(0),stroke:"var(--border)"}));
  if(line){ var path="",on=false; pts.forEach(function(p,i){ if(p[1]===null) return; path+=(on?"L":"M")+(slot*(i+.5))+" "+y(p[1]); on=true; }); svg.appendChild(s("path",{d:path,fill:"none",stroke:"var(--accent-fill)","stroke-width":2,"stroke-linejoin":"round"})); }
  pts.forEach(function(p,i){ if(p[1]===null) return; var x=slot*(i+.5),m; if(line) m=s("circle",{cx:x,cy:y(p[1]),r:4,fill:"var(--accent-fill)",stroke:"var(--panel)","stroke-width":2}); else { var bw=Math.min(24,Math.max(2,slot-2)),top=y(Math.max(p[1],0)),bot=y(Math.min(p[1],0)),r=Math.min(4,bw/2,bot-top); m=s("path",{d:"M"+(x-bw/2)+" "+bot+"V"+(top+r)+"q0 "+-r+" "+r+" "+-r+"h"+(bw-2*r)+"q"+r+" 0 "+r+" "+r+"V"+bot+"Z",fill:"var(--accent-fill)"}); } marks[i]=m; svg.appendChild(m); });
  function pick(i){ marks.forEach(function(m,j){ if(m) m.style.opacity=i===null||i===j?1:.4; }); if(i===null){ for(i=pts.length-1;i>0&&pts[i][1]===null;i--); } tip.textContent=when(pts[i])+": "+(pts[i][1]===null?"none":num(pts[i][1],f)); }
  function at(e){ var r=svg.getBoundingClientRect(); pick(Math.max(0,Math.min(pts.length-1,Math.floor((e.clientX-r.left)/r.width*pts.length)))); }
  svg.addEventListener("pointermove",at); svg.addEventListener("pointerdown",at); svg.addEventListener("pointerleave",function(){pick(null)});
  box.appendChild(tip); box.appendChild(svg); box.appendChild(h("div",{className:"cb-axis"},h("span",{text:when(pts[0])}),h("span",{text:when(pts[pts.length-1])}))); pick(null);
}

window.__start=function(){
  var root=document.getElementById("cb-app"), row=null;
  app.widgets.forEach(function(w){ if(w.kind==="page") return; var el=make[w.kind](w); if(w.kind==="total"){ if(!row){ row=h("div",{className:"cb-row"}); root.appendChild(row); } row.appendChild(el); } else { row=null; root.appendChild(el); } });
  updates.forEach(function(f){f()});
  var wide=window.innerWidth; window.addEventListener("resize",function(){ if(window.innerWidth!==wide){ wide=window.innerWidth; updates.forEach(function(f){f()}); } });
  if(framed) post({crewbit:1,ready:1});
};
})();`;

/** What the frame gets back; an app's data is also sent whenever it changes. */
export type PageReply = { crewbit: 1; type: "add" } | { crewbit: 1; type: "data"; data: AppData } | { crewbit: 1; type: "done"; id: number; row?: unknown; error?: string };

/** Handles a message from an app's page. The page only ever reaches its own app. */
export async function answerPage(store: MiniAppStore, appId: string, message: unknown, reply: (r: PageReply) => void, onProblem: (text: string) => void, onReady?: () => void) {
  const m = message as { crewbit?: 1; id?: number; req?: AppRequest; ready?: 1; problem?: string } | null;
  if (!m || typeof m !== "object" || m.crewbit !== 1) return;
  if (m.ready) {
    reply({ crewbit: 1, type: "data", data: store.dataOf(appId) });
    onReady?.();
  } else if (m.problem) onProblem(String(m.problem).slice(0, 300));
  else if (m.req && typeof m.id === "number") {
    try {
      const row = await store.handle(appId, m.req);
      reply({ crewbit: 1, type: "done", id: m.id, row });
    } catch (err) {
      reply({ crewbit: 1, type: "done", id: m.id, error: err instanceof Error ? err.message : String(err) });
    }
  }
}

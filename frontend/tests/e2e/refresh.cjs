const { chromium } = require("playwright");
const U="http://localhost:5056";
const mode=m=>fetch("http://127.0.0.1:5099/__mode?m="+m);
const hits=async()=>(await (await fetch("http://127.0.0.1:5099/__hits")).json()).hits;
(async () => {
  const b = await chromium.launch(); const ctx = await b.newContext({ viewport:{width:1366,height:850} }); const pg = await ctx.newPage();
  const errs=[]; pg.on("console",m=>m.type()==="error"&&errs.push(m.text())); pg.on("pageerror",e=>errs.push("PAGEERR "+e.message));
  await pg.goto(U+"/"); await pg.waitForSelector(".splash"); await pg.waitForTimeout(2600);
  await pg.screenshot({path:"/home/claude/SkyLens/docs/splash.png"});
  const x1=await pg.$eval(".splash .plane-svg",e=>e.getBoundingClientRect().x); await pg.waitForTimeout(1500);
  const x2=await pg.$eval(".splash .plane-svg",e=>e.getBoundingClientRect().x); console.log("plane x",x1.toFixed(0),"->",x2.toFixed(0),"moving:",Math.abs(x2-x1)>20);
  const c1=await pg.$eval(".splash .cl3",e=>getComputedStyle(e).transform); await pg.waitForTimeout(700); const c2=await pg.$eval(".splash .cl3",e=>getComputedStyle(e).transform); console.log("cloud moving:",c1!==c2);
  console.log("chips:",(await pg.locator(".chip").allInnerTexts()).join(" | "));
  console.log("fonts:", await pg.evaluate(async()=>{await document.fonts.ready;return [...document.fonts].filter(f=>f.status==="loaded").map(f=>f.family+f.weight).join(",")}));
  await pg.getByRole("button",{name:"Open dashboard"}).click(); await pg.waitForSelector(".splash",{state:"detached"}); await pg.waitForTimeout(900);
  console.log("splash gone; reload skips splash:", await (async()=>{await pg.reload();await pg.waitForTimeout(800);return (await pg.locator(".splash").count())===0})());
  await pg.screenshot({path:"/home/claude/SkyLens/docs/overview.png"});
  // page transition timing
  const t0=Date.now(); await pg.getByRole("link",{name:"EDA",exact:true}).click(); await pg.waitForSelector(".page-in h1:has-text('Exploratory')"); console.log("nav ms",Date.now()-t0);
  // refresh scenarios (hit counter)
  await pg.goto(U+"/#/overview"); await pg.waitForTimeout(800);
  const btn=pg.getByRole("button",{name:"Refresh data"}); const stamp=()=>pg.locator(".refresh .stamp").innerText().then(s=>s.replace(/\n/g," "));
  console.log("initial stamp:",await stamp());
  let h0=await hits(); await btn.dblclick(); await pg.waitForTimeout(150); console.log("busy+disabled:",await btn.isDisabled(),"spin:",await pg.locator("svg.spin").count());
  await pg.waitForFunction(()=>!document.querySelector("svg.spin"),null,{timeout:60000}); console.log("OK mode hits used:",(await hits())-h0,"stamp:",await stamp(),"toast:",(await pg.locator(".toast").last().innerText()));
  for (const m of ["auth","limit","garbage","slow"]) {
    await mode(m); await pg.waitForTimeout(400); const before=await pg.locator(".kpi-value").first().innerText(); const s0=await stamp();
    await btn.click(); await pg.waitForFunction(()=>!document.querySelector("svg.spin"),null,{timeout:60000}); await pg.waitForTimeout(300);
    console.log(m.padEnd(8),"toast:",(await pg.locator(".toast").last().innerText()).slice(0,130),"| kpi kept:",before===await pg.locator(".kpi-value").first().innerText(),"| stamp:",await stamp());
  }
  await mode("ok"); await btn.click(); await pg.waitForFunction(()=>!document.querySelector("svg.spin"),null,{timeout:60000}); console.log("recovered stamp:",await stamp());
  await pg.screenshot({path:"/home/claude/SkyLens/docs/dashboard.png"});
  console.log("errors:",errs.slice(0,4)); await b.close();
})().catch(e=>{console.error("FAIL",e.message);process.exit(1)});

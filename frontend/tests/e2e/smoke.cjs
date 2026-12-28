// Browser smoke test: build the front end, start the server (see README), then `node frontend/tests/e2e/smoke.cjs` (needs playwright).
// Screenshots are written to docs/.
const { chromium } = require("playwright");
(async () => {
  const b = await chromium.launch();
  const pages = ["overview","pipeline","eda","delays","airports","airlines","map","weather","analytics","explorer","reports","data","settings","about"];
  for (const [name, vp] of [["desktop",{width:1366,height:850}],["mobile",{width:390,height:800}]]) {
    const ctx = await b.newContext({ viewport: vp }); const pg = await ctx.newPage();
    const errs = [];
    pg.on("console", m => m.type()==="error" && errs.push(m.text()));
    pg.on("pageerror", e => errs.push("PAGEERR "+e.message));
    pg.on("requestfailed", r => errs.push("REQFAIL "+r.url()));
    for (const p of pages) {
      errs.length = 0;
      await pg.goto(`http://localhost:5055/#/${p}`); await pg.waitForTimeout(1200);
      const txt = await pg.evaluate(() => document.body.innerText.length);
      const overflow = await pg.evaluate(() => document.documentElement.scrollWidth > innerWidth + 2);
      const bad = await pg.evaluate(() => /Something went wrong|Server unreachable/.test(document.body.innerText));
      console.log(name, p, "len", txt, overflow ? "HSCROLL" : "", bad ? "ERRORBOX" : "", errs.length ? errs.slice(0,3).join(" | ") : "");
      if (name==="desktop" && ["overview","explorer","airlines","airports","map","delays"].includes(p)) await pg.screenshot({ path: `docs/${p}.png` });
    }
    await ctx.close();
  }
  await b.close();
})();

import { chromium } from 'playwright-core';
import { mkdir } from 'node:fs/promises';
const out=new URL('../test-results/',import.meta.url).pathname;await mkdir(out,{recursive:true});
const browser=await chromium.launch({executablePath:process.env.CHROME_PATH||'/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',headless:true,args:['--no-sandbox','--use-angle=swiftshader','--enable-unsafe-swiftshader']});
const results=[];
for(const [name,width,height] of [['desktop',1440,1000],['tablet',768,1024],['mobile',390,844]]){
 const page=await browser.newPage({viewport:{width,height},deviceScaleFactor:1});const errors=[];page.on('pageerror',e=>errors.push(e.message));page.on('console',m=>{if(m.type()==='error'&&!m.text().includes('net::ERR'))errors.push(m.text());});
 await page.goto('http://127.0.0.1:8787/',{waitUntil:'networkidle'});await page.locator('.report>h2').waitFor({timeout:30000});if(width<=760)await page.locator('.menu-button').click();const existingReport=page.locator('.report-nav button').filter({hasText:'中美欧 CT 设备政策与光子计数'}).first();if(!(await existingReport.getAttribute('class'))?.includes('active'))await existingReport.click();await page.locator('.report>h2').filter({hasText:'中美欧 CT 设备政策与光子计数'}).waitFor();await page.waitForTimeout(350);
 const initial=await page.evaluate(()=>({title:document.querySelector('.report>h2')?.textContent,overflow:document.documentElement.scrollWidth>innerWidth,canvas:document.querySelectorAll('canvas').length,buttons:[...document.querySelectorAll('button')].filter(b=>!(b.textContent||b.getAttribute('aria-label'))).length}));
 await page.screenshot({path:`${out}${name}-ct.png`});
 if(name==='desktop'){
  await page.locator('.scene-mount').scrollIntoViewIfNeeded();await page.waitForTimeout(1000);await page.screenshot({path:`${out}desktop-ct-3d.png`});
  await page.getByRole('button',{name:'暂停三维动画'}).click();await page.getByRole('button',{name:'播放三维动画'}).waitFor();
  await page.locator('.workspace').nth(1).click();await page.locator('.report>h2').waitFor();await page.waitForTimeout(400);await page.screenshot({path:`${out}desktop-drug.png`});
  await page.getByRole('button',{name:'地区对比'}).click();await page.locator('.policy-grid').waitFor();await page.screenshot({path:`${out}desktop-policy.png`});
  await page.getByRole('button',{name:'新建研究'}).click();await page.getByRole('dialog').waitFor();await page.getByRole('button',{name:'生成研究计划'}).click();await page.locator('.plan-list,.form-error').waitFor({timeout:120000});if(await page.locator('.form-error').count())throw new Error(await page.locator('.form-error').innerText());await page.getByRole('button',{name:'确认并执行研究'}).waitFor();await page.screenshot({path:`${out}desktop-plan.png`});await page.getByRole('button',{name:'关闭',exact:true}).click();
 }
 results.push({name,...initial,errors});await page.close();
}
await browser.close();console.log(JSON.stringify(results,null,2));if(results.some(r=>r.overflow||r.errors.length||r.buttons))process.exitCode=1;

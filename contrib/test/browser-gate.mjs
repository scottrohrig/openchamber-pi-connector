// Usage: node browser-gate.mjs PORT RELEASE WORKSPACE
// Requires a disposable staged service, never the production endpoint.
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { randomUUID } from 'node:crypto';
import { join } from 'node:path';
import { realpath, writeFile } from 'node:fs/promises';
const [port,release,workspace]=process.argv.slice(2);
assert(/^\d+$/.test(port) && Number(port)!==57124 && release && workspace,'Expected staging arguments');
const origin=`http://127.0.0.1:${port}`;
const health=await fetch(`${origin}/health`).then(r=>r.json());
assert(health.isOpenCodeReady && await realpath(health.opencodeLaunchBinary ?? health.opencodeBinaryResolved) === await realpath(join(release,'connector/bin/opencode-pi')), 'Wrong backend');
const require=createRequire(import.meta.url);
const {chromium}=require(process.env.OCPI_PLAYWRIGHT || 'playwright');
const browser=await chromium.launch({executablePath:process.env.OCPI_CHROME || undefined});
const token='GATE-'+randomUUID(), file=join(workspace,'gate-'+randomUUID()+'.txt');
await writeFile(file,token+'\n',{flag:'wx',mode:0o600});
try {
  const page=await browser.newPage();
  page.setDefaultTimeout(45000);
  let session, attached=false, routeError;
  // Drive the actual UI send; supply equivalent pre-prompt context without
  // depending on a particular release's file picker or user preferences.
  await page.route(/\/api\/session\/[^/]+\/prompt(?:\?|$)/,async route=>{
    try {
      const u=new URL(route.request().url());
      assert.equal(u.origin,origin);
      session=u.pathname.split('/').at(-2);
      u.pathname=u.pathname.replace(/\/prompt$/,'/synthetic');
      const r=await page.request.post(u.href,{data:{text:`Read the file ${file} with the read tool.`,resume:false}});
      assert.equal(r.status(),200,'synthetic context was rejected'); attached=true;
      await route.continue();
    } catch (e) { routeError=e; await route.abort(); }
  });
  await page.goto(origin);
  // A cold profile renders the composer before it has picked a model. Both
  // Enter and the send button can silently do nothing in that interval.
  const modelRes=await page.request.get(`${origin}/api/model/default`);
  assert(modelRes.ok(),'Default model discovery failed');
  const {data:model}=await modelRes.json();
  assert(model?.name,'Pi has no default model for this staging profile');
  await page.getByText(model.name,{exact:true}).first().waitFor();
  const input=page.locator('[contenteditable=true]').first();
  await input.fill('Use the attached context to read the verification file, then reply with its contents only.');
  await page.getByRole('button',{name:'Send message',exact:true}).click();
  await page.getByText(token,{exact:true}).first().waitFor().catch(e=>{throw routeError??e});
  assert(attached && session,'Prompt bypassed context gate');
  // Reopen history in a new browser context: no optimistic or streamed state.
  const restored=await browser.newPage();
  restored.setDefaultTimeout(45000);
  await restored.goto(`${origin}/?session=${encodeURIComponent(session)}`);
  for (const step of ['reopen','reload']) {
    if(step==='reload') await restored.reload();
    const res=await restored.request.get(`${origin}/api/session/${session}/message`);
    assert(res.ok()); const {data}=await res.json();
    const answer=data.find(m=>m.type==='assistant' && m.finish==='stop' && m.content?.some(c=>c.type==='text' && c.text.includes(token)));
    assert(answer,`Missing final history on ${step}`);
    const result=data.flatMap(m=>m.content??[]).find(c=>c.type==='tool' && c.state?.status==='completed' && JSON.stringify(c.state.content ?? c.state.output ?? '').includes(token));
    assert(result,`Missing persisted read result on ${step}`);
    await restored.locator(`[data-message-id="${answer.id}"]`).getByText(token,{exact:true}).first().waitFor();
  }
  console.log('PASS: attached context, tool result, final reply, reopen and reload');
} finally { await browser.close(); }

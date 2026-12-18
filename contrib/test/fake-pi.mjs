#!/usr/bin/env node
// Protocol fixture for v2-smoke. Never execute commands, contact a provider,
// or write outside the disposable home supplied by the CI runner.
import { createInterface } from 'node:readline';
import { mkdirSync, appendFileSync } from 'node:fs';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';
const home = process.env.OCPI_FIXTURE_HOME;
if (!home || home !== process.env.HOME) throw Error('Requires a disposable OCPI_FIXTURE_HOME');
const sessionId = randomUUID();
const dir = join(home, '.pi/agent/sessions', '--' + process.cwd().replace(/^\/+/, '').replace(/[\\/:]/g, '-') + '--');
mkdirSync(dir, { recursive: true });
const sessionFile = join(dir, `fixture_${sessionId}.jsonl`);
const model = { provider: 'fixture', id: 'deterministic', name: 'Fixture' };
const write = obj => appendFileSync(sessionFile, JSON.stringify(obj) + '\n');
const send = obj => console.log(JSON.stringify(obj));
let parentId = null, context = '';
const store = message => { const id = randomUUID(); write({ type:'message', id, parentId, timestamp:new Date().toISOString(), message }); parentId=id; };
write({type:'session',id:sessionId,cwd:process.cwd(),timestamp:new Date().toISOString()});
for await (const line of createInterface({ input:process.stdin })) {
  const c = JSON.parse(line);
  const reply = (data, success=true) => send({id:c.id,type:'response',command:c.type,success,data,...(!success && {error:'Unsupported in fixture'})});
  switch(c.type) {
    case 'get_state': reply({sessionId,sessionFile,model,isStreaming:false}); break;
    case 'get_commands': reply({commands:[{name:'ocpi-internal-synthetic',source:'extension'}]}); break;
    case 'get_available_models': reply({models:[model]}); break;
    case 'abort': reply({}); break;
    case 'prompt': {
      if (c.message.startsWith('/ocpi-internal-synthetic ')) {
        const item=JSON.parse(Buffer.from(c.message.split(' ')[1],'base64url'));
        context=item.text;
        send({type:'message_end',message:{role:'custom',customType:'openchamber-synthetic',details:{id:item.id}}});
        reply({disposition:'handled'}); break;
      }
      reply({disposition:'started'});
      store({role:'user',content:[{type:'text',text:c.message}]});
      const text=context.match(/token for the next prompt is ([\w-]+)/)?.[1] ?? 'MISSING-CONTEXT';
      const message={role:'assistant',provider:model.provider,model:model.id,content:[{type:'text',text}],stopReason:'stop'};
      send({type:'agent_start'}); send({type:'message_start',message});
      for (const [type,value] of [['text_start',{}],['text_delta',{delta:text}],['text_end',{content:text}]]) send({type:'message_update',assistantMessageEvent:{type,contentIndex:0,...value}});
      store(message); send({type:'message_end',message}); send({type:'agent_end'}); break;
    }
    default: reply(null,false);
  }
}

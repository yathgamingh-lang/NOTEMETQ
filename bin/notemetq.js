#!/usr/bin/env node
import os from 'node:os';
import path from 'node:path';
import fs from 'node:fs/promises';
import crypto from 'node:crypto';
import readline from 'node:readline';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
const execFileAsync = promisify(execFile);
import { stdin, stdout } from 'node:process';

const SITE = process.env.NOTEMETQ_SITE_URL || 'https://notemetq-portal.onrender.com';
const DEFAULT_BASE = process.env.NOTEMETQ_LLM_BASE_URL || 'http://127.0.0.1:31415/v1';
const HOME = path.join(os.homedir(), '.notemetq');
const CONFIG = path.join(HOME, 'config.json');
const DEVICE = path.join(HOME, 'device.json');
const C = { cyan:'\x1b[96m', violet:'\x1b[95m', green:'\x1b[92m', red:'\x1b[91m', dim:'\x1b[90m', reset:'\x1b[0m', bold:'\x1b[1m' };
const paint = (s,c=C.reset)=>c+s+C.reset;
const rl = readline.createInterface({input:stdin,output:stdout});
const ask = q => new Promise(resolve=>rl.question(q,resolve));
async function ensureHome(){await fs.mkdir(HOME,{recursive:true});}
async function readJson(file,fallback){try{return JSON.parse(await fs.readFile(file,'utf8'));}catch{return fallback;}}
async function writeJson(file,value){await fs.writeFile(file,JSON.stringify(value,null,2),{mode:0o600});try{await fs.chmod(file,0o600);}catch{}}
function hidden(prompt){
 return new Promise(resolve=>{
  stdout.write(prompt); let value='';
  const wasRaw=stdin.isRaw; if(stdin.isTTY)stdin.setRawMode(true);
  const onData=b=>{const s=b.toString();for(const ch of s){if(ch==='\r'||ch==='\n'){stdin.removeListener('data',onData);if(stdin.isTTY)stdin.setRawMode(!!wasRaw);stdout.write('\n');resolve(value);return;}if(ch==='\u0003'){process.exit(130);}if(ch==='\u007f'||ch==='\b'){value=value.slice(0,-1);}else if(ch>=' '){value+=ch;}}};
  stdin.on('data',onData);stdin.resume();
 });
}
async function api(url,options={}){const r=await fetch(url,{...options,signal:AbortSignal.timeout(20000),headers:{'content-type':'application/json',...(options.headers||{})}});const raw=await r.text();let d={};try{d=raw?JSON.parse(raw):{};}catch{d={message:raw.slice(0,500)}}if(!r.ok)throw new Error(d.message||'Request failed ('+r.status+')');return d;}
async function getDevice(){await ensureHome();let d=await readJson(DEVICE,null);if(!d?.deviceId){d={deviceId:crypto.randomBytes(16).toString('hex')};await writeJson(DEVICE,d);}return d;}
async function connectAccount(config,device){
 if(config.sessionToken){
  try{await api(SITE+'/api/desktop/session/validate',{method:'POST',headers:{authorization:'Bearer '+config.sessionToken},body:JSON.stringify({deviceId:device.deviceId})});return config;}
  catch{delete config.sessionToken;await writeJson(CONFIG,config);}
 }
 console.log('\n'+paint('NOTEMETQ account connection',C.bold+C.cyan));
 console.log('1. Open '+SITE+'/account.html');
 console.log('2. Sign in or create your NOTEMETQ account.');
 console.log('3. Generate a one-time desktop session code.');
 try { if (process.platform === 'win32') await execFileAsync('cmd.exe',['/c','start','',SITE+'/account.html']); } catch {}
 const code=(await ask('\nPaste session code: ')).trim();
 if(!code)throw new Error('A session code is required.');
 const d=await api(SITE+'/api/desktop/session/redeem',{method:'POST',body:JSON.stringify({code,deviceId:device.deviceId,deviceName:os.hostname()+' · Windows'})});
 config.sessionToken=d.token;config.account=d.user?.email||'connected';await writeJson(CONFIG,config);
 console.log(paint('Account connected: '+config.account,C.green));
 return config;
}
async function promptForKey(config){
 if(config.apiKey)return config;
 console.log('\n'+paint('Local FreeLLMAPI setup',C.bold+C.cyan));
 console.log('Base URL: '+DEFAULT_BASE);
 console.log('Open FreeLLMAPI → Keys → copy your Unified API key.');
 const key=(await hidden('Unified API key (input hidden): ')).trim();
 if(!key)throw new Error('API key cannot be empty.');
 config.apiKey=key;config.baseUrl=DEFAULT_BASE.replace(/\/$/,'');await writeJson(CONFIG,config);
 console.log(paint('Local API key saved in '+CONFIG,C.green));
 return config;
}
async function llm(config,messages,model){
 const base=(config.baseUrl||DEFAULT_BASE).replace(/\/$/,'');
 const data=await api(base+'/chat/completions',{method:'POST',headers:{authorization:'Bearer '+config.apiKey},body:JSON.stringify({model:model||config.model||'auto',messages,temperature:0.2})});
 return data.choices?.[0]?.message?.content ?? JSON.stringify(data,null,2);
}
async function listModels(config){
 const base=(config.baseUrl||DEFAULT_BASE).replace(/\/$/,'');
 const d=await api(base+'/models',{headers:{authorization:'Bearer '+config.apiKey}});
 const models=d.data||d.models||[];
 if(!models.length){console.log(JSON.stringify(d,null,2));return;}
 console.log(paint('\nAvailable local models:',C.cyan));
 for(const m of models)console.log('  • '+(m.id||m.name||String(m)));
}
function safeTarget(name){const resolved=path.resolve(process.cwd(),name);const rel=path.relative(process.cwd(),resolved);if(rel.startsWith('..')||path.isAbsolute(rel))throw new Error('File path must stay inside the current project directory.');return resolved;}
function help(){console.log('\n'+paint('NOTEMETQ Terminal commands',C.bold+C.cyan)+'\n  build <task>         Generate a code plan or implementation\n  create <file> <task> Generate and create a new source file\n  edit <file> <task>   Rewrite an existing project file\n  read <file>          Ask about a project file\n  save <file>          Save the latest AI response\n  /models              List models from local FreeLLMAPI\n  /model <id>          Select a local model\n  /help                Show commands\n  /exit                Quit');}
async function main(){
 console.clear();console.log(paint('███╗   ██╗ ██████╗ ████████╗███████╗███╗   ███╗███████╗████████╗ ██████╗ ',C.cyan));console.log(paint('████╗  ██║██╔═══██╗╚══██╔══╝██╔════╝████╗ ████║██╔════╝╚══██╔══╝██╔═══██╗',C.violet));console.log(paint('██╔██╗ ██║██║   ██║   ██║   █████╗  ██╔████╔██║█████╗     ██║   ██║   ██║',C.cyan));console.log(paint('██║╚██╗██║██║   ██║   ██║   ██╔══╝  ██║╚██╔╝██║██╔══╝     ██║   ██║   ██║',C.violet));console.log(paint('██║ ╚████║╚██████╔╝   ██║   ███████╗██║ ╚═╝ ██║███████╗   ██║   ╚██████╔╝',C.cyan));console.log(paint('╚═╝  ╚═══╝ ╚═════╝    ╚═╝   ╚══════╝╚═╝     ╚═╝╚══════╝   ╚═╝    ╚═════╝',C.violet));console.log(paint('LOCAL AI CODING TERMINAL · NOTQSHO',C.dim));
 await ensureHome();let config=await readJson(CONFIG,{});const device=await getDevice();config=await connectAccount(config,device);config=await promptForKey(config);if(!config.baseUrl)config.baseUrl=DEFAULT_BASE;if(!config.model)config.model='auto';
 try{const d=await api(config.baseUrl.replace(/\/$/,'')+'/models',{headers:{authorization:'Bearer '+config.apiKey}});console.log(paint('FreeLLMAPI connected · '+(d.data?.length??d.models?.length??'models available'),C.green));}catch(e){console.log(paint('Local API not reachable: '+e.message,C.red));console.log('Start FreeLLMAPI on this PC, then run notemetq again.');rl.close();return;}
 help();let last='';
 while(true){const line=(await ask('\n'+paint('NOTEMETQ',C.cyan)+' › ')).trim();if(!line)continue;const [raw,...rest]=line.split(' ');const cmd=raw.toLowerCase(),arg=rest.join(' ').trim();
  try{
   if(cmd==='/exit'||cmd==='exit'||cmd==='quit')break;
   if(cmd==='/help'||cmd==='help'){help();continue;}
   if(cmd==='/models'||cmd==='models'){await listModels(config);continue;}
   if(cmd==='/model'||cmd==='model'){if(!arg){console.log('Current model: '+config.model);continue;}config.model=arg;await writeJson(CONFIG,config);console.log('Model set to '+arg);continue;}
   if(cmd==='/clear'){console.clear();continue;}
   if(cmd==='read'||cmd==='/read'){const file=safeTarget(arg);const content=await fs.readFile(file,'utf8');last=await llm(config,[{role:'system',content:'You are NOTEMETQ, a precise local coding assistant.'},{role:'user',content:'Read this file and summarize its purpose and possible issues.\nFILE: '+arg+'\n'+content}],config.model);console.log('\n'+last);continue;}
   if(cmd==='save'||cmd==='/save'){if(!last){console.log('There is no previous AI response to save.');continue;}const file=safeTarget(arg);await fs.mkdir(path.dirname(file),{recursive:true});await fs.writeFile(file,last,'utf8');console.log(paint('Saved '+file,C.green));continue;}
   let task=line,messages=[{role:'system',content:'You are NOTEMETQ, an expert software engineering assistant running locally on the user’s Windows PC. Help design, build and debug software. Give actionable steps and complete code when requested. When asked for a file, return only its complete contents without Markdown fences.'}];
    if(cmd==='edit'||cmd==='create'){const bits=arg.split(' ');const fileName=bits.shift();if(!fileName||!bits.length){console.log('Usage: '+cmd+' <file> <task>');continue;}const file=safeTarget(fileName);let existing='';if(cmd==='edit'){try{existing=await fs.readFile(file,'utf8');}catch{console.log('File not found: '+fileName);continue;}}messages.push({role:'user',content:(cmd==='edit'?'Rewrite':'Create')+' this file according to the instruction. Return the complete file contents only, without Markdown fences.\nFile: '+fileName+'\nInstruction: '+bits.join(' ')+'\nExisting contents:\n'+existing});}
   else if(cmd==='build'){if(!arg){console.log('Usage: build <what to build>');continue;}messages.push({role:'user',content:'Help build this software task. Provide a clear implementation and complete source files where appropriate. Task: '+arg});}
   else messages.push({role:'user',content:task});
   console.log(paint('Thinking with '+config.model+' via your local FreeLLMAPI…',C.dim));last=await llm(config,messages,config.model);console.log('\n'+last);
    if(cmd==='edit'||cmd==='create'){const fileName=arg.split(' ')[0];const file=safeTarget(fileName);const fence=String.fromCharCode(96).repeat(3);const clean=last.replace(new RegExp('^\\s*'+fence+'[^\\n]*\\n'),'').replace(new RegExp('\\n'+fence+'\\s*$'),'');await fs.mkdir(path.dirname(file),{recursive:true});await fs.writeFile(file,clean,'utf8');console.log(paint('Updated '+fileName,C.green));}
  }catch(e){console.log(paint('Error: '+e.message,C.red));}
 }
 rl.close();console.log('NOTEMETQ Terminal closed.');
}
main().catch(e=>{console.error(paint('NOTEMETQ: '+e.message,C.red));rl.close();process.exitCode=1;});

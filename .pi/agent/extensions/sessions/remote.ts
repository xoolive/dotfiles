import type { SessionInfo } from "@earendil-works/pi-coding-agent";
import { runRemote, framedJson } from "./ssh.ts";
import type { RemoteSession, RemoteSessionWire, SessionRow } from "./types.ts";

const LIST = "PI_SESSIONS_LIST_V1 ";
const FILE = "PI_SESSIONS_FILE_V1 ";
export const MAX_SESSION_BYTES = 100 * 1024 * 1024;

function helper(task: string): string {
	return String.raw`
const fs=require("node:fs"),os=require("node:os"),path=require("node:path");
const home=os.homedir();
function expand(v){if(v==="~")return home;if(v&&v.startsWith("~/"))return path.join(home,v.slice(2));return path.resolve(v||path.join(home,".pi","agent","sessions"));}
function settings(f){try{return JSON.parse(fs.readFileSync(f,"utf8"))}catch{return {}}}
const agent=expand(process.env.PI_CODING_AGENT_DIR||path.join(home,".pi","agent"));
const root=expand(process.env.PI_CODING_AGENT_SESSION_DIR||settings(path.join(agent,"settings.json")).sessionDir||path.join(agent,"sessions"));
function text(c){return typeof c==="string"?c:Array.isArray(c)?c.filter(x=>x?.type==="text"&&typeof x.text==="string").map(x=>x.text).join(" "):""}
function info(file){try{const s=fs.statSync(file),lines=fs.readFileSync(file,"utf8").split("\n");let h,first="",name,count=0,last=0;for(const line of lines){if(!line)continue;let e;try{e=JSON.parse(line)}catch{continue}if(!h){if(e.type!=="session")return null;h=e;continue}if(e.type==="session_info")name=typeof e.name==="string"&&e.name.trim()?e.name.trim():undefined;if(e.type!=="message")continue;count++;const t=new Date(e.timestamp||e.message?.timestamp||0).getTime();if(Number.isFinite(t))last=Math.max(last,t);if(e.message?.role==="user"&&!first)first=text(e.message.content).replace(/\s+/g," ").trim()}if(!h||typeof h.id!=="string"||typeof h.cwd!=="string")return null;return{path:file,id:h.id,cwd:h.cwd,name,created:new Date(h.timestamp||s.birthtimeMs).toISOString(),modified:new Date(last||s.mtimeMs).toISOString(),messageCount:count,firstMessage:first||"(no messages)",activePids:[]}}catch{return null}}
const active=new Map();try{for(const e of fs.readdirSync("/proc",{withFileTypes:true})){if(!e.isDirectory()||!/^\d+$/.test(e.name))continue;try{if(fs.readFileSync("/proc/"+e.name+"/comm","utf8").trim()!=="pi")continue;const cwd=fs.realpathSync("/proc/"+e.name+"/cwd"),p=active.get(cwd)||[];p.push(e.name);active.set(cwd,p)}catch{}}}catch{}
const sessions=[];try{for(const d of fs.readdirSync(root,{withFileTypes:true})){if(!d.isDirectory()&&!d.isSymbolicLink())continue;for(const n of fs.readdirSync(path.join(root,d.name))){if(!n.endsWith(".jsonl"))continue;const x=info(path.join(root,d.name,n));if(x)sessions.push(x)}}}catch{}
const groups=new Map();for(const s of sessions){const k=path.resolve(s.cwd),g=groups.get(k)||[];g.push(s);groups.set(k,g)}for(const [cwd,pids] of active){const candidates=(groups.get(cwd)||[]).sort((a,b)=>new Date(b.modified)-new Date(a.modified));pids.forEach((pid,i)=>{if(candidates[i])candidates[i].activePids.push(pid)})}
${task}
`;
}

function asRemote(item: RemoteSessionWire): RemoteSession {
	const created = new Date(item.created), modified = new Date(item.modified);
	return { path: item.path, remotePath: item.path, id: item.id, cwd: item.cwd, name: item.name, created, modified, messageCount: item.messageCount, firstMessage: item.firstMessage, allMessagesText: item.firstMessage, activePids: item.activePids };
}

function validateWire(value: unknown): value is RemoteSessionWire {
	const x = value as Partial<RemoteSessionWire>;
	return !!x && typeof x.path === "string" && typeof x.id === "string" && typeof x.cwd === "string" && typeof x.created === "string" && typeof x.modified === "string" && typeof x.messageCount === "number" && typeof x.firstMessage === "string" && Array.isArray(x.activePids);
}

export async function listRemoteSessions(host: string): Promise<{ home: string; rows: SessionRow[] }> {
	const script = helper(`sessions.sort((a,b)=>Number(b.activePids.length>0)-Number(a.activePids.length>0)||new Date(b.modified)-new Date(a.modified));process.stdout.write(${JSON.stringify(LIST)}+JSON.stringify({home,sessions})+"\\n");`);
	const { metadata } = framedJson(await runRemote(host, script, 8 * 1024 * 1024), LIST);
	const response = metadata as { home?: unknown; sessions?: unknown };
	if (typeof response.home !== "string" || !Array.isArray(response.sessions)) throw new Error("Remote host returned invalid session metadata");
	const rows = response.sessions.filter(validateWire).map(asRemote).filter((s) => !Number.isNaN(s.modified.getTime())).map((session) => ({ session, remote: host, remotePath: session.path, activePids: session.activePids }));
	return { home: response.home, rows };
}

export async function findLatestRemoteSession(host: string, cwd: string): Promise<RemoteSession> {
	const script = helper(`const cwd=path.resolve(home,${JSON.stringify(cwd)});const matches=sessions.filter(s=>path.resolve(s.cwd)===cwd).sort((a,b)=>new Date(b.modified)-new Date(a.modified));if(!matches.length){process.stderr.write("no Pi session found for "+cwd+"\\n");process.exit(4)}process.stdout.write(${JSON.stringify(LIST)}+JSON.stringify(matches[0])+"\\n");`);
	const { metadata } = framedJson(await runRemote(host, script, 256 * 1024), LIST);
	if (!validateWire(metadata)) throw new Error("Remote host returned invalid session metadata");
	return asRemote(metadata);
}

export async function downloadRemoteSession(host: string, sourcePath: string): Promise<Buffer> {
	const script = String.raw`const fs=require("node:fs"),p=${JSON.stringify(sourcePath)},m=${JSON.stringify(FILE)},max=${MAX_SESSION_BYTES};let a;try{a=fs.statSync(p)}catch{process.exit(4)}if(!a.isFile()||a.size<1||a.size>max)process.exit(5);const c=fs.readFileSync(p),b=fs.statSync(p);if(a.size!==b.size||a.mtimeMs!==b.mtimeMs||c.length!==a.size||c[c.length-1]!==10)process.exit(6);process.stdout.write(m+JSON.stringify({path:p,size:a.size})+"\n");process.stdout.write(c);`;
	const { metadata, content } = framedJson(await runRemote(host, script, MAX_SESSION_BYTES + 64 * 1024), FILE);
	const x = metadata as { path?: unknown; size?: unknown };
	if (x.path !== sourcePath || x.size !== content.length || content.length > MAX_SESSION_BYTES) throw new Error("Remote host returned an invalid session file");
	return content;
}

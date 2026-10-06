import { SessionManager, type ExtensionCommandContext } from "@earendil-works/pi-coding-agent";
import { access, mkdir, rm } from "node:fs/promises";
import { downloadRemoteSession } from "./remote.ts";
import { cacheRemoteSession } from "./cache.ts";

async function exists(path: string) { try { await access(path); return true; } catch { return false; } }

export async function chooseTarget(ctx: ExtensionCommandContext, path: string): Promise<string | undefined> {
	if (await exists(path)) return path;
	const answer = await ctx.ui.select(`Local directory does not exist:\n${path}`, ["Cancel", "Open in current directory", "Create mapped directory"]);
	if (answer === "Open in current directory") return ctx.cwd;
	if (answer === "Create mapped directory") { await mkdir(path, { recursive: true }); return path; }
	return undefined;
}

export async function importRemote(ctx: ExtensionCommandContext, host: string, sourcePath: string, targetCwd: string, sourceCwd: string, status: string): Promise<void> {
	ctx.ui.setStatus("sessions", status);
	try {
		const cached = await cacheRemoteSession(host, sourcePath, await downloadRemoteSession(host, sourcePath));
		const session = SessionManager.forkFrom(cached, targetCwd, ctx.sessionManager.usesDefaultSessionDir() ? undefined : ctx.sessionManager.getSessionDir() || undefined);
		const localPath = session.getSessionFile();
		if (!localPath) throw new Error("Pi did not create a local session file");
		ctx.ui.setStatus("sessions", undefined);
		const result = await ctx.switchSession(localPath, { withSession: async (next) => { next.ui.notify(`Imported ${host}:${sourceCwd}`, "info"); next.ui.setTitle(`pi - ${next.cwd}`); } });
		if (result.cancelled) { await rm(localPath, { force: true }); ctx.ui.notify("Session import cancelled", "info"); }
	} catch (error) { ctx.ui.setStatus("sessions", undefined); ctx.ui.notify(error instanceof Error ? error.message : String(error), "error"); }
}

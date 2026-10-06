import type { ExtensionAPI } from "@earendil-works/pi-coding-agent";
import { mkdir, rename, rm } from "node:fs/promises";
import { basename, join } from "node:path";
import { homedir } from "node:os";
import { chooseTarget, importRemote } from "./import.ts";
import { listLocalSessions } from "./local.ts";
import { localCwdForRemote, parseRemote, remoteCwdForLocal } from "./paths.ts";
import { pick } from "./picker.ts";
import { findLatestRemoteSession, listRemoteSessions } from "./remote.ts";

async function trash(file: string) { const dir = join(homedir(), ".Trash"); try { await mkdir(dir, { recursive: true }); await rename(file, join(dir, `${Date.now()}-${basename(file)}`)); } catch { await rm(file, { force: true }); } }

export default function sessionsExtension(pi: ExtensionAPI) {
	pi.registerCommand("sessions", {
		description: "List, open, cd to, or remove local sessions; add an SSH host for remote sessions",
		handler: async (args, ctx) => {
			await ctx.waitForIdle();
			if (!ctx.hasUI) return ctx.ui.notify("/sessions requires interactive UI", "warning");
			let host: string | undefined;
			try { host = parseRemote(args); } catch (e) { return ctx.ui.notify(e instanceof Error ? e.message : String(e), "warning"); }
			let rows, remoteHome: string | undefined;
			try { if (host) { ctx.ui.setStatus("sessions", `Loading sessions from ${host}…`); const result = await listRemoteSessions(host); rows = result.rows; remoteHome = result.home; } else rows = await listLocalSessions(); }
			catch (e) { return ctx.ui.notify(e instanceof Error ? e.message : String(e), "error"); }
			finally { ctx.ui.setStatus("sessions", undefined); }
			if (!rows!.length) return ctx.ui.notify(host ? `No sessions found on ${host}` : "No sessions found", "info");
			let filter = "", cursor = 0;
			while (true) {
				const choice = await pick(ctx, rows!, host ? `Sessions on ${host}` : "Sessions", !host, filter, cursor);
				if (!choice) return;
				filter = choice.filter; cursor = choice.cursor;
				if (choice.action === "delete") { if (choice.row.session.path === ctx.sessionManager.getSessionFile()) { ctx.ui.notify("Cannot remove the currently loaded session", "warning"); continue; } await trash(choice.row.session.path); rows = rows!.filter((row) => row !== choice.row); if (!rows.length) return; continue; }
				if (!host) { const result = await ctx.switchSession(choice.row.session.path, { withSession: async (next) => { next.ui.notify(`Reloaded session in ${next.cwd}`, "info"); next.ui.setTitle(`pi - ${next.cwd}`); } }); if (result.cancelled) ctx.ui.notify("Session reload cancelled", "info"); return; }
				const mapped = localCwdForRemote(host, remoteHome!, choice.row.session.cwd);
				if (!mapped) { ctx.ui.notify(`Cannot map remote cwd outside ${remoteHome}: ${choice.row.session.cwd}`, "warning"); continue; }
				const target = await chooseTarget(ctx, mapped); if (!target) continue;
				await importRemote(ctx, host, choice.row.remotePath!, target, choice.row.session.cwd, `Importing from ${host}…`); return;
			}
		},
	});
	pi.registerCommand("sync", {
		description: "Copy and load the latest matching Pi session from an SSH host",
		handler: async (args, ctx) => {
			await ctx.waitForIdle();
			let host: string; let remoteCwd: string;
			try { host = parseRemote(args, true)!; remoteCwd = remoteCwdForLocal(host, ctx.cwd); }
			catch (e) { return ctx.ui.notify(e instanceof Error ? e.message : String(e), "warning"); }
			try { ctx.ui.setStatus("sessions", `Syncing from ${host}…`); const session = await findLatestRemoteSession(host, remoteCwd); await importRemote(ctx, host, session.remotePath, ctx.cwd, session.cwd, `Syncing from ${host}…`); }
			catch (e) { ctx.ui.setStatus("sessions", undefined); ctx.ui.notify(e instanceof Error ? e.message : String(e), "error"); }
		},
	});
}

import type { SessionInfo } from "@earendil-works/pi-coding-agent";

export interface SessionRow {
	session: SessionInfo;
	remote?: string;
	remotePath?: string;
	activePids: string[];
}

export interface RemoteSession extends SessionInfo {
	remotePath: string;
	activePids: string[];
}

export interface RemoteSessionWire {
	path: string;
	id: string;
	cwd: string;
	name?: string;
	created: string;
	modified: string;
	messageCount: number;
	firstMessage: string;
	activePids: string[];
}

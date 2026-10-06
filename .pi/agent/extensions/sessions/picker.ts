import type { ExtensionCommandContext } from "@earendil-works/pi-coding-agent";
import { DynamicBorder } from "@earendil-works/pi-coding-agent";
import { Container, Key, matchesKey, SelectList, type SelectItem, truncateToWidth } from "@earendil-works/pi-tui";
import type { SessionRow } from "./types.ts";

export interface Choice { action: "open" | "delete"; row: SessionRow; filter: string; cursor: number; }
const label = (r: SessionRow) => `${r.activePids.length ? "●  " : ""}${(r.session.name || r.session.firstMessage || "Untitled session").replace(/\s+/g, " ").trim()}`;
const description = (r: SessionRow) => `${r.session.modified.toLocaleString()} • ${r.session.messageCount} msg${r.session.messageCount === 1 ? "" : "s"} • ${r.session.cwd}${r.activePids.length ? ` • pid ${r.activePids.join(", ")}` : ""}`;

export async function pick(ctx: ExtensionCommandContext, rows: SessionRow[], title: string, allowDelete: boolean, initialFilter = "", initialCursor = 0): Promise<Choice | null> {
	const byPath = new Map(rows.map((row) => [row.session.path, row]));
	return ctx.ui.custom<Choice | null>((tui, theme, _keys, done) => {
		const all: SelectItem[] = rows.map((row) => {
			const active = row.activePids.length > 0;
			return {
				value: row.session.path,
				label: active ? theme.fg("success", label(row)) : label(row),
				description: active ? theme.fg("success", description(row)) : description(row),
			};
		});
		const box = new Container(); let filter = initialFilter, editing = false;
		box.addChild(new DynamicBorder((s: string) => theme.fg("accent", s)));
		box.addChild({ render: (width: number) => [truncateToWidth(theme.fg("accent", theme.bold(title)) + theme.fg("muted", filter || editing ? ` • filter: /${filter}${editing ? "_" : ""}` : ""), width), truncateToWidth(theme.fg("dim", allowDelete ? "j/k navigate • / filter • enter open • x remove • esc close" : "j/k navigate • / filter • enter import • esc close"), width)], invalidate() {} });
		const list = new SelectList(all, Math.min(Math.max(all.length, 1), 18), { selectedPrefix: (s: string) => theme.fg("accent", s), selectedText: (s: string) => theme.fg("accent", s), description: (s: string) => theme.fg("muted", s), scrollInfo: (s: string) => theme.fg("dim", s), noMatch: (s: string) => theme.fg("warning", s) }, { minPrimaryColumnWidth: 20, maxPrimaryColumnWidth: 56 });
		const state = () => list as unknown as { items: SelectItem[]; filteredItems: SelectItem[]; selectedIndex: number };
		const apply = (cursor = 0) => { const q = filter.toLowerCase().trim(); const items = q ? all.filter((x) => { const r = byPath.get(x.value)!; return [label(r), r.session.cwd, r.session.firstMessage].join(" ").toLowerCase().includes(q); }) : all; state().items = items; state().filteredItems = items; list.setSelectedIndex(cursor); list.invalidate(); };
		const choose = (action: "open" | "delete") => { const item = list.getSelectedItem(); const row = item && byPath.get(item.value); if (row) done({ action, row, filter, cursor: state().selectedIndex }); };
		apply(initialCursor); list.onSelect = () => choose("open"); list.onCancel = () => done(null); box.addChild(list); box.addChild(new DynamicBorder((s: string) => theme.fg("accent", s)));
		return { render: (width: number) => box.render(width), invalidate: () => box.invalidate(), handleInput(data: string) {
			if (editing) { if (matchesKey(data, Key.enter)) { editing = false; tui.requestRender(); return; } if (matchesKey(data, Key.escape)) { editing = false; filter = ""; apply(); tui.requestRender(); return; } if (matchesKey(data, Key.backspace)) { filter = filter.slice(0, -1); apply(); tui.requestRender(); return; } if (data.length === 1 && data >= " ") { filter += data; apply(); tui.requestRender(); return; } }
			if (matchesKey(data, "/")) { editing = true; filter = ""; apply(); tui.requestRender(); return; } if (matchesKey(data, Key.enter)) return choose("open"); if (allowDelete && matchesKey(data, "x")) return choose("delete"); if (data === "j" || data === "k") { const s = state(), n = s.filteredItems.length; if (n) s.selectedIndex = (s.selectedIndex + (data === "j" ? 1 : -1) + n) % n; list.invalidate(); tui.requestRender(); return; } list.handleInput(data); tui.requestRender();
		} };
	});
}

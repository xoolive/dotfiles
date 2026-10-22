# TIL: fcitx5

**Date:** 2026-08-18

## Background / context

Wanted to type **Chinese and Japanese** on `tiger` (CachyOS, Hyprland, Wayland).
fcitx5 + fcitx5-mozc were already installed but **nothing actually worked**:
fcitx5 was never launched, no Chinese engine, and no IM env vars reached the
Wayland session. This note records the diagnosis + the fixes (all no-sudo config
edits + one `sudo pacman` for the Chinese engine, which hit a broken CachyOS
mirror along the way).

## What it is

`fcitx5` is the input-method framework on Linux. Pieces in play here:

- `fcitx5` — the framework/daemon (`5.1.19`).
- `fcitx5-configtool` — GUI config (`fcitx5-configtool`).
- `fcitx5-qt` — Qt5/Qt6 integration.
- `fcitx5-mozc-ut` — Japanese engine (= Mozc, the open-source Google Japanese
  Input, + UT dictionary). Replaces `fcitx5-mozc`; registers under the IM name
  `mozc`.
- `fcitx5-rime` + `librime` — Chinese engine (RIME). Powerful, YAML-config,
  starts in `luna_pinyin` (pinyin) by default.
- `fcitx5-chinese-addons` — lighter Chinese alternative (Pinyin/Shuangpin/Wubi),
  not used here.

Active IM cycle (profile): `keyboard-fr-dvorak → rime → mozc` via **Ctrl+Space**
(`EnumerateWithTriggerKeys=True`). Both `fcitx5-rime` (zh) and `fcitx5-mozc-ut` (ja)
are installed and active. mozc is the Japanese engine — `fcitx5-mozc-ut` simply
replaces `fcitx5-mozc` and registers under the same `mozc` name.

Layout is `fr-dvorak`; env vars route all apps (GTK/Qt/XWayland/SDL) to fcitx5.

## Key finding or fix

### Diagnosis: three missing pieces despite installed packages

1. **No Chinese engine.** `fcitx5-chinese-addons`/`fcitx5-rime` absent; profile
   had no Chinese IM. → installed `fcitx5-rime`.
2. **fcitx5 not started.** Hyprland autostart block had no `fcitx5` line, no
   process running → even Mozc (installed) didn't work.
3. **No IM env vars in the Wayland session.** They lived in `~/.xprofile`, which
   Hyprland **never sources** (it's an X11/display-manager file). The
   `hl.env(...)` block in `hyprland.lua` had none of `*_IM_MODULE`.

CJK fonts (`noto-fonts-cjk`) were already present → display was fine, only input
was broken.

### Install: `sudo pacman -S fcitx5-rime` hit a broken CachyOS v3 mirror

Transactional failure: `curl: (22) 404` then
`signature of "CachyOS <admin@cachyos.org>" is not valid` on `capnproto` and
`librime`, both from `cachyos-extra-v3`. Root cause = stale/desynced mirror in
`/etc/pacman.d/cachyos-v3-mirrorlist` (first server `mirror.lesviallon.fr/…/$arch_v3/…`),
**not** rime. Repo Arch `extra` packages in the same transaction succeeded.

Fix sequence (needs root):
```bash
sudo cachyos-rate-mirrors                 # rewrites cachyos{,-v3}-mirrorlist, fresh+sorted
sudo pacman -Sy archlinux-keyring cachyos-keyring   # cachyos-keyring was stale (2024-03)
sudo pacman-key --populate archlinux cachyos
sudo pacman -S fcitx5-rime
```
`cachyos-rate-mirrors` is already installed on CachyOS but **must run as root**.

### Fix 1 — launch fcitx5 at Hyprland startup (Lua config)

`~/.config/hypr/hyprland.lua` uses a Lua DSL. Added inside the start hook:
```lua
hl.on("hyprland.start", function()
    -- ... existing exec_cmd lines ...
    -- Input method: fcitx5 (CJK via mozc/rime)
    hl.exec_cmd("fcitx5 -d --replace")
end)
```
`-d` daemonizes, `--replace` takes over any stale instance. (Legacy `hyprland.conf`
exists too; the Lua one is the live file — check which is sourced.)

### Fix 2 — IM env vars via `environment.d` (Wayland-aware)

`~/.xprofile` is wrong for Hyprland. Create `~/.config/environment.d/im.conf`
(systemd loads it for the whole session: native Wayland + XWayland + Flatpak):
```ini
GTK_IM_MODULE=fcitx
QT_IM_MODULE=fcitx
XMODIFIERS=@im=fcitx
INPUT_METHOD=fcitx
SDL_IM_MODULE=fcitx
GLFW_IM_MODULE=ibus          # GLFW only speaks IBus protocol; fcitx5 implements it
```
Env-var changes require a **session relogin** to propagate to every app. To test
before relogin: `export` the vars in a terminal and launch apps from it.

### Fix 3 — add engine to the fcitx5 profile

`~/.config/fcitx5/profile` (edit **only while fcitx5 is stopped** — it rewrites
this file on shutdown):
```ini
[Groups/0]
Name="Groupe 1"
Default Layout=fr-dvorak
DefaultIM=rime

[Groups/0/Items/0]
Name=keyboard-fr-dvorak
Layout=

[Groups/0/Items/1]
Name=rime
Layout=

[GroupOrder]
0="Groupe 1"
```
With `EnumerateWithTriggerKeys=True`, **Ctrl+Space** cycles the `Items`. Add more
`[Groups/0/Items/N] Name=mozc` (etc.) to extend the cycle. Equivalently via GUI:
`fcitx5-configtool` → Input Method → + → pick engine.

### Fix 4 — Brave/Chromium needs the Wayland IME flag

`~/.config/brave-flags.conf`:
```
--enable-wayland-ime
--ozone-platform-hint=auto
```
Without `--enable-wayland-ime`, fcitx5 never activates in the browser. Firefox
works natively, no flag needed.

WhatsApp uses an old Electron 26 build and did **not** reliably tolerate forced
Wayland/Ozone flags: the app exited and left stale Chromium singleton locks.
Final working state: no `whatsapp-electron-flags.conf`; use the packaged
XWayland launcher unchanged (`Exec=whatsapp-electron %U`). If it refuses to
start while no process exists, verify the lock PID is dead and remove only the
stale locks:
```bash
readlink ~/.config/whatsapp-electron/SingletonLock
ps -p <PID_FROM_LOCK>
rm -f ~/.config/whatsapp-electron/Singleton{Lock,Cookie,Socket}
/usr/bin/whatsapp-electron
```
A healthy launch creates a mapped Hyprland client with class
`whatsapp-electron`. Treat Electron IME support as a separate issue from basic
app startup; do not force Wayland flags before proving the app remains stable.

### Rime: only luna_pinyin, pinyin + simplified by default

Limit Rime itself to one schema via
`~/.local/share/fcitx5/rime/default.custom.yaml`:
```yaml
patch:
  schema_list:
    - schema: luna_pinyin
```
Set its startup states in
`~/.local/share/fcitx5/rime/luna_pinyin.custom.yaml`:
```yaml
patch:
  switches:
    - name: ascii_mode
      reset: 0              # state 0 = 中文/pinyin
      states: [ 中文, 西文 ]
    - name: full_shape
      states: [ 半角, 全角 ]
    - name: simplification
      reset: 1              # state 1 = 汉字/simplified
      states: [ 漢字, 汉字 ]
    - name: ascii_punct
      states: [ 。，, ．， ]
```
Standard Rime behaviour is kept: Left Shift is `inline_ascii`, Right Shift is
`commit_text`, and the normal F4/options menu remains available. Mozc is a
separate fcitx5 IM, not a Rime schema.

### Root cause: CapsLock-as-Ctrl leaked Caps_Lock into Rime

Symptom: after rotating IMEs, Rime sometimes returned in ASCII. The key that
triggered it looked like Ctrl because the physical CapsLock key was configured
as:
```lua
kb_options = "caps:ctrl_modifier"
```
This option makes CapsLock an additional Ctrl modifier but still leaks a
`Caps_Lock` event. Rime receives it while `good_old_caps_lock=true` and can flip
`ascii_mode` to 西文; that state then persists when cycling away and back. The
IME rotation itself was not the cause — it merely exposed the persisted state.

Correct Hyprland/XKB configuration in `~/.config/hypr/hyprland.lua`:
```lua
-- Physical CapsLock is a real Ctrl key; no residual Caps_Lock event reaches IMEs.
kb_options = "ctrl:nocaps"
```
Apply and clear the old Rime state:
```bash
hyprctl reload
hyprctl keyword input:kb_options ctrl:nocaps
gdbus call --session -d org.fcitx.Fcitx5 -o /rime \
  -m org.fcitx.Fcitx.Rime1.SetAsciiMode false
```
Verify:
```bash
hyprctl getoption input:kb_options     # str: ctrl:nocaps
fcitx5-remote                          # 1=inactive, 2=active
fcitx5-remote -n                       # expected rime when active
gdbus call --session -d org.fcitx.Fcitx5 -o /rime \
  -m org.fcitx.Fcitx.Rime1.IsAsciiMode # (false,) = pinyin; (true,) = ASCII
```
Final observed behaviour: no unintended ASCII transition during IME rotation.
Ctrl alone is `noop` in Rime; Ctrl+Space rotates fcitx5 IMEs. Left Shift keeps
Rime's standard `inline_ascii` toggle, and Right Shift commits current text.

### Gotcha: fcitx5 rewrites the profile and can drop IMs

Installing `fcitx5-mozc-ut` (which replaced `fcitx5-mozc`) and restarting fcitx5
**rewrote the profile to just `keyboard-fr-dvorak + rime` — mozc dropped out**,
so the Ctrl+Space cycle lost Japanese. Re-added `Name=mozc` to the profile (with
fcitx5 stopped) → cycle back to `fr-dvorak → rime → mozc`. Watch for this after
an IME package swap; the profile is not always preserved.

### Gotcha: Wayland IME attaches at app launch

An app launched before fcitx5 starts may pass through plain Latin. If DBus says
`ascii=false`, fcitx5 is active, and the selected IM is rime but one app still
types Latin, restart that app. Check session propagation with:
```bash
systemctl --user show-environment | grep -E 'IM_MODULE|XMODIFIERS'
```
Treat this as a separate attachment check, not an explanation for Rime state
without the DBus evidence above.

### Japanese engine choice: Mozc is the right one

Mozc = open-source Google Japanese Input, the modern Linux standard; no reason
to switch. Alternatives considered and rejected:
- `fcitx5-anthy` — legacy, weaker prediction than Mozc.
- `fcitx5-skk` — different philosophy (manual kana→kanji), not "more modern";
  power-user only.
The only "upgrade" is `fcitx5-mozc-ut` (Mozc + UT dictionary: place names,
technical terms) — an enrichment, AUR/build, larger. Vanilla `fcitx5-mozc` is
fine to start; reach for `-ut` only if you hit missing-vocab friction.

## Commands / examples

### Install / update
```bash
sudo pacman -S fcitx5-rime            # Chinese (hit broken mirror → cachyos-rate-mirrors first)
sudo pacman -S fcitx5-mozc            # Japanese, vanilla
yay -S fcitx5-mozc-ut                 # Japanese + UT dictionary (AUR, replaces fcitx5-mozc)
sudo pacman -Su                       # general update (also bumped mozc 3.33 -> 3.34)
```

### Run / control
```bash
fcitx5 -d --replace                   # launch (daemon, replace stale)
fcitx5-remote                         # state: 0 close, 1 inactive, 2 active
fcitx5-remote -n                      # current IM name
fcitx5-remote -s mozc                 # switch to a specific IM
fcitx5-remote -r                      # reload fcitx5 config (does NOT reliably redeploy rime)
fcitx5-remote -t                      # toggle active/inactive
fcitx5-diagnose                       # full diagnostic: env vars, addons, Wayland — aim all-green
fcitx5-configtool                     # GUI config
```
Redeploy rime after `*.custom.yaml` edits: `fcitx5 -r --replace -d` (or
`rime_deployer`).

### In-app keys
- **Ctrl+Space** — cycle input methods (fr-dvorak → rime → mozc). Configured in
  `~/.config/fcitx5/config` under `[Hotkey/TriggerKeys]`.
- **Super+Space** — enumerate group forward.
- **F4** — rime schema/option menu (schema, ASCII/Chinese,
  traditional/simplified, etc.).
- **Left Shift** inside Rime — `inline_ascii`, switches Latin ↔ pinyin.
- **Right Shift** — commits the current preedit (`commit_text`).
- Ctrl alone is `noop`; **Ctrl+Space** is the fcitx5 IM trigger.
- Typing pinyin: `nihao` → candidates → **Space** commits. If it types Latin,
  tap Left Shift or inspect DBus `IsAsciiMode`.

### Rime deploy/state check
```bash
ls ~/.local/share/fcitx5/rime/                             # user data, build/, *.custom.yaml
grep -A12 '^switches:' ~/.local/share/fcitx5/rime/build/luna_pinyin.schema.yaml
# expected: ascii_mode reset:0 with states [中文, 西文]; simplification reset:1
systemctl --user show-environment | grep IM_MODULE
# live state: (false,) = 中文/pinyin; (true,) = 西文/ASCII
gdbus call --session -d org.fcitx.Fcitx5 -o /rime \
  -m org.fcitx.Fcitx.Rime1.IsAsciiMode
```

### Schemas available (shared data)
```bash
ls /usr/share/rime-data/*.schema.yaml
# luna_pinyin, luna_pinyin_simp, luna_pinyin_fluency (phrase prediction),
# luna_pinyin_tw, luna_quanpin, terra_pinyin, bopomofo*, cangjie5*, stroke, ...
```
Change the default schema list via `~/.local/share/fcitx5/rime/default.custom.yaml`:
```yaml
patch:
  schema_list:
    - schema: luna_pinyin
    - schema: luna_pinyin_fluency
```

### Files touched
```text
~/.config/hypr/hyprland.lua                              # fcitx5 autostart + kb_options=ctrl:nocaps
~/.config/environment.d/im.conf                         # GTK/QT/XMODIFIERS/... = fcitx
~/.config/fcitx5/profile                                # IM cycle (edit while stopped)
~/.config/fcitx5/config                                 # hotkeys (Ctrl+Space etc.)
~/.config/brave-flags.conf                              # Brave --enable-wayland-ime
~/.local/share/fcitx5/rime/default.custom.yaml          # only luna_pinyin schema
~/.local/share/fcitx5/rime/luna_pinyin.custom.yaml      # pinyin reset:0 + simplified reset:1
~/.local/share/fcitx5/rime/build/                       # compiled schemas (regenerated)
```

## macOS / Squirrel (alcyon)

**Date:** 2026-08-20 · **Host:** `alcyon` (Apple Silicon, macOS 26.5.2)

Same goal (Chinese input) on the Mac, but different IM stack: macOS uses
**Squirrel** (the Rime frontend for macOS) instead of fcitx5. The active
keyboard layout is **Dvorak français** (ID 2210), a custom
`/Library/Keyboard Layouts/dvorakfr.keylayout` (Ukelele, signed *Xavier Olive*)
kept as a state-machine of dead keys (`maxout="2"`).

### Why Rime at all on the Mac — the `z` bug

On dvorak-fr the letter **`z` is produced by the physical `]` key** (and `w` by
`'`, `q` by `X`, etc. — 6 letters live on punctuation keys, and some letter
keys emit accents). The native **Apple Pinyin (SCIM/ITABC)** binds `[` / `]` to
*previous/next candidate page*. Result: typing the `z` key paged the candidate
list instead of inserting `z` — so words with a mid-word `z` (e.g. `zheng`,
`zhi`) were untypeable. (Starting a word with `z` happened to work because no
page action fires before a syllable.)

The fix is **not** to rebind Apple pinyin (it ships no key-customisation), but
to stop using it: **Squirrel/luna_pinyin sees `]`'s produced char `z` as a
letter, not a page key**, so the bug vanishes under Rime.

### Squirrel reads the *active layout's character*, not a fixed keycode

Decisive source finding (`/tmp/squirrel-src/sources/MacOSKeyCodes.swift`):
letter keycodes A–Z are **not** in `keycodeMappings`, so they fall through to
the `keychar` branch where `keychar = event.charactersIgnoringModifiers` —— i.e.
the character the **active macOS layout** produces. So with dvorak-fr active,
**Rime receives dvorak-fr letters** and pinyin is typed with the dvorak-fr
keycaps natively (no remap needed). The Squirrel-level knob is
`style… keyboard_layout` in `squirrel.yaml`: `"last"`/`""` = follow active
layout (what we want); `"default"` forces `com.apple.keylayout.ABC` (US) —
would break pinyin on dvorak-fr keycaps, so **leave it `last`**.

### Install Squirrel (Homebrew, sudo for the .pkg)

Homebrew was already installed at `/opt/homebrew` (not on the non-login PATH;
invoke as `/opt/homebrew/bin/brew`). The cask installs a `.pkg` into
`/Library/Input Methods`, so it needs sudo:
```bash
sudo /opt/homebrew/bin/brew install --cask squirrel-app   # v1.1.2, auto-updates
```
Then register + enable the Simplified source (Hans):
```bash
/Library/Input\ Methods/Squirrel.app/Contents/MacOS/Squirrel --install
/Library/Input\ Methods/Squirrel.app/Contents/MacOS/Squirrel --enable-input-source
```
CLI flags (from `--help`): `--reload` (deploy), `--sync`, `--quit`,
`--build`, `--select-input-source`. Running the IME server: PID in
`/Library/Input Methods/Squirrel.app/Contents/MacOS/Squirrel`.

### Disable Apple Pinyin, keep Apple Cangjie

Use TIS directly (Swift, no GUI). `com.apple.inputmethod.SCIM` disables cleanly;
the sub-mode `SCIM.ITABC` is *stubborn* (stays `enabled=true` even after
`TISDisableInputSource` returns `noErr`) — it finalises after **re-login**, or
remove it from System Settings → Keyboard → Input Sources. Keep
`com.apple.inputmethod.TCIM.Cangjie` (Apple's native Cangjie, which works on
**physical key positions** and stays in traditional — exactly what's wanted for
Chinese-Traditional input on dvorak-fr).

```swift
// disable_scim.swift — run: swift disable_scim.swift
import Carbon
let list = TISCreateInputSourceList(nil, true).takeRetainedValue() as! [TISInputSource]
func str(_ s:TISInputSource,_ p:CFString!)->String{unsafeBitCast(TISGetInputSourceProperty(s,p),to:CFString?.self) as String? ?? ""}
func b(_ s:TISInputSource,_ p:CFString!)->Bool{guard let v=unsafeBitCast(TISGetInputSourceProperty(s,p),to:CFBoolean?.self) else{return false};return CFBooleanGetValue(v)}
for s in list where str(s,kTISPropertyInputSourceID).contains("SCIM") {
    if b(s,kTISPropertyInputSourceIsEnabled) { _ = TISDisableInputSource(s) }
}
```
Verify with a read-only TIS walk (or `fcitx5-remote`-equivalent: there is none
on macOS — inspect `defaults read com.apple.HIToolbox AppleEnabledInputSources`).

### Config files (`~/Library/Rime/`)

After any change: **deploy** with
`/Library/Input\ Methods/Squirrel.app/Contents/MacOS/Squirrel --reload`.
Built schemas land in `~/Library/Rime/build/` — verify patches merged there.

`default.custom.yaml` — pinyin only, 8 candidates/page:
```yaml
patch:
  schema_list:
    - schema: luna_pinyin
  menu/page_size: 8
```

`luna_pinyin.custom.yaml` — simplified by default, start in pinyin. **The
simplify toggle here is an `options` switch** (`zh_hant`/`zh_hans`/…), *not* a
`simplification` switch, so `reset: 1` selects `zh_hans` (state 1 = simplified):
```yaml
patch:
  switches:
    - name: ascii_mode
      reset: 0              # start 中文/pinyin
      states: [ 中文, 西文 ]
      abbrev: [ 中, Ａ ]
    - name: full_shape
      states: [ 半角, 全角 ]
    - options: [ zh_hant, zh_hans, zh_hant_hk, zh_hant_tw ]
      reset: 1              # zh_hans = simplified
      states: [ 傳統漢字, 简化字, 香港字形, 臺灣字形 ]
      abbrev: [ 漢, 简, 港, 臺 ]
    - name: ascii_punct
      states: [ 。，, ．， ]
```

`squirrel.custom.yaml` — **Catppuccin Mocha, dark, peach highlight** (see the
BGR gotcha below), PingFangSC 18pt, label 14, vertical list, 1px border:
```yaml
patch:
  "style/color_scheme": catppuccin_mocha
  "style/candidate_list_layout": stacked
  "style/font_face": PingFangSC
  "style/font_point": 18
  "style/label_font_point": 14
  "style/corner_radius": 6
  "style/border_width": 1
  "style/border_height": 1
  "preset_color_schemes/catppuccin_mocha":
    name: "Catppuccin Mocha"
    back_color: 0x2e1e1e
    border_color: 0x5a4745
    candidate_text_color: 0xf4d6cd
    comment_text_color: 0xc8ada6
    hilited_back_color: 0x2e1e1e
    hilited_candidate_back_color: 0x87b3fa   # peach highlight
    hilited_candidate_text_color: 0x2e1e1e
    hilited_candidate_label_color: 0x2e1e1e
    hilited_text_color: 0xf4d6cd
    label_color: 0xc8ada6
    text_color: 0xf4d6cd
```

### CRITICAL gotcha: Squirrel colors are `0xBBGGRR`, not `0xRRGGBB`

`SquirrelConfig.swift` `color(from:)` parses the 6-hex-digit form as
**blue, green, red** (`let (_, blue, green, red) = matched.output`). Writing a
normal `#fab387` (peach) literally renders **blue**, because Squirrel reads
B=fa, G=b3, R=87. Always byte-swap Catppuccin RGB → BGR:

| Catppuccin (RGB) | role | Squirrel value (BGR) |
|---|---|---|
| `#1e1e2e` Base | back/hilited_back | `0x2e1e1e` |
| `#45475a` Surface1 | border | `0x5a4745` |
| `#cdd6f4` Text | candidate/text | `0xf4d6cd` |
| `#a6adc8` Subtext0 | label/comment | `0xc8ada6` |
| `#fab387` Peach | hilited candidate | `0x87b3fa` |

Presets like `mojave_dark` are likewise authored in BGR, which is why their
values look odd at first glance.

### Why cangjie is **not** in Rime (stay on Apple Cangjie)

Attempted an in-schema remap so cangjie could be typed "as if US QWERTY" while
dvorak-fr is active: derived the 26-letter bijection from the `.keylayout`
(physical A..Z emit `oy,uéebfcstnrxmk:ga.viàqh'`) and fed it via
`speller/alphabet` + `xlit`. **Abandoned** because Squirrel drops non-ASCII
keychars for letter keys: the guard `keychar.isASCII` in `MacOSKeyCodes.swift`
fails for dvorak-fr's `é` (physical E = code `e`/水) and `à` (physical W =
code `w`/田), and the letter keycodes have no ASCII fallback → those map to
`XK_VoidSymbol` and the raw `é`/`à` is inserted literally. So 2 of 24 cangjie
radicals are unreachable. Recompiling Squirrel to relax the `isASCII` guard
needs full Xcode (only CLT is installed) — not viable now. **Instead**: keep
Apple's native Cangjie (`TCIM.Cangjie`), which reads **physical positions** and
is unaffected. Trade-off accepted: Chinese-Traditional via Apple Cangjie,
Chinese-Simplified pinyin via Rime.

### Dead end: tone-marked pinyin annotation

Wanted pinyin with **tone accents** (not numbers) shown beside/under each
candidate. Two blockers, both verified:

1. **`luna_pinyin.dict.yaml` carries no tones** (entries read `你\tni`,
   `好\thao`); Rime matches syllables, tones aren't part of input. There is no
tone-bearing package in `plum`.
2. **Squirrel has no per-glyph ruby/furigana** — `SquirrelView` draws one line
   per candidate (`label] [candidate] [comment]`); pinyin can only be a
   same-line comment, never aligned under each character of a word.

"Use Apple's dictionary" is **not viable on macOS 26**: the public
`DictionaryServices` framework is gone — `/System/Library/Frameworks/DictionaryServices.framework`
doesn't exist, `DCSCopyTextDefinition` is exported by no system library, and it's
absent from the CLT SDK (compiling a C shim with the prototype +
`-framework DictionaryServices` fails link: *framework not found*). A
`Simplified Chinese - English.dictionary` asset still sits under
`/System/Library/AssetsV2/…/DictionaryServices_dictionary3macOS/…` but there is
no public API left to query it.

The only realistic tone source is **Unihan `kMandarin`** (char → accent pinyin,
e.g. `nǐ`), fed in as a one-line comment via a Lua filter — single-char
candidates clean, multi-char words a concatenated lump, polyphones guessed.
Decided **not worth it** for a degraded result; pinyin works, the `z` bug is
fixed, the look is right. (If revisiting: download Unihan from this Linux box
and `scp` it over — `alcyon`'s egress truncated the zip / 404'd the split file.)

### macOS in-app keys (different from Linux/fcitx5)

- Activate/deactivate the IME (to/from Squirrel): **Ctrl+Space** or the
  **Globe/Fn** key.
- Switch Rime schema / open the options menu: click the **input icon in the
  menu bar** → *輸入方案*; or cycle with **Ctrl+Shift+1**; deploy menu item is
  **Ctrl+Option+`** (backtick).
- 中文/西文 within Rime: **Left Shift** = `inline_ascii` (temp ASCII),
  **Right Shift** = `commit_text`.
- Candidate selection: **1–8** or **Tab/Shift+Tab**.

### Files touched on alcyon
```text
/Library/Input Methods/Squirrel.app                     # brew cask squirrel-app
~/Library/Rime/default.custom.yaml                      # schema_list=luna_pinyin, page_size 8
~/Library/Rime/luna_pinyin.custom.yaml                  # ascii reset 0, zh_hans reset 1 (simplified)
~/Library/Rime/squirrel.custom.yaml                     # Catppuccin Mocha, font 18, peach hl (BGR!)
~/Library/Rime/disable_scim.swift                        # TIS: disable Apple Pinyin, keep Cangjie
~/Library/Rime/build/                                   # compiled schemas (regenerated by --reload)
```

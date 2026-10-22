# TIL: himalaya

**Date:** 2026-08-17

## Background / context

CLI mail client setup reusing an existing Thunderbird mail configuration:
multiple IMAP accounts, local tunnel-based access for some providers, and
ONERA SMTP that doesn't advertise AUTH. Goals:

- keep `himalaya` talking to IMAP directly or through Sirup pre-authenticated sockets for normal mail operations;
- reuse Thunderbird account details and secrets safely;
- make replying/sending work for ONERA;
- editor address completion from Thunderbird + ONERA LDAP;
- shell completion for accounts, mailboxes, and message IDs;
- helper scripts for unread mail, trash/junk cleanup, and notmuch integration;
- local Maildir + notmuch for fast global search while keeping Himalaya as the
  IMAP client.

Install (no sudo — `~/.local/bin` precedes `/usr/local/bin` + `/usr/bin` in
PATH):

- `himalaya` **v2.2.1** at `~/.local/bin/himalaya` (musl static, features
  `+imap +smtp +gmail +jmap +msgraph +maildir +m2dir +pimdir +rustls-ring`)
- `sirup` **v0.1.0** at `~/.local/bin/sirup`; pre-authenticated IMAP/SMTP
  sessions are exposed through Unix sockets for Himalaya
- `himalaya-tui` v0.1.0 dev at `~/.local/bin/himalaya-tui` (separate binary;
  slight schema differences — see SASL spelling below)
- config `~/.config/himalaya/config.toml` (CLI) + `tui.toml` (TUI)

## What it is

`himalaya` is a CLI mail client: IMAP/SMTP directly, mailboxes/envelopes/flags/
messages from the shell, non-interactive composition via CLI flags, raw message
sending. Sending for richer composition (multipart MIME, editor workflows) goes
through the standalone `pimalaya/mml` composer piped into
`himalaya message send` / `message add`.

Core command families:

```bash
himalaya account list
himalaya account check              # tests BOTH imap and smtp per leg
himalaya mailboxes list
himalaya envelopes list -m INBOX    # -m/--mailbox; omit => inbox alias
himalaya envelope search 'not flag seen'   # filtering + sort DSL lives here
himalaya message read <ID>
himalaya message compose            # flag-based, NON-interactive
himalaya message reply <ID>         # also non-interactive
himalaya message send -- draft.eml  # or: message send < draft.eml
himalaya flag add -m INBOX -f seen <ids>    # -f is FLAG, repeatable
```

Behaviour notes: bare `himalaya` runs the **wizard** (not an envelope list).
`[message.composer.*]` / `[message.reader.*]` config tables don't exist;
composition/rendering is external. Secrets are shell commands
(`*.password.command`). Native keyring/OAuth backend isn't used; OAuth tokens
come from an external broker (`pimalaya/ortie`) as a command. Flags are
lowercase: `seen answered flagged draft`.

## Key finding or fix

### Thunderbird → Himalaya config

Thunderbird account data lives in
`~/.thunderbird/p5uf9z18.default-esr/prefs.js`. Generated config:
`~/.config/himalaya/config.toml`. Accounts: `onera` (default), `gmail`,
`opensky`, `xoolive`.

Config schema (v2): the whole IMAP block is `imap.server` + `imap.sasl.*`; SMTP
is `smtp.server` + `smtp.sasl.*`; folder aliases are `[mailbox.alias]`.

```toml
[accounts.onera]
default = true
email = "xavier.olive@onera.fr"
display-name = "Xavier Olive"

imap.server = "imaps://imap.onera.net:993"
imap.sasl.plain.username = "xolive"
imap.sasl.plain.password.command = "cat /home/xo/.ssh/ldap"
```

Bare authority defaults: `imap.server="host"` ⇒ `imaps://`,
`smtp.server="host"` ⇒ `smtps://`. `imap://` / `smtp://` = cleartext (optionally
`starttls=true`). `unix:///path` connects through a pre-auth session proxy
(`sirup`). In the active setup, Himalaya uses Sirup socket URLs and
`~/.config/sirup/config.toml` owns upstream servers and credentials.
`mailbox.alias.inbox` (case-insensitive) is the implicit default
mailbox for shared commands when `-m` is omitted.

Passwords are not stored raw in the public config. ONERA reads
`~/.ssh/ldap`; the others are private files (`0600`):

```text
~/.config/himalaya/secrets/gmail
~/.config/himalaya/secrets/opensky
~/.config/himalaya/secrets/xoolive
```

all referenced with `*.password.command = "cat …"`.

### TLS hostname issue with local tunnels

Local tunnels (`localhost:108x`) made Himalaya fail TLS hostname verification:

```text
certificate not valid for name "localhost"; certificate is only valid for DnsName("imap.gmail.com")
```

Fix: a TLS-terminating loopback proxy that connects with TLS to the tunnel,
using the real server name for SNI/cert verification. Himalaya then uses the
cleartext local side:

```text
~/.local/bin/imap_tls_proxy.py
~/.config/systemd/user/himalaya-imap-proxy.service
```

Listens:

```text
127.0.0.1:2085 → Gmail   via TLS SNI imap.gmail.com
127.0.0.1:2083 → OpenSky via TLS SNI mail.your-server.de
127.0.0.1:2081 → xoolive via TLS SNI ssl0.ovh.net
```

```toml
imap.server = "imap://127.0.0.1:2085"
imap.sasl.plain.username = "xo.olive@gmail.com"
imap.sasl.plain.password.command = "cat /home/xo/.config/himalaya/secrets/gmail"
```

### SASL key spelling: CLI vs himalaya-tui

The two binaries use **different key spellings**, so `tui.toml` is a separate
file:

- **himalaya CLI** (`config.toml`): `imap.sasl.plain.username` +
  `imap.sasl.plain.password.command`.
- **himalaya-tui dev** (`tui.toml`): `imap.sasl.plain.authcid` +
  `imap.sasl.plain.passwd.cmd`.

Both read `email`/`from` and `display-name`/`from-name` interchangeably. If
`account check` rejects a key, trust its error and check the matching `config.sample.toml` release; the TUI is pre-1.0 and a
moving target.

### ONERA SMTP does not advertise AUTH

Thunderbird confirms ONERA SMTP as `smtp-mip.onecert.fr:587`, username `xolive`,
with no SSL. The relay does not advertise AUTH/STARTTLS on the internal/VPN
network and accepts unauthenticated mail from inside. Sirup must therefore omit
SASL and use plain SMTP (verified working):

```toml
smtp.server = "smtp://smtp-mip.onecert.fr:587"
smtp.starttls = false
# no [smtp.sasl] table => no AUTH sent
```

Fallback if a plain/no-auth submission is ever refused: pipe a raw RFC5322
message to `~/.local/bin/onera-sendmail.py` directly (compose with `mml`, send
with the script), which does the same unauth `smtplib` relaying.

### Sirup pre-authenticated sessions

Sirup v0.1.0 is the Pimalaya companion that authenticates IMAP/SMTP once and
exports protocol sessions over Unix sockets. Its v0.1.0 schema exposes one
protocol per account, so the configuration uses names such as `onera-imap`,
`onera-smtp`, `gmail-imap`, and `gmail-smtp` rather than one account containing
both protocol blocks.

Files:

```text
~/.config/sirup/config.toml
~/.config/systemd/user/sirup@.service
~/.config/systemd/user/sirup@onera-imap.service.d/proxy.conf
~/.config/systemd/user/sirup@onera-smtp.service.d/proxy.conf
```

Sirup sockets are under `/run/user/1000/sirup/` and Himalaya points to them:

```toml
imap.server = "unix:///run/user/1000/sirup/onera-imap.sock"
smtp.server = "unix:///run/user/1000/sirup/onera-smtp.sock"
```

The ONERA drop-ins clear `HTTP[S]_PROXY` and set `NO_PROXY` for
`imap.onera.net` and `smtp-mip.onecert.fr`; otherwise the global local HTTP
proxy causes TLS/SMTP sessions to end with EOF. ONERA Sirup units are enabled
and verified with `himalaya -a onera mailbox list`.

### SMTP reachability and Sirup

Direct SMTP port 465 is blocked on this network. The Sirup setup keeps the
existing proxy environment for remote SMTP accounts and uses the local
loopback IMAP TLS proxy for their IMAP legs. ONERA is different: it bypasses
the HTTP proxy because direct internal/VPN access is required.

If remote SMTP stops working, extend `imap_tls_proxy.py` to tunnel SMTP too
(local plain → TLS upstream:465), or switch Gmail to
`gmail.auth.token.command = ["ortie", "token", "show", "-a", "gmail"]`.

### Reading without marking as read

`message read` prints a header block (Date/From/To/Cc/Subject) then a one-line
summary per MIME part with plain-text parts inlined; it does **not** mark the
message seen. `--seen` opts in to marking; `--raw` dumps the RFC5322 bytes;
`--json` emits the parsed message.

```bash
himalaya message read 71634          # no auto-mark
himalaya message read --seen 71634   # opt in to marking
himalaya message read --raw 71634    # raw bytes for a custom viewer
```

For HTML rendering or a custom pretty-printer, pipe `--raw` into the renderer
(`mml interpret`, `w3m`, …).

### Attachments / composition via mml

`message compose`/`reply`/`forward` are flag-based and non-interactive:
`--from`, `--to`, `--body`, …; RFC5322 to stdout by default, `--send` to push
through the account's SMTP/JMAP, `--save <mailbox>` to append a copy. For
multipart MIME / signing / editor workflows, build the raw message with
`pimalaya/mml` and feed it to `message send` / `message add`. MML attachment
directives live in the raw message body:

```mail
<#part filename=/path/to/file.pdf><#/part>
<#part filename=/path/to/file.pdf name=report.pdf><#/part>
<#part disposition=inline filename=/path/to/image.png><#/part>
```

### Editor completion

Address helper:

```text
~/.local/bin/tb-addresses
```

Combines ONERA LDAP (`~/Documents/scripts/ldap`) + Thunderbird address books.
LDAP has priority, queried only when the draft `From:` is an ONERA address.

Helix LSP:

```text
~/.local/bin/himalaya-lsp
/tmp/himalaya-lsp.log
```

```toml
[language-server.himalaya-lsp]
command = "/home/xo/.local/bin/himalaya-lsp"

[[language]]
name = "mail"
file-types = ["eml"]
language-servers = ["himalaya-lsp"]
```

- completes addresses only in headers (`To:`, `Cc:`, `Bcc:`, `From:`, `Reply-To:`);
- does not complete addresses in the body;
- completes MML attachment snippets in the body when typing `<#`;
- labels completions as `[ONERA LDAP]`, `[ONERA]`, or `[Thunderbird]`.

Vim:

```text
~/.vim/after/ftplugin/mail.vim
```

`Ctrl-X Ctrl-U` in mail drafts. Completes addresses in headers and MML snippets
in the body.

### Zsh completion

Generate fresh from the binary:

```bash
himalaya completion zsh > ~/.oh-my-zsh/custom/completions/_himalaya
rm -f ~/.zcompdump ~/.zcompdump-* ~/.cache/zsh/zcompdump*
exec zsh
```

Enhancements to re-apply on top: `-a/--account` (account names),
`-m/--mailbox` (mailbox names), move/copy targets, and mailbox-aware message-ID
completion. (A stale `.zcompdump` can mask completion changes — clear the cache
after touching `_himalaya`.)

### Local unread helper

Nushell script:

```text
~/.local/bin/unread
```

Scans mailboxes via Himalaya and formats unread messages. Features:

- last folder component only (`Archives.Reviews` → `Reviews`);
- sender name if present, address otherwise;
- date formatting:
  - within 24h: `14:03`
  - same year: `17 Jun`
  - older: `Feb 2025`

Internals use `mailbox`/`-m`/`envelope search`.

### Trash/Junk cleanup helper

Script:

```text
~/.local/bin/mark-trash-junk-read
```

Marks unread messages seen in folders matching Trash/Junk/Spam/spambucket,
including Gmail names like `[Gmail]/Trash`. Important implementation detail:
repeatedly process page 1, because after messages are marked seen the unread
result set changes and naive pagination can skip messages.

Flag syntax (`-f` = flag, mailbox via `-m`, flags lowercase):

```bash
himalaya flag add -a gmail -m '[Gmail]/Trash' -f seen $ids
```

### Notmuch integration

Fast global search without replacing Himalaya. Design:

```text
IMAP server → mbsync/isync → ~/.mail Maildir → notmuch index → bridge back to Himalaya
```

Himalaya stays direct IMAP for normal mail.

```text
~/.mbsyncrc
~/.notmuch-config
~/.mail/
~/.local/bin/sync-mail
~/.config/systemd/user/sync-mail.service
~/.config/systemd/user/sync-mail.timer
```

`mbsync` still requires package install if absent:

```bash
sudo pacman -S isync
```

Hourly timer / manual sync:

```bash
systemctl --user list-timers --all sync-mail.timer
sync-mail
```

### Notmuch → Himalaya bridge

Script:

```text
~/.local/bin/himalaya-notmuch
```

Maps:

```text
notmuch result → local Maildir file → account/mailbox/IMAP UID → himalaya command
```

Renders a Himalaya-like table:

```text
| ID | FLAGS | FOLDER | SUBJECT | FROM | DATE |
```

with multiline wrapping and ANSI colors (dim borders, bold header, cyan ID,
magenta FLAGS, blue FOLDER, green FROM, yellow DATE), TTY-gated and respecting
`NO_COLOR` / `FORCE_COLOR` / `CLICOLOR_FORCE`. Supports:

```bash
himalaya-notmuch --cmd 'tag:unread'
himalaya-notmuch --files 'subject:DASC'
himalaya-notmuch 'tag:unread'
```

### Remote vs local UID gotcha

The `U=<n>` in a Maildir filename is the **local mbsync UID**, NOT the IMAP UID
Himalaya expects. They only coincide by accident for some INBOXes, so the
bridge gave wrong IDs for any other mailbox — `himalaya message read -m
Archives.Reviews 1625` opened the wrong message. Fix: translate local → remote
through each mailbox's `.mbsyncstate` (rows `far near [flags]`, e.g.
`3787 1625 P`), then hand the remote UID to Himalaya. A `far` of `0` means mbsync
has no remote mapping yet.

`--cmd` prints commands with the **remote** UID, e.g.:

```bash
himalaya message read --account onera --mailbox Archives.Reviews 3787
```

Inspect the mapping directly:

```bash
grep ' 1625 ' ~/.mail/onera/Archives/Reviews/.mbsyncstate   # → 3787 1625 P
```

## Commands / examples

### Accounts and mailboxes

```bash
himalaya account list
himalaya mailboxes list
himalaya mailboxes list -a gmail
himalaya -a onera account check          # tests imap + smtp
```

### List unread messages

One mailbox (filtering via the search DSL, not `envelopes list`):

```bash
himalaya envelope search -a gmail -m '[Gmail]/Trash' 'not flag seen'
```

Query DSL: `flag <seen|answered|flagged|draft>`, `from|to|subject|body <pattern>`,
`date|after <yyyy-mm-dd>`, combined with `and`/`or`/`not`/parens, sorted with
`order by <date|from|to|subject> [asc|desc]`.

All folders via helper:

```bash
unread
unread -a gmail
unread --all-accounts
unread --json
```

### Mark Trash/Junk as read

All accounts:

```bash
mark-trash-junk-read
```

One account:

```bash
mark-trash-junk-read gmail
```

Manual version for Gmail Trash:

```bash
ids=$(himalaya envelope search -a gmail -m '[Gmail]/Trash' --json 'not flag seen' \
  | jq -r '.[].id' \
  | tr '\n' ' ')

himalaya flag add -a gmail -m '[Gmail]/Trash' -f seen $ids
```

### Compose / send / read

Non-interactive compose (outputs RFC5322; `--send` pushes, `--save <mailbox>`
appends):

```bash
himalaya message compose --to someone@example.org --subject hi --body "hello" --send
```

Send a prebuilt raw message:

```bash
himalaya message send -- /tmp/draft.eml      # file, after --
himalaya message send < /tmp/draft.eml       # stdin
himalaya message send --save sent < draft.eml
```

Read (no auto-mark; `--seen` opts in):

```bash
himalaya message read 71634
himalaya message read --raw 71634
```

### Search with notmuch

```bash
notmuch search 'tag:unread'
notmuch search 'from:morio'
notmuch search 'subject:DASC'
```

Important: use `tag:unread`, not `tag-unread`.

Bridge to Himalaya:

```bash
himalaya-notmuch 'tag:unread'
himalaya-notmuch --cmd 'tag:unread'
himalaya-notmuch --files 'subject:DASC'
```

### Systemd services

IMAP proxy:

```bash
systemctl --user status himalaya-imap-proxy.service
systemctl --user restart himalaya-imap-proxy.service
```

Hourly sync:

```bash
systemctl --user status sync-mail.service
systemctl --user list-timers --all sync-mail.timer
journalctl --user -u sync-mail.service -f
```

### Debugging editor LSP

```bash
hx --health mail
tail -100 /tmp/himalaya-lsp.log
tb-addresses morio
tb-addresses hak
```

# TIL: wechat

**Date:** 2026-08-18

## Background / context

WeChat Web was unusable for this account outside China, while the official macOS client worked. The goal was to get a usable Linux desktop client on Arch/Hyprland, route it through the existing local proxy, and fix missing toolbar icons.

## What it is

WeChat (Weixin/微信) is Tencent's messaging and calling platform. Tencent now ships an official Linux 4.x client; the installed package was `wechat-universal-bwrap` 4.1.1.8, which wraps the official binary in a Bubblewrap sandbox. This is different from older Electron, UOS-header, Deepin/Wine, and web-client workarounds.

Relevant alternatives found:

- Flathub: `com.tencent.WeChat`
- AUR: `wechat-universal-bwrap`, `wechat-bin`, `wechat-appimage`
- Avoid old `electronic-wechat-uos`, Spark/Deepin 3.x, and Wine packages unless the official client cannot run.

## Key finding or fix

### Proxy before QR login

The app received `HTTP_PROXY` and `HTTPS_PROXY`, but its native network stack ignored them. The local HTTP proxy on `127.0.0.1:8123` was therefore insufficient. `proxychains-ng` worked with the local SOCKS5 endpoint on `127.0.0.1:1080`.

Because `wechat-universal-bwrap` starts WeChat inside Bubblewrap, wrapping the outer launcher with proxychains was unreliable. The working arrangement injects `libproxychains4.so` into WeChat *inside* the sandbox through a narrowly selected `bwrap` shim.

Final flow:

```text
menu entry → ~/.local/bin/wechat-proxied
           → package start.sh
           → ~/.local/bin/bwrap shim
           → real /usr/bin/bwrap
           → sandboxed WeChat + proxychains
           → SOCKS5 127.0.0.1:1080
```

The WeChat data directory remains:

```text
~/Documents/WeChat_Data
```

### Invisible toolbar icons

Buttons existed and reacted on hover, but their normal icons were invisible. These did **not** help:

- software rendering / disabling GPU composition;
- forcing Qt Fusion or a generic platform theme;
- mounting system icon, theme, and font directories;
- running outside Bubblewrap;
- running without proxychains;
- running under a separate `xwayland-satellite` server.

The actual cause was an upstream WeChat locale bug. With a comma-decimal locale such as French, WeChat misparses numeric graphical values. The confirmed fix is:

```bash
LC_NUMERIC=C
```

This matches upstream issue `web1n/wechat-universal-flatpak#75`, “GUI上所有的图标元素均无法显示”. Reports confirm the fix on WeChat 4.1.x.

## Commands / examples

Install the client and proxy hook:

```bash
yay -S wechat-universal-bwrap
sudo pacman -S proxychains-ng
```

Proxychains configuration at `~/.config/proxychains/wechat.conf`:

```ini
strict_chain
proxy_dns
tcp_read_time_out 15000
tcp_connect_time_out 10000

[ProxyList]
socks5 127.0.0.1 1080
```

The sandbox maps `~/Documents/WeChat_Data/home` to `/home/xo`, so the same configuration is also available inside the sandbox at:

```text
~/Documents/WeChat_Data/home/.config/proxychains/wechat.conf
```

WeChat launcher at `~/.local/bin/wechat-proxied`:

```sh
#!/bin/sh
export PATH="$HOME/.local/bin:$PATH"
export LC_NUMERIC=C
exec /usr/lib/wechat-universal/start.sh --no-callout "$@"
```

The temporary `PATH` change makes only this launcher select `~/.local/bin/bwrap`; it does not replace Bubblewrap globally.

Bubblewrap shim at `~/.local/bin/bwrap`:

```sh
#!/bin/sh
exec /usr/bin/bwrap \
    --setenv LD_PRELOAD /usr/lib/libproxychains4.so \
    --setenv PROXYCHAINS_CONF_FILE /home/xo/.config/proxychains/wechat.conf \
    --setenv LC_NUMERIC C \
    "$@"
```

User desktop override at `~/.local/share/applications/wechat-universal.desktop` launches:

```ini
TryExec=/home/xo/.local/bin/wechat-proxied
Exec=/home/xo/.local/bin/wechat-proxied %u
Name=WeChat (proxy)
```

Useful checks:

```bash
# Confirm proxy and locale inside WeChat
p=$(pgrep -x wechat | head -1)
tr '\0' '\n' < "/proc/$p/environ" \
  | grep -E '^(LC_NUMERIC|LD_PRELOAD|PROXYCHAINS_CONF_FILE)='
grep -q libproxychains4 "/proc/$p/maps" && echo 'proxychains loaded'
lsof -Pan -p "$p" -iTCP

# Expected network path
# wechat → 127.0.0.1:1080 (ESTABLISHED)

# Stop the packaged client cleanly
/usr/lib/wechat-universal/stop.sh
```

Final persistent state: official WeChat remains sandboxed, traffic uses SOCKS5 through proxychains, and `LC_NUMERIC=C` restores the missing icons.

#!/usr/bin/env bash
set -euo pipefail

# Install Homebrew only when it is not already available.
if [[ -x /opt/homebrew/bin/brew ]]; then
    brew_bin=/opt/homebrew/bin/brew
elif [[ -x /usr/local/bin/brew ]]; then
    brew_bin=/usr/local/bin/brew
elif command -v brew >/dev/null 2>&1; then
    brew_bin="$(command -v brew)"
else
    /bin/bash -c "$(curl -fsSL https://raw.githubusercontent.com/Homebrew/install/HEAD/install.sh)"
    if [[ $(uname -m) == arm64 ]]; then
        brew_bin=/opt/homebrew/bin/brew
    else
        brew_bin=/usr/local/bin/brew
    fi
fi
eval "$("$brew_bin" shellenv)"

# Install GNU core utilities (those that come with OS X are outdated)
brew install coreutils
echo "Don’t forget to add $(brew --prefix coreutils)/libexec/gnubin to \$PATH."

# Optional: upgrade all casks, including apps with their own updaters.
# Run separately when wanted; do not upgrade everything during setup.
# brew upgrade --cask --greedy

# Cask installations

brew install --cask brave-browser
brew install --cask calibre
brew install --cask cyberduck
brew install --cask drawio
brew install --cask ghostty
brew install --cask gimp
brew install --cask gqrx
brew install --cask hot  # CPU thermal throttling and performance limits
brew install --cask macvim
brew install --cask microsoft-teams
brew install --cask mongodb-compass
brew install --cask rectangle
brew install --cask transmission
brew install --cask vlc
brew install --cask wechat
brew install --cask wezterm
brew install --cask zen-browser
brew install --cask zoom
brew install --cask zotero

# https://github.com/ryanoasis/nerd-fonts
brew install --cask font-fira-mono-for-powerline
brew install --cask font-iosevka
brew install --cask font-menlo-for-powerline
brew install --cask font-monaspace
brew install --cask font-monaspace-nerd-font
brew install --cask font-caskaydia-cove-nerd-font

# Standard installations

brew install autossh
brew install bat  # https://github.com/sharkdp/bat (replace cat)
brew install broot  # https://github.com/Canop/broot (replace tree)
brew install btop
brew install caffeine
brew install chruby ruby-install xz
brew install cmake
brew install coteditor
brew install ctags
brew install cyme  # lsusb
brew install doxx  # docx viewer
brew install dua-cli  # https://github.com/Byron/dua-cli (replace ncdu)
brew install duckdb
brew install eza  # https://github.com/eza-community/eza (replace ls)
brew install fdupes
brew install fish
brew install ffmpeg
brew install fftw
brew install fzf  # https://github.com/junegunn/fzf (fuzzy finder)
brew install gh
# brew install git-delta  # https://github.com/dandavison/delta  (replace diff)
brew install git-lfs
brew install glab
brew install glow
brew install gnuplot
brew install go
brew install gpatch  # need GNU patch for opam
brew install helix
brew install hexhog
brew install htop  # (replace top)
brew install imagemagick
brew install jj
brew install jless
brew install jordanbaird-ice  # https://github.com/jordanbaird/Ice
brew install jnv  # jq-based interactive tool
brew install jq jqfmt
brew install juliaup
brew install just
brew install libarchive
brew install links
brew install ltex-ls-plus
brew install marksman  # lsp for Markdown
brew install mise
brew install fastfetch
brew install nushell
brew install nvim
brew install pandoc
brew install pdftk-java
brew install pkg-config
brew install pmtiles
brew install podman
brew install prek
brew install protobuf
brew install p7zip
brew install quarto
brew install rtk
brew install sem-cli
brew install shadowsocks-libev
brew install shellcheck
brew install soapysdr
brew install soapyrtlsdr
brew install soapyhackrf
brew install socat
brew install sox
brew install sshpass
brew install syncthing
brew install taplo  # linter for toml
brew install telnet
brew install tesseract
# brew install tealdeer  # outdated release, clone and compile
brew install tippecanoe  # together with pmtiles
brew install tmux
brew install the_silver_searcher  # ag
brew install transmission-cli
brew install tree
brew install uv
brew install vorssaint
brew install watchexec
brew install websocat
brew install wget
brew install xh  # http requests
brew install yazi ripgrep poppler  # with useful dependencies
brew install yq
brew install yt-dlp
brew install zig
brew install zls
brew install zoxide
brew install 7zip

# Third-party formulae: trust individual packages, not entire taps.
for formula in \
    xoolive/homebrew/jet1090 \
    xoolive/homebrew/decode1090 \
    xoolive/homebrew/ship162 \
    xoolive/homebrew/fmradio \
    xoolive/homebrew/dabradio \
    axodotdev/tap/cargo-dist \
    f1bonacc1/tap/process-compose \
    ksdme/tap/ut \
    mpryor/tap/nless; do
    brew tap "${formula%/*}"
    brew trust --formula "$formula"
    brew install --formula "$formula"
done

# Third-party casks.
for cask in \
    macos-fuse-t/cask/fuse-t \
    macos-fuse-t/cask/fuse-t-sshfs \
    r-lib/rig/rig; do
    brew tap "${cask%/*}"
    brew trust --cask "$cask"
    brew install --cask "$cask"
done

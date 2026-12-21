# Claude Usage for GNOME

Personal GNOME Shell extension showing Claude plan usage in the top bar.

Reads the login Claude Code stores in `~/.claude/.credentials.json` & asks Anthropic's usage endpoint every 5 minutes. Never refreshes the token, updates when Claude Code is open.

Requires GNOME Shell 50 or 51 (Fedora 45) and a signed-in Claude Code install.

## Install

```sh
git clone https://github.com/douwekoot/claude-usage-gnome.git
ln -s "$PWD/claude-usage-gnome/claude-usage@douwekoot.github.io" ~/.local/share/gnome-shell/extensions/
gnome-extensions enable claude-usage@douwekoot.github.io
```

Log out and back in (Wayland only loads new extensions at login).

## Test

```sh
cd claude-usage@douwekoot.github.io && gjs -m test.js
```

Usage endpoint is undocumented and prone to change.

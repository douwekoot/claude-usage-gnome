# Claude Usage for GNOME

A GNOME Shell extension that shows your Claude plan usage in the top bar: a ring with your current session percentage, and a frosted glass dropdown with session and weekly limits, reset times and the weekly split by product.

It reads the login Claude Code stores in `~/.claude/.credentials.json` and asks Anthropic's usage endpoint every 5 minutes. It never refreshes the token itself; if the login expires, run `claude` once.

Requires GNOME Shell 50 and a signed-in Claude Code install.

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

The usage endpoint is undocumented and may change.

# twingate-toggle

A GNOME Shell Quick Settings tile for the Twingate Linux client.

![The Twingate tile in GNOME's Quick Settings menu](docs/screenshot.png)

- Tile subtitle shows the state reported by `twingate status`
  (Connected / Off / Needs sign-in / Offline).
- Clicking the tile runs `systemctl start|stop twingate.service`.
- The arrow opens a submenu with the status and your resource list.
- A VPN icon sits in the top bar while connected.

Tested on GNOME Shell 50.1 (Ubuntu) only.

## Layout

    src/        the extension (extension.js, metadata.json)
    polkit/     optional rule to skip the password prompt
    debian/     package metadata (control template, changelog, copyright)
    build.sh    builds the .deb into dist/
    LICENSE     Apache License 2.0
    docs/       README screenshot

## Build and install

A prebuilt `.deb` is attached to each
[release](https://github.com/jdkruzr/twingate-toggle/releases). To build it
yourself:

    ./build.sh
    sudo apt install ./dist/gnome-shell-extension-twingate-toggle_*_all.deb
    gnome-extensions enable twingate-toggle@local    # after next login

The package installs system-wide under
`/usr/share/gnome-shell/extensions/twingate-toggle@local/`. A copy in
`~/.local/share/gnome-shell/extensions/` with the same UUID takes
precedence, so remove that one if it exists. GNOME on Wayland only picks up
new or moved extensions at login.

## Optional: no password prompt

By default each toggle asks for your password, because Twingate ships no
polkit policy of its own. To let members of the `sudo` group in an active
local session start and stop that one unit silently:

    sudo install -m 644 \
      /usr/share/doc/gnome-shell-extension-twingate-toggle/examples/50-twingate-toggle.rules \
      /etc/polkit-1/rules.d/

The package does not install this rule for you.

## Releasing a new version

Add an entry at the top of `debian/changelog` (the version is read from
there), then run `./build.sh`. For a new GNOME release, add the version to
`shell-version` in `src/metadata.json` and widen the `Depends` range in
`debian/control`.

## Remove

    sudo apt remove gnome-shell-extension-twingate-toggle

## License

Apache-2.0. See `LICENSE`.

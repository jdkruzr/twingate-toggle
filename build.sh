#!/bin/sh
# SPDX-License-Identifier: Apache-2.0
# Builds dist/gnome-shell-extension-twingate-toggle_<version>_all.deb
# Needs only dpkg-deb. Version comes from the top entry of debian/changelog.
set -eu
cd "$(dirname "$0")"

PKG=gnome-shell-extension-twingate-toggle
UUID=$(sed -n 's/.*"uuid": *"\([^"]*\)".*/\1/p' src/metadata.json)
VERSION=$(sed -n '1s/.*(\(.*\)).*/\1/p' debian/changelog)
[ -n "$UUID" ] && [ -n "$VERSION" ] || { echo "could not read uuid/version" >&2; exit 1; }

STAGE=$(mktemp -d)
trap 'rm -rf "$STAGE"' EXIT
chmod 755 "$STAGE"   # mktemp gives 0700; the archive root must not carry that
EXT="$STAGE/usr/share/gnome-shell/extensions/$UUID"
DOC="$STAGE/usr/share/doc/$PKG"

install -d -m 755 "$STAGE/DEBIAN" "$EXT" "$DOC/examples"
install -m 644 src/extension.js src/metadata.json "$EXT/"
install -m 644 polkit/50-twingate-toggle.rules "$DOC/examples/"
install -m 644 debian/copyright README.md "$DOC/"
gzip -9n -c debian/changelog > "$DOC/changelog.gz"
chmod 644 "$DOC/changelog.gz"

SIZE=$(du -k -s --exclude=DEBIAN "$STAGE" | cut -f1)
sed -e "s/@VERSION@/$VERSION/" -e "s/@SIZE@/$SIZE/" debian/control > "$STAGE/DEBIAN/control"
( cd "$STAGE" && find usr -type f -exec md5sum {} + ) > "$STAGE/DEBIAN/md5sums"
chmod 644 "$STAGE/DEBIAN/control" "$STAGE/DEBIAN/md5sums"

mkdir -p dist
OUT="dist/${PKG}_${VERSION}_all.deb"
dpkg-deb --root-owner-group --build "$STAGE" "$OUT" >/dev/null
echo "built $OUT"

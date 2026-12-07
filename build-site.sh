#!/usr/bin/env bash
#
# build-site.sh: makes the folder that goes online. GitHub runs it after every push to main
# (see .github/workflows/publish.yml). You never have to run it yourself, but you can, to test.
#
# The problem: browsers keep copies of files for a while. The game is about 20 files that import
# each other, so after an update a visitor could get some old files and some new ones.
#
# The fix: every version gets its own folder, named after its commit:
#
#   _site/index.html            the page, pointing at the newest version's folder
#   _site/v/3589036abc/game.js  all files of that version together
#
# A new version has new addresses, so the browser has no old copies of them. The files find each
# other with relative paths ("./js/ui.js"), so nothing inside them has to change.
#
# The last few versions stay online too: a browser can hold an older index.html for some minutes,
# and the folder that page points at must still exist.
#
# It uses committed files only. Changes you haven't committed are not in the result.

set -euo pipefail          # stop at the first error, so a broken site never goes online
cd "$(dirname "$0")"

KEEP=10                                      # how many versions stay online
FILES=(game.js style.css js vendor fonts)    # everything index.html needs
OUT=_site

rm -rf "$OUT"
mkdir -p "$OUT/v"

# One folder per version. "git archive" hands over the files exactly as they were in that commit.
for commit in $(git log --first-parent -n "$KEEP" --format=%H); do
  folder="$OUT/v/${commit:0:10}"
  # An older commit may not have all these files. Such a version can be left out.
  if git archive "$commit" "${FILES[@]}" > "$OUT/version.tar" 2>/dev/null; then
    mkdir "$folder"
    tar -xf "$OUT/version.tar" -C "$folder"
  fi
done
rm -f "$OUT/version.tar"

newest=$(git rev-parse HEAD)
newest=${newest:0:10}
test -f "$OUT/v/$newest/game.js" || { echo "The newest version is missing files." >&2; exit 1; }

# The page itself: point its three files at the newest folder, and write the version in it.
git show HEAD:index.html | sed \
  -e "s|href=\"style.css\"|href=\"v/$newest/style.css\"|" \
  -e "s|src=\"game.js\"|src=\"v/$newest/game.js\"|" \
  -e "s|src=\"js/update.js\"|src=\"v/$newest/js/update.js\"|" \
  -e "s|name=\"site-version\" content=\"local\"|name=\"site-version\" content=\"$newest\"|" \
  > "$OUT/index.html"

# Did all four replacements happen? If somebody rewrites those lines in index.html, stop here.
for wanted in "v/$newest/style.css" "v/$newest/game.js" "v/$newest/js/update.js" "content=\"$newest\""; do
  grep -qF "$wanted" "$OUT/index.html" || { echo "index.html: could not set $wanted" >&2; exit 1; }
done

git show HEAD:CNAME > "$OUT/CNAME"
echo "Built version $newest, with $(ls "$OUT/v" | wc -l) versions online."

#!/bin/sh
# Needs: cargo install verifpal --version 1.6.9. The first model must hold, and the two broken ones must fail.
cd "$(dirname "$0")"; V="${VERIFPAL:-verifpal}"
"$V" verify --fail-on-attack pair_and_note.vp >/dev/null 2>&1 && echo "ok   the design holds, 2 sessions" || { echo "FAIL the design"; exit 1; }
for f in without_erasing without_faces; do "$V" verify --fail-on-attack $f.vp >/dev/null 2>&1; [ $? = 2 ] && echo "ok   the attack on $f is found" || { echo "FAIL $f"; exit 1; }; done

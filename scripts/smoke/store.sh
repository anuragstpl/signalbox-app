#!/usr/bin/env bash
# Store screenshots (1080x1920, no banner).
PKG=com.anuragstpl.signalbox
source "$(dirname "$0")/${SMOKE_HEAD:-head.sh}"
source "$(dirname "$0")/${STORE_HEAD:-store-head.sh}"
store_setup
for i in 1 2 3 4 5; do js "__g.autoShift('shift', 0)"; done
js "(async()=>{__g.go.title(); await new Promise(r=>setTimeout(r,1500)); return 'ok'})()"
sshot 1-title 1
js "__g.autoShift('shift', 0, 14)"
sshot 2-junction 0
js "__g.autoShift('endless', 0, 32)"
sshot 3-night-shift 0
js "__g.autoShift('shift', 0)"
sshot 4-report 1
js "__g.autoShift('daily', 0, 24)"
sshot 5-timetable 0
finish

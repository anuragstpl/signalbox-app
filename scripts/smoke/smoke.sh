#!/usr/bin/env bash
# Smoke test on an emulator: two shifts with the autopilot (junctions 1 and 2), a night shift,
# today's timetable, back to the title.
PKG=com.anuragstpl.signalbox
source "$(dirname "$0")/${SMOKE_HEAD:-head.sh}"
shot 01-title
connect
js "JSON.stringify({banner: getComputedStyle(document.documentElement).getPropertyValue('--banner'), top: getComputedStyle(document.documentElement).getPropertyValue('--top'), text: __g.text().slice(0,60)})"
js "__g.autoShift('shift', 0, 10)"
shot 02-shift
js "__g.autoShift('shift', 0)"
shot 03-report
js "__g.autoShift('shift', 0)"
shot 04-report-2
js "__g.autoShift('endless', 0, 20)"
shot 05-night
js "__g.autoShift('daily', 0, 15)"
shot 06-timetable
js "(async()=>{__g.go.title(); await new Promise(r=>setTimeout(r,1500)); return __g.core('state',{})})()"
shot 07-title
finish

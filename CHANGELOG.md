# Changes

Restart Home Assistant after each update, then reload the browser with Ctrl+Shift+R.

## 0.5.7

- New optional watts card at the top of the page: one total for all lights, for outlets that measure power. Pick the outlet's power sensor under **Configure** on each light. Without one, the card stays hidden. Press the card for the history.
- Light programs: **Overall intensity** goes above 100%, until the highest color reaches 100%. Every color goes up in proportion and the night blue stays. After saving, the new levels are the new 100%.
- **Compare with** shows the date and time after each backup's name.

Versions 0.5.3 to 0.5.6 were not published.

## 0.5.2

- Saving a schedule takes one click and then says "Saved". If a light doesn't answer, your changes stay and you can save again.
- Light programs: a peak slider for each color changes all of its points in proportion.
- Light programs: **Compare with** shows a backup as a dashed line, with its numbers next to yours.
- **Show on the lights while I edit** stays on after Save and Discard. It ends when you leave the page, pick another light or make no change for 10 minutes.
- Press a backup to edit its name, for one light or the whole group.
- Moon sync has a low level for new moon next to the high level for full moon. Lights that already use moon sync keep their levels.
- Fixed: on narrow phones, the clock was cut off at times with a two-digit hour.
- New action `a8_reef.get_backup` returns the schedule of a backup.

## 0.4.8

- First public version.

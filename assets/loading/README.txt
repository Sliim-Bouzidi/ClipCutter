ClipCutter loading-screen asset pack

Assets
------
01-mascot-cutting-film.png  Main clapperboard mascot holding scissors, with its connected film strip.
02-film-strip-left.png     Left decorative film ribbon.
03-film-strip-right.png    Right decorative film ribbon.
04-kick-icon.png           Individual Kick platform tile.
05-twitch-icon.png         Individual Twitch platform tile.
06-youtube-icon.png        Individual YouTube platform tile.
07-progress-bar.png        Green progress bar.
08-processing-steps.png    Fetch / Process / Encode / Ready visual row.
09-full-loading-screen-reference.png
                           Full clean loading-screen composition reference.

Implementation notes
--------------------
- PNG assets have transparent backgrounds where appropriate.
- Keep each asset's aspect ratio; do not stretch or crop.
- Use the full-screen image as a layout reference, not as a flattened page.
- Render actual progress and processing state from application state. The reference's 72% is illustrative.
- Place the mascot and film ribbons independently with CSS if you want to animate them.

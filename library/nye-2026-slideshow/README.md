# 2026 in Pictures

A slideshow of 2026: 157 photos, one short fact on each, in date order. It needs no phones, makes no sound and
loads nothing from the internet. A photo stays up for 20 seconds, and once round takes about 56 minutes.

## Leave it on between games

In ⚙️ Settings (or `S` on the projector) → **What plays**:

1. Set **Party** to 🎆 NYE 2027.
2. Leave **👀 Vibes** on, and switch **🧸 Toys** and **🎮 Games** off.

This is the party's only vibe, so it's all the shuffle has left to play, and it repeats until somebody asks for
something. When a guest taps **Play next** on a game, or you play one from the library, the game comes on after the
current minute of slides (press `→` to go at once), and the slideshow comes back when it ends. Each time it
carries on from the slide it had got to.

Pinning (`K`) also keeps it up, but then requests wait until you unpin it.

## Add a slide

1. Put a photo in `photos/`: about 1920 pixels wide, under 600 KB, and free to redistribute.
2. Add a block to `slides.json` where its date falls:

   ```json
   {
     "id": "short-name",
     "date": "December 31",
     "fact": "One or two short sentences, up to about 115 characters.",
     "source": "https://where-you-checked-the-fact",
     "photo": "photos/short-name.jpg",
     "place": "bl",
     "focus": [0.5, 0.4],
     "note": "Optional. Say so here if the photo isn't of the thing itself.",
     "credit": { "author": "Who took it", "licence": "CC BY 4.0", "licenceUrl": "https://…", "page": "https://the-photo's-page" }
   }
   ```

   - `place` is the corner for the words: `tl`, `tr`, `bl` or `br`. Pick the quiet part of the photo.
   - `source` can also be a list of up to three links, when one page doesn't cover it all.
   - `focus` is the point the slow zoom goes towards: 0 to 1 across, 0 to 1 down. The whole photo shows, and a dim blur of it
     fills any room at the sides, so don't crop photos to fit the screen.
3. Run `node library/nye-2026-slideshow/check.mjs`, then look at it:
   `http://localhost:7071/library/nye-2026-slideshow/?slide=short-name`

### Photos for your own server only

This repo is public. Slides that shouldn't be, such as personal photos, go in `extra/`, which git ignores: an
`extra/slides.json` in the same format and in date order, and its photos in `extra/photos/`. Copy the folder into
`library/nye-2026-slideshow/` where the server runs. The show mixes those slides in by date, and one with the same
`id` as a slide in `slides.json` replaces it. A longer `fact` gets smaller type.

Guests see this between quiz rounds, so keep the answers in the `nye-last-…-years` games, `nye-2026-facts`,
`nye-2027-odds` and `nye-fake-facts` out of the facts and the photos.

The changes of photo are in `transitions.js`. About 70% are quiet (`fade`, `slide`, `wipe`) and the rest are flashy
(`mirrorball`, `confetti`, `champagne`, `fireworks`, `streamers`, `midnight`, `goldleaf`): `FLASHY` in `show.js` sets
the share. `?transition=` shows one of them again and again.

## Credits

Every photo's author, licence and source page are in `slides.json`, and its author and licence are on its slide.
All were cropped and resized for this slideshow. Those under a CC BY-SA licence keep that licence here. NASA, the
National Park Service, USGS and the other agencies credited don't endorse this.

The typefaces are Shrikhand and Bricolage Grotesque, both under the Open Font License (`fonts/`).

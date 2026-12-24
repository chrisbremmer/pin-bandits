# Cabinet artwork

The built-in ImageGen tool generated separate illustration layers from the two PIN BANDITS concept images. WebP files in `public/` are the shipped assets. The simulation, board, balls, cups, meters, symbol sheets, rooms, wheel, crates, chips and UI are drawn live in code. No concept screenshot is used for gameplay.

## Image prompts

**logo.webp** • Phone reference

Isolate JUST the original typographic sign logo reading "PIN BANDITS" in the upper left of the reference as a game logo asset. Giant beautiful warm ivory dry brush script in two stacked italic lines, PIN above BANDITS, with red painted underline swash curving up to the right, red extrusion and big midnight blue ink outline and shadow, sharp silhouette. Faithful to the reference lettering. Tight horizontal framing, full text in view, no clipping, no other elements or illustrations. TRANSPARENT alpha background. No glow, absolutely nothing around it.

**city.webp** • Desktop reference

Create just the wide panoramic 16:9 BACKGROUND layer of this arcade game's midnight city backdrop, fully covering the image. A lavish illustrated art deco moonlit midnight blue skyline of grand New York 1930s city with comic book golden window lights, layered silhouette, warm windows, one elevated train crossing a beautiful arch bridge with golden highlights in upper RIGHT quadrant, subtle clouds, scattered stars. Center dark. Buildings mostly in the upper half. Lower half becomes deep inky navy dark rooftops with some atmospheric sparse lights and dark indigo foreground silhouettes fading into navy blue. Highest detail and brightest light on the upper outer corners. Hand inked vintage screenprint halftone texture. NO characters, NO GAME, no text, no logo, no frame or device, no board, no UI, no coins, just a beautiful dark atmospheric midnight city sky and skyline edge to edge.

**lookout.webp** • Phone reference

Produce a transparent isolated mascot asset. Extract and reillustrate ONLY the mischievous raccoon thief from this reference. A charming large crisp inked half body portrait, from ears to waist, peeking diagonally over a small horizontal brass ledge, pointing his ear to a brass listening tin can in his right paw against the vault on the viewer's RIGHT. Same black fur mask, ivory face, mischievous expressive eyes looking right, oxblood carpenter overalls with brass buckles, striped tail on left, one paw on the edge, strong expressive lines, warm orange rim light. Precise vintage comic halftone print illustration with etched highlights, thick midnight ink shadows. Center isolated full silhouette like a die-cut sticker but no white border. No vault, NO logo, no words or letters, no city, no background. Landscape or square canvas, no cut-off edges.

**driver.webp** • Desktop reference

Create a transparent isolated game illustration of just the full raccoon thief driving his tiny open top red getaway hotrod from the left of this reference. Facing to the right, zooming with speed, the raccoon grinning, expressive and large. Excellent etched vintage golden comic engraving, solid midnight ink outlines, brass chrome details, halftone shading. Whole scarlet car visible, full silhouette isolated, canvas 3:2 landscape, no clipping. NO words, no numerals, no logo, no other objects or user interface, no scenery. Transparent background.

**crew.webp** • Lookout reference

Create a 3:2 landscape transparent PNG sprite sheet, exactly 2 columns and 2 rows of equal rectangular cells, four SEPARATE isolated poses of this exact same mischievous inked raccoon thief in red overalls. Each illustration fits inside one quadrant with plenty of transparent buffer on every side, including space between rows and columns so they can be cut apart. Absolutely no borders, dividing lines, lettering or background. Crisp dark ink outlines, rich warm ivory edges and mid-century comic etching halftone, expressive faces. Same half-body character facing toward right, huge head and tail curling up behind on left, cropped just at waist against a brass ledge as in reference. TOP LEFT grinning and pulling a brass lever with a red knob, TOP RIGHT wearing safety goggles pushing a vintage red dynamite plunger box, BOTTOM LEFT holding an enormous sparkling pale icy blue diamond up to eye, BOTTOM RIGHT mischievously grinning in a burgundy casino dealer's top hat and gesturing to the right with one paw. Precise alignment, all four different portraits same size in 2x2 grid. No parts of any character touch center lines of sprite sheet.

## 2.0 additions

`src/media/worlds.webp` is a four-scene atlas and `src/media/outfits.webp` holds four costumes. Both arrived with the 2.0 checkpoint; their prompts were not recorded there. The four `scene-*.webp` backdrops are cut from the atlas and re-inked at double size. The 1.0 illustrations are unchanged.

`src/media/heist.mp3` and `foley.mp3` are trimmed, level-matched and looped from the project's own sound recordings, which stay outside the repository. `src/media/cues.ts` describes the effects synthesized on the player's device.

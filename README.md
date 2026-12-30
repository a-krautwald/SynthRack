# SynthRack

A modular synth in the browser. Take modules from the shelf, put them in a walnut cabinet, and patch them together with cables for techno, acid, noise and experiments.

**Version 0.2.0.** Patch, play, save projects and presets, and record to WAV. Recording knob moves comes next.

Built for desktop Chrome with mouse and keyboard. Everything runs in the browser.

**[Open SynthRack](https://a-krautwald.github.io/SynthRack/)**

![The Acid patch: two sequencers above, and an oscillator, ladder filter, envelopes, drums and mixer below, joined by coloured cables](docs/screenshots/rack.webp)

## Start here

Press **Run**. The Acid patch plays: turn the red **Cutoff** knob, or press **New line** on the acid sequencer for another tune. The list at the top right has more patches, and an empty rack.

- **Patch:** drag from one socket to another. Outputs have a filled plate behind their name. Every output fits every input, and the colours only show what usually comes out: red for sound, blue for voltages, yellow for pulses.
- **Unplug:** pull a plug out of an input and drop it anywhere.
- **Add a module:** click it on the shelf, or drag it into place. Drag a module by its panel to move it, and use the cross in its corner to take it out.
- **Knobs:** drag up and down, with Shift for fine control. Double-click resets.

The rack you have is kept in the browser and comes back on the next visit.

## Saving and recording

- **Projects:** press **Save** and give the patch a name. It goes in the list at the top right, or in a `.synthrack` file you can back up and open on another computer. Open a file from the list, or drop it on the page. A dot after the name means that something has changed since you saved.
- **Presets:** point at a module and press the button in its top left corner. There are ready-made settings, and you can save your own. They belong to the browser and not to the project.
- **Sound:** press **Record**, and press it again to stop. You get a 24-bit WAV file of what comes out of the Output module, up to two hours long.

Everything saved in the browser is gone if you clear its site data, so download what you want to be sure of.

| Key | Does |
|---|---|
| Space | Run or stop the clock |
| R | Record the sound, and stop |
| Ctrl S, Ctrl O | Save, or open a file |
| P | Power |
| T | Tap the tempo |
| C | Fade the cables |
| Ctrl Z, Ctrl Y | Undo, redo |
| Esc | Put the cable in your hand back |
| ? | Help |

## Modules

| | |
|---|---|
| **Time** | Clock, Acid sequencer, Trigger sequencer, LFO |
| **Voice** | Oscillator, Ladder filter, Multimode filter |
| **Shape** | Envelope, VCA, Mixer, Attenuverter, Output |
| **Noise and drums** | Noise with sample and hold, Wavefolder, Ring mod, Drive, Kick, Hats |

The sequencers follow the master tempo by themselves. Patch something into their Clock socket and they follow that instead.

Voltages work as in a real rack: pitch is one volt per octave, sound is about five volts either way, and gates are ten volts. A module patched in a circle hears itself one sample late.

## Development

```
npm install
npm run dev      # local server
npm test         # audio engine and patch tests
npm run build    # site in dist/
```

- `src/engine` is the audio engine, with no browser dependencies. `defs.ts` describes every module once: its controls, sockets and where they sit. `units.ts` has what each one does to the sound.
- `src/patch` holds what a patch is, the starting patches, and the store that every change goes through.
- `src/ui` draws it. `art.ts` has the graphics printed on the panels.
- `scripts/knobs.py` renders the knobs and `scripts/textures.py` the metal and enamel. Their results are kept in `src/art`, so you only need Python to change them.

To add a module, describe it in `defs.ts` and write its class in `units.ts`. Give it a colour of its own: a test checks that no two look alike. Never rename the id of a control or socket, because saved patches use them.

Pushing to `main` tests, builds and deploys to GitHub Pages. In the repository settings, set Pages > Source to **GitHub Actions** once.

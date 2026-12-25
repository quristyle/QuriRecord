# QuriRecord 2.0

QuriRecord is an opinionated screen recorder for making neat demos and walkthroughs. Each
time you finish a recording, the app applies special effects to your video automatically so
it looks like a clean demo.

It runs entirely on your machine. There is no account, no sign-in and no cloud service.

## Running it

```sh
npm install
npm run dev
```

On Windows you can also double-click `devrun.bat`, which picks a free port and starts the
same dev server.

To build an installer:

```sh
npm run build:win    # or build:mac / build:linux
```

The result lands in `release/`. Packaging verifies that the bundled FFmpeg comes from this
project's pinned source build; set `QURIRECORD_LOCAL_BUILD=1` to skip that check for a build
you will only run on the machine that produced it, and never distribute such a build.

## Features

### Screen recording

Record a whole display, a single window or a selected area on supported platforms. Choose
whether to include your webcam, microphone and system audio. You can also open an existing
recording in the editor.

Set a countdown before you start, hide the recording controls and pause between takes.
Choose a folder for your recordings so you can find the original files later.

### Automatic and manual zooms

QuriRecord uses cursor activity to suggest where to zoom in. Drag a zoom on the timeline to
change when it starts, adjust the focus and magnification, or extend it to give viewers time
to read a menu.

You can also mark a spot while recording. Point at it and press **⌘ + Option + Z** on macOS
or **Ctrl + Alt + Z** on Windows and Linux.

### Cursor effects

Adjust the cursor's size and smooth out shaky movements. The cursor keeps the same size on
screen when the video zooms in; lower **Keep cursor size constant** in Advanced cursor
settings if you'd rather it scale with the zoom. Add motion blur, a slight sway or a bounce
on click. For looping GIFs, enable **Loop cursor** to bring the pointer back to its starting
position at the end of the clip.

Choose a cursor style and preview movement presets. Highlight clicks with a ripple,
spotlight, burst or pair of rings. Adjust the colour, size, opacity and duration of the
effect, then fine-tune the strength and speed of the click bounce.

### Backgrounds and webcam

Choose a wallpaper, gradient, solid colour or your own image. Adjust the padding on each
side, round the corners and add a shadow. Crop the recording and change the aspect ratio to
turn a widescreen demo into a vertical clip.

If your webcam covers a button you're demonstrating, drag it out of the way. You can also
mirror the camera, have the overlay resize as the screen zooms, or replace the webcam
footage after recording.

Create a custom gradient with your own colours and angle, or use a video as the background.
Crop your webcam feed, choose a circle or rounded rectangle, and adjust the margins and
shadow.

### Timeline and annotations

Trim out a false start, speed through a loading screen or slow down a quick gesture. Add
text, arrows and images to point out details, or blur part of the screen. Save a
`.qurirecord` project to pick up where you left off.

On macOS, **Redact** scans recordings on your device for email addresses, phone numbers,
faces or text, so you can review what it finds and add masks. Applied masks stay aligned
when you change the crop, but newly visible areas may need another scan. Check the entire
export before sharing: automatic detection can miss details.

Drag several recordings from the Clips library onto one timeline. Right-click a timeline
item, or focus it and press **Shift + F10**, to see the available edits and their shortcuts.
Split a clip at the playhead, rearrange the pieces and undo or redo edits as you go.

For a callout, import a typeface from Google Fonts, point an arrow at the relevant control
and adjust the blur strength over any distracting details.

### Captions and audio

QuriRecord downloads the speech model on first use and generates captions on your device.
Select a caption on the timeline to correct a name or adjust its timing. You can also add
audio clips and change their volume.

Choose a transcription model and language, then set the caption font, size and colour.
Captions can fade in, rise into view or pop onto the screen.

Show a clip's audio tracks on the timeline. When the microphone and system audio were
recorded separately, you can turn down the app sounds without lowering your narration.

### Export

Save a walkthrough as an MP4 or export a short interaction as a GIF. For GIFs, choose the
frame rate, output size and whether the animation loops.

Choose a quality setting and a resolution preset, or enter custom dimensions. For a smaller
GIF, **Optimize size** reduces the colour count and resolution.

### Projects and preferences

Start a recording from the **Record new** tile, or use **Library options** to sort saved
projects. Right-click a project or folder for its actions, or open the same menu with
Shift+F10. Search original recordings, import clips from your device or reuse a recording
from the library.

Customise keyboard shortcuts, change the interface language and choose a light or dark
theme, or follow your system settings.

## Licence

QuriRecord is a fork of [Recordly](https://github.com/webadderallorg/Recordly), which began
as a fork of [OpenScreen](https://github.com/siddharthvaddem/openscreen). It is licensed
under [AGPL-3.0](./LICENSE.md). Third-party notices are in
[THIRD_PARTY_NOTICES.md](./THIRD_PARTY_NOTICES.md).

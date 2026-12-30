# Just the Steps

**One click shows just the steps.**

Just the Steps is a small browser extension for Chrome and Firefox. Open a recipe, a tutorial or a coding guide. Click the button. You get a clean list of the steps, with the code blocks kept next to the step they belong to. No ads, no long paragraphs, no accounts.

## What it does

- A toolbar button opens a 400 px panel. In Chrome you can also move it to the side panel with one click.
- It finds steps in four shapes: ordered lists (`<ol><li>`), headings that say "Step 1", list items or blocks that start with "Step 1", "1." or "2)", and blocks marked as steps (`class="step"`).
- If a page has many lists, it picks the one that looks most like steps. Navigation and link lists lose points. Lists with text and code blocks gain points.
- Each step has a checkbox. Ticks are saved for that page address, in `chrome.storage.local` only.
- Code blocks (`<pre>`, or a `<code>` block with lines or no text around it) show in a code box with a **Copy code** button. Nested lists show as small sub-steps.
- **Copy all steps** copies a numbered plain-text list. Code blocks are included as fenced blocks.
- If no steps are found, you get a friendly message and a short summary: the page title, the headings and the links it found.
- Settings: theme (system, light or dark) and a **Keep code blocks** switch.
- **How it works** is built into the panel. No separate guide page to lose.

## Try it in Chrome (3 steps)

1. Open `chrome://extensions` and turn on **Developer mode** (top right).
2. Click **Load unpacked** and pick this folder (the one with `manifest.json`).
3. Open any tutorial page and click the **Just the Steps** icon in the toolbar. Use **Copy all steps** or tick steps as you go. To use the side panel, click **Open in side panel** in the panel.

The extension needs Chrome 114 or newer for the popup, and Chrome 116 or newer for the side panel button.

## Load it in Firefox

1. Open `about:debugging#/runtime/this-firefox`.
2. Click **Load Temporary Add-on…** and pick `manifest.json` in this folder.
3. Click the Just the Steps icon on a tutorial page.

Firefox uses the same files and shows the 400 px popup. Firefox does not support Chrome's side panel, so it ignores `sidePanel` and shows a harmless warning about it in `about:debugging`. A temporary add-on is removed when Firefox closes.

## Privacy promise

- Just the Steps reads the page you are on **only when you click** the button (or **Scan again**).
- It asks for the smallest permissions that work:
  - `activeTab`: read the current tab, only after you click the toolbar button.
  - `scripting`: run one small function in that tab that returns the page title and the body HTML.
  - `storage`: save your ticks and two settings in your own browser.
  - `sidePanel`: open the panel in Chrome's side panel. Chrome only. Firefox ignores it.
- No analytics. No remote requests. No external fonts or scripts. No accounts. No server.
- Ticks and settings stay in `storage.local` on your computer. Nothing is sent anywhere.

## File layout

```
manifest.json          Manifest V3, shared by Chrome and Firefox
panel.html             Panel markup: steps view, How it works, settings
panel.css              Light and dark themes, sharp layout, narrow-panel rules
panel.js               Panel logic: scan tab, ticks, copy, theme, views
src/parser.js          Pure step parser and HTML tree builder. Runs in the browser and in Node
tests/parser.test.js   Real HTML cases, run with node --test
tools/make-icons.py    Draws the icons locally with the Python standard library
icons/                 icon16.png, icon48.png, icon128.png
just-the-steps.zip     The unpacked files, zipped and ready to share
LICENSE                MIT
package.json           Test, icon and zip scripts
```

There is no framework, no build step and no dependency to install.

## Tests

The parser is pure JavaScript. It takes an HTML string and returns steps. It does not use DOM APIs, so the same file runs in the panel and in Node.

```
node --test
```

The tests cover: ordered lists, "Step 1:" headings inside divs, list items that start with "Step 1" or "1.", code blocks inside steps, inline code versus block code, nested lists, pages with no steps (title, headings and links summary), pages with many lists (picks the best one), content inside plain divs, messy HTML (unclosed tags, entities, scripts, hidden blocks), "steps" marked by class, the copy format, and a 120-step page.

## Sharing the zip

`just-the-steps.zip` in this folder holds the extension files. To make it again:

```
zip -r just-the-steps.zip manifest.json panel.html panel.css panel.js src icons README.md LICENSE
```

or run `npm run zip`. To load the shared copy, unzip it into a folder and load that folder as unpacked. Chrome cannot install plain zip files directly; it needs a folder or a `.crx` from the Chrome Web Store.

## Good to know

- Browser pages (`chrome://`, `about:`, add-on stores, PDF viewers) cannot be read by extensions. The panel says so and shows whatever it knows.
- Very long pages are read in full. Text for each step is capped at 4000 characters.
- Ticks are saved per page address without the `#` part. If a page changes its steps, old ticks may point at new steps.
- To change an icon, run `python3 tools/make-icons.py` or `npm run icons`.

## License

MIT. See [LICENSE](LICENSE).

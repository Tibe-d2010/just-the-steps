'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { extract, formatForCopy, stripStepPrefix, cleanCode } = require('../src/parser.js');

test('ordered list: one step per li, intro text ignored', () => {
  const html = `<html><body><main>
    <h1>How to make pancakes</h1>
    <p>Intro text that must not become a step.</p>
    <ol>
      <li>Mix the flour, milk and eggs in a bowl.</li>
      <li>Heat a pan over medium heat.
        <pre><code>heat = medium
wait(2, "minutes")</code></pre>
      </li>
      <li>Pour the batter and cook until bubbles form.</li>
    </ol>
  </main></body></html>`;
  const r = extract(html);
  assert.equal(r.source, 'ol');
  assert.equal(r.steps.length, 3);
  assert.equal(r.steps[0].text, 'Mix the flour, milk and eggs in a bowl.');
  assert.equal(r.steps[1].text, 'Heat a pan over medium heat.');
  assert.deepEqual(r.steps[1].code, ['heat = medium\nwait(2, "minutes")']);
  assert.deepEqual(r.steps[2].code, []);
});

test('headings with "Step N:" inside divs, with code, stop at the next heading', () => {
  const html = `<article>
    <h1>Set up a Python project</h1>
    <div class="step-block"><h2>Step 1: Create a folder</h2><p>Open a terminal and make a new folder.</p><pre>mkdir demo
cd demo</pre></div>
    <div class="step-block"><h2>Step 2: Add a virtual environment</h2><p>Run the command below.</p><pre><code>python -m venv .venv</code></pre><p>Then activate it.</p></div>
    <div class="step-block"><h2>Step 3: Freeze packages</h2><p>Save the list of packages.</p></div>
    <h2>Notes</h2><p>This is not a step.</p>
  </article>`;
  const r = extract(html);
  assert.equal(r.source, 'headings');
  assert.equal(r.steps.length, 3);
  assert.equal(r.steps[0].text, 'Create a folder: Open a terminal and make a new folder.');
  assert.deepEqual(r.steps[0].code, ['mkdir demo\ncd demo']);
  assert.equal(r.steps[1].text, 'Add a virtual environment: Run the command below. Then activate it.');
  assert.deepEqual(r.steps[1].code, ['python -m venv .venv']);
  assert.equal(r.steps[2].text, 'Freeze packages: Save the list of packages.');
  assert.ok(!JSON.stringify(r.steps).includes('not a step'));
});

test('unordered list items that start with "Step 1:" or "1."', () => {
  const withStep = `<body><section class="instructions"><h2>Boil an egg</h2><ul>
    <li>Step 1: Put the egg in a pot of water.</li>
    <li>Step 2: Turn on the heat and wait for a boil.</li>
    <li>Step 3: Cook for six minutes, then cool the egg in cold water.</li>
  </ul></section></body>`;
  const r1 = extract(withStep);
  assert.equal(r1.source, 'pattern-list');
  assert.equal(r1.steps.length, 3);
  assert.equal(r1.steps[0].text, 'Put the egg in a pot of water.');
  assert.equal(r1.steps[2].text, 'Cook for six minutes, then cool the egg in cold water.');

  const withNumbers = `<body><ul>
    <li>1. Open the app and go to the settings page.</li>
    <li>2) Pick the account tab and sign in with your details.</li>
    <li>3. Turn on the sync switch and wait for the check mark.</li>
  </ul></body>`;
  const r2 = extract(withNumbers);
  assert.equal(r2.source, 'pattern-list');
  assert.equal(r2.steps.length, 3);
  assert.equal(r2.steps[1].text, 'Pick the account tab and sign in with your details.');
});

test('nested lists become sub-steps, not extra steps', () => {
  const html = `<body><ol class="steps">
    <li>Prepare the workspace
      <ul><li>Clear the desk</li><li>Plug in the soldering iron</li></ul>
    </li>
    <li>Upload the sketch
      <pre><code>void setup() {
  pinMode(13, OUTPUT);
}</code></pre>
    </li>
    <li>Test the LED</li>
  </ol></body>`;
  const r = extract(html);
  assert.equal(r.source, 'ol');
  assert.equal(r.steps.length, 3);
  assert.equal(r.steps[0].text, 'Prepare the workspace');
  assert.deepEqual(r.steps[0].sub, ['Clear the desk', 'Plug in the soldering iron']);
  assert.equal(r.steps[1].text, 'Upload the sketch');
  assert.deepEqual(r.steps[1].code, ['void setup() {\n  pinMode(13, OUTPUT);\n}']);
  assert.equal(r.steps[2].text, 'Test the LED');
});

test('no steps at all: empty result with headings and links for the summary', () => {
  const html = `<body>
    <header><h1>About us</h1></header>
    <nav><a href="/">Home</a><a href="/shop">Shop</a></nav>
    <main>
      <h2>Our story</h2>
      <p>We started in a garage.</p>
      <a href="/contact">Contact page</a>
      <a href="https://example.com/blog">Read the blog</a>
      <a href="https://example.com/blog">Read the blog</a>
      <a href="#top">Back to top</a>
      <a href="javascript:void(0)">Menu</a>
    </main>
    <footer><h2>Footer heading</h2><a href="/privacy">Privacy</a></footer>
  </body>`;
  const r = extract(html);
  assert.equal(r.steps.length, 0);
  assert.equal(r.source, null);
  assert.deepEqual(r.headings, ['About us', 'Our story']);
  assert.deepEqual(r.links, [
    { text: 'Contact page', href: '/contact' },
    { text: 'Read the blog', href: 'https://example.com/blog' }
  ]);
});

test('many lists: picks the content list, not menus, tips or link lists', () => {
  const html = `<body>
    <header><ul class="menu"><li><a href="/">Home</a></li><li><a href="/about">About</a></li><li><a href="/shop">Shop</a></li></ul></header>
    <nav><ol><li><a href="#a">1. Introduction</a></li><li><a href="#b">2. Setup</a></li></ol></nav>
    <main>
      <h1>Build a birdhouse</h1>
      <p>You need a few tools.</p>
      <ol class="steps">
        <li>Measure the wood with a tape measure and mark the cuts.</li>
        <li>Cut the panels with a hand saw and sand every edge smooth.</li>
        <li>Assemble the panels with wood glue and a few small screws.
          <pre>glue(left_panel, bottom_panel)</pre></li>
        <li>Drill a hole for the entrance and hang the birdhouse on a tree.</li>
      </ol>
      <ul class="tips"><li>Wear safety glasses.</li><li>Ask an adult for help.</li></ul>
      <footer><ol><li>Copyright 2026</li><li>Privacy</li></ol></footer>
    </main>
  </body>`;
  const r = extract(html);
  assert.equal(r.source, 'ol');
  assert.equal(r.steps.length, 4);
  assert.equal(r.steps[2].text, 'Assemble the panels with wood glue and a few small screws.');
  assert.deepEqual(r.steps[2].code, ['glue(left_panel, bottom_panel)']);
  assert.ok(!JSON.stringify(r.steps).includes('Copyright'));
});

test('lists that start with numbers but are link menus lose to real steps', () => {
  const html = `<body>
    <div class="toc"><ol>
      <li><a href="#one">1. Introduction to the project</a></li>
      <li><a href="#two">2. Install the tools you need</a></li>
      <li><a href="#three">3. Run your first build</a></li>
      <li><a href="#four">4. Publish the result online</a></li>
    </ol></div>
    <div class="content">
      <p>1) Open the terminal on your computer and go to the project folder.</p>
      <p>2) Run the setup command and wait until it prints a green check mark.</p>
      <p>3) Open the local address in your browser and sign in with the test user.</p>
    </div>
  </body>`;
  const r = extract(html);
  assert.equal(r.source, 'prefix-blocks');
  assert.equal(r.steps.length, 3);
  assert.equal(r.steps[0].text, 'Open the terminal on your computer and go to the project folder.');
});

test('steps inside plain divs with "1." text, no list and no step heading', () => {
  const html = `<body><div class="recipe">
    <div class="part">1. Whisk the eggs with a fork until they are smooth.</div>
    <div class="part">2. Pour the eggs into a hot pan and wait until they set.</div>
    <div class="part">3. Fold the omelette in half and slide it onto a plate.</div>
  </div></body>`;
  const r = extract(html);
  assert.equal(r.source, 'prefix-blocks');
  assert.equal(r.steps.length, 3);
  assert.equal(r.steps[2].text, 'Fold the omelette in half and slide it onto a plate.');
});

test('messy HTML: unclosed tags, entities, scripts, hidden blocks', () => {
  const html = `<body><script>var li = "<ol><li>Fake step one</li><li>Fake step two</li></ol>";</script>
  <style>.x { color: red; }</style>
  <div class="steps">
    <ol>
      <li>Preheat the oven to 200&deg;C&nbsp;and line a tray.
      <li hidden>Hidden step that must not count</li>
      <li>Mix <b>flour</b> &amp; sugar in a bowl
      <li>Bake for 20 minutes &mdash; check the edges.
    </ol>
  </div>
  <div aria-hidden="true"><ol><li>Decoy one</li><li>Decoy two</li></ol></div>
  <div style="display: none"><p>Step 1: hidden heading text</p><p>Step 2: more hidden text</p></div>
  </body>`;
  const r = extract(html);
  assert.equal(r.source, 'ol');
  assert.equal(r.steps.length, 3);
  assert.equal(r.steps[0].text, 'Preheat the oven to 200\u00B0C and line a tray.');
  assert.equal(r.steps[1].text, 'Mix flour & sugar in a bowl');
  assert.equal(r.steps[2].text, 'Bake for 20 minutes \u2014 check the edges.');
});

test('inline code stays in the text; block code becomes a code box; code is dedented', () => {
  const html = `<body><ol>
    <li>Install the tool with <code>npm install -g tool</code> before you continue.</li>
    <li><code>tool --init</code></li>
    <li>Open the config file and add the lines below.
      <pre>    name: demo
      nested:
    port: 3000</pre>
    </li>
  </ol></body>`;
  const r = extract(html);
  assert.equal(r.source, 'ol');
  assert.equal(r.steps.length, 3);
  assert.equal(r.steps[0].text, 'Install the tool with npm install -g tool before you continue.');
  assert.deepEqual(r.steps[0].code, []);
  assert.equal(r.steps[1].text, '');
  assert.deepEqual(r.steps[1].code, ['tool --init']);
  assert.equal(r.steps[2].text, 'Open the config file and add the lines below.');
  assert.deepEqual(r.steps[2].code, ['name: demo\n  nested:\nport: 3000']);
});

test('numbered headings like "1. Preheat" count as step headings', () => {
  const html = `<body><main>
    <h2>1. Preheat the oven to 180C</h2><p>Set the fan setting too.</p>
    <h2>2. Grease the tin</h2><p>Use butter and a little flour.</p>
    <h2>3. Bake the cake</h2><p>It takes about 30 minutes.</p>
  </main></body>`;
  const r = extract(html);
  assert.equal(r.source, 'headings');
  assert.equal(r.steps.length, 3);
  assert.equal(r.steps[0].text, 'Preheat the oven to 180C: Set the fan setting too.');
  assert.equal(r.steps[2].text, 'Bake the cake: It takes about 30 minutes.');
});

test('blocks with class="step" are used when no list or step heading exists', () => {
  const html = `<body><div class="walkthrough">
    <div class="step"><h3>Rinse</h3><p>Rinse the rice under cold water.</p></div>
    <div class="step"><h3>Simmer</h3><p>Cover the rice with water and simmer it.<pre>heat = low
time = 18</pre></p></div>
    <div class="step"><h3>Rest</h3><p>Let the rice rest for five minutes.</p></div>
  </div></body>`;
  const r = extract(html);
  assert.equal(r.source, 'step-blocks');
  assert.equal(r.steps.length, 3);
  assert.equal(r.steps[1].text, 'Simmer Cover the rice with water and simmer it.');
  assert.deepEqual(r.steps[1].code, ['heat = low\ntime = 18']);
});

test('a single step heading or a single list is not enough', () => {
  const html = `<body><h2>Step 1: Only one step heading here</h2><p>Some text.</p>
    <ol><li>Only one item.</li></ol></body>`;
  const r = extract(html);
  assert.equal(r.steps.length, 0);
  assert.equal(r.source, null);
  assert.deepEqual(r.headings, ['Step 1: Only one step heading here']);
});

test('formatForCopy: numbered steps, sub-steps, code fences, keepCode off', () => {
  const steps = [
    { text: 'Mix the batter', code: [], sub: [] },
    { text: 'Bake it', code: ['temp = 200\nprint(`bake`)'], sub: ['Use a tray'] }
  ];
  assert.equal(
    formatForCopy(steps, 'Cake'),
    'Cake\n\n1. Mix the batter\n\n2. Bake it\n   - Use a tray\n   ```\n   temp = 200\n   print(`bake`)\n   ```'
  );
  assert.equal(
    formatForCopy(steps, 'Cake', { keepCode: false }),
    'Cake\n\n1. Mix the batter\n\n2. Bake it\n   - Use a tray'
  );
  assert.equal(
    formatForCopy([{ text: '', code: ['ls -la'], sub: [] }], ''),
    '1.\n   ```\n   ls -la\n   ```'
  );
});

test('code fences grow when the code contains backticks', () => {
  const out = formatForCopy([{ text: 'Show', code: ['```js\nx\n```'], sub: [] }], '');
  assert.match(out, /^1\. Show\n   ````\n   ```js\n   x\n   ```\n   ````$/);
});

test('stripStepPrefix handles common forms and keeps measurements', () => {
  assert.equal(stripStepPrefix('Step 1: Boil water'), 'Boil water');
  assert.equal(stripStepPrefix('STEP 12 - Stir well'), 'Stir well');
  assert.equal(stripStepPrefix('Step 2 \u2014 Add the salt'), 'Add the salt');
  assert.equal(stripStepPrefix('Part 3: Serve'), 'Serve');
  assert.equal(stripStepPrefix('Step 3'), '');
  assert.equal(stripStepPrefix('1. Crack the eggs'), 'Crack the eggs');
  assert.equal(stripStepPrefix('2) Add salt'), 'Add salt');
  assert.equal(stripStepPrefix('1.5 cups of milk'), '1.5 cups of milk');
  assert.equal(stripStepPrefix('10-15 minutes'), '10-15 minutes');
  assert.equal(stripStepPrefix('Step up the heat'), 'Step up the heat');
  assert.equal(stripStepPrefix('2026 was a good year'), '2026 was a good year');
});

test('cleanCode trims blank lines and common indent, keeps inner layout', () => {
  assert.equal(cleanCode('\n\n    a\n      b\n\n    c\n\n'), 'a\n  b\n\nc');
  assert.equal(cleanCode('   \n  '), '');
});

test('a long page with many steps stays fast and keeps order', () => {
  let items = '';
  for (let i = 1; i <= 120; i++) {
    items += `<li>Step ${i}: do task number ${i} with care.<pre>run(${i})</pre></li>`;
  }
  const html = `<body><div class="menu"><ul>${'<li><a href="/x">Link</a></li>'.repeat(50)}</ul></div><main><ol>${items}</ol></main></body>`;
  const t0 = Date.now();
  const r = extract(html);
  const ms = Date.now() - t0;
  assert.equal(r.steps.length, 120);
  assert.equal(r.steps[0].text, 'do task number 1 with care.');
  assert.equal(r.steps[119].text, 'do task number 120 with care.');
  assert.deepEqual(r.steps[119].code, ['run(120)']);
  assert.ok(ms < 2000, 'extract took ' + ms + ' ms');
});

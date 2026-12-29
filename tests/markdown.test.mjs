import test from "node:test";
import assert from "node:assert/strict";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const { markdown, inlineMd } = require("../js/markdown.js");

test("renders a GFM table with alignment and inline formatting", () => {
  const html = markdown(
    ["| Name | Score | Note |", "|:-----|------:|:----:|", "| **Ada** | 10 | `x|y` |", "| Bo | 7 | plain |"].join("\n")
  );
  assert.match(html, /<div class="md-table-wrap"><table>/);
  assert.match(html, /<th style="text-align:left">Name<\/th>/);
  assert.match(html, /<th style="text-align:right">Score<\/th>/);
  assert.match(html, /<th style="text-align:center">Note<\/th>/);
  assert.match(html, /<td style="text-align:left"><strong>Ada<\/strong><\/td>/);
  assert.match(html, /<td style="text-align:center"><code>x\|y<\/code><\/td>/);
  assert.equal((html.match(/<tr>/g) || []).length, 3);
});

test("table rows are padded/truncated and escaped pipes survive", () => {
  const html = markdown(["| A | B |", "|---|---|", "| only |", "| a \\| b | c | extra |"].join("\n"));
  assert.match(html, /<tr><td>only<\/td><td><\/td><\/tr>/);
  assert.match(html, /<tr><td>a \| b<\/td><td>c<\/td><\/tr>/);
  assert.doesNotMatch(html, /extra/);
});

test("a pipe line without a matching separator stays a paragraph", () => {
  const html = markdown("a | b\nnot a separator");
  assert.equal(html, "<p>a | b<br>not a separator</p>");
  const mismatched = markdown("| A | B |\n|---|");
  assert.doesNotMatch(mismatched, /<table>/);
});

test("renders task lists with disabled checkboxes", () => {
  const html = markdown("- [x] done **now**\n- [ ] todo\n- plain");
  assert.match(html, /<li class="task"><input type="checkbox" disabled checked> done <strong>now<\/strong><\/li>/);
  assert.match(html, /<li class="task"><input type="checkbox" disabled> todo<\/li>/);
  assert.match(html, /<li>plain<\/li>/);
});

test("strikethrough renders, code spans are never reformatted", () => {
  assert.equal(inlineMd("~~gone~~ and `**not bold** ~~nor this~~`"), "<del>gone</del> and <code>**not bold** ~~nor this~~</code>");
});

test("escape-first safety: raw HTML and javascript: links stay inert", () => {
  const html = markdown('<script>alert(1)</script> [x](javascript:alert(1)) [ok](https://example.com/"onclick="evil)');
  assert.doesNotMatch(html, /<script>/);
  assert.match(html, /&lt;script&gt;/);
  assert.doesNotMatch(html, /href="javascript:/);
  assert.doesNotMatch(html, /onclick="evil"/);
  assert.match(html, /rel="noopener noreferrer"/);
});

test("placeholder-looking text cannot duplicate code blocks", () => {
  const html = markdown("@@CODE0@@\n\n```\nreal\n```");
  assert.equal((html.match(/<pre>/g) || []).length, 1);
  assert.match(html, /<p>@@CODE0@@<\/p>/);
  assert.doesNotMatch(html, /undefined/);
});

test("existing constructs still render", () => {
  const html = markdown("# Title\n\n- one\n- two\n\n> quote\n\n---\n\n```js\nconst a = 1 < 2;\n```");
  assert.match(html, /<h3>Title<\/h3>/);
  assert.match(html, /<ul><li>one<\/li><li>two<\/li><\/ul>/);
  assert.match(html, /<blockquote>quote<\/blockquote>/);
  assert.match(html, /<hr>/);
  assert.match(html, /<pre><code>const a = 1 &lt; 2;<\/code><\/pre>/);
});

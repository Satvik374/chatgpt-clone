/* Minimal, escape-first Markdown renderer for assistant messages.
   Safety model: all source text is HTML-escaped before any formatting is
   applied, links only allow http(s) URLs, and code spans/blocks are pulled
   out before inline formatting so their contents are never reformatted.
   Supports headings, paragraphs, lists (incl. task lists), blockquotes,
   rules, fenced code, GFM tables, bold/italic/strikethrough/code/links.
   Loaded as a browser global (window.Markdown) and as a CommonJS module
   for the Node test suite. */
(function (root, factory) {
  const api = factory();
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  if (root) root.Markdown = api;
})(typeof window !== "undefined" ? window : null, function () {
  "use strict";

  const esc = (str) =>
    String(str).replace(/[&<>"']/g, (ch) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[ch]));

  // Placeholder markers use NUL bytes, which are stripped from the source
  // first, so message text can never forge or collide with a placeholder.
  const MARK = "\u0000";

  function inlineMd(text) {
    const codeSpans = [];
    let out = esc(String(text).replace(/\u0000/g, ""));
    out = out.replace(/`([^`]+)`/g, (match, code) => {
      codeSpans.push(`<code>${code}</code>`);
      return `${MARK}C${codeSpans.length - 1}${MARK}`;
    });
    out = out.replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>");
    out = out.replace(/~~([^~\n]+)~~/g, "<del>$1</del>");
    out = out.replace(/(^|[\s(])\*([^*\n]+)\*/g, "$1<em>$2</em>");
    out = out.replace(
      /\[([^\]]+)\]\((https?:\/\/[^)\s]+)\)/g,
      '<a href="$2" target="_blank" rel="noopener noreferrer">$1</a>'
    );
    out = out.replace(new RegExp(`${MARK}C(\\d+)${MARK}`, "g"), (match, index) => codeSpans[Number(index)] || "");
    return out.replace(/\n/g, "<br>");
  }

  function splitCells(line) {
    // Protect escaped pipes and pipes inside `code spans` from splitting.
    let row = "";
    let inCode = false;
    const trimmed = line.trim();
    for (let i = 0; i < trimmed.length; i += 1) {
      const ch = trimmed[i];
      if (ch === "\\" && trimmed[i + 1] === "|") {
        row += "\u0001";
        i += 1;
      } else if (ch === "`") {
        inCode = !inCode;
        row += ch;
      } else if (ch === "|" && inCode) {
        row += "\u0001";
      } else {
        row += ch;
      }
    }
    if (row.startsWith("|")) row = row.slice(1);
    if (row.endsWith("|")) row = row.slice(0, -1);
    return row.split("|").map((cell) => cell.trim().replace(/\u0001/g, "|"));
  }

  // Returns alignment array ("left"|"center"|"right"|null per column) when
  // the line is a GFM separator row, else null.
  function tableAlignments(line) {
    if (!line.includes("-")) return null;
    const cells = splitCells(line);
    if (!cells.length || cells.some((cell) => !/^:?-{1,}:?$/.test(cell))) return null;
    return cells.map((cell) => {
      const left = cell.startsWith(":");
      const right = cell.endsWith(":");
      if (left && right) return "center";
      if (right) return "right";
      if (left) return "left";
      return null;
    });
  }

  function renderTable(header, alignments, rows) {
    const cell = (tag, text, index) => {
      const align = alignments[index];
      const style = align ? ` style="text-align:${align}"` : "";
      return `<${tag}${style}>${inlineMd(text)}</${tag}>`;
    };
    const head = header.map((text, index) => cell("th", text, index)).join("");
    const body = rows
      .map((row) => {
        const cells = header.map((unused, index) => cell("td", row[index] || "", index)).join("");
        return `<tr>${cells}</tr>`;
      })
      .join("");
    return `<div class="md-table-wrap"><table><thead><tr>${head}</tr></thead><tbody>${body}</tbody></table></div>`;
  }

  function markdown(src) {
    if (!src) return "";
    const blocks = [];
    const text = String(src)
      .replace(/\u0000/g, "")
      .replace(/```[a-zA-Z0-9]*\n?([\s\S]*?)```/g, (match, code) => {
        blocks.push(`<pre><code>${esc(code.replace(/\n$/, ""))}</code></pre>`);
        return `\n${MARK}B${blocks.length - 1}${MARK}\n`;
      });

    const lines = text.split("\n");
    const out = [];
    let para = [];
    let list = null;

    const flushPara = () => {
      if (para.length) {
        out.push(`<p>${inlineMd(para.join("\n"))}</p>`);
        para = [];
      }
    };
    const flushList = () => {
      if (list) {
        const items = list.items
          .map((item) => {
            const task = item.match(/^\[([ xX])\]\s+(.*)$/);
            if (list.type === "ul" && task) {
              const checked = task[1].toLowerCase() === "x" ? " checked" : "";
              return `<li class="task"><input type="checkbox" disabled${checked}> ${inlineMd(task[2])}</li>`;
            }
            return `<li>${inlineMd(item)}</li>`;
          })
          .join("");
        out.push(`<${list.type}>${items}</${list.type}>`);
        list = null;
      }
    };
    const flushAll = () => {
      flushPara();
      flushList();
    };

    for (let i = 0; i < lines.length; i += 1) {
      const line = lines[i].replace(/\s+$/, "");
      const code = line.match(new RegExp(`^${MARK}B(\\d+)${MARK}$`));
      if (code) {
        flushAll();
        out.push(blocks[Number(code[1])] || "");
        continue;
      }
      if (!line.trim()) {
        flushAll();
        continue;
      }
      // GFM table: a header row containing a pipe, followed by a
      // separator row with the same number of columns.
      if (line.includes("|") && i + 1 < lines.length) {
        const alignments = tableAlignments(lines[i + 1].trim());
        const header = splitCells(line);
        if (alignments && alignments.length === header.length) {
          flushAll();
          const rows = [];
          i += 2;
          while (i < lines.length && lines[i].trim() && lines[i].includes("|")) {
            rows.push(splitCells(lines[i]));
            i += 1;
          }
          i -= 1;
          out.push(renderTable(header, alignments, rows));
          continue;
        }
      }
      const heading = line.match(/^(#{1,4})\s+(.*)$/);
      if (heading) {
        flushAll();
        const level = Math.min(heading[1].length + 2, 6);
        out.push(`<h${level}>${inlineMd(heading[2])}</h${level}>`);
        continue;
      }
      const ordered = line.match(/^\s*\d+[.)]\s+(.*)$/);
      const bullet = line.match(/^\s*[-*]\s+(.*)$/);
      if (ordered || bullet) {
        flushPara();
        const type = ordered ? "ol" : "ul";
        if (!list || list.type !== type) {
          flushList();
          list = { type, items: [] };
        }
        list.items.push((ordered || bullet)[1]);
        continue;
      }
      if (/^>\s?/.test(line)) {
        flushAll();
        out.push(`<blockquote>${inlineMd(line.replace(/^>\s?/, ""))}</blockquote>`);
        continue;
      }
      if (/^(-{3,}|\*{3,})$/.test(line)) {
        flushAll();
        out.push("<hr>");
        continue;
      }
      flushList();
      para.push(line);
    }

    flushAll();
    return out.join("");
  }

  return { markdown, inlineMd, esc };
});

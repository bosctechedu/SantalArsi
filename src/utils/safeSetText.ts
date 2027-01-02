// Change an element's visible text WITHOUT removing React's own text nodes.
// Setting el.textContent replaces the nodes React still tracks, and React then
// crashes on its next update ("removeChild ... not a child"), which showed the
// Recovery / Reset Cache screen. Here the first text node gets the new text and
// the rest are emptied, so React keeps working.
export function safeSetText(el: HTMLElement, text: string): void {
  const nodes = Array.from(el.childNodes);
  if (nodes.length > 0 && nodes.every((n) => n.nodeType === Node.TEXT_NODE)) {
    nodes.forEach((n, i) => {
      const v = i === 0 ? text : '';
      if (n.nodeValue !== v) n.nodeValue = v;
    });
    return;
  }
  if (nodes.length === 0) {
    el.appendChild(document.createTextNode(text));
    return;
  }
  const firstText = nodes.find((n) => n.nodeType === Node.TEXT_NODE);
  if (firstText) {
    if (firstText.nodeValue !== text) firstText.nodeValue = text;
    return;
  }
  el.textContent = text;
}

// A live preview of a blog page inside a sandboxed frame.
//
// Sandboxed, because a theme can contain JavaScript (possibly written by a stranger or an
// AI), and it must never reach the app, which in the real version holds the GitHub login.
// New content loads into a hidden frame and is swapped in only when it is complete, so
// switching pages or themes never flashes.

const frameScript = (scrollTop) => `<script>
(function () {
  document.addEventListener('click', function (event) {
    var a = event.target.closest && event.target.closest('a[href]');
    if (!a) return;
    event.preventDefault();
    parent.postMessage({ type: 'preview-navigate', href: a.getAttribute('href') }, '*');
  });
  var waiting = false;
  addEventListener('scroll', function () {
    if (waiting) return;
    waiting = true;
    setTimeout(function () { waiting = false; parent.postMessage({ type: 'preview-scroll', y: scrollY }, '*'); }, 100);
  });
  addEventListener('load', function () {
    scrollTo(0, ${scrollTop});
    var timeout = new Promise(function (resolve) { setTimeout(resolve, 600); });
    var onScreen = Array.prototype.filter.call(document.images, function (img) {
      var box = img.getBoundingClientRect();
      return box.bottom > 0 && box.top < innerHeight;
    });
    var images = onScreen.map(function (img) { return img.decode ? img.decode().catch(function () {}) : null; });
    Promise.race([Promise.all([document.fonts.ready].concat(images)), timeout]).then(function () {
      scrollTo(0, ${scrollTop});
      setTimeout(function () { parent.postMessage({ type: 'preview-ready' }, '*'); }, 0);
    });
  });
})();
<\/script>`;

export class PreviewFrame {
  /**
   * @param {HTMLElement} container  an element the frames are placed in (should be position: relative)
   * @param {{ onNavigate?: (href: string) => void, title?: string }} options
   */
  constructor(container, { onNavigate = () => {}, title = 'Preview' } = {}) {
    this.container = container;
    this.onNavigate = onNavigate;
    this.title = title;
    this.current = null;
    this.pending = null;
    this.scrollTop = 0;
    this.width = '';
    this.onMessage = (event) => this.handle(event);
    window.addEventListener('message', this.onMessage);
  }

  /** Shows a page. keepScroll: the same page again (e.g. a new color), so stay where the reader is. */
  show(html, { keepScroll = false } = {}) {
    if (!keepScroll) this.scrollTop = 0;
    this.pending?.remove();
    const frame = document.createElement('iframe');
    frame.title = this.title;
    frame.sandbox = 'allow-scripts allow-popups';
    frame.className = 'preview-frame pending';
    frame.style.width = this.width;
    frame.srcdoc = html.replace('</body>', `${frameScript(this.scrollTop)}</body>`);
    this.container.append(frame);
    this.pending = frame;
    // The very first page has nothing to protect from flashing, so it shows at once.
    if (!this.current) this.reveal(frame);
    else setTimeout(() => this.reveal(frame), 2000);
  }

  setWidth(width) {
    this.width = width;
    for (const frame of this.container.querySelectorAll('iframe')) frame.style.width = width;
  }

  destroy() {
    window.removeEventListener('message', this.onMessage);
  }

  reveal(frame) {
    if (this.pending !== frame) return;
    frame.classList.remove('pending');
    this.current?.remove();
    this.current = frame;
    this.pending = null;
  }

  handle(event) {
    const type = event.data?.type;
    if (!this.container.isConnected) return this.destroy();
    if (type === 'preview-ready' && event.source === this.pending?.contentWindow) return this.reveal(this.pending);
    if (event.source !== this.current?.contentWindow) return;
    if (type === 'preview-scroll') this.scrollTop = Number(event.data.y) || 0;
    if (type === 'preview-navigate') this.onNavigate(String(event.data.href));
  }
}

/** A small, static picture of a page (no scripts), e.g. for theme cards. */
export function thumbnail(container, html, { width = 1280, height = 800 } = {}) {
  const frame = document.createElement('iframe');
  frame.sandbox = '';
  frame.tabIndex = -1;
  frame.setAttribute('aria-hidden', 'true');
  frame.className = 'thumbnail-frame';
  frame.style.width = `${width}px`;
  frame.style.height = `${height}px`;
  frame.style.transform = `scale(${container.clientWidth / width || 0.25})`;
  frame.srcdoc = html;
  container.replaceChildren(frame);
  new ResizeObserver(() => { frame.style.transform = `scale(${container.clientWidth / width})`; }).observe(container);
}
